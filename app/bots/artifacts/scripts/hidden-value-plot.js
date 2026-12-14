/**
 * A continuous plot that stays blurred, its question on top, until the student types its first curve's `unknown`
 * right; then it comes into focus and plays like any other plot. With nothing to ask, it plays like one from the start.
 */
class HiddenValuePlot extends ContinuousPlot {
  // For each value it can ask for: its labels, how the answer box writes it, how the badge typesets it once right,
  // and how the page works it out.
  static UNKNOWNS = {
    limit: {
      prompt: "limit_prompt",
      nudge: "limit_nudge",
      symbol: (variable, at) => `lim ${variable}→${Figure.NUMBER.format(at)}`,
      notation: (variable, at) => {
        const approach = [Formula.name(variable), Formula.operator("→"), Formula.number(at, Figure.NUMBER)];
        return Formula.under(Formula.name("lim"), Formula.node("mrow", ...approach));
      },
      value: (expression, start, variable, at) => expression.limit(start, variable, at),
    },
    maximum: {
      prompt: "maximum_prompt",
      nudge: "maximum_nudge",
      symbol: () => "max",
      notation: () => Formula.name("max"),
      value: (expression, start, variable, at, xMin, xMax) => expression.maximumNear(start, variable, at, xMin, xMax),
    },
    minimum: {
      prompt: "minimum_prompt",
      nudge: "minimum_nudge",
      symbol: () => "min",
      notation: () => Formula.name("min"),
      value: (expression, start, variable, at, xMin, xMax) => expression.minimumNear(start, variable, at, xMin, xMax),
    },
  };

  /** Asks for the `unknown` when the first curve has one inside the window, and only then hides the numbers. */
  constructor(spec) {
    super(spec);
    const value = this.hiddenValue();
    const { at, x_min: xMin, x_max: xMax, y_min: yMin, y_max: yMax } = spec;
    // Without a value inside the window there is nothing to ask: the plot stays in view, numbers and all.
    const inWindow = xMin < at && at < xMax && yMin <= value && value <= yMax;
    this.prediction = inWindow ? this.predictionFor(value) : null;
    this.showNumbers(!this.prediction);
    // The parts the veil blurs and puts out of reach: the figure, its legend and its sliders.
    this.held = [];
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

  /** The answer, typeset: `lim` with its `x → a` written under it, or `max` or `min`, then its value. */
  answerFormula() {
    const { unknown, at } = this.spec;
    const notation = HiddenValuePlot.UNKNOWNS[unknown].notation(this.constructor.VARIABLE, at);
    return Formula.math(notation, Formula.operator("="), Formula.number(this.prediction.answer[0]));
  }

  /** The value of the first curve's `unknown`, with every slider at its start; NaN when the curve has none. */
  hiddenValue() {
    const { unknown, at, sliders, x_min: xMin, x_max: xMax } = this.spec;
    const start = Object.fromEntries(sliders.map((slider) => [slider.name, slider.default]));
    const { value } = HiddenValuePlot.UNKNOWNS[unknown];
    return value(this.curves[0].expression, start, this.constructor.VARIABLE, at, xMin, xMax);
  }

  /** Shows or hides every number on the plot: along the axes, under the pointer, and in the sliders' boxes. */
  showNumbers(shown) {
    this.figure.showsNumbers = shown;
    for (const slider of this.sliders) slider.box.hidden = !shown;
  }

  /** The box asking for the hidden `value`; a right answer lifts the veil. */
  predictionFor(value) {
    const { unknown, at, labels } = this.spec;
    const { prompt, nudge, symbol } = HiddenValuePlot.UNKNOWNS[unknown];
    return new Prediction({
      labels,
      prompt: labels[prompt],
      nudge: labels[nudge],
      symbol: symbol(this.constructor.VARIABLE, at),
      fields: 1,
      none: null,
      answer: [value],
      note: labels.unlock_note,
      onRight: () => this.unveil(),
    });
  }
}
