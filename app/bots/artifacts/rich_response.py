import html
import json
import re
from collections.abc import Collection, Container
from dataclasses import asdict, dataclass
from enum import StrEnum
from functools import cache
from pathlib import Path, PurePosixPath
from typing import Annotated, Any, ClassVar, Literal, Self, Union, get_args
from urllib.parse import parse_qsl, urlparse

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, TypeAdapter, create_model
from pydantic.json_schema import SkipJsonSchema

from app.bots.artifacts.base import Artifact
from app.utils import parse_int, time_label

# A MediaSpace page can't play inline, so its entry plays from SWITCH,
# the file it is served from, and the page stays linked under the player.
MEDIASPACE_HOST = "mediaspace.epfl.ch"
MEDIASPACE_MEDIA = "media"
MEDIASPACE_START = "kalturaStartTime"
SWITCH_HOST = "api.cast.switch.ch"
SWITCH_PLAY_PATH = "/playManifest/"
SWITCH_PLAY_URL = "https://api.cast.switch.ch/p/113/sp/11300/playManifest/entryId/{entry_id}/format/url/protocol/https/flavorParamIds/6,7"

# JSON reads a LaTeX command written with one backslash, such as `\frac` or `\theta`, as a control character.
CONTROL_CHARACTERS_AS_LATEX = str.maketrans({"\b": r"\b", "\f": r"\f", "\r": r"\r", "\t": r"\t"})
# A line break written with two backslashes, which JSON reads as the two characters `\n`.
LITERAL_LINE_BREAK = r"\n"
CODE_DELIMITER = "`"
# A citation marker the model types, with the space before it: `[[1]]`, `[[Source 1, 4]]`, `[[5], [7]]` or `[[1](url), [2](url)]`.
TYPED_MARKER = re.compile(
    r" ?\[(?:\[(?:Source )?\d+(?:, ?(?:Source )?\d+)*\]|\[\d+\](?:\([^)\s]*\))?(?:, ?\[\d+\](?:\([^)\s]*\))?)*)\]"
)

# The title of a collapsible or hint block: no markup and no line break, since Open WebUI shows it as written.
COLLAPSIBLE_TITLE_PATTERN = r"^[^$\\`*\n]+$"

# Min seconds between two moments of the same video.
MIN_SECONDS_BETWEEN_MOMENTS = 300


def repair_text(text: str) -> str:
    """`text` as the model meant it: the LaTeX commands and line breaks JSON escaping garbled put back, no typed marker."""
    spans = text.translate(CONTROL_CHARACTERS_AS_LATEX).split(CODE_DELIMITER)
    # The even spans are outside code.
    spans[::2] = (TYPED_MARKER.sub("", _restore_line_breaks(span)) for span in spans[::2])
    return CODE_DELIMITER.join(spans)


def repair_partial_text(text: str) -> str:
    """`repair_text` of the part of `text`, still being written, that the rest can no longer change."""
    # An unclosed `[[` may end as a typed marker, which is dropped with the space before it.
    if (start := text.rfind("[[")) != -1 and "]]" not in text[start:] and ")]" not in text[start:]:
        text = text[:start]
    # What follows a trailing `[`, space, backslash or `\n` decides what it is, so it waits for the next character.
    return repair_text(text.removesuffix("[").rstrip(" ").removesuffix(LITERAL_LINE_BREAK).removesuffix("\\"))


def _restore_line_breaks(prose: str) -> str:
    restored, *pieces = prose.split(LITERAL_LINE_BREAK)
    for piece in pieces:
        # Before a lowercase letter it is a LaTeX command such as `\nu`, and after a backslash LaTeX's `\\`.
        literal = piece[:1].islower() or restored.endswith("\\")
        restored += (LITERAL_LINE_BREAK if literal else "\n") + piece
    return restored


# A block's text, with its LaTeX commands and line breaks restored and no typed marker.
BlockText = Annotated[str, AfterValidator(repair_text)]


class ResponseBlockType(StrEnum):
    TEXT = "text"
    COLLAPSIBLE = "collapsible"
    HINT = "hint"
    VIDEO = "video"
    CONTINUOUS_PLOT = "continuous_plot"
    DISCRETE_PLOT = "discrete_plot"
    LINEAR_MAP = "linear_map"
    ROW_REDUCTION = "row_reduction"


class ResponseBlock(Artifact):
    """One piece of a rich response, rendered through its own template."""

    model_config = ConfigDict(frozen=True)

    TEMPLATE_DIR = Path(__file__).parent / "templates"
    # Markdown, so the model's Markdown and LaTeX and the templates' tags go through as written.
    AUTOESCAPE = False
    # The status line shown while the model writes this block, if any.
    ANNOUNCEMENT: ClassVar[str | None] = None

    @classmethod
    def partial_text(cls, block: dict[str, Any]) -> str:
        """What the student reads of this block while the model writes it."""
        return ""

    def _context(self) -> dict[str, Any]:
        return self.model_dump()


