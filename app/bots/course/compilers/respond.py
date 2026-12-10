from typing import TYPE_CHECKING, Any, Mapping

from app.bots.compilers.respond import ResponseCompiler, ResponseContext

if TYPE_CHECKING:
    from app.bots.course.course_bot import RichResponseCourseBot


class GroundedResponseContext(ResponseContext):
    """The conversation, the language to reply in (None when none could be read), and whether a retrieved video can play in the reply."""

    lang_code: str | None
    has_playable_video: bool


class GroundedResponseCompiler(ResponseCompiler):
    """The reply, grounded in the turns that retrieved its sources.

    The conversation is kept whole: the `search_course_material` calls and
    their results remain real turns in it, so the reply is written right
    after the material it cites. Each result shows a document's
    `source_number` in place of its url, so the reply has no link to copy.
    """

    context_class = GroundedResponseContext

    config = ResponseCompiler.config.model_copy(update={"system_template": "respond-sys.md"})

    @classmethod
    def context_fields(cls, bot: "RichResponseCourseBot", state: Mapping[str, Any]) -> dict[str, Any]:
        sources = bot.retrieved_sources(state["messages"])
        messages = sources.number_tool_results(state["messages"])
        return super().context_fields(bot, state) | {
            "messages": tuple(messages),
            "lang_code": state.get("lang_code"),
            "has_playable_video": bool(sources.video_numbers),
        }


class HintingResponseCompiler(GroundedResponseCompiler):
    """The grounded reply, closed by a reminder not to give the solution away."""

    config = GroundedResponseCompiler.config.model_copy(update={"user_template": "respond-usr.md"})
