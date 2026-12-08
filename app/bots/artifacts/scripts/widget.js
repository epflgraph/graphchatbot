/** An interactive figure: its block as data, a stage to draw on, and the sliders that redraw it. */
class Widget {
  // How the sliders sit: "list", one per row, or "matrix", two per row.
  static LAYOUT = "list";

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
    controls.dataset.layout = this.constructor.LAYOUT;
    controls.append(...this.sliders.map((slider) => slider.element));
    for (const slider of this.sliders) slider.onChange(() => this.draw());
    const ask = Object.assign(document.createElement("button"), { type: "button", className: "ask", textContent: "Ask about this" });
    ask.addEventListener("click", () => this.frame.ask(this.question()));
    root.append(title, this.stage());
    // With no slider there is nothing to unlock, so no gate.
    if (this.spec.prediction && this.sliders.length) root.append(new PredictionGate(controls).element);
    root.append(controls, ask);
    this.draw();
    this.frame.followHeight();
  }

  /** What the ask button puts in the chat box: the title, then where each slider stands. */
  question() {
    const state = this.sliders.map((slider) => `${slider.name} = ${Slider.NUMBER.format(slider.value)}`).join(", ");
    return state ? `${this.spec.title} (${state}): ` : `${this.spec.title}: `;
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
