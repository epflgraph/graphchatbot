import json
import logging
from collections.abc import Mapping
from dataclasses import dataclass
from enum import StrEnum
from functools import cached_property
from typing import ClassVar, Self
from urllib.parse import parse_qsl, urldefrag

from langchain.tools import tool
from langchain_core.messages import BaseMessage
from langgraph.graph import StateGraph
from langgraph.graph.state import CompiledStateGraph
from pydantic import BaseModel

from app.bots.artifacts.rich_response import RichResponse
from app.bots.base import Bot, BotState
from app.bots.compilers.classify import ClassifyCompiler
from app.bots.course.compilers.respond import GroundedResponseCompiler
from app.bots.course.compilers.retrieve import RetrieveCompiler
from app.bots.nodes.classify import make_classify_node
from app.bots.nodes.model import make_model_node
from app.bots.nodes.respond import make_respond_node
from app.bots.nodes.tools import make_tools_node, parse_tool_result
from app.bots.utils import Excerpt, Source
from app.compilation.templates import render_prompt
from app.interfaces.graphai import RAGResult, graphai
from app.utils import parse_int

logger = logging.getLogger(__name__)


class RequestType(StrEnum):
    """What the student is asking for. `classify` picks one per turn, and each
    one decides whether the course material is searched."""

    GREETING = "greeting"
    THEORY_REQUEST = "theory_request"
    PRACTICE_REQUEST = "practice_request"
    FACTUAL_REQUEST = "factual_request"
    ADMIN = "admin"
    UNRELATED = "unrelated"
    VAGUE_REQUEST = "vague_request"
    SOLUTION_REQUEST = "solution_request"
    SOLUTION_ATTEMPT = "solution_attempt"


CATEGORIES = {
    RequestType.GREETING: {
        "description": "The user is just greeting the assistant or similar.",
        "tool_choice": None,
    },
    RequestType.THEORY_REQUEST: {
        "description": "The user's request is about a theoretical or conceptual aspect of the course.",
        "tool_choice": "any",
    },
    RequestType.PRACTICE_REQUEST: {
        "description": "The user's request is about a specific exercise, lab session, practice exam or similar.",
        "tool_choice": "any",
    },
    RequestType.FACTUAL_REQUEST: {
        "description": "The user's request is a simple, factual course question with an immediate, concise answer, such as whether a lecture video covers a topic; hinting does not make sense.",
        "tool_choice": "any",
    },
    RequestType.ADMIN: {
        "description": "The user's request is about an administrative aspect of the course, like schedule, rooms, grading, or logistics.",
        "tool_choice": None,
    },
    RequestType.UNRELATED: {
        "description": "The user's request is completely unrelated to the course.",
        "tool_choice": None,
    },
    RequestType.VAGUE_REQUEST: {
        "description": "The user wants help but has not specified a concrete exercise, topic, or question (e.g. 'let's do an exercise', 'I have a question').",
        "tool_choice": "any",
    },
    RequestType.SOLUTION_REQUEST: {
        "description": "The user explicitly asks for the final answer or solution to a problem.",
        "tool_choice": "any",
    },
    RequestType.SOLUTION_ATTEMPT: {
        "description": "The user presents their own work, solution, or partial attempt to a problem; it may be correct or incorrect.",
        "tool_choice": "any",
    },
}


