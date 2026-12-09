import logging
from typing import Literal

from langgraph.runtime import Runtime
from pydantic import BaseModel, Field

from app.bots.base import Bot, BotState, StateUpdate
from app.bots.languages import LANGUAGES, NO_LANGUAGE, UNDETERMINED
from app.compilation.base import MessageCompiler
from app.compilation.invoke import structured_call

logger = logging.getLogger(__name__)


class LanguageDetection(BaseModel):
    """The language a user is writing in."""

    lang_code: Literal[*LANGUAGES, UNDETERMINED, NO_LANGUAGE] = Field(
        default=UNDETERMINED,
        description=(
            f"The turn's language code, `{NO_LANGUAGE}` when it carries no language at all, "
            f"or `{UNDETERMINED}` when no supported language can be inferred."
        ),
    )


def make_detect_language_node(compiler: type[MessageCompiler], *, fallback_lang_code: str | None = None):
    """Returns a node that infers the user's language from their latest turn.

    `lang_code` is read from `compiler`'s schema and written to state, so both
    have to declare it. A turn with no language at all gets `fallback_lang_code`.
    """

    async def detect_language_node(state: BotState, runtime: Runtime[Bot]) -> StateUpdate:
        detection = await structured_call(
            bot=runtime.context,
            compiler=compiler,
            state=state,
            fallback=LanguageDetection(),
        )

        logger.info("Detected language: lang_code=%r", detection.lang_code)

        lang_code = fallback_lang_code if detection.lang_code == NO_LANGUAGE else detection.lang_code
        return {"lang_code": lang_code if lang_code in LANGUAGES else None}

    return detect_language_node
