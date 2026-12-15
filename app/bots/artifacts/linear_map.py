from typing import ClassVar, Literal, Self

from pydantic import (
    Field,
    computed_field,
    field_validator,
    model_validator,
)

from app.bots.artifacts.rich_response import ResponseBlockType
from app.bots.artifacts.widgets import PAGE_LABELS, Finite, PredictionQuestion, Slider, WidgetBlock, WidgetTitle


class Matrix2x2Block(WidgetBlock):
    """A 2×2 matrix acting on the plane, one slider per entry; each subclass declares its own fields after the entries,
    and `prediction_question` last.
    """

    # How far each entry's slider reaches either side of zero.
    MAX_ENTRY_VALUE: ClassVar[int] = 5
    ENTRY_DECIMALS: ClassVar[int] = 2
    ENTRY_STEP: ClassVar[float] = 10**-ENTRY_DECIMALS
    # The range every entry's description states, from the sliders' own track.
    ENTRY_RANGE: ClassVar[str] = f"from -{MAX_ENTRY_VALUE} to {MAX_ENTRY_VALUE} in steps of {ENTRY_STEP}"
    LABELS = WidgetBlock.LABELS | PAGE_LABELS["matrix"]

    type: Literal[ResponseBlockType.LINEAR_MAP]
    title: WidgetTitle
    a11: Finite = Field(..., description=f"The top-left entry, {ENTRY_RANGE}.")
    a12: Finite = Field(..., description=f"The top-right entry, {ENTRY_RANGE}.")
    a21: Finite = Field(..., description=f"The bottom-left entry, {ENTRY_RANGE}.")
    a22: Finite = Field(..., description=f"The bottom-right entry, {ENTRY_RANGE}.")

    @property
    def entries(self) -> dict[str, float]:
        """Each entry by name, row by row."""
        return {"a11": self.a11, "a12": self.a12, "a21": self.a21, "a22": self.a22}

    @computed_field
    @property
    def sliders(self) -> tuple[Slider, ...]:
        """One slider per entry, starting at it; the page draws these, and the model never writes them."""
        return tuple(
            Slider(name=name, min=-self.MAX_ENTRY_VALUE, max=self.MAX_ENTRY_VALUE, step=self.ENTRY_STEP, default=entry)
            for name, entry in self.entries.items()
        )

    @field_validator("a11", "a12", "a21", "a22")
    @classmethod
    def _round_to_step(cls, entry: float) -> float:
        # The model may write an exact value such as √3/2, which the sliders hold at their nearest stop.
        return round(entry, cls.ENTRY_DECIMALS)

    @model_validator(mode="after")
    def _sliders_can_show_the_entries(self) -> Self:
        # Building a slider runs its own checks, which refuse an entry off its track.
        _ = self.sliders
        return self


class LinearMapBlock(Matrix2x2Block):
    """The matrix [[a11, a12], [a21, a22]] acting on a grid and the unit circle, with its determinant and real
    eigenvectors, for the student to edit; at most one per reply. Show one whenever the student asks to see, draw or
    picture what a 2×2 matrix does to the plane, their exercise's matrix included, such as a Jacobian at a point, a
    rotation or the matrix of a linear system, and unasked whenever the answer is about what a 2×2 matrix does to the
    plane: this figure is how you draw one.
    """

    SCRIPTS = ("figure.js", "matrix.js", "linear-map.js")
    PAGE_CLASS = "LinearMap"

    prediction_question: PredictionQuestion


class TargetLinearMapBlock(Matrix2x2Block):
    """An interactive figure of a linear map the student slides to, then works out: it opens at the identity matrix
    with [[a11, a12], [a21, a22]] as the target, and draws the grid, the unit circle and the basis vectors of the
    matrix the sliders stand at. Its determinant or real eigenvalues, as `unknown` says, stay hidden until the student
    types them right, so the reply never states them, not even as an example; a matrix from the student's exercise is
    then fine: they still do the computing. Show one whenever the student asks to see, draw or picture what a 2×2
    matrix does to the plane, their exercise's matrix included, such as a shear, a rotation, a projection or its
    eigenvalues: this figure is how you draw one. At most one per reply, and never with the matrix an exercise asks
    the student to find as the target.
    """

    SCRIPTS = ("figure.js", "matrix.js", "formula.js", "prediction.js", "linear-map.js")
    PAGE_CLASS = "LinearMap"
    # Where the sliders open; the model's entries become the target.
    IDENTITY: ClassVar[dict[str, float]] = {"a11": 1.0, "a12": 0.0, "a21": 0.0, "a22": 1.0}
    LABELS = Matrix2x2Block.LABELS | PAGE_LABELS["prediction"] | PAGE_LABELS["target_linear_map"]

    unknown: Literal["determinant", "eigenvalues"] = Field(
        ...,
        description=(
            "What the student works out about the target and types before the figure shows any number: its "
            "determinant, or its real eigenvalues when the student is working on eigenvalues."
        ),
    )
    prediction_question: PredictionQuestion

    @computed_field
    @property
    def sliders(self) -> tuple[Slider, ...]:
        """The map's sliders, opening at the identity instead of on the entries."""
        return tuple(slider.model_copy(update={"default": self.IDENTITY[slider.name]}) for slider in super().sliders)
