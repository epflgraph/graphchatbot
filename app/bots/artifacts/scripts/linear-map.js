/** A handle over a point of a figure, which the student drags or moves with the arrow keys. */
class Grip {
  // What each arrow key moves the point by, in steps across and up.
  static KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

  /** `onDrag` gets each point the pointer drags it to, `onStep` each arrow key's step, `onChange` any hold or hover. */
  constructor(label, figure, { onDrag, onStep, onChange }) {
    Object.assign(this, { figure, onChange });
    this.held = false;
    this.hovered = false;
    this.element = Object.assign(document.createElement("button"), { type: "button", className: "grip" });
    this.element.setAttribute("aria-label", label);
    const listen = (type, listener) => this.element.addEventListener(type, listener);
    listen("pointerdown", (event) => {
      this.element.setPointerCapture(event.pointerId);
      this.update({ held: true });
    });
    listen("pointermove", (event) => this.held && onDrag(figure.pointAt(event)));
    listen("pointerup", () => this.update({ held: false }));
    listen("pointercancel", () => this.update({ held: false }));
    listen("pointerenter", () => this.update({ hovered: true }));
    listen("pointerleave", () => this.update({ hovered: false }));
    listen("keydown", (event) => {
      const step = Grip.KEYS[event.key];
      if (!step) return;
      event.preventDefault();
      onStep(step);
    });
  }

  /** Whether the student holds the handle or points at it. */
  get active() {
    return this.held || this.hovered;
  }

  update(state) {
    Object.assign(this, state);
    this.onChange();
  }

  /** Puts the handle over `point`, hidden while that is off the figure. */
  place(point) {
    const { figure, element } = this;
    const [across, down] = figure.pixel(point);
    element.hidden = !(0 <= across && across <= figure.width && 0 <= down && down <= figure.height);
    element.style.left = `${across}px`;
    element.style.top = `${down}px`;
  }
}

/** Typeset maths built as MathML, which the browser lays out like LaTeX with no library. */
class Formula {
  static NAMESPACE = "http://www.w3.org/1998/Math/MathML";

  /** The MathML element `tag` holding `parts`, elements or text. */
  static node(tag, ...parts) {
    const node = document.createElementNS(Formula.NAMESPACE, tag);
    node.append(...parts);
    return node;
  }

  static math(...parts) {
    return Formula.node("math", ...parts);
  }

  static name(text) {
    return Formula.node("mi", text);
  }

  static operator(text) {
    return Formula.node("mo", text);
  }

  static words(text) {
    return Formula.node("mtext", text);
  }

  /** `name` with the whole number `index` written small below its right: λ₁. */
  static subscript(name, index) {
    return Formula.node("msub", Formula.name(name), Formula.node("mn", String(index)));
  }

  /** `value` as the page prints numbers, a negative one led by a true minus sign. */
  static number(value) {
    const digits = Formula.node("mn", Slider.NUMBER.format(Math.abs(value)));
    return value < 0 ? Formula.node("mrow", Formula.operator("−"), digits) : digits;
  }

  /** The 2×2 matrix of entries `a11` to `a22`, between round brackets. */
  static matrix({ a11, a12, a21, a22 }) {
    const cell = (entry) => Formula.node("mtd", Formula.number(entry));
    const row = (...entries) => Formula.node("mtr", ...entries.map(cell));
    const table = Formula.node("mtable", row(a11, a12), row(a21, a22));
    return Formula.node("mrow", Formula.operator("("), table, Formula.operator(")"));
  }

  static space(width) {
    const space = Formula.node("mspace");
    space.setAttribute("width", width);
    return space;
  }

  /** `parts` in a box `width` wide, from its left edge: the box keeps its width as they change. */
  static room(width, ...parts) {
    const room = Formula.node("mpadded", ...parts);
    room.setAttribute("width", width);
    return room;
  }

