import logging
from collections import Counter
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from typing import Any

from langchain_core.messages import AIMessage, BaseMessage
from langgraph.graph import END
from langgraph.runtime import Runtime
from langgraph.types import Command
from pydantic import BaseModel, ConfigDict, ValidationError, model_validator
from typing_extensions import Self

from app.bots.artifacts.evaluation import EvaluationContext, evaluate
from app.bots.artifacts.rich_response import (
    LITERAL_LINE_BREAK,
    CitingBlock,
    ResponseBlock,
    ResponseBlockType,
    RichResponse,
    VideoBlock,
    is_video,
    moments_too_close,
    repair_escaping,
)
from app.bots.base import Bot, BotState
from app.bots.languages import no_answer
from app.bots.utils import STATUS_RESPONDING, Source, TurnEvent, announce, stream_text
from app.compilation.base import MessageCompiler
from app.llms.utils import stream_structured_response

logger = logging.getLogger(__name__)

# The model's response, partial while it streams.
RawResponse = dict[str, Any]
# One response block of a `RawResponse`.
RawBlock = dict[str, Any]


class RespondNodeConfig(BaseModel):
    """Settings for a respond node: the prompt, the blocks a response is made of, and where its sources come from."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    compiler: type[MessageCompiler]
    # The bot's response, whose `blocks` is the union of the blocks it offers.
    response_schema: type[RichResponse]
    # Collects the sources in the tool results among the messages it is given. The bot passes it in,
    # since only the bot knows the shape its search tool returns.
    retrieved_sources: Callable[[list[BaseMessage]], dict[str, Source]]

    @model_validator(mode="after")
    def _validate_response_schema_types(self) -> Self:
        types = [schema["properties"]["type"]["const"] for schema in self.response_schema.block_schemas()]
        if any(value not in ResponseBlockType for value in types) or len(set(types)) < len(types):
            raise ValueError(
                f"each block {self.response_schema.__name__} offers needs its own ResponseBlockType, not {types!r}"
            )
        return self


@dataclass(frozen=True)
class NumberedSources:
    """The sources a reply may cite, each at its `source_number`, counting from 1."""

    sources: tuple[Source, ...]

    def __contains__(self, number: int) -> bool:
        """Whether `number` is the `source_number` of one of the sources."""
        return 1 <= number <= len(self.sources)

    def url(self, number: int) -> str:
        """The url of source `number`; empty when it is none of the sources."""
        return self.sources[number - 1].url if number in self else ""

    def events(self) -> Iterator[Source]:
        """Each source in order, as Open WebUI receives it."""
        # Open WebUI tells sources apart by title, so a repeated one is numbered.
        titles = Counter()
        for source in self.sources:
            titles[source.title] += 1
            count = titles[source.title]
            yield source if count == 1 else replace(source, title=f"{source.title} ({count})")


class StreamedReply:
    """A reply written onto the stream while the model writes it.

    Every source the reply may cite goes out first, in the order the model numbers them: Open WebUI
    numbers sources as they arrive, so a number the model writes is the one the student sees. The model
    writes its blocks one at a time, so a block is complete once the next one starts or the response is
    complete. Text goes out as it grows; any other block waits until it is complete, since half a
    `<details>` shows as raw tags. Each complete block has what it refers to checked, is validated,
    then dropped or written out. A listed video that no block shows goes out at the end.
    """

    def __init__(
        self,
        schema: type[RichResponse],
        sources: dict[str, Source],
        stream_writer: Callable[[TurnEvent], None],
    ):
        self._schema = schema
        self._sources = NumberedSources(tuple(sources.values()))
        self._context = EvaluationContext(urls=frozenset(sources))
        self._stream_writer = stream_writer
        # The text written so far, which is also what the transcript keeps.
        self._text = ""
        self._sources_written = False
        # The `source_number` of each video the reply may show, and of each one a block has shown so far.
        self._videos = ()
        self._shown_videos = set()
        # How many blocks are processed, and the text streamed so far of the one being written.
        self._num_processed_blocks = 0
        self._streamed_block_text = ""

    @property
    def text(self) -> str:
        """Everything the student has read so far."""
        return self._text

    def grow(self, partial: RawResponse) -> None:
        """Process the blocks the model is done with, and write out any new text in the one it is still writing."""
        self._write_sources()
        self._select_videos(partial)
        blocks = partial.get("blocks") or ()
        for block in blocks[self._num_processed_blocks : -1]:
            self._process_block(block)
        if blocks:
            self._grow_text(blocks[-1])

    def end(self, response: RawResponse) -> None:
        """Process the blocks still left, now that the model's response is complete, then any video no block showed."""
        self._write_sources()
        self._select_videos(response)
        for block in (response.get("blocks") or ())[self._num_processed_blocks :]:
            self._process_block(block)
        for source in self._videos:
            if source not in self._shown_videos:
                self._process_block({"type": ResponseBlockType.VIDEO, "video_number": source})
        if not self._text:
            logger.warning("The model's response left no block to show")

    async def write_paragraph(self, text: str) -> None:
        """Write `text` after the reply, as a paragraph of its own."""
        if self._text:
            self._write_text(RichResponse.BLOCK_SEPARATOR)
        await stream_text(text, self._write_text)

    def _grow_text(self, block: RawBlock) -> None:
        # What follows a trailing backslash or `\n` decides what it is, so it waits for the next character.
        written = (block.get("content") or "").removesuffix(LITERAL_LINE_BREAK).removesuffix("\\")
        content = repair_escaping(written)
        if block.get("type") == ResponseBlockType.TEXT:
            self._write_block(content)

    def _write_sources(self) -> None:
        """Write out every source the reply may cite, unless already out."""
        if not self._sources_written:
            self._sources_written = True
            for source in self._sources.events():
                self._stream_writer(source)

    def _select_videos(self, response: RawResponse) -> None:
        """Select the videos the model listed, each once, as many as a reply shows, none replaying another."""
        videos = []
        for source in dict.fromkeys(response.get("video_numbers") or ()):
            url = self._sources.url(source)
            if is_video(url) and not any(moments_too_close(url, self._sources.url(taken)) for taken in videos):
                videos.append(source)
        self._videos = tuple(videos[: self._schema.MAX_VIDEOS])

    def _process_block(self, data: RawBlock) -> None:
        block = self._validate_block(data)
        if block is not None and not self._write_block(block.render()):
            logger.warning("A %s block's text changed after it was written out; its ending is left out", block.type)
        self._num_processed_blocks += 1
        self._streamed_block_text = ""

    def _validate_block(self, data: RawBlock) -> ResponseBlock | None:
        """The block `data` describes, with its references filled in, or None if it fails the schema or its evaluators."""
        try:
            block = self._resolve_block(self._schema.validate_block(data))
        except ValidationError:
            logger.warning("Dropped a block that does not match %s", self._schema.__name__, exc_info=True)
            return None
        if tags := evaluate(block, self._context):
            logger.warning("Dropped a %s block, tagged %s", block.type, ", ".join(tags))
            return None
        return block

    def _resolve_block(self, block: ResponseBlock) -> ResponseBlock:
        """`block` with what it refers to by `source_number` checked: the sources that exist, or its video's url."""
        if isinstance(block, CitingBlock):
            if unknown := sorted({number for number in block.source_numbers if number not in self._sources}):
                # An invented number costs its citation, not what the block says.
                logger.warning("A %s block cites %s, which is not a source it may cite", block.type, unknown)
            return block.restrict_citations_to(self._sources)
        if isinstance(block, VideoBlock):
            self._shown_videos.add(block.video_number)
            url = self._sources.url(block.video_number) if block.video_number in self._videos else ""
            return block.model_copy(update={"video_url": url})
        return block

    def _write_block(self, text: str) -> bool:
        """Write what `text`, the current block so far, adds to what is out; False when it no longer starts with it."""
        if not text.startswith(self._streamed_block_text):
            return False
        if added := text[len(self._streamed_block_text) :]:
            # Each block after the first starts with a blank line.
            if self._text and not self._streamed_block_text:
                self._write_text(RichResponse.BLOCK_SEPARATOR)
            self._write_text(added)
        self._streamed_block_text = text
        return True

    def _write_text(self, text: str) -> None:
        self._text += text
        self._stream_writer(text)


