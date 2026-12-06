import json
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from typing import ClassVar, Self
from urllib.parse import parse_qsl, urldefrag

from langchain_core.messages import BaseMessage

from app.bots.nodes.tools import parse_tool_result
from app.bots.utils import Excerpt, NumberedSources, Source
from app.utils import parse_int


@dataclass(frozen=True)
class DocumentPage:
    """A document a link opens, and the page it opens at when it names one."""

    # How the index ends the title of a chunk that sits on one page of a file.
    PAGE_IN_TITLE: ClassVar[str] = " (page {page})"

    document_url: str
    page: int | None = None

    @classmethod
    def from_url(cls, url: str) -> Self:
        """The document and page `url` opens."""
        document_url, fragment = urldefrag(url)
        page = parse_int(dict(parse_qsl(fragment)).get("page", ""))
        # Any other fragment stays, e.g. a video's start second.
        return cls(url if page is None else document_url, page)

    def document_title(self, title: str) -> str:
        """`title` without the page it ends on, so it names the document whichever of its pages was retrieved."""
        return title if self.page is None else title.removesuffix(self.PAGE_IN_TITLE.format(page=self.page))


@dataclass(frozen=True)
class RetrievedSources(NumberedSources):
    """The sources a reply may cite, read from the chunks this turn's course searches returned."""

    # Whether a reply may cite the document a chunk comes from.
    may_cite: Callable[[dict], bool]

    @classmethod
    def from_tool_results(cls, messages: list[BaseMessage], may_cite: Callable[[dict], bool]) -> Self:
        """Every source a reply may cite from the tool results in `messages`, in the order first returned."""
        # Earlier turns' tool results never reach the transcript, so every one here is this turn's.
        chunks = (chunk for message in messages for chunk in _chunks(message) or () if isinstance(chunk, dict))
        # A file retrieved at several pages, or a video at several moments, is one source, so no two of a reply's
        # sources are the same file; a video opens at the moment first retrieved.
        sources = {}
        for chunk in chunks:
            for named in _sources_named_by(chunk, citable=may_cite(chunk)):
                document_url = urldefrag(named.url).url
                known = sources.setdefault(document_url, named)
                if known is not named:
                    excerpts = sorted(
                        known.excerpts + named.excerpts, key=lambda excerpt: (excerpt.page is None, excerpt.page or 0)
                    )
                    sources[document_url] = replace(known, excerpts=tuple(excerpts))
        return cls(tuple(sources.values()), may_cite)

    def number_tool_results(self, messages: list[BaseMessage]) -> list[BaseMessage]:
        """`messages` with each tool result showing a document's `source_number`, never its url."""
        return [self._number_tool_result(message) for message in messages]

    def _number_tool_result(self, message: BaseMessage) -> BaseMessage:
        chunks = _chunks(message)
        if chunks is None:
            return message
        numbered = [self._number_chunk(chunk) if isinstance(chunk, dict) else chunk for chunk in chunks]
        return message.model_copy(update={"content": json.dumps(numbered, ensure_ascii=False)})

    def _number_chunk(self, chunk: dict) -> dict:
        """`chunk` and the videos it links to, numbered; a document a reply may not cite gets no number."""
        numbered = self._number_document(chunk, citable=self.may_cite(chunk))
        if videos := chunk.get("associated_video_lectures"):
            numbered["associated_video_lectures"] = [self._number_document(video) for video in videos]
        return numbered

    def _number_document(self, document: dict, citable: bool = True) -> dict:
        """`document` led by its `source_number` in place of its url, or with neither when it has no number."""
        rest = {key: value for key, value in document.items() if key != "url"}
        number = self._number(document["url"]) if citable and document.get("url") else None
        return rest if number is None else {"source_number": number} | rest

    def _number(self, url: str) -> int | None:
        """The `source_number` of the document `url` opens; None when it is none of the sources."""
        document_url = urldefrag(url).url
        documents = [urldefrag(source.url).url for source in self.sources]
        return documents.index(document_url) + 1 if document_url in documents else None


def _chunks(message: BaseMessage) -> list | None:
    """The chunks a search returned in `message`; None when it is no search's result."""
    return parse_tool_result(message) if message.type == "tool" else None


def _sources_named_by(chunk: dict, citable: bool) -> Iterator[Source]:
    """The documents `chunk` names: its own when `citable`, with the chunk as its excerpt, and the videos it links to."""
    if citable and chunk.get("url"):
        yield _source(chunk, chunk.get("content"))
    for video in chunk.get("associated_video_lectures", ()):
        if video.get("url"):
            yield _source(video)


def _source(document: dict, content: str | None = None) -> Source:
    """The source `document` is, named as a whole file, with `content` as its one excerpt when it has any."""
    page = DocumentPage.from_url(document["url"])
    title = page.document_title(document.get("title") or page.document_url)
    return Source(title=title, url=page.document_url, excerpts=(Excerpt(content, page.page),) if content else ())
