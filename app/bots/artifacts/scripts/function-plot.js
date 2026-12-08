/** Functions of x in a fixed window, redrawn as the student moves the sliders. */
class FunctionPlot extends Widget {
  constructor(spec) {
    super(spec);
    this.sliders = spec.sliders.map((slider) => new Slider(slider));
    this.curves = spec.curves.map(({ label, expression }) => ({ label, expression: new Expression(expression) }));
    this.figure = new Figure(new Viewport(spec.x_min, spec.x_max, spec.y_min, spec.y_max), spec.title);
    this.figure.onResize(() => this.draw());
  }

  stage() {
    const legend = Object.assign(document.createElement("ul"), { className: "legend" });
    this.curves.forEach(({ label }, index) => {
      const entry = Object.assign(document.createElement("li"), { textContent: label });
      entry.style.setProperty("--swatch", `var(${Figure.PALETTE[index]})`);
      legend.append(entry);
    });
    const stage = document.createElement("div");
    stage.append(this.figure.canvas, legend);
    return stage;
  }

  draw() {
    const parameters = Object.fromEntries(this.sliders.map((slider) => [slider.name, slider.value]));
    const xs = this.figure.viewport.xs(Math.max(1, Math.round(this.figure.width)));
    this.figure.clear();
    this.curves.forEach(({ expression }, index) => {
      this.figure.line(
        xs.map((across) => [across, expression.at({ ...parameters, x: across })]),
        index,
      );
    });
  }
}

Widget.start(FunctionPlot);
