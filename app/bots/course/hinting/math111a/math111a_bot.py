import logging
from functools import partial
from typing import Annotated, Literal, Optional, Union

from pydantic import BaseModel, BeforeValidator, Field, ValidationInfo

from app.bots.course.hinting.hinting_bot import HintingCourseBot

logger = logging.getLogger(__name__)


def digits_or_none(value: object, info: ValidationInfo, length: int | None = None) -> Optional[str]:
    """Keep `value` if it is all digits (exactly `length` of them, if given); otherwise return `None` and log it."""
    if isinstance(value, int) and not isinstance(value, bool):
        value = str(value)
    if isinstance(value, str) and value.isdigit() and (length is None or len(value) == length):
        return value
    # Dropping widens the search; rejecting would fail it, and a failed search is never retried.
    if value is not None:
        logger.warning("Dropped the %s %r, which the search can't use", info.field_name, value)
    return None


# A number the model writes into a search filter, kept only if it is all digits.
FilterNumber = Annotated[Optional[str], BeforeValidator(digits_or_none)]


class TheoryFilters(BaseModel):
    type: Literal["theory"]
    subtype: Optional[Literal["theory"]] = Field(
        default=None,
        description="Optional subtype for theory content. 'theory' = general lecture notes / polycopié",
    )


class PracticeFilters(BaseModel):
    type: Literal["practice"]
    subtype: Optional[Literal["exercise", "serie"]] = Field(
        default=None,
        description="Optional subtype for practice content.",
    )
    number: FilterNumber = Field(
        default=None,
        description=(
            "For 'serie': 'Série 13 exo 4' → '13'. For 'exercise': 'Question ouverte 4' → '4', "
            "'Question ouverte, ex 2' → '2'."
        ),
    )
    sub_number: FilterNumber = Field(
        default=None,
        description=(
            "The exercise number within the series; for 'serie' only, never for 'exercise'. "
            "'Série 2 exo 3' → number '2', sub_number '3'; 'Series 11 Exercise 1' → number '11', sub_number '1'."
        ),
    )


class ExamFilters(BaseModel):
    type: Literal["exam"]
    subtype: Optional[Literal["exam"]] = Field(
        default=None,
        description="Optional subtype for exam content. 'exam' = final/general exams from past years.",
    )
    number: Annotated[Optional[str], BeforeValidator(partial(digits_or_none, length=4))] = Field(
        default=None,
        description=(
            "Year of the exam, e.g. 'Exam 2022' → '2022'; for an academic year like '2022/2023' use the first year. "
            "Always digits."
        ),
    )
    sub_number: FilterNumber = Field(
        default=None,
        description="Exercise number within the exam, e.g. 'Examen 2024 Question 8' → '8'. Always digits.",
    )


class ToolInput(BaseModel):
    """
    Search schema for MATH-111a course material.
    Keep queries concise (≤ 15 words). For exercises leave query="" and rely on filters.
    """

    query: str = Field("", description="Concise keywords (≤15 words).")
    filters: Annotated[Union[TheoryFilters, PracticeFilters, ExamFilters], Field(discriminator="type")] = Field(
        default_factory=lambda: TheoryFilters(type="theory"),
        description="Strict, per-type filters (discriminated by 'type').",
    )


class MATH111aBot(HintingCourseBot):
    name = "MATH-111a"
    index = "course_math111a"
    groups = []
    tool_input_schema = ToolInput