class CourseBot(Bot):
    """
    Abstract base for course tutor bots.

    Subclasses must define:
        name: str
        index: str
        groups: list[str]
        tool_input_schema: type[BaseModel]  — ToolInput with course-specific filters
        build_graph()

    Subclasses may override:
        CATEGORIES
        build_tools()
        content_language — the language the course material is kept in; the
        other translation of every retrieved chunk is dropped in
        `_format_results`, so one search feeds the model half the text.
        Defaults to French; English-taught courses override it with `"en"`.
    """

    tool_input_schema: type[BaseModel]

    content_language: str = "fr"

    CATEGORIES: dict = CATEGORIES

    # --- Prompts ---

    @cached_property
    def course_name(self) -> str:
        """The course this bot tutors, from the course directory's own
        `course-name.md`. A context value rather than a template include,
        because the prompts name the course mid-sentence."""
        return render_prompt(self.prompt_search_path, "course-name.md")

    def prompt_context(self) -> dict:
        return super().prompt_context() | {"course_name": self.course_name, "categories": self.CATEGORIES}

    # --- Tools ---

    @classmethod
    def _format_results(cls, result: RAGResult) -> list[dict]:
        formatted = []
        for chunk in result.chunks:
            has_url = bool(chunk.original_link)
            # The course's own language only: the other translation of a chunk
            # is dropped, falling back to it when the preferred one is missing.
            content = (chunk.content_fr if cls.content_language == "fr" else chunk.content_en) or (
                chunk.content_en if cls.content_language == "fr" else chunk.content_fr
            )
            item = {
                "type": chunk.chunk_type,
                # Drop the title for URL-less chunks so the model cannot infer
                # their filenames/URLs from it. Their content is still usable.
                "title": chunk.title if has_url else None,
                "week": chunk.week,
                "number": chunk.number,
                "url": chunk.original_link or None,
                "page": chunk.page,
                "position": chunk.position,
                "content": content,
            }

            video_lectures = chunk.associated_video_lectures or []
            if video_lectures:
                item["associated_video_lectures"] = [
                    {
                        # Same sanitization for associated videos without URLs.
                        "title": video_lecture.title if bool(video_lecture.original_link) else None,
                        "url": video_lecture.original_link or None,
                    }
                    for video_lecture in video_lectures
                ]

            formatted.append({key: value for key, value in item.items() if value is not None})
        return formatted

    async def search_course_material(self, query: str, filters: BaseModel | None = None) -> list:
        logger.info("filters=`%s`", filters)

        result = await graphai.rag_retrieve(index=self.index, texts=[query], filters=filters)

        # The answer needs grounded theory material: when this call searched
        # non-theory content only, add a theory round over the same query.
        if not any(chunk.type == "theory" for chunk in result.chunks):
            logger.info("No theory material retrieved; adding a theory round.")
            result = result + await graphai.rag_retrieve(index=self.index, texts=[query], filters={"type": "theory"})

        logger.info("Retrieved %d chunks.", len(result.chunks))

        return self._format_results(result)

    def build_tools(self) -> list:
        description = render_prompt(self.prompt_search_path, "tool-description.md", **self.prompt_context())
        return [
            tool("search_course_material", args_schema=self.tool_input_schema, description=description)(
                self.search_course_material
            )
        ]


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
        return cls(document_url, parse_int(dict(parse_qsl(fragment)).get("page", "")))

    def document_title(self, title: str) -> str:
        """`title` without the page it ends on, so it names the document whichever of its pages was retrieved."""
        return title if self.page is None else title.removesuffix(self.PAGE_IN_TITLE.format(page=self.page))


class Node(StrEnum):
    """Graph node identifiers for rich-response course bots."""

    CLASSIFY = "classify"
    RETRIEVE = "retrieve"
    TOOLS = "tools"
    RESPOND = "respond"


