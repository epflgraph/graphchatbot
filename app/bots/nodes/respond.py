import logging
from collections.abc import Callable
from dataclasses import replace
from typing import Any

from langchain_core.messages import AIMessage, BaseMessage
from langgraph.graph import END
from langgraph.runtime import Runtime
from langgraph.types import Command
from pydantic import BaseModel, ConfigDict, ValidationError, model_validator
from typing_extensions import Self

from app.bots.artifacts.rich_response import (
    CitingBlock,
    ResponseBlock,
    ResponseBlockType,
    RichResponse,
    VideoBlock,
    is_video,
    moments_too_close,
)
from app.bots.artifacts.widgets import WidgetBlock
from app.bots.base import Bot, BotState
from app.bots.languages import no_answer
from app.bots.utils import STATUS_RESPONDING, NumberedSources, TurnEvent, announce, stream_text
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
    retrieved_sources: Callable[[list[BaseMessage]], NumberedSources]
    # The reply's language when the turn's is unknown.
    fallback_lang_code: str

    @model_validator(mode="after")
    def _validate_response_schema_types(self) -> Self:
        types = [schema["properties"]["type"]["const"] for schema in self.response_schema.block_schemas()]
        if any(value not in ResponseBlockType for value in types) or len(set(types)) < len(types):
            raise ValueError(
                f"each block {self.response_schema.__name__} offers needs its own ResponseBlockType, not {types!r}"
            )
        return self


