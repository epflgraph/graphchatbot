/** An interactive figure: its block as data, a stage to draw on, and the sliders that redraw it. */
class Widget {
  /** Mounts the widget this page carries, as a `Type`. */
  static start(Type) {
    const spec = JSON.parse(document.getElementById("spec").textContent);
    new Type(spec).mount(document.querySelector(".widget"));
  }

  constructor(spec) {
    this.spec = spec;
    this.frame = new Frame();
    this.sliders = [];
  }

  /** Builds the widget into `root`, draws it, and keeps the frame its height. */
  mount(root) {
    const title = Object.assign(document.createElement("h1"), { textContent: this.spec.title });
    const controls = Object.assign(document.createElement("fieldset"), { className: "controls" });
    controls.append(...this.sliders.map((slider) => slider.element));
    for (const slider of this.sliders) slider.onChange(() => this.draw());
    root.append(title, this.stage(), controls);
    this.draw();
    this.frame.followHeight();
  }

  /** What the widget draws on. */
  stage() {
    throw new Error(`${this.constructor.name} has no stage`);
  }

  /** Paints the stage as the sliders now stand. */
  draw() {
    throw new Error(`${this.constructor.name} draws nothing`);
  }
}
