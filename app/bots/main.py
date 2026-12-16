import asyncio
import json
import logging
import time
from typing import AsyncGenerator, AsyncIterator

import sentry_sdk
from langchain_core.messages import convert_to_messages
from langchain_core.runnables import RunnableConfig
from langfuse import Langfuse
from langfuse.langchain import CallbackHandler
from openai.types.chat import ChatCompletion, ChatCompletionChunk, ChatCompletionMessage
from openai.types.chat.chat_completion import Choice
from openai.types.chat.chat_completion_chunk import Choice as ChunkChoice
from openai.types.chat.chat_completion_chunk import ChoiceDelta
from openai.types.chat.completion_create_params import CompletionCreateParams

from app.bots.base import Bot
from app.bots.languages import no_answer
from app.bots.transcript import drop_system_turn, drop_tool_turn
from app.bots.utils import Excerpt, Source, Status, TurnEvent
from app.config import config
from app.identity import Requester
from app.llms.utils import apply_callbacks

logger = logging.getLogger(__name__)

langfuse = Langfuse(
    host=config.langfuse.host,
    secret_key=config.langfuse.secret_key,
    public_key=config.langfuse.public_key,
    environment=config.langfuse.environment,
)

# Supersteps one turn may take before the graph gives up. Each model node bounds
# its own tool loop, so this is the backstop for a cycle no round budget governs —
# LangGraph's own default does not fire for these graphs.
GRAPH_RECURSION_LIMIT = 25


def agent_config(bot: Bot) -> RunnableConfig:
    """The config one turn runs under, built per request for its own trace."""
    trace_id = langfuse.create_trace_id()
    sentry_sdk.set_tag("langfuse_trace_id", trace_id)
    return {
        "callbacks": [CallbackHandler(trace_context={"trace_id": trace_id})],
        "metadata": {"langfuse_tags": [bot.name]},
        "recursion_limit": GRAPH_RECURSION_LIMIT,
    }


async def generate_completion(chat_request: CompletionCreateParams, bot: Bot, *, requester: Requester | None) -> dict:
    # The system prompt and tool calls of the request are not the bot's ones.
    messages = apply_callbacks(convert_to_messages(chat_request["messages"]), (drop_system_turn, drop_tool_turn))
    logger.info("Received non-streaming request for bot `%s` with %d message(s)", bot.name, len(messages))

    agent_input = {"messages": messages, "requester": requester}
    try:
        agent_state = await bot.graph.ainvoke(input=agent_input, config=agent_config(bot), context=bot)
    except Exception:
        # Nothing has been sent yet, so the failure can still be told honestly as
        # a 500 — unlike the streaming path, which has already committed to a 200.
        logger.exception("Completion failed for bot %r, model %r", bot.name, chat_request["model"])
        raise
    message = ChatCompletionMessage(role="assistant", content=agent_state["messages"][-1].content)

    completion = ChatCompletion(
        id="1",
        object="chat.completion",
        created=int(time.time()),
        model=chat_request["model"],
        choices=[Choice(index=0, message=message, finish_reason="stop")],
    )
    return completion.model_dump(exclude_unset=True)


def sse_chunk(model_name: str, content: str | None = None, finish_reason: str | None = None) -> str:
    """One `data:` chunk of a streamed reply, carrying `content` or the reason it ended."""
    delta = ChoiceDelta() if content is None else ChoiceDelta(content=content)
    chunk = ChatCompletionChunk(
        id="1",
        object="chat.completion.chunk",
        created=int(time.time()),
        model=model_name,
        choices=[ChunkChoice(index=0, delta=delta, finish_reason=finish_reason)],
    )
    return f"data: {chunk.model_dump_json(exclude_unset=True)}\n\n"


