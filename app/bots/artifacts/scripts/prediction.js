/** Values the student works out and types before the figure shows them; checked on the page, revealed only when right. */
class Prediction {
  // How far a typed value may sit from the true one: room for an answer rounded to two decimals.
  static TOLERANCE = 0.01;
  // What tells two boxes for one symbol apart: λ₁ and λ₂.
  static SUBSCRIPTS = ["₁", "₂"];

  /**
   * `answer` is the true values, `fields` how many boxes to offer, `none` the label of a box to tick when there is no
   * value at all, `symbol` how an answer is written back, `note` what waits for the answer, `answerView` what shows the
   * answer once right in place of a chip per value (optional), and `onRight` what happens once the student gets it.
   */
  constructor({ labels, prompt, nudge, symbol, fields, none, answer, note, answerView = null, onRight }) {
    Object.assign(this, { labels, nudge, symbol, answer, answerView, onRight, noneLabel: none });
    this.solved = false;
    this.attempt = null;
    this.inputs = Array.from({ length: fields }, () =>
      Object.assign(document.createElement("input"), { type: "text", inputMode: "decimal", size: 6 }),
    );
    this.noneBox = none ? Object.assign(document.createElement("input"), { type: "checkbox" }) : null;
    this.button = Object.assign(document.createElement("button"), {
      type: "button",
      className: "check",
      textContent: labels.check,
    });
    this.feedback = Object.assign(document.createElement("p"), { className: "feedback" });
    // Once right, the answer stays on show: in the owner's own view, or as a chip for each value.
    this.solution = Object.assign(document.createElement("div"), { className: "solution", hidden: true });
    this.headline = Object.assign(document.createElement("p"), { className: "prompt" });
    this.headline.append(Icon.svg("lock"), Object.assign(document.createElement("span"), { textContent: prompt }));
    // Tells the student the figure isn't broken: it is only waiting for the answer.
    this.note = Object.assign(document.createElement("p"), { className: "note", textContent: note });
    this.row = Object.assign(document.createElement("div"), { className: "prediction" });
    this.row.append(...this.inputs.map((input, position) => this.field(input, position)));
    if (this.noneBox) {
      const noneField = Object.assign(document.createElement("label"), { className: "none" });
      noneField.append(this.noneBox, none);
      this.row.append(noneField);
    }
    this.row.append(this.button);
    this.element = Object.assign(document.createElement("div"), { className: "predict" });
    this.element.append(this.headline, this.note, this.row, this.feedback, this.solution);
    // Only Check or Enter submits an answer: leaving a box, or moving on to the next, judges nothing.
    this.button.addEventListener("click", () => this.check());
    for (const input of this.inputs) {
      // Enter submits once every box is filled, and otherwise moves on to the box still empty.
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        if (this.complete) this.check();
        else this.inputs.find((box) => !box.value.trim()).focus();
      });
    }
  }

  /** Whether the student has given a full answer: every box filled, or the "none" box ticked. */
  get complete() {
    const none = Boolean(this.noneBox && this.noneBox.checked);
    return none || this.inputs.every((input) => input.value.trim() !== "");
  }

  /** The name of the `position`th of `count` values: `λ₁` and `λ₂` when there are two, else the symbol alone. */
  valueName(position, count) {
    return count > 1 ? `${this.symbol}${Prediction.SUBSCRIPTS[position]}` : this.symbol;
  }

  /** The box `input` with its name before it: `det A =`, or `λ₁ =` and `λ₂ =` when there are two. */
  field(input, position) {
    const name = this.valueName(position, this.inputs.length);
    const field = Object.assign(document.createElement("label"), { className: "field" });
    field.append(Object.assign(document.createElement("span"), { className: "symbol", textContent: `${name} =` }), input);
    return field;
  }

  /** Compares what the student typed with the answer, and says so; once right, only the verdict stays. */
  check() {
    if (this.solved) return;
    const typed = this.inputs.map((input) => input.value.trim()).filter(Boolean).map(Prediction.number);
    const none = Boolean(this.noneBox && this.noneBox.checked);
    if (!typed.length && !none) return;
    this.attempt = none ? this.noneLabel : `${this.symbol} = ${typed.map(Prediction.format).join("; ")}`;
    this.solved = Prediction.matches(typed, none, this.answer);
    this.feedback.textContent = this.solved ? this.labels.correct : this.nudge;
    this.feedback.className = this.solved ? "feedback right" : "feedback";
    if (!this.solved) {
      this.shake();
      return;
    }
    for (const control of [...this.inputs, this.noneBox, this.button].filter(Boolean)) control.disabled = true;
    for (const part of [this.headline, this.note, this.row]) part.hidden = true;
    const chip = (text) => Object.assign(document.createElement("span"), { textContent: text });
    this.solution.replaceChildren(...(this.answerView ? [this.answerView] : this.answerTexts().map(chip)));
    this.solution.hidden = false;
    this.onRight();
  }

  /** The true answer as its chips write it: `det A = 3`, `λ₁ = 1` and `λ₂ = 3` from the smallest, or "none". */
  answerTexts() {
    if (!this.answer.length) return [this.noneLabel];
    const values = [...this.answer].sort((first, second) => first - second);
    return values.map((value, position) => `${this.valueName(position, values.length)} = ${Prediction.format(value)}`);
  }

  /** A short shake of the boxes, unless the student asked for less motion. */
  shake() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const offsets = [0, -5, 5, -3, 3, 0].map((offset) => ({ transform: `translateX(${offset}px)` }));
    this.row.animate(offsets, { duration: 300, easing: "ease-out" });
  }

  /** Whether the values typed, or the "none" box, give exactly the answer's values, in any order. */
  static matches(typed, none, answer) {
    if (none) return answer.length === 0;
    const near = (first, second) => Math.abs(first - second) <= Prediction.TOLERANCE;
    return answer.length > 0 && typed.every((value) => answer.some((expected) => near(value, expected)))
      && answer.every((expected) => typed.some((value) => near(value, expected)));
  }

  /** The number `text` spells, with a decimal point or comma, or as one fraction such as 3/2; NaN otherwise. */
  static number(text) {
    const parts = text.replace(",", ".").split("/").map((part) => part.trim());
    if (parts.length > 2 || parts.some((part) => part === "")) return NaN;
    const [numerator, denominator = "1"] = parts;
    return Number(numerator) / Number(denominator);
  }

  static format(value) {
    return Number.isNaN(value) ? "?" : Slider.NUMBER.format(value);
  }
}
