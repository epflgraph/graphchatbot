/** Typeset maths for row reduction, on top of `Formula`: fractions, and rows by their names. */
class RowFormula extends Formula {
  /** `value` typeset: a whole number as it is, any other as numerator over denominator, a negative one led by a true minus sign. */
  static fraction(value) {
    const { numerator, denominator } = value.size;
    const digits = value.isWhole
      ? Formula.node("mn", String(numerator))
      : Formula.node("mfrac", Formula.node("mn", String(numerator)), Formula.node("mn", String(denominator)));
    return value.isNegative ? Formula.node("mrow", Formula.operator("−"), digits) : digits;
  }

  /** The name of the row at `position` from the top, typeset: R₁ for the first. */
  static row(position) {
    return Formula.subscript("R", position + 1);
  }

  /** `factor` times the row at `position`, typeset as its parts, a factor of 1 left unwritten: −3R₁, or R₁. */
  static multiple(factor, position) {
    const sign = factor.isNegative ? [Formula.operator("−")] : [];
    const size = factor.size.isOne ? [] : [RowFormula.fraction(factor.size)];
    return [...sign, ...size, RowFormula.row(position)];
  }
}

/** A row operation the student applies: each kind says what it makes of a matrix, and how it is written. */
class RowOperation {
  static SUBSCRIPTS = ["₁", "₂", "₃", "₄"];
  // The largest numerator or denominator a factor may have, in lowest terms: four digits on each side of its bar.
  static MAX_FACTOR_PART = 9999n;

  /** The name of the row at `position` from the top, in plain text: R₁ for the first. */
  static rowName(position) {
    return `R${RowOperation.SUBSCRIPTS[position]}`;
  }

  /** `factor` times the row at `position`, in plain text, a factor of 1 left unwritten: 3·R₁, or R₁. */
  static multipleName(factor, position) {
    return factor.isOne ? RowOperation.rowName(position) : `${factor}·${RowOperation.rowName(position)}`;
  }

  /** The label saying why the operation can't be applied; null when it can. */
  get refusal() {
    return null;
  }

  /** Whether the operation would leave the matrix as it is. */
  get changesNothing() {
    return false;
  }
}

/** Exchanges two rows. */
class RowSwap extends RowOperation {
  constructor(first, second) {
    super();
    Object.assign(this, { first, second });
  }

  appliedTo(matrix) {
    return matrix.swapped(this.first, this.second);
  }

  get changedRows() {
    return [this.first, this.second];
  }

  get formula() {
    return [RowFormula.row(this.first), Formula.operator("↔"), RowFormula.row(this.second)];
  }

  get text() {
    return `${RowOperation.rowName(this.first)} ↔ ${RowOperation.rowName(this.second)}`;
  }
}

/**
 * Replaces a row by a multiple of itself plus, optionally, a multiple of another row: R₂ ← a·R₂ + b·R₁. Multiplying a
 * row and adding a multiple of another to it are its two plain cases. A factor is null when the text typed is no number.
 */
class RowCombination extends RowOperation {
  constructor(row, factor, other = null, otherFactor = null) {
    super();
    Object.assign(this, { row, factor, other, otherFactor });
  }

  get refusal() {
    const factors = this.other === null ? [this.factor] : [this.factor, this.otherFactor];
    if (factors.some((factor) => !factor || factor.isZero)) return "factor_nudge";
    return factors.every((factor) => factor.fitsWithin(RowOperation.MAX_FACTOR_PART)) ? null : "factor_size_nudge";
  }

  /** Whether the step would leave the matrix as it is: the row times 1, with nothing added. */
  get changesNothing() {
    return Boolean(this.factor && this.factor.isOne) && this.other === null;
  }

  appliedTo(matrix) {
    const scaled = matrix.scaled(this.row, this.factor);
    return this.other === null ? scaled : scaled.combined(this.row, this.otherFactor, this.other);
  }

  get changedRows() {
    return [this.row];
  }

  /** The sign before the row added: a negative factor reads as a subtraction. */
  get sign() {
    return this.otherFactor.isNegative ? "−" : "+";
  }

  get formula() {
    const added = this.other === null ? [] : [Formula.operator(this.sign), ...RowFormula.multiple(this.otherFactor.size, this.other)];
    return [RowFormula.row(this.row), Formula.operator("←"), ...RowFormula.multiple(this.factor, this.row), ...added];
  }