  /** Each of `rows` on a line of its own, one above the other, all starting at the same left edge. */
  static rows(...rows) {
    const table = Formula.node("mtable", ...rows.map((row) => Formula.node("mtr", Formula.node("mtd", ...row))));
    table.setAttribute("class", "rows");
    return table;
  }
}

/** What a solved exercise keeps on show: its answer, beside the same number for A as the sliders stand. */
class Comparison {
  // Room for the widest number the sliders can give A, such as −0.06808, in widths of the letter M.
  static NUMBER_ROOM = "4em";

  /** `value` in a room of fixed width: the formula keeps one width, so, centred, its words never shift. */
  static steadyNumber(value) {
    return Formula.room(Comparison.NUMBER_ROOM, Formula.number(value));
  }

  /** `target` is the exercise's matrix; each kind of number writes both sides with its own `formula`. */
  constructor(target, labels) {
    this.labels = labels;
    const exercise = Comparison.side("side exercise", labels.exercise);
    exercise.append(Comparison.formulaBox(this.answerFormula(target)));
    this.live = Comparison.formulaBox();
    // The mark keeps its room while it waits, so reaching the target never moves anything else.
    const status = Object.assign(document.createElement("span"), { className: "status" });
    status.append(Icon.svg("check"), labels.on_target);
    this.yours = Comparison.side("side", labels.your_matrix);
    this.yours.append(this.live, status);
    this.element = Object.assign(document.createElement("div"), { className: "comparison" });
    this.element.append(exercise, this.yours);
  }

  /** One side, its caption on top. */
  static side(className, caption) {
    const side = Object.assign(document.createElement("div"), { className });
    side.append(Object.assign(document.createElement("span"), { className: "caption", textContent: caption }));
    return side;
  }

  /** The box a side's formula sits in, at one height on both sides. */
  static formulaBox(...formulas) {
    const box = Object.assign(document.createElement("div"), { className: "formula" });
    box.append(...formulas);
    return box;
  }

  /** The number asked for, of the exercise's matrix, written out. */
  answerFormula(target) {
    return this.formula(Formula.matrix(target), target, Formula.number);
  }

  /** The same number of the sliders' A: as A changes, only the digits move. */
  liveFormula(matrix) {
    return this.formula(Formula.name("A"), matrix, Comparison.steadyNumber);
  }

  /** Writes the number out for `matrix`, the sliders' A, and marks it once A stands on the exercise's matrix. */
  update(matrix, onTarget) {
    this.live.replaceChildren(this.liveFormula(matrix));
    this.yours.className = onTarget ? "side on-target" : "side";
  }
}

/** The determinant: the exercise's on one side, and A's on the other. */
class DeterminantComparison extends Comparison {
  /** "det", upright, and a thin space before what it is of. */
  static det() {
    return [Formula.name("det"), Formula.space("0.2em")];
  }

  /** `det … = …`, of `matrix` as `subject` names it, its value written by `number`. */
  formula(subject, matrix, number) {
    const value = number(LinearMap.cleaned(matrix.determinant));
    return Formula.math(...DeterminantComparison.det(), subject, Formula.operator("="), value);
  }
}

/** The real eigenvalues: the exercise's matrix and its eigenvalues, then A and its own. */
class EigenvaluesComparison extends Comparison {
  /** `… : λ₁ = …` over `λ₂ = …`, of `matrix` as `subject` names it, each value written by `number`. */
  formula(subject, matrix, number) {
    return Formula.math(subject, Formula.operator(":"), Formula.space("0.5em"), this.eigenvalues(matrix, number));
  }

  /** `λ₁ = 1` over `λ₂ = 3`, from the smallest, a repeated one as plain `λ = 2`, or the words for none. */
  eigenvalues(matrix, number) {
    const values = LinearMap.eigenvalues(matrix.eigenpairs());
    if (!values.length) return Formula.words(this.labels.no_real_eigenvalue);
    const name = (position) => (values.length > 1 ? Formula.subscript("λ", position + 1) : Formula.name("λ"));
    return Formula.rows(...values.map((value, position) => [name(position), Formula.operator("="), number(value)]));
  }
}