class RichResponseCourseBot(CourseBot):
    """Base for course bots that reply with a rich response, in `response_schema`.

    The graph is split into a lightweight retrieval node that decides what to search, and a
    separate answer node that replies from the retrieved sources. The model decides which blocks
    the response is made of, from the conversation.

    Subclasses must define:
        response_schema — the bot's response, whose `blocks` is the union of the blocks it offers

    Subclasses may override:
        may_cite() — which retrieved documents a reply may show as a source.
        Defaults to every one.
    """

    MAX_RETRIEVAL_ROUNDS = 1

    response_schema: type[RichResponse]

    # The respond node writes its reply to the stream itself, block by block.
    # Listing it here would send the reply a second time.
    model_nodes = ()

    def prompt_context(self) -> dict:
        return super().prompt_context() | {
            "fields_except_blocks": self.response_schema.field_descriptions(exclude={"blocks"}),
            "block_schemas": self.response_schema.block_schemas(),
        }

    @staticmethod
    def may_cite(chunk: dict) -> bool:
        """Whether a reply may cite the document this chunk comes from."""
        return True

    @classmethod
    def retrieved_sources(cls, messages: list[BaseMessage]) -> dict[str, Source]:
        """Every source a reply may cite from the tool results in `messages`, by url, in the order first returned."""
        # A file retrieved at several pages is one source, so no two of a reply's sources are the same file.
        titles, excerpts = {}, {}
        # Earlier turns' tool results never reach the transcript, so every one here is this turn's.
        for message in messages:
            chunks = parse_tool_result(message) if message.type == "tool" else None
            for chunk in chunks or ():
                if not isinstance(chunk, dict):
                    continue
                # Without its url, the chunk's document is no source; the videos it links to still are.
                if not cls.may_cite(chunk):
                    chunk = {key: value for key, value in chunk.items() if key != "url"}
                # A chunk names its own document and the lecture videos it links to.
                for document in (chunk, *chunk.get("associated_video_lectures", ())):
                    if document.get("url"):
                        document_page = DocumentPage.from_url(document["url"])
                        url = document_page.document_url
                        titles.setdefault(url, document_page.document_title(document.get("title") or url))
                        excerpts.setdefault(url, [])
                if chunk.get("url") and chunk.get("content"):
                    document_page = DocumentPage.from_url(chunk["url"])
                    excerpts[document_page.document_url].append(Excerpt(chunk["content"], document_page.page))

        return {url: Source(title=title, url=url, excerpts=tuple(excerpts[url])) for url, title in titles.items()}

    @classmethod
    def with_numbered_sources(cls, messages: list[BaseMessage]) -> list[BaseMessage]:
        """`messages` with each tool result showing a document's number among `retrieved_sources`, never its url."""
        numbers = {url: number for number, url in enumerate(cls.retrieved_sources(messages), start=1)}
        return [cls._number_tool_result(message, numbers) for message in messages]

    @classmethod
    def _number_tool_result(cls, message: BaseMessage, numbers: Mapping[str, int]) -> BaseMessage:
        chunks = parse_tool_result(message) if message.type == "tool" else None
        if chunks is None:
            return message
        numbered = [cls._number_chunk(chunk, numbers) if isinstance(chunk, dict) else chunk for chunk in chunks]
        return message.model_copy(update={"content": json.dumps(numbered, ensure_ascii=False)})

    @classmethod
    def _number_chunk(cls, chunk: dict, numbers: Mapping[str, int]) -> dict:
        """`chunk` and the videos it links to, numbered; a document a reply may not cite gets no number."""
        numbered = cls._number_document(chunk, numbers if cls.may_cite(chunk) else {})
        if videos := chunk.get("associated_video_lectures"):
            numbered["associated_video_lectures"] = [cls._number_document(video, numbers) for video in videos]
        return numbered

    @staticmethod
    def _number_document(document: dict, numbers: Mapping[str, int]) -> dict:
        """`document` led by its `source_number` in place of its url, or with neither when `numbers` has no such url."""
        rest = {key: value for key, value in document.items() if key != "url"}
        source = numbers.get(DocumentPage.from_url(document["url"]).document_url) if document.get("url") else None
        return rest if source is None else {"source_number": source} | rest

    def _route_after_classify(self, state: BotState) -> Node:
        """Course-content requests retrieve material; everything else answers directly."""
        category = state.get("category")
        if self.CATEGORIES[category]["tool_choice"] is None:
            return Node.RESPOND
        return Node.RETRIEVE

    def build_graph(self) -> CompiledStateGraph:
        tools = self.build_tools()

        workflow = StateGraph(BotState, context_schema=Bot)
        workflow.add_node(
            Node.CLASSIFY,
            make_classify_node(self.CATEGORIES, fallback=RequestType.GREETING, compiler=ClassifyCompiler),
        )
        workflow.add_node(
            Node.RETRIEVE,
            make_model_node(
                tools,
                compiler=RetrieveCompiler,
                on_text=Node.RESPOND,
                on_tools=Node.TOOLS,
                text_is_reply=False,
                max_tool_rounds=self.MAX_RETRIEVAL_ROUNDS,
                status_events=True,
            ),
        )
        workflow.add_node(Node.TOOLS, make_tools_node(tools))
        workflow.add_node(
            Node.RESPOND,
            make_respond_node(
                compiler=GroundedResponseCompiler,
                response_schema=self.response_schema,
                retrieved_sources=self.retrieved_sources,
            ),
        )

        workflow.set_entry_point(Node.CLASSIFY)
        workflow.add_conditional_edges(Node.CLASSIFY, self._route_after_classify)

        return workflow.compile()
