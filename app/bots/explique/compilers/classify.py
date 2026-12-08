from app.bots.explique.compilers.base import ExpliqueTask
from app.compilation.base import MessageCompilerConfig, ModelChoice
from app.compilation.dialog import DialogTextCompiler


class ClassifyCompiler(DialogTextCompiler):
    """No `output_schema`: the classifier answers with one of the category
    names it was given, so its schema is built per call from those names."""

    config = MessageCompilerConfig(
        task=ExpliqueTask.CLASSIFY,
        model_choice=ModelChoice.FAST,
        system_template="classify-sys.md",
        user_template="classify-usr.md",
    )
