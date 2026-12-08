from app.compilation.base import Task


class ExpliqueTask(Task):
    """The tasks both explique flavours run, each one with its own compiler."""

    TRANSCRIBE_IMAGE = "transcribe-image"
    CLASSIFY = "classify"
    RETRIEVE = "retrieve"
    EVALUATE = "evaluate"
    PLAN_CHALLENGE = "plan-challenge"
    SUMMARIZE = "summarize"
    RESPOND = "respond"
