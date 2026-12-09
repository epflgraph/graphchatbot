import logging
from enum import StrEnum
from functools import cached_property

from langchain.tools import tool
from langchain_core.messages import BaseMessage
from langgraph.graph import START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from pydantic import BaseModel

from app.bots.artifacts.rich_response import RichResponse
from app.bots.base import Bot, BotState
from app.bots.compilers.classify import ClassifyCompiler
from app.bots.compilers.detect_language import LanguageDetectorCompiler
from app.bots.course.compilers.respond import GroundedResponseCompiler
from app.bots.course.compilers.retrieve import RetrieveCompiler
from app.bots.course.sources import RetrievedSources
from app.bots.languages import LANGUAGES
from app.bots.nodes.classify import make_classify_node
from app.bots.nodes.detect_language import make_detect_language_node
from app.bots.nodes.model import make_model_node
from app.bots.nodes.respond import make_respond_node
from app.bots.nodes.tools import make_tools_node
from app.bots.transcript import summarize_embeds
from app.compilation.templates import render_prompt
from app.interfaces.graphai import RAGResult, graphai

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
        return super().prompt_context() | {
            "course_name": self.course_name,
            "categories": self.CATEGORIES,
            "languages": LANGUAGES,
        }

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
                "url": chunk.link or None,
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


class Node(StrEnum):
    """Graph node identifiers for rich-response course bots."""

    DETECT_LANGUAGE = "detect_language"
    CLASSIFY = "classify"
    RETRIEVE = "retrieve"
    TOOLS = "tools"
    RESPOND = "respond"


class RichResponseCourseBot(CourseBot):
    """Base for course bots that reply with a rich response, in `response_schema`.

    The graph is split into a lightweight retrieval node that decides what to search, and a
    separate answer node that replies from the retrieved sources, in the language a detection node read
    off the student's latest turn. The model decides which blocks the response is made of, from the
    conversation.

    Subclasses must define:
        response_schema — the bot's response, whose `blocks` is the union of the blocks it offers

    Subclasses may override:
        may_cite() — which retrieved documents a reply may show as a source.
        Defaults to every one.
    """

    MAX_RETRIEVAL_ROUNDS = 1

    response_schema: type[RichResponse]
    response_compiler: type[GroundedResponseCompiler] = GroundedResponseCompiler

    # The respond node writes its reply to the stream itself, block by block.
    # Listing it here would send the reply a second time.
    model_nodes = ()

    # Each video or widget a past reply showed reaches every call as its one-line description, not the whole page.
    message_callbacks = (summarize_embeds,)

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
    def retrieved_sources(cls, messages: list[BaseMessage]) -> RetrievedSources:
        """Every source a reply may cite from the tool results in `messages`, numbered in the order first returned."""
        return RetrievedSources.from_tool_results(messages, cls.may_cite)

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
            Node.DETECT_LANGUAGE,
            make_detect_language_node(LanguageDetectorCompiler, fallback_lang_code=self.content_language),
        )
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
                compiler=self.response_compiler,
                response_schema=self.response_schema,
                retrieved_sources=self.retrieved_sources,
            ),
        )

        workflow.add_edge(START, Node.DETECT_LANGUAGE)
        workflow.add_edge(START, Node.CLASSIFY)
        workflow.add_conditional_edges(Node.CLASSIFY, self._route_after_classify)

        return workflow.compile()
