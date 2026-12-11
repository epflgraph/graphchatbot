/** One plotted function of x, with its legend entry, which shows or hides it. */
class Curve {
  constructor({ label, expression }, index) {
    Object.assign(this, { label, index });
    this.expression = new Expression(expression);
    this.chip = Object.assign(document.createElement("button"), { type: "button", className: "chip", textContent: label });
    this.chip.style.setProperty("--swatch", `var(${Figure.PALETTE[index]})`);
    this.show(true);
  }

  show(shown) {
    this.shown = shown;
    this.chip.setAttribute("aria-pressed", String(shown));
  }
}

/** Functions of x in a fixed window: sliders reshape them, the legend hides them, and the pointer reads them. */
class FunctionPlot extends Widget {
  constructor(spec) {
    super(spec);
    this.sliders = spec.sliders.map((slider) => new Slider(slider));
    this.players = this.sliders.map((slider) => new Player(slider, spec.labels));
    this.curves = spec.curves.map((curve, index) => new Curve(curve, index));
    for (const curve of this.curves) {
      curve.chip.addEventListener("click", () => {
        curve.show(!curve.shown);
        this.draw();
      });
    }
    this.figure = new Figure(new Viewport(spec.x_min, spec.x_max, spec.y_min, spec.y_max), spec.title);
    // The x the pointer reads the curves at, or null while it is off the plot.
    this.probed = null;
    this.probe = Object.assign(document.createElement("div"), { className: "probe", hidden: true });
    this.figure.onResize(() => this.draw());
  }

  stage() {
    const plot = Object.assign(document.createElement("div"), { className: "plot" });
    plot.append(this.figure.canvas, this.probe);
    for (const type of ["pointermove", "pointerdown"]) {
      this.figure.canvas.addEventListener(type, (event) => this.read(this.figure.pointAt(event)[0]));
    }
    this.figure.canvas.addEventListener("pointerleave", () => this.read(null));
    const legend = Object.assign(document.createElement("div"), { className: "legend" });
    legend.append(...this.curves.map(({ chip }) => chip));
    const stage = document.createElement("div");
    stage.append(plot, legend);
    return stage;
  }

  /** Stops every sweep, shows every curve again, and puts the sliders back. */
  reset() {
    for (const player of this.players) player.stop();
    for (const curve of this.curves) curve.show(true);
    super.reset();
    this.draw();
  }

  /** Reads the curves at `across`, or stops reading when it is null. */
  read(across) {
    this.probed = across;
    this.draw();
  }

  draw() {
    const { figure } = this;
    const parameters = Object.fromEntries(this.sliders.map((slider) => [slider.name, slider.value]));
    const shown = this.curves.filter((curve) => curve.shown);
    figure.clear();
    const xs = figure.viewport.xs(Math.max(1, Math.round(figure.plotWidth)));
    for (const { expression, index } of shown) {
      figure.line(xs.map((across) => [across, expression.at({ ...parameters, x: across })]), index);
    }
    figure.finish();
    this.drawProbe(shown, parameters);
  }

  /** A guide at the probed x, a dot where it crosses each curve shown, and their values beside it. */
  drawProbe(curves, parameters) {
    const { figure, probed, probe } = this;
    probe.hidden = probed === null;
    if (probed === null) return;
    const { yMin, yMax } = figure.viewport;
    figure.path([[probed, yMin], [probed, yMax]], "--axis", 1, true);
    const values = curves.map((curve) => curve.expression.at({ ...parameters, x: probed }));
    curves.forEach((curve, position) => {
      const value = values[position];
      if (Number.isFinite(value) && yMin <= value && value <= yMax) figure.dot([probed, value], Figure.PALETTE[curve.index], 5);
    });
    const header = Object.assign(document.createElement("span"), {
      className: "x",
      textContent: `x = ${Figure.NUMBER.format(probed)}`,
    });
    probe.replaceChildren(header, ...curves.map((curve, position) => FunctionPlot.row(curve, values[position])));
    const [across] = figure.pixel([probed, 0]);
    // Right of the guide, unless it would run past the canvas; then left of it.
    const right = across + 14;
    const left = right + probe.offsetWidth > figure.width - 6 ? across - 14 - probe.offsetWidth : right;
    probe.style.left = `${Math.max(figure.left + 6, left)}px`;
  }

  /** One curve's line in the probe: its colour, its label and its `value`, or a dash where it has none. */
  static row({ index, label }, value) {
    const row = Object.assign(document.createElement("span"), { className: "row" });
    row.style.setProperty("--swatch", `var(${Figure.PALETTE[index]})`);
    const name = Object.assign(document.createElement("span"), { className: "label", textContent: label });
    const reading = Object.assign(document.createElement("b"), {
      className: "reading",
      textContent: Number.isFinite(value) ? Figure.NUMBER.format(value) : "—",
    });
    row.append(name, reading);
    return row;
  }
}

Widget.start(FunctionPlot);