/** A 2×2 matrix the student edits with its sliders or by dragging Ae₁ and Ae₂, drawn acting on the plane. */
class LinearMap extends Widget {
  static LAYOUT = "matrix";
  // How far the grid it moves reaches from the origin, in whole lines.
  static GRID_REACH = 10;
  static CIRCLE_POINTS = 120;
  // The least the window shows either side of the origin.
  static MIN_REACH = 2;
  // Room left around the starting picture, as a share of it.
  static MARGIN = 1.25;
  // The numbers the readout can show.
  static NUMBERS = ["determinant", "eigenvalues"];
  // What working out each unknown shows: the eigenvalues give the determinant too, as their product.
  static REVEALS = { determinant: ["determinant"], eigenvalues: ["determinant", "eigenvalues"] };
  // How a solved exercise shows each unknown beside the same number for A.
  static COMPARISONS = { determinant: DeterminantComparison, eigenvalues: EigenvaluesComparison };
  // The entries of each column of A, top then bottom: the column that sends e₁, then the one that sends e₂.
  static COLUMNS = [["a11", "a21"], ["a12", "a22"]];
  static SUBSCRIPTS = ["₁", "₂"];
  // A dragged tip lands on tenths, or on the target's tip once within `PULL` of it.
  static DRAG_STOPS = 10;
  static PULL = 0.2;

  constructor(spec) {
    super(spec);
    this.sliders = spec.sliders.map((slider) => new Slider(slider, { caption: LinearMap.caption(slider.name) }));
    for (const slider of this.sliders) slider.element.dataset.column = slider.name.at(-1);
    this.slidersByName = Object.fromEntries(this.sliders.map((slider) => [slider.name, slider]));
    this.circle = Array.from({ length: LinearMap.CIRCLE_POINTS + 1 }, (_, index) => {
      const angle = (2 * Math.PI * index) / LinearMap.CIRCLE_POINTS;
      return [Math.cos(angle), Math.sin(angle)];
    });
    // When the sliders open away from the model's matrix, that matrix is the goal the student slides to.
    const entries = new Matrix2x2(...this.sliders.map((slider) => spec[slider.name]));
    this.target = spec.sliders.every((slider) => slider.default === spec[slider.name]) ? null : entries;
    // The window stays put as the student edits, so a growing or shrinking picture reads as one; it fits the target.
    const shown = this.target ? [this.matrix, this.target] : [this.matrix];
    const lengths = shown.flatMap((matrix) => this.circle.map((point) => Math.hypot(...matrix.apply(point))));
    const farthest = Math.max(...lengths);
    this.reach = Math.max(LinearMap.MIN_REACH, LinearMap.MARGIN * farthest);
    this.figure = new Figure(Viewport.around(this.reach, 16 / 9), spec.title, { fine: false, margins: false });
    this.goal = this.target ? this.goalView(this.target) : null;
    // On a hinting bot the student works the target out first: until then the figure shows no number.
    const unknown = this.target && spec.unknown;
    // Once right, the answer stays beside the same number for A: that is the exercise's readout.
    this.comparison = unknown ? new LinearMap.COMPARISONS[unknown](this.target, spec.labels) : null;
    this.prediction = unknown ? this.predictionFor(unknown, this.target) : null;
    this.readout = unknown ? null : Object.assign(document.createElement("div"), { className: "readout" });
    this.shown = new Set(this.prediction ? [] : LinearMap.NUMBERS);
    this.grips = LinearMap.COLUMNS.map(
      (_, column) =>
        new Grip(LinearMap.tipName(column), this.figure, {
          onDrag: (point) => this.dragTip(column, point),
          onStep: ([across, up]) => this.stepTip(column, across, up),
          onChange: () => this.draw(),
        }),
    );
    this.figure.onResize(() => this.draw());
  }

