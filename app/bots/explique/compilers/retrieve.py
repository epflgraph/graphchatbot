from app.bots.explique.compilers.base import ExpliqueTask
from app.compilation.base import MessageCompilerConfig, ModelChoice
from app.compilation.dialog import DialogTextCompiler


class RetrieveCompiler(DialogTextCompiler):
    """No `output_schema`: this call answers with a `search_course_material`
    tool call, or with nothing at all when the dialog already holds what the
    tutor needs. The tools it may call are bound by the node, which owns them."""

    config = MessageCompilerConfig(
        task=ExpliqueTask.RETRIEVE,
        model_choice=ModelChoice.FAST,
        system_template="retrieve-sys.md",
        user_template="retrieve-usr.md",
    )
