from typing import ClassVar, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

from app.bots.artifacts.expression import Expression, Formula, Sum
from app.bots.artifacts.rich_response import COLLAPSIBLE_TITLE_PATTERN, ResponseBlockType
from app.bots.artifacts.widgets import PAGE_LABELS, Finite, PredictionQuestion, Slider, WidgetBlock, WidgetTitle


class Curve(BaseModel):
    """A plotted function."""

    model_config = ConfigDict(frozen=True)

    label: str = Field(..., json_schema_extra={"pattern": COLLAPSIBLE_TITLE_PATTERN})
    expression: Formula = Field(..., json_schema_extra={"pattern": Expression.PATTERN})


class PlotBlock(WidgetBlock):
    """Curves of x, or of the variable a subclass names, that sliders reshape; each leaf asks its question last."""

    LABELS = WidgetBlock.LABELS | PAGE_LABELS["plot"]
    # The variable every curve is a function of.
    VARIABLE: ClassVar[str] = "x"
    MAX_SLIDERS: ClassVar[int] = 3
    MAX_CURVES: ClassVar[int] = 3
    # The operators, constants, functions and partial sum a curve's formula may use, beyond its variable and sliders.
    FORMULA_SYNTAX: ClassVar[str] = (
        "+ - * /, // to round a division down, ** for powers, the numbers pi and e, "
        f"the functions {', '.join(Expression.FUNCTIONS)}, and one partial sum as "
        "`sum(<term> for k in range(<start>, <stop>))`"
    )
    # A curve must land inside the window at 1 in 8 of the points it's checked at; less, and it's off-screen.
    MIN_SHARE_IN_WINDOW: ClassVar[float] = 1 / 8
    # Points each curve is checked at, evenly across the window.
    SAMPLES: ClassVar[int] = 32

    type: ResponseBlockType
    title: WidgetTitle
    x_min: Finite = Field(..., description="The left edge of the window the plot shows.")
    x_max: Finite = Field(..., description="The right edge of the window, greater than `x_min`.")
    y_min: Finite = Field(..., description="The bottom edge of the window; a curve may run out of it.")
    y_max: Finite = Field(..., description="The top edge of the window, greater than `y_min`.")
    sliders: tuple[Slider, ...] = Field(
        ...,
        max_length=MAX_SLIDERS,
        description=(
            f"Up to {MAX_SLIDERS} parameters the student moves, each with a `name` the curves use (a lowercase letter "
            "or word, never the curves' variable or a Python keyword such as lambda, so λ becomes lam), a `min`, "
            "a `max`, a `step`, and a `default` that is `min` plus whole steps. Empty when the curves need none."
        ),
    )
    curves: tuple[Curve, ...] = Field(
        ...,
        max_length=MAX_CURVES,
        description=(
            f"Up to {MAX_CURVES} functions of x, each with a `label` that names it in plain text and an "
            f"`expression` in Python arithmetic over x and the slider names: {FORMULA_SYNTAX}; for example "
            "`a * sin(b * x)` or `sum(x**k / factorial(k) for k in range(n + 1))`. Write a jump with `sign`, such as "
            "`sign(sin(x))` for a square wave, and a staircase with `//`, such as `(n * x) // 1 / n`, never with `if`. "
            "A vertical line such as x = 2 is not a function of x: "
            "never draw one as a curve, and say it in the text instead."
        ),
    )

    @model_validator(mode="after")
    def _window_is_ordered(self) -> Self:
        if not (self.x_min < self.x_max and self.y_min < self.y_max):
            raise ValueError("The window needs its left edge before its right one, and its bottom below its top")
        return self

    @model_validator(mode="after")
    def _slider_names_are_free(self) -> Self:
        names = [slider.name for slider in self.sliders]
        if len(set(names)) < len(names) or self.VARIABLE in names or Expression.RESERVED_NAMES.intersection(names):
            raise ValueError(
                f"Sliders {names} need distinct names, none of them {self.VARIABLE}, a constant, a function, sum, "
                "range or a Python keyword"
            )
        return self

    @model_validator(mode="after")
    def _curves_use_known_names(self) -> Self:
        known = {self.VARIABLE, *(slider.name for slider in self.sliders)}
        for curve in self.curves:
            if unknown := curve.expression.variables - known:
                raise ValueError(
                    f"Curve {curve.label!r} uses {sorted(unknown)}, which is neither {self.VARIABLE} nor a slider"
                )
        return self

    @model_validator(mode="after")
    def _curves_show_in_the_window(self) -> Self:
        if not self.curves:
            raise ValueError("A plot needs a curve")
        start = {slider.name: slider.default for slider in self.sliders}
        points = self._points
        for curve in self.curves:
            visible = sum(
                self.y_min <= curve.expression.at(start | {self.VARIABLE: point}) <= self.y_max for point in points
            )
            if visible < self.MIN_SHARE_IN_WINDOW * len(points):
                raise ValueError(f"Curve {curve.label!r} shows in the window at only {visible} of {len(points)} points")
        return self

    @property
    def _points(self) -> tuple[float, ...]:
        """The values of the variable the curves are checked at, with every slider where it starts."""
        step = (self.x_max - self.x_min) / (self.SAMPLES - 1)
        return tuple(self.x_min + sample * step for sample in range(self.SAMPLES))