  get text() {
    const added = this.other === null ? "" : ` ${this.sign} ${RowOperation.multipleName(this.otherFactor.size, this.other)}`;
    return `${RowOperation.rowName(this.row)} ← ${RowOperation.multipleName(this.factor, this.row)}${added}`;
  }
}

/**
 * The one sentence that spells a step, as it is written by hand: R₂ ← a·R₂ + b·R₁. The row it changes and that row's
 * factor come first; a multiple of another row joins by its button or by dropping a row on the one to change, and
 * leaves by its cross. An empty factor's box means 1.
 */
class CombinationPicker {
  static BLANK_FACTOR = new Fraction(1n);
  // The most characters a factor's box takes: enough for the longest factor a step accepts, -9999/9999.
  static MAX_TYPED = 10;
  // The row the sentence opens on: the second, with nothing added.
  static OPENING_ROW = 1;

  /**
   * `onApply` gets the step the sentence spells, and says whether it was applied; `onChange` hears of every change
   * to the sentence, so the figure can preview the step.
   */
  constructor(rowCount, labels, onApply, onChange) {
    Object.assign(this, { rowCount, onApply, onChange });
    this.rowSelect = CombinationPicker.rowSelect(rowCount, labels.changed_row_label);
    this.otherSelect = CombinationPicker.rowSelect(rowCount, labels.other_row_label);
    this.factorBox = this.box(labels.factor_label);
    this.otherFactorBox = this.box(labels.factor_label);
    // The row being changed, named again where the step reads it.
    this.rowAgain = Object.assign(document.createElement("span"), { className: "row-again" });
    this.rowSelect.addEventListener("change", () => this.changed());
    this.otherSelect.addEventListener("change", () => this.changed());
    const removeButton = Icon.button("close", labels.remove_term);
    removeButton.addEventListener("click", () => this.removeTerm());
    this.term = Object.assign(document.createElement("span"), { className: "term" });
    this.term.append(CombinationPicker.sign("+"), this.otherFactorBox, CombinationPicker.sign("·"), this.otherSelect, removeButton);
    this.addButton = Object.assign(document.createElement("button"), { type: "button", className: "add-term" });
    this.addButton.append(Icon.svg("plus"), labels.add_button);
    this.addButton.addEventListener("click", () => this.addTerm(this.firstOtherRow(), { focus: true }));
    this.applyButton = Object.assign(document.createElement("button"), {
      type: "button",
      className: "check",
      textContent: labels.apply_button,
    });
    this.applyButton.addEventListener("click", () => this.apply());
    const own = [this.rowSelect, CombinationPicker.sign("←"), this.factorBox, CombinationPicker.sign("·"), this.rowAgain];
    this.element = Object.assign(document.createElement("div"), { className: "sentence" });
    this.element.append(...own, this.term, this.addButton, this.applyButton);
    this.reset();
  }

