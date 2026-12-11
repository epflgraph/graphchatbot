import html
import json
import math
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any, ClassVar, Literal, Self

import yaml
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    computed_field,
    field_validator,
    model_validator,
)
from pydantic.json_schema import SkipJsonSchema

from app.bots.artifacts.base import Artifact
from app.bots.artifacts.expression import Expression, Formula, Sum
from app.bots.artifacts.rich_response import COLLAPSIBLE_TITLE_PATTERN, BlockText, ResponseBlock, ResponseBlockType

# The phrases widget pages write themselves, read once at import from `labels.yaml`.
PAGE_LABELS = yaml.safe_load((Path(__file__).parent / "labels.yaml").read_text(encoding="utf-8"))

# A number a figure can draw.
Finite = Annotated[float, Field(allow_inf_nan=False)]

# What a widget shows, above it and in the transcript; a pattern, since any line break would break its tag.
WidgetTitle = Annotated[
    str,
    Field(
        pattern=r"^[^$\\`*\r\n]+$",
        description=(
            "Names what the figure shows: plain text in the language of the reply, "
            "a symbol as a plain character such as ε, never Markdown or HTML tags."
        ),
    ),
]

# A question to think about before moving the controls; written above the widget, so the chat renders its LaTeX.
# Stripped, so a blank question counts as none.
PredictionQuestion = Annotated[
    BlockText,
    AfterValidator(str.strip),
    Field(
        description=(
            "A question for the student to think about before moving the controls, about what moving them will show, "
            "in Markdown and LaTeX, never HTML tags; empty for none, and when there are no sliders."
        ),
    ),
]


class WidgetPage(Artifact):
    """The page a widget runs in: its block as data, and the vetted scripts that draw it."""

    model_config = ConfigDict(frozen=True)

    TEMPLATE_DIR = ResponseBlock.TEMPLATE_DIR
    TEMPLATE_NAME = "widget-page.html"
    SCRIPT_DIR: ClassVar[Path] = Path(__file__).parent / "scripts"
    # Each script's source by file name, read once at import, so a running process serves its own release's scripts.
    SCRIPT_SOURCES: ClassVar[dict[str, str]] = {
        path.name: path.read_text(encoding="utf-8") for path in SCRIPT_DIR.glob("*.js")
    }
    # The scripts every widget runs on, before its own.
    CORE_SCRIPTS: ClassVar[tuple[str, ...]] = ("frame.js", "icon.js", "slider.js", "widget.js")

    spec: dict[str, Any]
    scripts: tuple[str, ...]
    page_class: str

    def _context(self) -> dict[str, Any]:
        all_scripts = self.CORE_SCRIPTS + self.scripts
        return {
            "spec": self.spec,
            "scripts": [self.SCRIPT_SOURCES[script_name] for script_name in all_scripts],
            "page_class": self.page_class,
        }


class WidgetBlock(ResponseBlock):
    """An interactive figure in the reply; each subclass declares `title` right after its `type`, and
    `prediction_question` last.
    """

    TEMPLATE_NAME = "widget.md"
    # Max widgets shown in a single reply.
    MAX_PER_REPLY: ClassVar[int] = 1
    # The scripts that draw this widget, after the page's core ones.
    SCRIPTS: ClassVar[tuple[str, ...]]
    # The class in those scripts that draws this widget; the page starts it once every script has loaded.
    PAGE_CLASS: ClassVar[str]
    ANNOUNCEMENT = "status-plotting.md"
    # The phrases the page writes itself, each in every language a reply can be in.
    LABELS: ClassVar[dict[str, dict[str, str]]] = PAGE_LABELS["widget"]

    # The reply's language, English until the turn's language fills it in; the model never writes it.
    lang_code: SkipJsonSchema[str] = Field(default="en", exclude=True)

    @computed_field
    @property
    def labels(self) -> dict[str, str]:
        """Each label in the reply's language."""
        return {name: texts[self.lang_code] for name, texts in self.LABELS.items()}

    def _context(self) -> dict[str, Any]:
        page = WidgetPage(
            spec=self.model_dump(mode="json", exclude={"prediction_question"}),
            scripts=self.SCRIPTS,
            page_class=self.PAGE_CLASS,
        )
        return {
            "prediction_question": self.prediction_question,
            "title": html.escape(self.title),
            "embeds": html.escape(json.dumps([page.render()])),
        }


class Slider(BaseModel):
    """A parameter the student moves."""

    model_config = ConfigDict(frozen=True)

    name: str = Field(..., pattern=r"^[a-z][a-z0-9_]*$")
    min: Finite
    max: Finite
    step: Finite
    default: Finite

    @model_validator(mode="before")
    @classmethod
    def _move_min_to_fit_the_default(cls, data: Any) -> Any:
        # A slider stops only at `min` plus whole steps, so `min` moves up until the default is one of them.
        match data:
            case {
                "min": int() | float() as start,
                "step": int() | float() as step,
                "default": int() | float() as default,
            } if all(math.isfinite(value) for value in (start, step, default)) and start <= default and step > 0:
                start, step, default = (Decimal(str(value)) for value in (start, step, default))
                return data | {"min": float(default - (default - start) // step * step)}
        return data

    @model_validator(mode="after")
    def _has_an_ordered_track(self) -> Self:
        if not (self.min <= self.default <= self.max and 0 < self.step <= self.max - self.min):
            raise ValueError(f"Slider {self.name!r} needs min <= default <= max, and a positive step that fits between")
        return self

    @model_validator(mode="after")
    def _can_show_the_default(self) -> Self:
        # A range input stops only at `min` plus whole steps, so the page opens where validation looked only on one.
        steps = (self.default - self.min) / self.step
        if not math.isclose(steps, round(steps)):
            raise ValueError(f"Slider {self.name!r} needs its default a whole number of steps from its min")
        return self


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
        "+ - * /, ** for powers, the numbers pi and e, "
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
            "`sign(sin(x))` for a square wave, never with `if`. A vertical line such as x = 2 is not a function of x: "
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
    the retrieved material that is easier to see than to read; at most one per reply.
    """

    SCRIPTS = ("figure.js", "expression.js", "plot.js", "continuous-plot.js")
    PAGE_CLASS = "ContinuousPlot"

    type: Literal[ResponseBlockType.CONTINUOUS_PLOT]
    prediction_question: PredictionQuestion


class HiddenValuePlotBlock(PlotBlock):
    """An interactive plot of functions of a real x, continuous or not, that the student reshapes with sliders and
    works out a value of: every number on it, along the axes and under the pointer, stays hidden until the student
    types the first curve's `unknown` right, so the reply never states that value, not even as an example; the
    function of the student's exercise is then fine: they still do the computing. Show one whenever the student asks
    to see, draw or plot a function, their exercise's function included, such as one whose limit, maximum or minimum
    they are finding: this figure is how you draw one. At most one per reply.
    """

    SCRIPTS = ("figure.js", "expression.js", "prediction.js", "plot.js", "continuous-plot.js", "hidden-value-plot.js")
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
    see than to read; at most one per reply.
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
            "example `a**n` or `sum(1 / k**2 for k in range(1, n + 1))`. Write a jump with `sign`, never with `if`."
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
    eigenvectors, for the student to edit; at most one per reply, with a matrix of your own and never one from an
    exercise the student is solving.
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

    SCRIPTS = ("figure.js", "matrix.js", "prediction.js", "linear-map.js")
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
