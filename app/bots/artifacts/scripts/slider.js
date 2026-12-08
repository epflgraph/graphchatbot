/** A parameter the student moves: a labelled range input, with its value beside it. */
class Slider {
  static NUMBER = new Intl.NumberFormat("en", { maximumSignificantDigits: 4, useGrouping: false });

  constructor({ name, min, max, step, default: start }) {
    this.name = name;
    this.input = Object.assign(document.createElement("input"), { type: "range", min, max, step, value: start });
    this.readout = document.createElement("output");
    const caption = Object.assign(document.createElement("span"), { textContent: name });
    this.element = Object.assign(document.createElement("label"), { className: "slider" });
    this.element.append(caption, this.input, this.readout);
    this.onChange(() => this.showValue());
    this.showValue();
  }

  get value() {
    return this.input.valueAsNumber;
  }

  /** Calls `listener` each time the student moves the slider. */
  onChange(listener) {
    this.input.addEventListener("input", listener);
  }

  showValue() {
    this.readout.textContent = Slider.NUMBER.format(this.value);
  }
}