class ContinuousPlotBlock(PlotBlock):
    """A plot of functions of a real x, continuous or not, that the student reshapes with sliders, for an idea from
    the retrieved material that is easier to see than to read; at most one per reply. Show one whenever the student
    asks to see, draw or plot a function, their exercise's function included, and unasked whenever the answer is about
    how a function behaves, such as a limit, an oscillation, growth or decay, an area under a curve, two functions
    compared or what a parameter changes: this figure is how you draw one.
    """

    SCRIPTS = ("figure.js", "expression.js", "plot.js", "continuous-plot.js")
    PAGE_CLASS = "ContinuousPlot"

    type: Literal[ResponseBlockType.CONTINUOUS_PLOT]
    prediction_question: PredictionQuestion


class HiddenValuePlotBlock(PlotBlock):
    """An interactive plot of functions of a real x, continuous or not, that the student reshapes with sliders and
    works out a value of: the figure stays blurred, its question on top, until the student types the first curve's
    `unknown` right, so the reply never states that value, not even as an example, nor asks the student to read
    anything off the figure; the function of the student's exercise is then fine: they still do the computing. Show one whenever the student asks
    to see, draw or plot a function, their exercise's function included, such as one whose limit, maximum or minimum
    they are finding: this figure is how you draw one. At most one per reply.
    """

    SCRIPTS = (
        "figure.js",
        "expression.js",
        "formula.js",
        "prediction.js",
        "plot.js",
        "continuous-plot.js",
        "hidden-value-plot.js",
    )
    PAGE_CLASS = "HiddenValuePlot"
    LABELS = PlotBlock.LABELS | PAGE_LABELS["prediction"] | PAGE_LABELS["hidden_value_plot"]

    type: Literal[ResponseBlockType.CONTINUOUS_PLOT]
    unknown: Literal["limit", "maximum", "minimum"] = Field(
        ...,
        description=(
            "What the student works out about the first curve and types before the figure shows any number: its "
            "limit at `at`, or the maximum or minimum it reaches near `at`; the one their exercise asks for, if any."
        ),
    )
    at: Finite = Field(
        ...,
        description="The x the limit is taken at, or near which the maximum or minimum is reached, inside the window.",
    )
    prediction_question: PredictionQuestion


class DiscretePlotBlock(PlotBlock):
    """A plot of sequences, defined only at whole n, such as a signal x[n], an impulse response h[n] or a sequence uₙ,
    drawn as stems that the student reshapes with sliders, for an idea from the retrieved material that is easier to
    see than to read; at most one per reply. Show one whenever the student asks to see, draw or plot a sequence or a
    signal of whole n, their exercise's included, and unasked whenever the answer is about how one behaves, such as
    whether it converges, how a partial sum grows, what a filter does to a signal, or what a parameter changes: this
    figure is how you draw one.
    """

    SCRIPTS = ("figure.js", "expression.js", "plot.js", "discrete-plot.js")
    PAGE_CLASS = "DiscretePlot"
    VARIABLE = "n"
    # Most values of n a window holds, so each stem stands apart.
    MAX_WINDOW_VALUES: ClassVar[int] = 100

    type: Literal[ResponseBlockType.DISCRETE_PLOT]
    # The page reads the window's edges as x_min and x_max whatever the variable; the model writes them in n.
    x_min: int = Field(..., alias="n_min", description="The first n the plot shows, a whole number.")
    x_max: int = Field(
        ...,
        alias="n_max",
        description=f"The last n the plot shows, a whole number greater than `n_min`, at most {MAX_WINDOW_VALUES} values in all.",
    )
    curves: tuple[Curve, ...] = Field(
        ...,
        max_length=PlotBlock.MAX_CURVES,
        description=(
            f"Up to {PlotBlock.MAX_CURVES} sequences of n, each with a `label` that names it in plain text, such as "
            f"x[n], and an `expression` in Python arithmetic over n and the slider names: {PlotBlock.FORMULA_SYNTAX}; for "
            "example `a**n` or `sum(1 / k**2 for k in range(1, n + 1))`. Write a jump with `sign`, and a pattern that "
            "repeats every 8 samples with `//`, such as `n - 8 * (n // 8)`, never with `if`."
        ),
    )
    prediction_question: PredictionQuestion

    @field_validator("x_min", "x_max")
    @classmethod
    def _window_is_within_max_bound(cls, edge: int) -> int:
        # Past `Sum.MAX_BOUND` the page's `n += 1` stops moving, so its loop over the window never ends.
        if abs(edge) > Sum.MAX_BOUND:
            raise ValueError(
                f"The window's edge {edge} is past {Sum.MAX_BOUND}, the largest whole number the page counts exactly"
            )
        return edge

    @field_validator("x_max")
    @classmethod
    def _window_has_at_most_max_values(cls, x_max: int, info: ValidationInfo) -> int:
        # On the field, so it runs before the curves are checked at every n; `x_min` is missing when it was invalid.
        if "x_min" in info.data and x_max - info.data["x_min"] + 1 > cls.MAX_WINDOW_VALUES:
            raise ValueError(
                f"The window holds {x_max - info.data['x_min'] + 1} values of n, more than {cls.MAX_WINDOW_VALUES}"
            )
        return x_max

    @property
    def _points(self) -> tuple[float, ...]:
        return tuple(range(self.x_min, self.x_max + 1))