  /** How the slider `name` reads on the page: a12 as a₁₂. */
  static caption(name) {
    const [row, column] = [...name.slice(1)].map((digit) => LinearMap.SUBSCRIPTS[Number(digit) - 1]);
    return `a${row}${column}`;
  }

  /** The name of the arrow a column of A draws: Ae₁, then Ae₂. */
  static tipName(column) {
    return `Ae${LinearMap.SUBSCRIPTS[column]}`;
  }

  /** Where `matrix` sends e₁ and e₂: its two columns. */
  static tipsOf(matrix) {
    return [matrix.apply([1, 0]), matrix.apply([0, 1])];
  }

  /** A coordinate on the nearest stop a dragged tip can land on. */
  static toStop(value) {
    return Math.round(value * LinearMap.DRAG_STOPS) / LinearMap.DRAG_STOPS;
  }

  /** "A =", typeset, before a matrix written out. */
  static matrixName() {
    const name = Object.assign(document.createElement("span"), { className: "lhs" });
    name.append(Object.assign(document.createElement("i"), { textContent: "A" }), " =");
    return name;
  }

  /** The matrix as the sliders now stand, entries in the order a11, a12, a21, a22. */
  get matrix() {
    return new Matrix2x2(...this.sliders.map((slider) => slider.value));
  }

  /** Whether every slider stands on the target's entry. */
  get onTarget() {
    if (!this.target) return false;
    return this.sliders.every((slider) => Math.abs(slider.value - this.target[slider.name]) < Matrix2x2.TOLERANCE);
  }

  stage() {
    const { labels } = this.spec;
    const plot = Object.assign(document.createElement("div"), { className: "plot" });
    plot.append(this.figure.canvas, ...this.grips.map((grip) => grip.element));
    const entry = (text, swatch, dashed = false) => {
      const chip = Object.assign(document.createElement("span"), { className: "chip", textContent: text });
      chip.style.setProperty("--swatch", swatch);
      if (dashed) chip.dataset.dashed = "";
      return chip;
    };
    const legend = Object.assign(document.createElement("div"), { className: "legend" });
    legend.append(
      entry(LinearMap.tipName(0), `var(${Figure.PALETTE[0]})`),
      entry(LinearMap.tipName(1), `var(${Figure.PALETTE[1]})`),
      entry(labels.unit_circle, `var(${Figure.PALETTE[2]})`),
    );
    this.targetEntry = this.target ? entry(labels.target, "var(--ghost)", true) : null;
    this.eigenvectorsEntry = entry(labels.eigenvectors, "var(--muted)", true);
    const hint = Object.assign(document.createElement("span"), { className: "hint", textContent: labels.drag_hint });
    legend.append(...[this.targetEntry, this.eigenvectorsEntry].filter(Boolean), hint);
    const numbers = Object.assign(document.createElement("div"), { className: "numbers" });
    numbers.append(this.prediction ? this.prediction.element : this.readout);
    const stage = document.createElement("div");
    if (this.goal) stage.append(this.goal);
    stage.append(plot, legend, numbers);
    return stage;
  }

  /** The sliders inside the brackets of A, each where its entry sits. */
  controlsView(controls) {
    const matrix = Object.assign(document.createElement("div"), { className: "matrix" });
    matrix.append(LinearMap.matrixName(), controls);
    return matrix;
  }

