/** Keeps the controls shut until the student writes down what they expect, then keeps that guess in view. */
class PredictionGate {
  constructor(controls) {
    this.controls = controls;
    this.controls.disabled = true;
    this.guess = Object.assign(document.createElement("input"), { type: "text", placeholder: "Your prediction" });
    this.lock = Object.assign(document.createElement("button"), { type: "button", textContent: "Lock it in" });
    const prompt = Object.assign(document.createElement("p"), {
      textContent: "Answer the question above before you move anything.",
    });
    const row = Object.assign(document.createElement("div"), { className: "gate-row" });
    row.append(this.guess, this.lock);
    this.element = Object.assign(document.createElement("div"), { className: "gate" });
    this.element.append(prompt, row);
    this.lock.addEventListener("click", () => this.open());
    this.guess.addEventListener("keydown", (event) => {
      // Not while a keyboard for Greek or Chinese is still composing a character.
      if (event.key === "Enter" && !event.isComposing) this.open();
    });
  }

  /** Unlocks the controls, once the student has written a guess, leaves the guess on show, and moves on to the first slider. */
  open() {
    const guess = this.guess.value.trim();
    if (!guess) return;
    this.controls.disabled = false;
    this.element.replaceChildren(Object.assign(document.createElement("p"), { textContent: `Your prediction: ${guess}` }));
    // The focused text box is gone, so the first slider takes focus.
    this.controls.querySelector("input").focus();
  }
}
