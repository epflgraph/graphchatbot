import html
import json
import math
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any, ClassVar, Self

import yaml
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    computed_field,
    model_validator,
)
from pydantic.json_schema import SkipJsonSchema

from app.bots.artifacts.base import Artifact
from app.bots.artifacts.rich_response import BlockText, ResponseBlock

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
