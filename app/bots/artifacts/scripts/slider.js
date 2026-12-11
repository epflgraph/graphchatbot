/** A parameter the student moves: a labelled range input, with a box beside it to read or type its value. */
class Slider {
  static NUMBER = new Intl.NumberFormat("en", { maximumSignificantDigits: 4, useGrouping: false });

  constructor({ name, min, max, step, default: start }, { caption = name } = {}) {
    Object.assign(this, { name, min, max, start });
    this.input = Object.assign(document.createElement("input"), { type: "range", min, max, step, value: start });
    this.box = Object.assign(document.createElement("input"), { type: "number", min, max, step });
    const nameTag = Object.assign(document.createElement("span"), { className: "name", textContent: caption });
    this.element = Object.assign(document.createElement("label"), { className: "slider" });
    this.element.append(nameTag, this.input, this.box);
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

  /** Moves the slider to `value`, snapped to its nearest stop, without telling the listeners. */
  place(value) {
    this.input.value = value;
    this.showValue();
  }

  /** Moves the slider to `value` and tells the listeners. */
  set(value) {
    this.place(value);
    this.changed();
  }

  /** Puts the slider back where it started. */
  reset() {
    this.set(this.start);
  }

  /** Moves the slider to the value being typed, which it snaps to its nearest stop. */
  follow() {
    if (Number.isNaN(this.box.valueAsNumber)) return;
    this.input.value = this.box.value;
    this.showFill();
    this.changed();
  }

  changed() {
    for (const listener of this.listeners) listener();
  }

  showValue() {
    this.box.value = Slider.NUMBER.format(this.value);
    this.showFill();
  }

  /** Colours the track up to the thumb. */
  showFill() {
    const share = (this.value - this.min) / (this.max - this.min);
    this.input.style.setProperty("--fill", `${100 * share}%`);
  }
}

/** A play button beside a slider, sweeping it from end to end and back until the student stops it or takes over. */
class Player {
  // How long one sweep over the whole track takes, in milliseconds.
  static SWEEP = 4000;

  constructor(slider, labels) {
    Object.assign(this, { slider, labels });
    this.playing = false;
    this.button = Icon.button("play", labels.play);
    this.button.classList.add("play");
    this.button.addEventListener("click", () => (this.playing ? this.stop() : this.play()));
    slider.input.addEventListener("pointerdown", () => this.stop());
    slider.box.addEventListener("input", () => this.stop());
    slider.element.append(this.button);
  }

  play() {
    const { slider } = this;
    this.playing = true;
    this.show("pause", this.labels.pause);
    // Kept apart from the slider's value, which snaps to a stop, so a coarse step still moves at the sweep's pace.
    let position = slider.value;
    let direction = position >= slider.max ? -1 : 1;
    let last = null;
    const frame = (time) => {
      if (!this.playing) return;
      if (last !== null) {
        position += (direction * (slider.max - slider.min) * (time - last)) / Player.SWEEP;
        if (position >= slider.max || position <= slider.min) direction = -direction;
        position = Math.min(slider.max, Math.max(slider.min, position));
        slider.set(position);
      }
      last = time;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    this.show("play", this.labels.play);
  }

  /** Shows the icon `name` on the button, with `label` for its tooltip. */
  show(name, label) {
    this.button.replaceChildren(Icon.svg(name));
    this.button.title = label;
    this.button.setAttribute("aria-label", label);
  }
}
