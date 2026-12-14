/**
 * A continuous plot that stays blurred, its question on top, until the student gets its first curve's `unknown`
 * right; then it comes into focus and plays like any other plot. With nothing to ask, it plays like one from the start.
 */
class HiddenValuePlot extends ContinuousPlot {
  // How a limit read from one side only marks its point, in the answer box and typeset: 0⁺ from above, 5⁻ from below.
  static SIDE_MARKS = { 1: { text: "⁺", sign: "+" }, [-1]: { text: "⁻", sign: "−" } };
  // For each value it can ask for: its labels, the box to tick when it is not finite, how the answer box writes it, how
  // the badge typesets it once right, and how the page works it out.
  static UNKNOWNS = {
    limit: {
      prompt: "limit_prompt",
      nudge: (sides) => (sides.length === 1 ? "one_sided_limit_nudge" : "limit_nudge"),
      none: "no_finite_limit",
      symbol: (variable, at, sides = [-1, 1]) => {
        const mark = sides.length === 1 ? HiddenValuePlot.SIDE_MARKS[sides[0]].text : "";
        return `lim ${variable}→${Figure.NUMBER.format(at)}${mark}`;
      },
      notation: (variable, at, sides = [-1, 1]) => {
        const point = Formula.number(at, Figure.NUMBER);
        const sign = sides.length === 1 ? HiddenValuePlot.SIDE_MARKS[sides[0]].sign : null;
        const approached = sign ? Formula.node("msup", point, Formula.operator(sign)) : point;
        const approach = [Formula.name(variable), Formula.operator("→"), approached];
        return Formula.under(Formula.name("lim"), Formula.node("mrow", ...approach));
      },
      value: ({ expression, start, variable, at, sides }) => expression.limit(start, variable, at, sides),
    },
    limit_at_infinity: {
      prompt: "limit_prompt",
      nudge: () => "limit_at_infinity_nudge",
      none: "no_finite_limit",
      symbol: (variable) => HiddenValuePlot.UNKNOWNS.limit.symbol(variable, Infinity),
      notation: (variable) => HiddenValuePlot.UNKNOWNS.limit.notation(variable, Infinity),
      value: ({ expression, start, variable }) => expression.limitAtInfinity(start, variable, 1),
    },
    limit_at_minus_infinity: {
      prompt: "limit_prompt",
      nudge: () => "limit_at_infinity_nudge",
      none: "no_finite_limit",
      symbol: (variable) => HiddenValuePlot.UNKNOWNS.limit.symbol(variable, -Infinity),
      notation: (variable) => HiddenValuePlot.UNKNOWNS.limit.notation(variable, -Infinity),
      value: ({ expression, start, variable }) => expression.limitAtInfinity(start, variable, -1),
    },
    maximum: {
      prompt: "maximum_prompt",
      nudge: () => "maximum_nudge",
      none: null,
      symbol: () => "max",
      notation: () => Formula.name("max"),
      value: ({ expression, start, variable, at, sides, xMin, xMax }) =>
        sides.length === 2 ? expression.maximumNear(start, variable, at, xMin, xMax) : NaN,
    },
    minimum: {
      prompt: "minimum_prompt",
      nudge: () => "minimum_nudge",
      none: null,
      symbol: () => "min",
      notation: () => Formula.name("min"),
      value: ({ expression, start, variable, at, sides, xMin, xMax }) =>
        sides.length === 2 ? expression.minimumNear(start, variable, at, xMin, xMax) : NaN,
    },
  };

  /** Asks for the `unknown` when the box can take it, and only then hides the numbers. */
  constructor(spec) {
    super(spec);
    const { at, x_min: xMin, x_max: xMax } = spec;
    // The sides of `at` the window lies on: both from inside it, the inner one from on or past an edge.
    this.sides = [-1, 1].filter((side) => (side < 0 ? xMin < at : at < xMax));
    this.unknown = this.unknownAsked();
    const answer = this.answer();
    // Without an answer the box can take there is nothing to ask: the plot stays in view, numbers and all.
    this.prediction = answer ? this.predictionFor(answer) : null;
    this.showNumbers(!this.prediction);
    // The parts the veil blurs and puts out of reach: the figure, its legend and its sliders.
    this.held = [];
  }

