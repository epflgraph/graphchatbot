from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Iterator

from langchain_core.messages import BaseMessage

from app.llms.utils import flatten_content, stringify_messages


@dataclass(frozen=True)
class EmbedTag:
    """One Open WebUI tool-call tag in a text: the indices of its opening and closing lines, and the one-line
    description its `result` attribute holds."""

    opening_idx: int
    closing_idx: int
    description: str


class EmbedTagParser(HTMLParser):
    """The tool-call tags in a markdown text.

    Each line is parsed afresh unless a tag is open, so a stray `<` in the text never hides one.
    """

    def __init__(self, text: str):
        super().__init__()
        self.tags: list[EmbedTag] = []
        self._open_tag: tuple[int, str] | None = None
        for line_idx, line in enumerate(text.split("\n")):
            self._line_idx = line_idx
            if self._open_tag is None:
                self.reset()
            self.feed(line + "\n")
        self.close()

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        # The parser restarted at this line, so position (1, 0) means the tag is the first thing on it.
        opens_its_line = self.getpos() == (1, 0)
        if tag == "details" and attributes.get("type") == "tool_calls" and opens_its_line and self._open_tag is None:
            self._open_tag = (self._line_idx, attributes.get("result") or "")

    def handle_endtag(self, tag):
        if tag == "details" and self._open_tag is not None:
            opening_idx, description = self._open_tag
            self.tags.append(EmbedTag(opening_idx, self._line_idx, description))
            self._open_tag = None


def summarize_embeds(message: BaseMessage) -> BaseMessage:
    """Swaps each tool-call tag in an assistant turn for its one-line description."""
    if message.type != "ai" or not isinstance(message.content, str):
        return message
    tags = EmbedTagParser(message.content).tags
    if not tags:
        return message
    lines = message.content.split("\n")
    # From the last tag back, so each swap leaves the line numbers of the tags before it as they were.
    for tag in reversed(tags):
        lines[tag.opening_idx : tag.closing_idx + 1] = [tag.description]
    return message.model_copy(update={"content": "\n".join(lines)})


def keep_dialog_roles(message: BaseMessage) -> BaseMessage | None:
    """Keep human and ai turns; drop everything else.

    That includes ToolMessages, and one ai turn too: the message where the
    model decides to call a tool (`tool_calls` set) carries no real content,
    just the decision to retrieve. What gets retrieved still reaches the
    prompt — just as the `<sources>` block `GroundedDialogCompiler.sources()`
    builds, never as a raw message in this history.
    """
    if message.type not in ("human", "ai") or getattr(message, "tool_calls", None):
        return None
    return message


def all_assistant_turns(messages: list[BaseMessage]) -> tuple[str, ...]:
    """Every assistant turn, as plain text."""
    return tuple(flatten_content(message.content) for message in messages if message.type == "ai")


def last_student_turn(messages: list[BaseMessage]) -> str:
    """The student's latest turn, as plain text. Read after transcription,
    so a photo turn reads as what the image said."""
    for message in reversed(messages):
        if message.type == "human":
            return flatten_content(message.content)
    return ""


def prior_turns(messages: list[BaseMessage], count: int) -> str:
    """The `count` turns before the latest one, stringified; empty at the start of
    a session."""
    return stringify_messages(messages[-(count + 1) : -1])


def _last_assistant_turns(messages: list[BaseMessage]) -> Iterator[BaseMessage]:
    """Everything the assistant did since the student's last message, oldest first"""
    tail = []
    for message in reversed(messages):
        if message.type == "human":
            break
        tail.append(message)
    return reversed(tail)


def last_tool_results(messages: list[BaseMessage]) -> str:
    """The consecutive tool results since the student's last message, as one string."""
    chunks = [str(message.content) for message in _last_assistant_turns(messages) if message.type == "tool"]
    return "\n\n".join(chunks) if chunks else "(no retrieved material)"
