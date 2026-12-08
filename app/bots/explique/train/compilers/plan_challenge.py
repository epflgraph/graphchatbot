from app.bots.compilers.grounded import GroundedDialogCompiler
from app.bots.explique.compilers.base import ExpliqueTask
from app.bots.explique.train.models import ChallengePlan
from app.compilation.base import MessageCompilerConfig, ModelChoice


class PlanChallengeCompiler(GroundedDialogCompiler):
    config = MessageCompilerConfig(
        task=ExpliqueTask.PLAN_CHALLENGE,
        model_choice=ModelChoice.FAST,
        system_template="plan-challenge-sys.md",
        user_template="plan-challenge-usr.md",
        output_schema=ChallengePlan,
    )