  /** A select of every row by name. */
  static rowSelect(rowCount, label) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", label);
    for (let position = 0; position < rowCount; position += 1) {
      const name = RowOperation.rowName(position);
      select.append(Object.assign(document.createElement("option"), { value: String(position), textContent: name }));
    }
    return select;
  }

  static sign(text) {
    return Object.assign(document.createElement("span"), { className: "sign", textContent: text });
  }

  /** A factor's box: empty, it means 1; Enter applies the step. It asks for the full keyboard: a phone's decimal pad
   * has no minus or slash, which most factors need. */
  box(label) {
    const box = Object.assign(document.createElement("input"), {
      type: "text",
      size: 5,
      maxLength: CombinationPicker.MAX_TYPED,
      placeholder: CombinationPicker.BLANK_FACTOR.toString(),
    });
    box.setAttribute("aria-label", label);
    box.addEventListener("input", () => this.changed());
    box.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      this.apply();
    });
    return box;
  }

  /** The number in `box`, 1 when it is empty, null when its text is no number. */
  static read(box) {
    const typed = box.value.trim();
    return typed ? Fraction.parse(typed) : CombinationPicker.BLANK_FACTOR;
  }

  get row() {
    return Number(this.rowSelect.value);
  }

  get hasTerm() {
    return !this.term.hidden;
  }

  /** The step the sentence now spells. */
  get operation() {
    const factor = CombinationPicker.read(this.factorBox);
    if (!this.hasTerm) return new RowCombination(this.row, factor);
    return new RowCombination(this.row, factor, Number(this.otherSelect.value), CombinationPicker.read(this.otherFactorBox));
  }

  /** The first row other than the one the sentence changes. */
  firstOtherRow() {
    return this.row === 0 ? 1 : 0;
  }

  /** Adds a multiple of the row at `other` to the sentence, its factor's box empty, and focused when `focus` is set. */
  addTerm(other, { focus = false } = {}) {
    this.otherSelect.value = String(other);
    this.otherFactorBox.value = "";
    this.term.hidden = false;
    this.addButton.hidden = true;
    this.changed();
    if (focus) this.otherFactorBox.focus();
  }

  removeTerm() {
    this.term.hidden = true;
    this.addButton.hidden = false;
    this.changed();
    this.addButton.focus();
  }

  /** Sets the sentence to add a multiple of the row at `other` to the row at `row`, waiting for its factor. */
  setUp(row, other) {
    this.rowSelect.value = String(row);
    this.factorBox.value = "";
    this.addTerm(other);
    this.otherFactorBox.dataset.awaiting = "";
    this.otherFactorBox.focus();
  }

  /** Makes the row at `row` the one the step changes. */
  setRow(row) {
    this.rowSelect.value = String(row);
    this.changed();
  }

  /** A change the student made: the sentence is kept whole, and the figure hears of it. */
  changed() {
    delete this.otherFactorBox.dataset.awaiting;
    this.refresh();
    this.onChange();
  }

  /** Keeps the sentence whole: the added row is never the changed one, the row is named again, and Apply waits for a
   * step that changes something. */
  refresh() {
    if (Number(this.otherSelect.value) === this.row) this.otherSelect.value = String(this.firstOtherRow());
    for (const option of this.otherSelect.options) option.disabled = Number(option.value) === this.row;
    this.rowAgain.textContent = RowOperation.rowName(this.row);
    this.applyButton.disabled = this.operation.changesNothing;
  }

  /** Hands the step over; once it is applied, clears the sentence and tells of the change. */
  apply() {
    if (!this.onApply(this.operation)) return;
    this.clear();
    this.onChange();
  }

  /** Empties the factors' boxes and drops the added row, keeping the row to change. */
  clear() {
    this.factorBox.value = "";
    this.term.hidden = true;
    this.addButton.hidden = false;
    this.refresh();
  }

  /** Puts the sentence back as it opened. */
  reset() {
    this.rowSelect.value = String(CombinationPicker.OPENING_ROW);
    this.clear();
  }
}

/** The steps taken, each with the matrix it gave, and where the student stands among them: undo and redo walk back
 * and forth, and a new step drops the steps undone after it. */
class StepHistory {
  constructor(opening) {
    this.opening = opening;
    this.clear();
  }

  clear() {
    this.steps = [];
    this.position = 0;
  }

  /** The matrix where the student stands. */
  get matrix() {
    return this.position ? this.steps[this.position - 1].matrix : this.opening;
  }

  /** The steps that led to where the student stands. */
  get applied() {
    return this.steps.slice(0, this.position);
  }

  /** Every matrix in order, the opening one first, the ones past an undo included. */
  get matrices() {
    return [this.opening, ...this.steps.map(({ matrix }) => matrix)];
  }

  get canUndo() {
    return this.position > 0;
  }

  get canRedo() {
    return this.position < this.steps.length;
  }

  push(operation) {
    this.steps = [...this.applied, { operation, matrix: operation.appliedTo(this.matrix) }];
    this.position = this.steps.length;
  }

  goTo(position) {
    this.position = position;
  }
}

/**
 * A row dragged by its name onto another row: dropped on that row's name, the two swap; dropped on its entries, a
 * multiple of the dragged row is added to it. A press that never moves is a tap on the row.
 */
class RowDrag {
  // How far, in pixels, a press moves before it counts as a drag.
  static THRESHOLD = 5;

  /** `onDrop(source, target, zone)` and `onTap(row)` act; `onTarget(source, target)` hears where a drop would land. */
  constructor(table, { onDrop, onTap, onTarget }) {
    Object.assign(this, { table, onDrop, onTap, onTarget });
    this.drag = null;
  }

  /** Lets the student drag the row at `row` by `grip`. */
  attach(grip, row) {
    grip.addEventListener("pointerdown", (event) => this.start(event, grip, row));
  }