  draw() {
    const { figure, matrix } = this;
    figure.viewport = Viewport.around(this.reach, figure.width / figure.height || 16 / 9);
    figure.clear();
    const reach = LinearMap.GRID_REACH;
    for (let line = -reach; line <= reach; line += 1) {
      figure.path([matrix.apply([line, -reach]), matrix.apply([line, reach])], "--mesh");
      figure.path([matrix.apply([-reach, line]), matrix.apply([reach, line])], "--mesh");
    }
    const tips = LinearMap.tipsOf(matrix);
    const [first, second] = tips;
    figure.fill([[0, 0], first, [first[0] + second[0], first[1] + second[1]], second], "--sheet");
    const onTarget = this.onTarget;
    if (this.target && !onTarget) this.drawTarget();
    const pairs = this.shown.has("eigenvalues") ? matrix.eigenpairs() : [];
    for (const { vector } of pairs) {
      const [across, up] = vector.map((part) => part * 2 * reach);
      figure.path([[-across, -up], [across, up]], "--muted", 1.5, true);
    }
    figure.line(this.circle.map((point) => matrix.apply(point)), 2, 2);
    tips.forEach((tip, column) => figure.arrow([0, 0], tip, Figure.PALETTE[column]));
    const names = tips.map((tip, column) => this.namePlace(tip, tips[1 - column]));
    // No axis number under a tip or its name: they are drawn over the numbers.
    figure.finish([...tips.map((tip) => figure.pixel(tip)), ...names]);
    tips.forEach((tip, column) => this.drawTip(tip, column, names[column]));
    this.grips.forEach((grip, column) => grip.place(tips[column]));
    if (this.comparison) this.comparison.update(matrix, onTarget);
    else this.readOut(this.readings(matrix.determinant, pairs));
    this.eigenvectorsEntry.hidden = !this.shown.has("eigenvalues");
    if (this.goal) {
      this.status.hidden = !onTarget;
      this.targetEntry.hidden = onTarget;
    }
  }

  /** Shows `readings` under the figure, one chip each. */
  readOut(readings) {
    const chip = (text) =>
      Object.assign(document.createElement("span"), { className: "reading-chip", textContent: text });
    this.readout.replaceChildren(...readings.map(chip));
    this.readout.hidden = readings.length === 0;
  }

  /** Where the target sends the circle and the basis, dashed, with a ring where each tip should land. */
  drawTarget() {
    const { figure, target } = this;
    figure.path(this.circle.map((point) => target.apply(point)), "--ghost", 1.5, true);
    LinearMap.tipsOf(target).forEach((tip, column) => {
      figure.arrow([0, 0], tip, "--ghost", 1.5, true);
      figure.dot(tip, Figure.PALETTE[column], 8, true);
    });
  }

  /** The handle on a tip, bigger while held or pointed at, and its name at the pixel `name`. */
  drawTip(tip, column, [nameAcross, nameDown]) {
    const { figure } = this;
    figure.dot(tip, Figure.PALETTE[column], this.grips[column].active ? 7.5 : 5.5);
    const font = Figure.font(13, 600);
    figure.write(LinearMap.tipName(column), nameAcross, nameDown, Figure.PALETTE[column], "center", font);
  }

  /** Where a tip's name goes: just past it, on the side away from the `other` tip. */
  namePlace(tip, other) {
    const { figure } = this;
    const [originAcross, originDown] = figure.pixel([0, 0]);
    const [across, down] = figure.pixel(tip);
    const length = Math.hypot(across - originAcross, down - originDown);
    const [along, fall] = length > 1 ? [(across - originAcross) / length, (down - originDown) / length] : [0.7, -0.7];
    // Which side of the arrow the other tip is on, from its offset along the arrow's normal.
    const [otherAcross, otherDown] = figure.pixel(other);
    const side = (otherAcross - originAcross) * -fall + (otherDown - originDown) * along > 0 ? -1 : 1;
    return [across + along * 10 - fall * side * 16, down + fall * 10 + along * side * 16];
  }

  /** Sets the column whose tip the student drags to `point`: on tenths, or on the target's tip once near it. */
  dragTip(column, point) {
    const goal = this.target && LinearMap.tipsOf(this.target)[column];
    const near = goal && Math.hypot(point[0] - goal[0], point[1] - goal[1]) < LinearMap.PULL;
    this.placeTip(column, near ? goal : point.map(LinearMap.toStop));
  }

  /** Moves the column's tip one stop `across` and `up` from where it stands. */
  stepTip(column, across, up) {
    const [tipAcross, tipUp] = LinearMap.tipsOf(this.matrix)[column];
    const moved = [tipAcross + across / LinearMap.DRAG_STOPS, tipUp + up / LinearMap.DRAG_STOPS];
    this.placeTip(column, moved.map(LinearMap.toStop));
  }

