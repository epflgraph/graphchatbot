/** A continuous plot that hides every number until the student types its first curve's `unknown` right. */
class HiddenValuePlot extends ContinuousPlot {
  // For each value it can ask for: its labels, how the answer box writes it, and how the page works it out.
  static UNKNOWNS = {
    limit: {
      prompt: "limit_prompt",
      nudge: "limit_nudge",
      symbol: (variable, at) => `lim ${variable}→${Figure.NUMBER.format(at)}`,
      value: (expression, start, variable, at) => expression.limit(start, variable, at),
    },
    maximum: {
      prompt: "maximum_prompt",
      nudge: "maximum_nudge",
      symbol: () => "max",
      value: (expression, start, variable, at, xMin, xMax) => expression.maximumNear(start, variable, at, xMin, xMax),
    },
    minimum: {
      prompt: "minimum_prompt",
      nudge: "minimum_nudge",
      symbol: () => "min",
      value: (expression, start, variable, at, xMin, xMax) => expression.minimumNear(start, variable, at, xMin, xMax),
    },
  };

  /** Hides the numbers, and asks for the `unknown` when the first curve has one inside the window. */
  constructor(spec) {
    super(spec);
    this.showNumbers(false);
    const value = this.hiddenValue();
    const { at, x_min: xMin, x_max: xMax, y_min: yMin, y_max: yMax } = spec;
    // Without a value inside the window there is nothing to ask: the plot stays, its numbers hidden.
    const inWindow = xMin < at && at < xMax && yMin <= value && value <= yMax;
    this.prediction = inWindow ? this.predictionFor(value) : null;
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

  /** The box asking for the hidden `value`; a right answer shows the numbers. */
  predictionFor(value) {
    const { unknown, at, labels } = this.spec;
    const { prompt, nudge, symbol } = HiddenValuePlot.UNKNOWNS[unknown];
    const onRight = () => {
      this.showNumbers(true);
      this.draw();
    };
    return new Prediction({
      labels,
      prompt: labels[prompt],
      nudge: labels[nudge],
      symbol: symbol(this.constructor.VARIABLE, at),
      fields: 1,
      none: null,
      answer: [value],
      onRight,
    });
  }
}
