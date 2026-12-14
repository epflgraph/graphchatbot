from typing import ClassVar, Literal, Self

from pydantic import Field, model_validator

from app.bots.artifacts.rich_response import ResponseBlockType
from app.bots.artifacts.widgets import PAGE_LABELS, PredictionQuestion, WidgetBlock, WidgetTitle


class RowReductionBlock(WidgetBlock):
    """An interactive matrix the student row-reduces themselves: they choose each row operation (swap two rows,
    multiply a row by a number, add a multiple of one row to another) and the figure applies it in exact fractions,
    so every step is the student's own and no arithmetic slip gets in their way. It opens on the matrix as written
    and never works out a step, so the matrix of the student's exercise is fine: they still do the reducing. Show
    one whenever the student is reducing a matrix by rows, their exercise's matrix included, such as to solve a
    linear system, invert a matrix, or find a rank, a kernel or an echelon form: this figure is how they try a step.
    Only for a matrix of whole numbers that fits the bounds `rows`, `columns` and `entries` state, the right-hand
    side's columns counted in: with a parameter or a fraction among its entries, or past those bounds (inverting a
    matrix doubles its columns), show none. The reply never states a later step, the reduced matrix or the solution.
    At most one per reply.
    """

    SCRIPTS = ("formula.js", "fraction.js", "row-reduction.js")
    PAGE_CLASS = "RowReduction"
    MIN_ROWS: ClassVar[int] = 2
    MAX_ROWS: ClassVar[int] = 4
    MIN_COLUMNS: ClassVar[int] = 2
    MAX_COLUMNS: ClassVar[int] = 6
    MAX_ENTRY_SIZE: ClassVar[int] = 99
    LABELS = WidgetBlock.LABELS | PAGE_LABELS["row_reduction"] | {"check": PAGE_LABELS["prediction"]["check"]}

    type: Literal[ResponseBlockType.ROW_REDUCTION]
    title: WidgetTitle
    rows: int = Field(..., description=f"How many rows the matrix has, from {MIN_ROWS} to {MAX_ROWS}.")
    columns: int = Field(
        ...,
        description=(
            f"How many columns the matrix has, from {MIN_COLUMNS} to {MAX_COLUMNS}, those right of the bar included."
        ),
    )
    entries: tuple[int, ...] = Field(
        ...,
        min_length=MIN_ROWS * MIN_COLUMNS,
        max_length=MAX_ROWS * MAX_COLUMNS,
        description=(
            "The entries, row by row from the top and each row from left to right: `rows` times `columns` whole "
            f"numbers, each from -{MAX_ENTRY_SIZE} to {MAX_ENTRY_SIZE}."
        ),
    )
    right_hand_side_columns: int = Field(
        ...,
        description=(
            "How many of the columns are the right-hand side, right of the bar: 0 for a matrix alone, 1 for b in the "
            "augmented matrix [A | b] of a system, and as many as A has columns for I in [A | I] when inverting A."
        ),
    )
    goal: Literal["echelon", "reduced_echelon"] = Field(
        ...,
        description=(
            "The form the student reduces the whole matrix to, the right-hand side included, which the figure checks "
            "when they ask: `echelon` for row echelon form, `reduced_echelon` for reduced row echelon form."
        ),
    )
    prediction_question: PredictionQuestion = Field(
        description=(
            "A question for the student to think about before their first step, about their strategy, such as which "
            "entry they would clear first, in Markdown and LaTeX, never HTML tags, and never naming the step to take; "
            "empty for none."
        ),
    )

    @model_validator(mode="after")
    def _shape_is_within_bounds(self) -> Self:
        if not (self.MIN_ROWS <= self.rows <= self.MAX_ROWS and self.MIN_COLUMNS <= self.columns <= self.MAX_COLUMNS):
            raise ValueError(
                f"A {self.rows}×{self.columns} matrix is outside {self.MIN_ROWS} to {self.MAX_ROWS} rows "
                f"and {self.MIN_COLUMNS} to {self.MAX_COLUMNS} columns"
            )
        return self

    @model_validator(mode="after")
    def _entries_match_the_shape(self) -> Self:
        if len(self.entries) != self.rows * self.columns:
            raise ValueError(f"A {self.rows}×{self.columns} matrix needs {self.rows * self.columns} entries")
        return self

    @model_validator(mode="after")
    def _entries_are_within_bounds(self) -> Self:
        if any(abs(entry) > self.MAX_ENTRY_SIZE for entry in self.entries):
            raise ValueError(f"Every entry must be from -{self.MAX_ENTRY_SIZE} to {self.MAX_ENTRY_SIZE}")
        return self

    @model_validator(mode="after")
    def _right_hand_side_is_within_bounds(self) -> Self:
        if not 0 <= self.right_hand_side_columns < self.columns:
            raise ValueError(f"The right-hand side takes 0 to {self.columns - 1} of the {self.columns} columns")
        return self
