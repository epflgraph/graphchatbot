/** Values the student works out and types before the figure shows them; checked on the page, revealed only when right. */
class Prediction {
  // How far a typed value may sit from the true one: room for an answer rounded to two decimals.
  static TOLERANCE = 0.01;

  /**
   * `answer` is the true values, `fields` how many boxes to offer, `none` the label of a box to tick when there is no
   * value at all, `symbol` how an answer is written back, and `onRight` what happens once the student gets it.
   */
  constructor({ labels, prompt, nudge, symbol, fields, none, answer, onRight }) {
    Object.assign(this, { labels, nudge, symbol, answer, onRight });
    this.solved = false;
    this.attempt = null;
    this.inputs = Array.from({ length: fields }, () =>
      Object.assign(document.createElement("input"), { type: "text", inputMode: "decimal", size: 6 }),
    );
    this.none = none ? Object.assign(document.createElement("input"), { type: "checkbox" }) : null;
    this.button = Object.assign(document.createElement("button"), { type: "button", textContent: labels.check });
    this.feedback = Object.assign(document.createElement("p"), { className: "feedback" });
    const caption = Object.assign(document.createElement("span"), { textContent: prompt });
    const row = Object.assign(document.createElement("div"), { className: "prediction" });
    row.append(caption, ...this.inputs);
    if (this.none) {
      const noneLabel = Object.assign(document.createElement("label"), { textContent: none });
      noneLabel.append(this.none);
      row.append(noneLabel);
    }
    row.append(this.button);
    this.element = document.createElement("div");
    this.element.append(row, this.feedback);
    this.button.addEventListener("click", () => this.check());
    for (const input of this.inputs) input.addEventListener("change", () => this.check());
  }

  /** Compares what the student typed with the answer, and says so. */
  check() {
    if (this.solved) return;
    const typed = this.inputs.map((input) => input.value.trim()).filter(Boolean).map(Prediction.number);
    const none = Boolean(this.none && this.none.checked);
    if (!typed.length && !none) return;
    this.attempt = none ? this.labels.no_real_eigenvalue : `${this.symbol} = ${typed.map(Prediction.format).join("; ")}`;
    this.solved = Prediction.matches(typed, none, this.answer);
    this.feedback.textContent = this.solved ? this.labels.correct : this.nudge;
    this.feedback.className = this.solved ? "feedback right" : "feedback";
    if (!this.solved) return;
    for (const control of [...this.inputs, this.none, this.button].filter(Boolean)) control.disabled = true;
    this.onRight();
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