  /** Starts dragging the row at `row` by `grip`, unless a drag is already under way: one pointer moves one row. */
  start(event, grip, row) {
    if (event.button > 0 || this.drag) return;
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    // Only the pointer that pressed moves the row; another one passing over the grip does nothing.
    const own = (handle) => (other) => other.pointerId === event.pointerId && handle(other);
    // A release ends the drag before the grip loses the pointer; losing it any other way cancels the drag, so the row
    // is never left hanging.
    const listeners = {
      pointermove: own((moved) => this.move(moved)),
      pointerup: own(() => this.end(true)),
      pointercancel: own(() => this.end(false)),
      lostpointercapture: own(() => this.end(false)),
    };
    for (const [type, listener] of Object.entries(listeners)) grip.addEventListener(type, listener);
    const release = () => {
      for (const [type, listener] of Object.entries(listeners)) grip.removeEventListener(type, listener);
    };
    this.drag = { row, release, x: event.clientX, y: event.clientY, moved: false, target: null };
  }

  move(event) {
    const { drag } = this;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < RowDrag.THRESHOLD) return;
    if (!drag.moved) {
      drag.moved = true;
      this.table.dataset.dragging = "";
      this.mark("dragged", drag.row, "");
    }
    const target = this.targetAt(event.clientX, event.clientY);
    if (!RowDrag.same(target, drag.target)) this.showTarget(target);
  }

  /** Lights up the row a drop would act on. */
  showTarget(target) {
    const { drag } = this;
    if (drag.target) this.mark("drop", drag.target.row, null);
    drag.target = target;
    if (target) this.mark("drop", target.row, target.zone);
    this.onTarget(drag.row, target);
  }

  /** Lets go of the row: dropped, it acts where it landed, or is a tap if it never moved; cancelled, it does nothing. */
  end(dropped) {
    const { drag } = this;
    this.stop();
    if (!dropped) return;
    if (!drag.moved) this.onTap(drag.row);
    else if (drag.target) this.onDrop(drag.row, drag.target.row, drag.target.zone);
  }

  /**
   * Ends the drag under way, if any, without acting: its listeners go, and so do its marks on the table. A redraw
   * calls it first, since rebuilding the cells replaces the grip that holds the pointer, whose release never comes.
   */
  stop() {
    const { drag } = this;
    if (!drag) return;
    this.drag = null;
    drag.release();
    delete this.table.dataset.dragging;
    this.mark("dragged", drag.row, null);
    if (drag.target) this.mark("drop", drag.target.row, null);
    this.onTarget(drag.row, null);
  }

  /** The row under the point (`x`, `y`) other than the dragged one, and whether the point is on its name or entries. */
  targetAt(x, y) {
    const under = document.elementFromPoint(x, y);
    const cell = under && under.closest("[data-row]");
    if (!cell || !this.table.contains(cell)) return null;
    const row = Number(cell.dataset.row);
    if (row === this.drag.row) return null;
    return { row, zone: cell.classList.contains("row-name") ? "swap" : "add" };
  }

  /** Sets the data attribute `name` to `value` on every cell of the row at `row`, or removes it when `value` is null. */
  mark(name, row, value) {
    for (const cell of this.table.children) {
      if (Number(cell.dataset.row) !== row) continue;
      if (value === null) delete cell.dataset[name];
      else cell.dataset[name] = value;
    }
  }

  static same(first, second) {
    return first === second || Boolean(first && second && first.row === second.row && first.zone === second.zone);
  }
}

