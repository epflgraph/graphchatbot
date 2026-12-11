from typing import Annotated, Literal, Optional, Union

from pydantic import BaseModel, BeforeValidator, Field

from app.bots.artifacts.rich_response import CollapsibleBlock, TextBlock, VideoBlock
from app.bots.artifacts.widgets import ContinuousPlotBlock, DiscretePlotBlock
from app.bots.course.direct.direct_bot import DirectCourseBot, DirectResponse
from app.bots.course.utils import digits_or_none

# A module number the model writes into a search filter, kept only if it is all digits.
FilterWeek = Annotated[Optional[int], BeforeValidator(digits_or_none)]


class TheoryFilters(BaseModel):
    type: Literal["theory"]
    subtype: Optional[Literal["video_lecture"]] = Field(
        default=None,
        description="Optional subtype for theory content. 'video_lecture' = the lecture videos: what is said and the slides shown.",
    )
    week: FilterWeek = Field(
        default=None,
        description="Module, the second number of a module or lecture name, e.g. 'Module 1.3' → 3, 'lecture 1.3.2' → 3.",
    )


class PracticeFilters(BaseModel):
    type: Literal["practice"]
    subtype: Optional[Literal["exercise", "quiz"]] = Field(
        default=None,
        description="Optional subtype for practice content. 'exercise' = the practice homework exercises, with solutions, 'quiz' = the homework questions of each module and the final exam questions.",
    )
    number: Optional[str] = Field(
        default=None,
        coerce_numbers_to_str=True,
        description="For 'exercise': 'practice homework exercise 7' → '7'. For 'quiz': the question's full dotted number, 'homework 1.3 question 4' → '1.3.4', 'final exam question 3' → '1.5.3'.",
    )
    week: FilterWeek = Field(
        default=None,
        description="Module whose homework is meant when no question is named, e.g. 'homework for module 1.3' → 3. Never with number.",
    )


class ToolInput(BaseModel):
    """
    Search schema for DSP1 course material.
    Keep queries concise (≤ 15 words). For exercises leave query="" and rely on filters.
    """

    query: str = Field("", description="Concise keywords (≤15 words).")
    filters: Annotated[Union[TheoryFilters, PracticeFilters], Field(discriminator="type")] = Field(
        default_factory=lambda: TheoryFilters(type="theory"),
        description="Strict, per-type filters (discriminated by 'type').",
    )


class DSP1Response(DirectResponse):
    """A direct reply that can also plot functions and sequences."""

    blocks: tuple[TextBlock | CollapsibleBlock | VideoBlock | ContinuousPlotBlock | DiscretePlotBlock, ...]


class DSP1Bot(DirectCourseBot):
    name = "DSP1"
    index = "course_dsp1"
    groups = []
    tool_input_schema = ToolInput
    response_schema = DSP1Response
    content_language = "en"
