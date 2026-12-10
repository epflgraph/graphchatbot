/** A parameter the student moves: a labelled range input, with a box beside it to read or type its value. */
class Slider {
  static NUMBER = new Intl.NumberFormat("en", { maximumSignificantDigits: 4, useGrouping: false });

  constructor({ name, min, max, step, default: start }) {
    this.name = name;
    this.input = Object.assign(document.createElement("input"), { type: "range", min, max, step, value: start });
    this.box = Object.assign(document.createElement("input"), { type: "number", min, max, step });
    const caption = Object.assign(document.createElement("span"), { textContent: name });
    this.element = Object.assign(document.createElement("label"), { className: "slider" });
    this.element.append(caption, this.input, this.box);
    this.listeners = [];
    this.input.addEventListener("input", () => {
      this.showValue();
      this.changed();
    });
    // While the student types, the slider follows and the box keeps what they typed; once done, it shows the stop.
    this.box.addEventListener("input", () => this.follow());
    this.box.addEventListener("change", () => this.showValue());
    this.showValue();
  }

  get value() {
    return this.input.valueAsNumber;
  }

  /** Calls `listener` each time the student moves the slider or types its value. */
  onChange(listener) {
    this.listeners.push(listener);
  }

  /** Moves the slider to the value being typed, which it snaps to its nearest stop. */
  follow() {
    if (Number.isNaN(this.box.valueAsNumber)) return;
    this.input.value = this.box.value;
    this.changed();
  }

  changed() {
    for (const listener of this.listeners) listener();
  }

  showValue() {
    this.box.value = Slider.NUMBER.format(this.value);
  }
}
