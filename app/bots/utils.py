import asyncio
from collections import Counter
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from typing import Any

from langgraph.runtime import Runtime

from app.bots.base import Bot
from app.compilation.templates import render_prompt

STREAM_CHUNK_WORDS = 3
STREAM_CHUNK_DELAY_SECONDS = 0.02

STATUS_FETCHING = "status-fetching.md"
STATUS_RESPONDING = "status-responding.md"


@dataclass(frozen=True)
class Status:
    """A line on what the bot is doing, shown above the reply while it is on its way."""

    description: str


@dataclass(frozen=True)
class Excerpt:
    """One retrieved chunk of a source."""

    text: str
    page: int | None = None


@dataclass(frozen=True)
class Source:
    """A retrieved document, listed under a reply that cites it."""

    title: str
    url: str
    # Each chunk retrieved from the document; none for a video a chunk only links to.
    excerpts: tuple[Excerpt, ...]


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


# What a turn streams to the user: a status line, a cited source, or reply text.
TurnEvent = Status | Source | str


def announce(template: str, runtime: Runtime[Bot], **context: Any) -> None:
    """Put `template`'s line on screen before any reply. Status lines are English whatever
    the conversation's language, so no turn has to know its language first."""
    line = render_prompt(runtime.context.prompt_search_path, template, **context)
    runtime.stream_writer(Status(line.strip()))


async def stream_text(text: str, stream_writer: Callable[[str], None]) -> None:
    """Fake stream predetermined, canned text."""
    words = text.split(" ")
    for start in range(0, len(words), STREAM_CHUNK_WORDS):
        chunk = " ".join(words[start : start + STREAM_CHUNK_WORDS])
        stream_writer(chunk if start == 0 else f" {chunk}")
        await asyncio.sleep(STREAM_CHUNK_DELAY_SECONDS)