class StreamedReply:
    """A reply written onto the stream while the model writes it.

    A source's citation chip goes out the first time a complete block cites it or shows its video, and
    citations are renumbered in that order, since Open WebUI numbers sources as they arrive. The model
    writes its blocks one at a time, so a block is complete once the next one starts or the response is
    complete. While a block is written, its class says what shows of it: its announcement as the status
    line, and its partial text, which only text has, since half a `<details>` shows as raw tags. Each
    complete block has what it refers to checked, is validated, then dropped or written out. A listed video
    that no block shows goes out at the end.
    """

    def __init__(
        self,
        schema: type[RichResponse],
        sources: NumberedSources,
        stream_writer: Callable[[TurnEvent], None],
        *,
        lang_code: str,
        announce_status: Callable[[str], None],
    ):
        self._schema = schema
        self._sources = sources
        self._stream_writer = stream_writer
        self._lang_code = lang_code
        self._announce_status = announce_status
        # Each block the reply offers, by `type`.
        self._blocks_by_type = schema.blocks_by_type()
        # Whether the block being written has put its status line up.
        self._announcing = False
        # The text written so far, which is also what the transcript keeps.
        self._text = ""
        # The `source_number` of each chip written so far, in the order Open WebUI numbers them.
        self._chips = []
        # The `source_number` of each video the reply may show, and of each one a block has shown so far.
        self._videos = ()
        self._shown_videos = set()
        # How many widgets the reply shows so far.
        self._num_widgets = 0
        # How many blocks are processed, and the text streamed so far of the one being written.
        self._num_processed_blocks = 0
        self._streamed_block_text = ""

    @property
    def text(self) -> str:
        """Everything the student has read so far."""
        return self._text

    def grow(self, partial: RawResponse) -> None:
        """Process the blocks the model is done with, and write out any new text in the one it is still writing."""
        self._select_videos(partial)
        blocks = partial.get("blocks") or ()
        for block in blocks[self._num_processed_blocks : -1]:
            self._process_block(block)
        if blocks:
            self._grow_block(blocks[-1])

    def end(self, response: RawResponse) -> None:
        """Process the blocks still left, now that the model's response is complete, then any video no block showed."""
        self._select_videos(response)
        for block in (response.get("blocks") or ())[self._num_processed_blocks :]:
            self._process_block(block)
        for source in self._videos:
            if source not in self._shown_videos:
                self._process_block({"type": ResponseBlockType.VIDEO, "video_number": source})
        if not self._text:
            logger.error("The model's response left no block to show")

    async def write_paragraph(self, text: str) -> None:
        """Write `text` after the reply, as a paragraph of its own."""
        self._reset_status()
        if self._text:
            self._write_text(RichResponse.BLOCK_SEPARATOR)
        await stream_text(text, self._write_text)

    def _grow_block(self, block: RawBlock) -> None:
        """Put up the announcement of the block the model is still writing, once, and write out its new text."""
        if block.get("type") not in self._blocks_by_type:
            # Its `type` is still being written.
            return
        block_class = self._blocks_by_type[block["type"]]
        if block_class.ANNOUNCEMENT and not self._announcing:
            self._announcing = True
            self._announce_status(block_class.ANNOUNCEMENT)
        self._write_block(block_class.partial_text(block))

    def _cite(self, source_number: int) -> int:
        """The citation number of source `source_number`, writing its chip the first time it is cited."""
        if source_number not in self._chips:
            self._write_chip(source_number)
        return self._chips.index(source_number) + 1

    def _write_chip(self, source_number: int) -> None:
        """Write source `source_number` out as a chip under the reply."""
        source = self._sources.source(source_number)
        # Open WebUI tells sources apart by title, so a repeated one is numbered.
        count = 1 + sum(self._sources.source(chip).title == source.title for chip in self._chips)
        self._chips.append(source_number)
        self._stream_writer(source if count == 1 else replace(source, title=f"{source.title} ({count})"))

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
        self._reset_status()

    def _reset_status(self) -> None:
        """Put the reply's own status line back up."""
        if self._announcing:
            self._announcing = False
            self._announce_status(STATUS_RESPONDING)

    def _validate_block(self, data: RawBlock) -> ResponseBlock | None:
        """The block `data` describes, with its references filled in, or None if it fails the schema or is dropped."""
        try:
            return self._resolve_block(self._schema.validate_block(data))
        except ValidationError:
            logger.warning("Dropped a block that does not match %s", self._schema.__name__, exc_info=True)
            return None

    def _resolve_block(self, block: ResponseBlock) -> ResponseBlock | None:
        """`block` with its references resolved; None for a video the reply doesn't list, or a widget past the cap."""
        if isinstance(block, CitingBlock):
            if unknown := sorted({number for number in block.source_numbers if number not in self._sources}):
                # An invented number costs its citation, not what the block says.
                logger.warning("A %s block cites %s, which is not a source it may cite", block.type, unknown)
            grounded = block.restrict_citations_to(self._sources)
            # The block renders `source_numbers` as its citations, so they become citation numbers.
            citation_numbers = tuple(sorted(self._cite(number) for number in grounded.source_numbers))
            return grounded.model_copy(update={"source_numbers": citation_numbers})
        if isinstance(block, VideoBlock):
            if block.video_number not in self._videos:
                logger.warning("Dropped a video block: %s is not one of the reply's videos", block.video_number)
                return None
            self._cite(block.video_number)
            self._shown_videos.add(block.video_number)
            return block.model_copy(update={"video_url": self._sources.url(block.video_number)})
        if isinstance(block, WidgetBlock):
            if self._num_widgets >= block.MAX_PER_REPLY:
                logger.warning("Dropped a %s block: the reply already shows a widget", block.type)
                return None
            self._num_widgets += 1
            return block.model_copy(update={"lang_code": self._lang_code})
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
        sources = self._config.retrieved_sources(state["messages"])
        lang_code = state.get("lang_code") or self._config.fallback_lang_code
        reply = StreamedReply(
            schema,
            sources,
            runtime.stream_writer,
            lang_code=lang_code,
            announce_status=lambda template: announce(template, runtime),
        )
        videos = tuple(number for number, source in enumerate(sources.sources, start=1) if is_video(source.url))
        compiler = self._config.compiler
        response = await stream_structured_response(
            bot.model_for(compiler.config.model_choice),
            compiler.compile(bot, state),
            schema.restrict_videos_to(videos),
            reply.grow,
        )
        # A failed call's last block may be half-written, so only a complete response has it processed.
        if response is not None:
            reply.end(response)
        # A call cut off midway can't take back what is out, so the apology follows it.
        if response is None or not reply.text:
            await reply.write_paragraph(no_answer(bot.prompt_search_path, lang_code))
        return Command(goto=END, update={"messages": [AIMessage(content=reply.text)]})


def make_respond_node(**config) -> RespondNode:
    """Returns a node that writes the reply to the stream while the model writes it.

    Keywords are `RespondNodeConfig` fields.
    """
    return RespondNode(RespondNodeConfig(**config))
