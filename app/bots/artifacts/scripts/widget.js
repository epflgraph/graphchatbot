/** An interactive figure: its block as data, a stage to draw on, and the sliders that redraw it. */
class Widget {
  // How the sliders sit: "list", one per row, or "matrix", two per row.
  static LAYOUT = "list";

  /** Mounts the widget this page carries, as a `Type`; the page calls it once every script has loaded. */
  static start(Type) {
    const spec = JSON.parse(document.getElementById("spec").textContent);
    new Type(spec).mount(document.querySelector(".widget"));
  }

  constructor(spec) {
    this.spec = spec;
    this.frame = new Frame();
    this.sliders = [];
    // The answer box of a widget that hides a value until the student works it out; null on the others.
    this.prediction = null;
  }

  /** Builds the widget into `root`: a header with a reset, the stage, the sliders and the ask button. */
  mount(root) {
    const { labels } = this.spec;
    const head = Object.assign(document.createElement("header"), { className: "head" });
    const title = Object.assign(document.createElement("h1"), { textContent: this.spec.title });
    const reset = Icon.button("reset", labels.reset);
    reset.addEventListener("click", () => this.reset());
    head.append(title, reset);
    const controls = Object.assign(document.createElement("fieldset"), { className: "controls" });
    controls.dataset.layout = this.constructor.LAYOUT;
    controls.append(...this.sliders.map((slider) => slider.element));
    for (const slider of this.sliders) slider.onChange(() => this.draw());
    const ask = Object.assign(document.createElement("button"), {
      type: "button",
      className: "ask",
      textContent: labels.ask_button,
    });
    ask.prepend(Icon.svg("ask"));
    ask.addEventListener("click", () => this.frame.ask(this.question()));
    root.append(head, this.stage(), this.controlsView(controls), ask);
    this.draw();
    this.frame.followHeight();
  }

  /** The sliders as they sit under the stage; a figure may set them in a shape of its own. */
  controlsView(controls) {
    return controls;
  }

  /** Puts every slider back where it started. */
  reset() {
    for (const slider of this.sliders) slider.reset();
  }

  /** What the ask button puts in the chat box: the title, then the widget's state. */
  question() {
    const details = this.details();
    return details.length ? `${this.spec.title} (${details.join(", ")}): ` : `${this.spec.title}: `;
  }

  /** The widget's state for the ask button: where each slider stands, then the student's last answer, if any. */
  details() {
    const positions = this.sliders.map((slider) => `${slider.name} = ${Slider.NUMBER.format(slider.value)}`);
    const attempt = this.prediction && this.prediction.attempt;
    return attempt ? [...positions, `${this.spec.labels.my_answer} ${attempt}`] : positions;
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