SourceNumbers = Annotated[
    tuple[int, ...],
    Field(description="The `source_number` of each document the block uses."),
]


class CitingBlock(ResponseBlock):
    """A block that cites documents by their `source_number`; each subclass declares `source_numbers` after its `type`."""

    # Max sources cited by a single block.
    MAX_SOURCES: ClassVar[int] = 4

    def restrict_citations_to(self, numbers: Container[int]) -> Self:
        """This block with its citations restricted to `numbers`: each once, at most `MAX_SOURCES`."""
        cited = [number for number in dict.fromkeys(self.source_numbers) if number in numbers]
        return self.model_copy(update={"source_numbers": tuple(sorted(cited[: self.MAX_SOURCES]))})


class TextBlock(CitingBlock):
    """Text the student sees as-is, in Markdown, under a heading of its own when the reply has several parts."""

    TEMPLATE_NAME = "text.md"

    type: Literal[ResponseBlockType.TEXT]
    source_numbers: SourceNumbers
    content: BlockText = Field(..., description="Markdown and LaTeX, never HTML tags.")

    @classmethod
    def partial_text(cls, block: dict[str, Any]) -> str:
        """The content written so far."""
        return repair_partial_text(block.get("content") or "")


class CollapsibleBlock(CitingBlock):
    """A titled block the student expands to read."""

    TEMPLATE_NAME = "collapsible.md"
    ANNOUNCEMENT = "status-expanding.md"

    type: Literal[ResponseBlockType.COLLAPSIBLE]
    title: BlockText = Field(
        ...,
        description=(
            "Shown as written while the block is closed: plain text in the language of the reply, "
            "a symbol as a plain character such as ε, never Markdown or HTML tags."
        ),
        json_schema_extra={"pattern": COLLAPSIBLE_TITLE_PATTERN},
    )
    source_numbers: SourceNumbers
    content: BlockText = Field(..., description="Markdown and LaTeX, never HTML tags.")


class HintBlock(CollapsibleBlock):
    """One progressive hint, which the student expands to read."""

    ANNOUNCEMENT = "status-hinting.md"

    type: Literal[ResponseBlockType.HINT]


@dataclass(frozen=True)
class VideoMoment:
    """A moment of a MediaSpace video: the ID of its entry and the second it starts at."""

    entry_id: str
    start_seconds: int

    @classmethod
    def from_url(cls, url: str) -> Self | None:
        """The moment `url` opens; None for a url that is not a MediaSpace entry."""
        parts = urlparse(url)
        # The entry is the third segment of `/media/t/<entry>` and `/media/<title>/<entry>/<category>` alike.
        path = PurePosixPath(parts.path).parts
        if parts.hostname != MEDIASPACE_HOST or len(path) < 4 or path[1] != MEDIASPACE_MEDIA:
            return None
        start_seconds = parse_int(dict(parse_qsl(parts.query)).get(MEDIASPACE_START, "0"))
        return None if start_seconds is None else cls(path[3], start_seconds)

    @property
    def switch_url(self) -> str:
        """The SWITCH file of this video, playing from this moment."""
        return f"{SWITCH_PLAY_URL.format(entry_id=self.entry_id)}#t={self.start_seconds}"

    @property
    def timestamp(self) -> str:
        """When this moment starts, as the student reads it."""
        return time_label(self.start_seconds)

    def same_video_as(self, other: Self) -> bool:
        """Whether both are moments of the same video."""
        return self.entry_id == other.entry_id

    def starts_within(self, seconds: int, other: Self) -> bool:
        """Whether this starts less than `seconds` from `other`."""
        return abs(self.start_seconds - other.start_seconds) < seconds


def moments_too_close(url: str, other: str) -> bool:
    """Whether `url` and `other` are moments of one video under `MIN_SECONDS_BETWEEN_MOMENTS` apart."""
    moment, other_moment = VideoMoment.from_url(url), VideoMoment.from_url(other)
    if moment is None or other_moment is None:
        return False
    return moment.same_video_as(other_moment) and moment.starts_within(MIN_SECONDS_BETWEEN_MOMENTS, other_moment)


def is_video(url: str) -> bool:
    """Whether `url` is a video: a MediaSpace page, or a file SWITCH serves."""
    return urlparse(url).hostname == MEDIASPACE_HOST or _is_switch_file(url)


def _is_switch_file(url: str) -> bool:
    parts = urlparse(url)
    return parts.hostname == SWITCH_HOST and SWITCH_PLAY_PATH in parts.path


@dataclass(frozen=True)
class VideoPlayback:
    """How a video shows in a reply: what its player plays, and the page linked under it with its timestamp."""

    player_url: str | None = None
    link: str | None = None
    timestamp: str | None = None