/** A matrix the student reduces by rows: they spell out each operation, and the page applies it in exact fractions. */
class RowReduction extends Widget {
  // For each form the student can be asked to reach: the label that states it, whether it is the reduced one, and the
  // label that says a checked matrix reached it.
  static GOALS = {
    echelon: { label: "echelon_goal", reduced: false, reached: "echelon_reached" },
    reduced_echelon: { label: "reduced_echelon_goal", reduced: true, reached: "reduced_reached" },
  };
  // For each rule of the forms a matrix can break, the labels of: the form a matrix that breaks it misses, the nudge the
  // page shows, and what is wrong in the row that breaks it, which the ask text states. Each fault ends on the row it is
  // broken against, when there is one, so the ask text names that row right after it.
  static RULES = {
    zero_row_above: { missed: "echelon_missed", nudge: "zero_row_nudge", fault: "zero_row_fault" },
    leading_entry_order: { missed: "echelon_missed", nudge: "leading_order_nudge", fault: "leading_order_fault" },
    leading_entry_not_one: { missed: "reduced_missed", nudge: "leading_one_nudge", fault: "leading_one_fault" },
    leading_column_not_clear: { missed: "reduced_missed", nudge: "leading_column_nudge", fault: "leading_column_fault" },
  };
  // The largest numerator or denominator an entry may reach, in lowest terms; a step past it is refused.
  static MAX_ENTRY_PART = 999999n;
  // The refusals the sentence shows as it is typed: a size only grows as digits are typed, so they never flicker.
  static LIVE_REFUSALS = new Set(["factor_size_nudge", "entry_size_nudge"]);
  // How swapped rows slide to their places: an easing that never overshoots.
  static SLIDE = { duration: 380, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" };

  constructor(spec) {
    super(spec);
    const { labels } = spec;
    this.history = new StepHistory(FractionMatrix.of(spec.entries, spec.columns));
    // How many columns stand left of the bar, which is only drawn: the check reads every column.
    this.leftWidth = spec.columns - spec.right_hand_side_columns;
    this.goal = RowReduction.GOALS[spec.goal];
    // Whether the matrix was checked since it last changed, and the rule it then broke, if any.
    this.checked = false;
    this.broken = null;
    // The operation the controls spell, shown on the matrix before it is applied; null when there is none to show.
    this.pending = null;
    // The step just applied, with the matrix before it, for the next draw to show what it changed; null otherwise.
    this.lastChange = null;
    this.picker = new CombinationPicker(
      spec.rows,
      labels,
      (operation) => this.apply(operation),
      () => this.preview(),
    );
    this.table = Object.assign(document.createElement("div"), { className: "matrix-table" });
    this.table.style.setProperty("--columns", spec.columns);
    this.drag = new RowDrag(this.table, {
      onDrop: (source, target, zone) => this.dropped(source, target, zone),
      onTap: (row) => this.picker.setRow(row),
      onTarget: (source, target) => this.showDropNote(source, target),
    });
    // Beside each row, as on paper: the step that made it, the step about to change it, or what a drop would do.
    this.notes = [];
    this.checkButton = Object.assign(document.createElement("button"), {
      type: "button",
      className: "check",
      textContent: labels.check,
    });
    this.checkButton.addEventListener("click", () => this.check());
    this.reachedBadge = Object.assign(document.createElement("span"), { className: "status" });
    this.reachedBadge.append(Icon.svg("check"), labels.goal_reached);
    this.checkFeedback = Object.assign(document.createElement("p"), { className: "feedback" });
    this.tip = Object.assign(document.createElement("p"), { className: "tip" });
    this.tip.append(Icon.svg("grip"), labels.drag_hint);
    this.refusalLine = Object.assign(document.createElement("p"), { className: "feedback" });
    this.chain = Object.assign(document.createElement("div"), { className: "chain" });
    this.undoButton = Icon.button("undo", labels.undo);
    this.undoButton.addEventListener("click", () => this.undo());
    this.redoButton = Icon.button("redo", labels.redo);
    this.redoButton.addEventListener("click", () => this.redo());
    this.historyView = Object.assign(document.createElement("div"), { className: "history" });
    this.historyView.append(this.chain, this.undoButton, this.redoButton);
    document.addEventListener("keydown", (event) => this.shortcut(event));
  }

  /** The matrix as it now stands. */
  get matrix() {
    return this.history.matrix;
  }

  /** Whether the last check found the matrix in the form asked for. */
  get inGoalForm() {
    return this.checked && !this.broken;
  }

  stage() {
    const goalLine = Object.assign(document.createElement("div"), { className: "goal" });
    goalLine.append(this.spec.labels[this.goal.label], this.checkButton, this.reachedBadge);
    const stage = document.createElement("div");
    stage.append(goalLine, this.table, this.checkFeedback, this.tip);
    return stage;
  }

  /** The operation's controls, then the way the matrix went. */
  controlsView(controls) {
    controls.append(this.picker.element, this.refusalLine, this.historyView);
    return controls;
  }

  /** Why `operation` can't be applied to the matrix as it stands, as a label's name; null when it can. */
  refusalOf(operation) {
    if (operation.refusal) return operation.refusal;
    return operation.appliedTo(this.matrix).fitsWithin(RowReduction.MAX_ENTRY_PART) ? null : "entry_size_nudge";
  }

  /**
   * Applies `operation` when it can be, or says why not; true when it was applied. It draws nothing: the caller then
   * previews the sentence on the matrix the step made, which draws it once.
   */
  apply(operation) {
    if (operation.changesNothing) return false;
    const refusal = this.refusalOf(operation);
    this.refusalLine.textContent = refusal ? this.spec.labels[refusal] : "";
    if (refusal) return false;
    this.lastChange = { operation, before: this.matrix };
    this.history.push(operation);
    this.forgetCheck();
    return true;
  }

  /** The arrow keys on a row's handle swap that row with the one above or below, and keep the handle on it. */
  moveByKey(event, row) {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    const target = row + (step ?? 0);
    if (!step || target < 0 || target >= this.spec.rows) return;
    event.preventDefault();
    if (!this.swap(row, target)) return;
    this.handles[target].focus();
  }

  /** A row dropped on another: a swap applies at once, an addition waits for its factor. */
  dropped(source, target, zone) {
    if (zone === "swap") this.swap(source, target);
    else this.picker.setUp(target, source);
  }

  /** Swaps the rows at `first` and `second`, and previews on the swapped matrix the sentence, which a swap keeps. */
  swap(first, second) {
    if (!this.apply(new RowSwap(first, second))) return false;
    this.preview();
    return true;
  }

  /** Writes beside the row a drop would act on what the drop would do there. */
  showDropNote(source, target) {
    for (const note of this.notes) note.drop.replaceChildren();
    if (target) this.notes[target.row].drop.append(Formula.math(...RowReduction.dropFormula(source, target.row, target.zone)));
  }

  /** The operation a drop would make, typeset, an empty box for the factor still to type. */
  static dropFormula(source, target, zone) {
    if (zone === "swap") return new RowSwap(source, target).formula;
    const sum = [Formula.operator("+"), Formula.node("mi", "□"), Formula.operator("·"), RowFormula.row(source)];
    return [RowFormula.row(target), Formula.operator("←"), RowFormula.row(target), ...sum];
  }

  /**
   * Shows on the matrix what the step the sentence spells would make of it, and draws. A refusal from an earlier Apply
   * goes, since it answered the sentence or the matrix as they were; one that the step's size meets now shows.
   */
  preview() {
    const { operation } = this.picker;
    const refusal = this.refusalOf(operation);
    this.pending = refusal || operation.changesNothing ? null : operation;
    const live = RowReduction.LIVE_REFUSALS.has(refusal);
    this.refusalLine.textContent = live ? this.spec.labels[refusal] : "";
    this.picker.applyButton.disabled = operation.changesNothing || live;
    this.draw();
  }

  undo() {
    if (this.history.canUndo) this.moveTo(this.history.position - 1);
  }

  redo() {
    if (this.history.canRedo) this.moveTo(this.history.position + 1);
  }

  /** Goes back or forth to the matrix after the first `position` steps, and previews the sentence on it. */
  moveTo(position) {
    if (position === this.history.position) return;
    this.history.goTo(position);
    this.forgetCheck();
    this.preview();
  }

  /** Ctrl+Z undoes and Ctrl+Shift+Z redoes, anywhere but in the factor's box, which keeps them for its text. */
  shortcut(event) {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z" || event.target.tagName === "INPUT") return;
    event.preventDefault();
    if (event.shiftKey) this.redo();
    else this.undo();
  }

  /** Puts the matrix and the controls back as they opened. */
  reset() {
    this.history.clear();
    this.picker.reset();
    this.forgetCheck();
    this.preview();
  }

  /** Tells whether the matrix is in the form asked for, and marks the first row that breaks a rule of it. */
  check() {
    this.broken = this.matrix.brokenRule(this.goal.reduced);
    this.checked = true;
    this.preview();
  }

  /** Drops the last check's verdict, which the matrix has outgrown. */
  forgetCheck() {
    this.checked = false;
    this.broken = null;
  }

  /** The steps taken, the matrix they gave, then what a check of that matrix found, if there was one. */
  details() {
    const steps = this.history.applied.map(({ operation }) => operation.text);
    return [...steps, this.matrix.text(this.leftWidth), ...(this.checked ? [this.verdict] : [])];
  }

  /**
   * What the last check found, for the ask text: the form asked for; how far the matrix got, the form it misses or the
   * goal it reached; the row that breaks a rule, with what is wrong in it; then each row's first nonzero entry, so the
   * bot reads the staircase as the page does instead of working it out from the steps.
   */
  get verdict() {
    const { labels } = this.spec;
    const sentences = [labels[this.goal.label], `${labels.check_heading}: ${labels[this.outcome]}.`];
    if (this.broken) sentences.push(`${RowOperation.rowName(this.broken.row)}: ${this.fault}.`);
    sentences.push(`${labels.first_entries_heading}: ${this.firstEntries().join("; ")}.`);
    return sentences.join(" ");
  }

  /** The rule the last check found broken, from `RULES`; null when the matrix reached the goal. */
  get rule() {
    return this.broken && RowReduction.RULES[this.broken.rule];
  }

  /** What is wrong in the row the last check names, then the row it is broken against when there is one: `… above (R₂)`. */
  get fault() {
    const { labels } = this.spec;
    const { against } = this.broken;
    const fault = labels[this.rule.fault];
    return against === null ? fault : `${fault} (${RowOperation.rowName(against)})`;
  }

  /** The label of how far the checked matrix got: the form it misses, or the goal it reached. */
  get outcome() {
    return this.rule ? this.rule.missed : this.goal.reached;
  }

  /** Each row's first nonzero entry and its column, as the check reads them: `R₁: 1 (column 1)`, or `R₃: none`. */
  firstEntries() {
    const { labels } = this.spec;
    return this.matrix.leadingColumns().map((column, row) => {
      const entry = column === null ? labels.no_entry : `${this.matrix.rows[row][column]} (${labels.column} ${column + 1})`;
      return `${RowOperation.rowName(row)}: ${entry}`;
    });
  }

  draw() {
    this.drag.stop();
    const { labels } = this.spec;
    const rowTops = this.lastChange ? this.rowTops() : null;
    const leading = this.inGoalForm ? this.matrix.leadingColumns() : null;
    const next = this.pending && this.pending.appliedTo(this.matrix);
    const previewed = new Set(this.pending ? this.pending.changedRows : []);
    const made = this.history.applied.at(-1);
    this.notes = [];
    this.handles = [];
    this.table.replaceChildren(
      ...this.matrix.rows.flatMap((entries, row) =>
        this.rowView(entries, row, { leading, next: previewed.has(row) ? next.rows[row] : null }),
      ),
    );
    this.writeNote(this.pending, "pending") || this.writeNote(made && made.operation, "made");
    if (this.lastChange) this.showChange(this.lastChange, rowTops);
    this.lastChange = null;
    this.checkButton.hidden = this.inGoalForm;
    this.reachedBadge.hidden = !this.inGoalForm;
    this.checkFeedback.textContent = this.rule ? labels[this.rule.nudge] : "";
    this.tip.hidden = this.history.steps.length > 0;
    this.drawChain();
    this.undoButton.disabled = !this.history.canUndo;
    this.redoButton.disabled = !this.history.canRedo;
    this.historyView.hidden = !this.history.steps.length;
  }

  /**
   * The cells of the row at `row`: its name, which drags it, then its entries. Each leading entry is marked, with the
   * staircase of the form, once a check finds it reached; a row the pending operation would change shows what it
   * would become.
   */
  rowView(entries, row, { leading, next }) {
    const name = Object.assign(document.createElement("button"), {
      type: "button",
      className: "row-name",
      title: this.spec.labels.row_handle,
    });
    name.setAttribute("aria-label", `${RowOperation.rowName(row)}: ${this.spec.labels.row_handle}`);
    name.append(Icon.svg("grip"), Formula.math(RowFormula.row(row)));
    name.addEventListener("keydown", (event) => this.moveByKey(event, row));
    this.drag.attach(name, row);
    this.handles[row] = name;
    const cells = entries.map((entry, column) => {
      const cell = Object.assign(document.createElement("span"), { className: "entry" });
      cell.dataset.edges = this.edges(row, column).join(" ");
      cell.dataset.column = String(column);
      const shown = next ? next[column] : entry;
      if (shown.isZero) cell.dataset.zero = "";
      if (leading && !next) this.markStaircase(cell, row, column, leading);
      if (next && next[column].toString() !== entry.toString()) cell.dataset.next = "";
      cell.append(Formula.math(RowFormula.fraction(shown)));
      return cell;
    });
    const note = Object.assign(document.createElement("span"), { className: "row-note" });
    const step = Object.assign(document.createElement("span"), { className: "step-note" });
    const drop = Object.assign(document.createElement("span"), { className: "drop-note" });
    note.append(step, drop);
    this.notes.push({ step, drop });
    if (next) for (const cell of [name, ...cells]) cell.dataset.preview = "";
    if (this.broken && this.broken.row === row && !next) for (const cell of cells) cell.dataset.flagged = "";
    for (const cell of [name, ...cells, note]) cell.dataset.row = String(row);
    return [name, ...cells, note];
  }

  /** Writes `operation` beside the first row it changes, as `kind` ("pending" or "made"); false when there is none. */
  writeNote(operation, kind) {
    if (!operation) return false;
    const { step } = this.notes[Math.min(...operation.changedRows)];
    step.append(Formula.math(...operation.formula));
    step.dataset.kind = kind;
    if (kind === "made" && this.lastChange) step.dataset.fresh = "";
    return true;
  }

  /** Marks the leading entry and, on the sides where it runs, the staircase that parts the zeros from the rest. */
  markStaircase(cell, row, column, leading) {
    // A row of zeros has no leading entry: the step above it runs to the matrix's right edge.
    const start = (position) => leading[position] ?? this.spec.columns;
    const sides = [];
    if (column === leading[row]) {
      cell.dataset.leading = "";
      sides.push("left");
    }
    if (row > 0 && column < start(row) && column >= start(row - 1)) sides.push("top");
    // The bottom row's leading entry gets its tread too, as every step above it does from the row below.
    if (column === leading[row] && row === this.spec.rows - 1) sides.push("bottom");
    if (!sides.length) return;
    cell.dataset.stair = sides.join(" ");
    cell.style.setProperty("--order", row);
  }

  /** Where each row's name sits down the page, by row; read before a redraw, so a swap can slide its rows. */
  rowTops() {
    const tops = new Map();
    for (const cell of this.table.children) {
      if (cell.className === "row-name") tops.set(Number(cell.dataset.row), cell.getBoundingClientRect().top);
    }
    return tops;
  }

  /** Shows what the step just applied changed: swapped rows slide to their places, changed entries settle in. */
  showChange({ operation, before }, rowTops) {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const swap = operation instanceof RowSwap;
    const newTops = swap ? this.rowTops() : null;
    for (const cell of this.table.children) {
      const row = Number(cell.dataset.row);
      if (!operation.changedRows.includes(row)) continue;
      if (swap) {
        const from = row === operation.first ? operation.second : operation.first;
        const shift = rowTops.get(from) - newTops.get(row);
        if (!still) cell.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], RowReduction.SLIDE);
        continue;
      }
      if (cell.className !== "entry") continue;
      const column = Number(cell.dataset.column);
      const [old, now] = [before.rows[row][column], this.matrix.rows[row][column]];
      if (old.toString() === now.toString()) continue;
      cell.dataset.changed = "";
      if (now.isZero) cell.dataset.cleared = "";
    }
  }

  /** The way the matrix went, as on paper: each matrix, linked to the next by the step between them. */
  drawChain() {
    const { matrices, steps, position } = this.history;
    const parts = matrices.flatMap((matrix, index) => {
      const state = Object.assign(document.createElement("button"), { type: "button", className: "state" });
      state.append(Formula.math(this.miniMatrix(matrix)));
      state.addEventListener("click", () => this.moveTo(index));
      if (index === position) state.setAttribute("aria-current", "step");
      if (index > position) state.dataset.future = "";
      if (!index) return [state];
      const link = Object.assign(document.createElement("span"), { className: "link" });
      const tilde = Object.assign(document.createElement("span"), { className: "tilde", textContent: "∼" });
      link.append(Formula.math(...steps[index - 1].operation.formula), tilde);
      if (index > position) link.dataset.future = "";
      return [link, state];
    });
    this.chain.replaceChildren(...parts);
    if (position === steps.length) this.chain.scrollLeft = this.chain.scrollWidth;
  }

  /** `matrix` small, between brackets, with its bar. */
  miniMatrix(matrix) {
    const rows = matrix.rows.map((entries) =>
      Formula.node(
        "mtr",
        ...entries.map((entry, column) => {
          const cell = Formula.node("mtd", RowFormula.fraction(entry));
          if (column === this.leftWidth) cell.setAttribute("class", "bar");
          if (entry.isZero) cell.setAttribute("class", `${cell.getAttribute("class") || ""} zero`.trim());
          return cell;
        }),
      ),
    );
    return Formula.node("mrow", Formula.operator("["), Formula.node("mtable", ...rows), Formula.operator("]"));
  }

  /** The sides of the matrix the entry at (`row`, `column`) lies on, and "bar" when the bar stands on its left. */
  edges(row, column) {
    const { rows, columns } = this.spec;
    const sides = { top: row === 0, bottom: row === rows - 1, left: column === 0, right: column === columns - 1 };
    const bar = column === this.leftWidth ? ["bar"] : [];
    return [...Object.keys(sides).filter((side) => sides[side]), ...bar];
  }
}