def sse_status(status: Status, *, done: bool) -> str:
    """One `data:` chunk carrying a status line for Open WebUI to show above the reply,
    which forwards the `event` object as it is; done, the line is taken down."""
    event = {"type": "status", "data": {"description": status.description, "done": done, "hidden": done}}
    return f"data: {json.dumps({'event': event})}\n\n"


def sse_source(source: Source) -> str:
    """One `data:` chunk carrying a source for Open WebUI to attach to the reply, which numbers
    the reply's sources in the order they arrive; `[n]` in the text opens the nth."""
    # Open WebUI doesn't number sources itself: chip [n] opens the nth entry of a list it builds
    # by walking each source's excerpts. A source with none never enters that list, so every
    # chip after it opens the source after its own. Its title stands in as its one excerpt.
    excerpts = source.excerpts or (Excerpt(source.title),)
    event = {
        "type": "source",
        "data": {
            "source": {"name": source.title, "url": source.url},
            "document": [excerpt.text for excerpt in excerpts],
            "metadata": [_excerpt_metadata(source, excerpt) for excerpt in excerpts],
        },
    }
    return f"data: {json.dumps({'event': event})}\n\n"


def _excerpt_metadata(source: Source, excerpt: Excerpt) -> dict:
    """What Open WebUI reads about one excerpt of `source`."""
    # It labels a chip with its link unless the source is marked external, and counts pages from zero.
    metadata = {"source": source.url, "name": source.title, "external": True}
    return metadata if excerpt.page is None else metadata | {"page": excerpt.page - 1}


async def turn_events(bot: Bot, agent_input: dict) -> AsyncGenerator[TurnEvent, None]:
    """The status lines, sources and reply text of one turn, in the order the graph streams them."""
    try:
        async for mode, payload in bot.graph.astream(
            input=agent_input, config=agent_config(bot), context=bot, stream_mode=["messages", "custom"]
        ):
            if mode == "custom":
                # Payload a node wrote to the stream itself, through `runtime.stream_writer`.
                yield payload
                continue
            message_chunk, metadata = payload
            if metadata.get("langgraph_node") in bot.model_nodes and isinstance(message_chunk.content, str):
                yield message_chunk.content
    except Exception:
        logger.exception("Streaming failed for bot %r", bot.name)
        # The 200 went out with the first chunk, so the only way left to tell the
        # user is in the reply itself: silence here reads as the bot ignoring them.
        yield no_answer(bot.prompt_search_path, None)


async def sse_lines(events: AsyncIterator[TurnEvent], model_name: str) -> AsyncGenerator[str, None]:
    """The turn's events as SSE chunks. A status line stays up until the turn ends,
    so the student can tell a reply still being written from a finished one."""
    on_screen: Status | None = None
    async for event in events:
        if isinstance(event, Status):
            on_screen = event
            yield sse_status(event, done=False)
        elif isinstance(event, Source):
            yield sse_source(event)
        elif event:
            yield sse_chunk(model_name, content=event)
    if on_screen is not None:
        yield sse_status(on_screen, done=True)


async def agenerate_completion(
    chat_request: CompletionCreateParams, bot: Bot, *, requester: Requester | None
) -> AsyncGenerator:
    messages = apply_callbacks(convert_to_messages(chat_request["messages"]), (drop_system_turn, drop_tool_turn))
    model_name = chat_request["model"]
    logger.info("Received streaming request for bot `%s` with %d message(s)", bot.name, len(messages))

    agent_input = {"messages": messages, "requester": requester}
    try:
        async for line in sse_lines(turn_events(bot, agent_input), model_name):
            yield line
    except asyncio.CancelledError:
        logger.warning("Client disconnected, stream cancelled")
    finally:
        # A stream ending with no finish reason reads as truncated rather than finished —
        # `@ai-sdk/openai-compatible` errors on it from 3.0.33. In `finally` so the stream
        # closes the same way whether the turn finished, timed out, raised or was cancelled.
        yield sse_chunk(model_name, finish_reason="stop")
        yield "data: [DONE]\n\n"