class VideoPlayer(Artifact):
    """A page that plays a video in the reply, since the chat blocks a plain `<video>` in the reply's text."""

    model_config = ConfigDict(frozen=True)

    TEMPLATE_DIR = ResponseBlock.TEMPLATE_DIR
    TEMPLATE_NAME = "video-player.html"

    url: str

    def _context(self) -> dict[str, Any]:
        return self.model_dump()


class VideoBlock(ResponseBlock):
    """One of the reply's `video_numbers`."""

    TEMPLATE_NAME = "video.md"

    type: Literal[ResponseBlockType.VIDEO]
    video_number: int = Field(
        ..., description="The `source_number` of the video to show here, listed in the reply's `video_numbers`."
    )
    # The video's url, set from the turn's sources.
    video_url: SkipJsonSchema[str] = ""

    def _context(self) -> dict[str, Any]:
        player = self._player()
        embeds = player and html.escape(json.dumps([player.render()]))
        return asdict(self._playback()) | {"embeds": embeds}

    def _player(self) -> VideoPlayer | None:
        """The page that plays the video; None when it can't play inline."""
        url = self._playback().player_url
        return VideoPlayer(url=url) if url else None

    def _playback(self) -> VideoPlayback:
        """What the player plays and what the link under it opens."""
        if moment := VideoMoment.from_url(self.video_url):
            return VideoPlayback(player_url=moment.switch_url, link=self.video_url, timestamp=moment.timestamp)
        if _is_switch_file(self.video_url):
            return VideoPlayback(player_url=self.video_url)
        return VideoPlayback(link=self.video_url)


class RichResponse(BaseModel):
    """A reply: its videos, then its blocks, which cite documents by `source_number`.

    The model writes the fields in order, so it settles the videos before the blocks.
    """

    model_config = ConfigDict(frozen=True)

    # What a reply's blocks are joined with, on the stream and in the transcript alike.
    BLOCK_SEPARATOR: ClassVar[str] = "\n\n"
    # Max videos played in a single reply.
    MAX_VIDEOS: ClassVar[int] = 2

    video_numbers: tuple[int, ...] = Field(
        ...,
        description=(
            f"The `source_number` of each retrieved video the reply shows: at most {MAX_VIDEOS}, and never two that start "
            f"within {MIN_SECONDS_BETWEEN_MOMENTS // 60} minutes of each other in one lecture. "
            "Empty when no retrieved video explains what you answer."
        ),
    )
    blocks: tuple[ResponseBlock, ...]

    @classmethod
    def block_classes(cls) -> tuple[type[ResponseBlock], ...]:
        """Each block this reply offers, in the order `blocks` lists them."""
        block_union = _block_union(cls)
        return get_args(block_union) or (block_union,)

    @classmethod
    def blocks_by_type(cls) -> dict[ResponseBlockType, type[ResponseBlock]]:
        """Each block this reply offers, by its `type`."""
        return {get_args(block.model_fields["type"].annotation)[0]: block for block in cls.block_classes()}

    @classmethod
    def block_schemas(cls) -> tuple[dict[str, Any], ...]:
        """The JSON schema of each block this reply offers, in the order `blocks` lists them."""
        return tuple(block.model_json_schema() for block in cls.block_classes())

    @classmethod
    def field_descriptions(cls, exclude: Collection[str] = ()) -> dict[str, str]:
        """The description of each field, except those in `exclude`."""
        return {name: field.description for name, field in cls.model_fields.items() if name not in exclude}

    @classmethod
    def restrict_videos_to(cls, video_numbers: tuple[int, ...]) -> type[Self]:
        """This reply's schema with only `video_numbers` allowed as videos, and no video at all when it is empty."""
        blocks = tuple(block for block in cls.block_classes() if not issubclass(block, VideoBlock))
        videos = tuple[()]
        if video_numbers:
            number = Literal[video_numbers]
            field = VideoBlock.model_fields["video_number"]
            blocks += (create_model(VideoBlock.__name__, __base__=VideoBlock, video_number=(number, field)),)
            videos = tuple[number, ...]
        return create_model(
            cls.__name__,
            __base__=cls,
            video_numbers=(videos, cls.model_fields["video_numbers"]),
            blocks=(tuple[Union[blocks], ...], cls.model_fields["blocks"]),
        )

    @classmethod
    def validate_block(cls, data: dict[str, Any]) -> ResponseBlock:
        """The block `data` describes, as one of the blocks this reply offers."""
        return _block_validator(cls).validate_python(data)

    def render(self) -> str:
        """The reply as the student reads it: each block rendered, in order."""
        return self.BLOCK_SEPARATOR.join(block.render() for block in self.blocks)


def _block_union(response: type[RichResponse]) -> Any:
    """The union of the blocks `response` offers."""
    return get_args(response.model_fields["blocks"].annotation)[0]


@cache
def _block_validator(response: type[RichResponse]) -> TypeAdapter:
    """A validator for one block of `response`, built once per reply class."""
    return TypeAdapter(_block_union(response))