class RespondNode:
    """Writes the reply to the stream while the model writes it, as a `StreamedReply`.

    Callable as a LangGraph node: `await node(state, runtime)`.
    """

    def __init__(self, config: RespondNodeConfig):
        self._config = config

    async def __call__(self, state: BotState, runtime: Runtime[Bot]) -> Command:
        bot = runtime.context
        announce(STATUS_RESPONDING, runtime)

        schema = self._config.response_schema
        reply = StreamedReply(schema, self._config.retrieved_sources(state["messages"]), runtime.stream_writer)
        compiler = self._config.compiler
        response = await stream_structured_response(
            bot.model_for(compiler.config.model_choice), compiler.compile(bot, state), schema, reply.grow
        )
        # A failed call's last block may be half-written, so only a complete response has it processed.
        if response is not None:
            reply.end(response)
        # A call cut off midway can't take back what is out, so the apology follows it.
        if response is None or not reply.text:
            await reply.write_paragraph(no_answer(bot.prompt_search_path, state.get("lang_code")))
        return Command(goto=END, update={"messages": [AIMessage(content=reply.text)]})


def make_respond_node(**config) -> RespondNode:
    """Returns a node that writes the reply to the stream while the model writes it.

    Keywords are `RespondNodeConfig` fields.
    """
    return RespondNode(RespondNodeConfig(**config))