  /** Sets the column's two sliders so its tip stands on `point`, and redraws once. */
  placeTip(column, point) {
    LinearMap.COLUMNS[column].forEach((name, row) => this.slidersByName[name].place(point[row]));
    this.draw();
  }

  /** The line above the figure: the matrix to slide to, written out, and a mark once the sliders stand on it. */
  goalView({ a11, a12, a21, a22 }) {
    const { labels } = this.spec;
    const goal = Object.assign(document.createElement("div"), { className: "goal" });
    const prefix = Object.assign(document.createElement("span"), { textContent: labels.goal_prefix });
    const rows = [[a11, a12], [a21, a22]].map((row) => row.map((entry) => Slider.NUMBER.format(entry)));
    const matrix = Object.assign(document.createElement("span"), { className: "entries" });
    matrix.setAttribute("role", "img");
    matrix.setAttribute("aria-label", `[${rows.map((row) => `[${row.join(", ")}]`).join(", ")}]`);
    matrix.append(...rows.flat().map((entry) => Object.assign(document.createElement("span"), { textContent: entry })));
    this.status = Object.assign(document.createElement("span"), { className: "status", hidden: true });
    this.status.append(Icon.svg("check"), labels.on_target);
    goal.append(prefix, LinearMap.matrixName(), matrix, this.status);
    return goal;
  }

  /** What the student works out about the `target` before any number shows: its determinant or its eigenvalues. */
  predictionFor(unknown, target) {
    const { labels } = this.spec;
    const note = labels.reveal_note;
    const onRight = () => {
      this.shown = new Set(LinearMap.REVEALS[unknown]);
      this.draw();
    };
    const shared = { labels, note, answerView: this.comparison.element, onRight };
    if (unknown === "determinant") {
      const [prompt, nudge, answer] = [labels.determinant_prompt, labels.determinant_nudge, [target.determinant]];
      return new Prediction({ ...shared, prompt, nudge, symbol: "det A", fields: 1, none: null, answer });
    }
    const answer = [...new Set(target.eigenpairs().map(({ value }) => value))];
    const [prompt, nudge, none] = [labels.eigenvalues_prompt, labels.eigenvalues_nudge, labels.no_real_eigenvalue];
    return new Prediction({ ...shared, prompt, nudge, symbol: "λ", fields: 2, none, answer });
  }

  /** `value` with the speck rounding leaves of a zero, such as 1e-17 or -0, put back to 0. */
  static cleaned(value) {
    return Math.abs(value) < Matrix2x2.TOLERANCE ? 0 : value;
  }

  /** The real eigenvalues in `pairs` from the smallest, two that print alike counted once. */
  static eigenvalues(pairs) {
    const values = pairs.map(({ value }) => LinearMap.cleaned(value));
    const byPrint = new Map(values.map((value) => [Slider.NUMBER.format(value), value]));
    return [...byPrint.values()].sort((first, second) => first - second);
  }

  /** The numbers shown so far, one chip each: the determinant, then each real eigenvalue from the smallest. */
  readings(determinant, pairs) {
    const number = (value) => Slider.NUMBER.format(LinearMap.cleaned(value));
    const values = LinearMap.eigenvalues(pairs).map(number);
    // Two eigenvalues are told apart as λ₁ and λ₂, as the answer boxes name them; a repeated one is plain λ.
    const name = (position) => (values.length > 1 ? `λ${LinearMap.SUBSCRIPTS[position]}` : "λ");
    const parts = {
      determinant: [`det A = ${number(determinant)}`],
      eigenvalues: values.length
        ? values.map((value, position) => `${name(position)} = ${value}`)
        : [this.spec.labels.no_real_eigenvalue],
    };
    return LinearMap.NUMBERS.filter((part) => this.shown.has(part)).flatMap((part) => parts[part]);
  }
}