  /**
   * The entry of `UNKNOWNS` the plot asks for. The model can write ∞ only as the window's edge, so a limit on or past
   * an edge where the curve has a value is the one as x runs off past that edge. Where the curve has no value there,
   * as log x at 0, the limit is read from inside.
   */
  unknownAsked() {
    const { unknown, at } = this.spec;
    if (unknown !== "limit" || this.sides.length === 2) return unknown;
    const valueAtPoint = this.curves[0].expression.at({ ...this.sliderStarts(), [this.constructor.VARIABLE]: at });
    if (!Number.isFinite(valueAtPoint)) return unknown;
    return this.sides[0] < 0 ? "limit_at_infinity" : "limit_at_minus_infinity";
  }

  /** Each slider's name, mapped to where it starts. */
  sliderStarts() {
    return Object.fromEntries(this.spec.sliders.map((slider) => [slider.name, slider.default]));
  }

  /** The stage under a veil, its question on top, while the plot asks for a value. */
  stage() {
    const stage = super.stage();
    if (!this.prediction) return stage;
    this.hold(this.figure.canvas);
    this.hold(this.legend);
    const veil = Object.assign(document.createElement("div"), { className: "veil" });
    veil.append(this.prediction.element);
    this.scene = Object.assign(document.createElement("div"), { className: "veiled" });
    this.scene.append(stage, veil);
    return this.scene;
  }

  /** The sliders, held back with the figure while the plot asks for a value. */
  controlsView(controls) {
    if (this.prediction) this.hold(controls);
    return super.controlsView(controls);
  }

  /** Blurs `part` and puts it out of reach until the veil lifts. */
  hold(part) {
    part.inert = true;
    this.held.push(part);
  }

  /** Lifts the veil: the figure comes into focus, numbers and all, and the answer flies into the legend. */
  unveil() {
    for (const part of this.held) part.inert = false;
    this.showNumbers(true);
    this.draw();
    const badge = Object.assign(document.createElement("span"), { className: "status answer" });
    badge.append(Icon.svg("check"), this.answerFormula());
    this.legend.append(badge);
    // The badge flies in from the middle of the question.
    const [from, to] = [this.prediction.element, badge].map((element) => element.getBoundingClientRect());
    badge.style.setProperty("--from-x", `${from.left + from.width / 2 - to.left - to.width / 2}px`);
    badge.style.setProperty("--from-y", `${from.top + from.height / 2 - to.top - to.height / 2}px`);
    this.scene.classList.add("open");
  }

  /** The answer, typeset: `lim` with its `x → a` under it, or `max` or `min`, then its value or the box's words. */
  answerFormula() {
    const { at } = this.spec;
    const notation = HiddenValuePlot.UNKNOWNS[this.unknown].notation(this.constructor.VARIABLE, at, this.sides);
    const [value] = this.prediction.answer;
    // A limit that is not finite reads as a matrix with no real eigenvalue does: `lim … : no finite limit`.
    const verdict =
      value === undefined
        ? [Formula.operator(":"), Formula.space("0.5em"), Formula.words(this.prediction.noneLabel)]
        : [Formula.operator("="), Formula.number(value)];
    return Formula.math(notation, ...verdict);
  }

  /** What the box takes, sliders at their start: `[value]` inside the y range, `[]` for a limit not finite, or null. */
  answer() {
    const { at, x_min: xMin, x_max: xMax, y_min: yMin, y_max: yMax } = this.spec;
    const entry = HiddenValuePlot.UNKNOWNS[this.unknown];
    const start = this.sliderStarts();
    const [expression, variable, sides] = [this.curves[0].expression, this.constructor.VARIABLE, this.sides];
    const value = entry.value({ expression, start, variable, at, sides, xMin, xMax });
    if (entry.none && Math.abs(value) === Infinity) return [];
    return yMin <= value && value <= yMax ? [value] : null;
  }

  /** Shows or hides every number on the plot: along the axes, under the pointer, and in the sliders' boxes. */
  showNumbers(shown) {
    this.figure.showsNumbers = shown;
    for (const slider of this.sliders) slider.box.hidden = !shown;
  }

  /** The box asking for the hidden value, which takes `answer`; a right answer lifts the veil. */
  predictionFor(answer) {
    const { at, labels } = this.spec;
    const { prompt, nudge, none, symbol } = HiddenValuePlot.UNKNOWNS[this.unknown];
    return new Prediction({
      labels,
      prompt: labels[prompt],
      nudge: labels[nudge(this.sides)],
      symbol: symbol(this.constructor.VARIABLE, at, this.sides),
      fields: 1,
      none: none && labels[none],
      answer,
      note: labels.unlock_note,
      onRight: () => this.unveil(),
    });
  }
}
