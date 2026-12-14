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
}

/** Exchanges two rows. */
class RowSwap extends RowOperation {
  constructor(first, second) {
    super();
    Object.assign(this, { first, second });
  }

  get refusal() {
    return this.first === this.second ? "same_row_nudge" : null;
  }

  appliedTo(matrix) {
    return matrix.swapped(this.first, this.second);
  }

  get formula() {
    return [RowFormula.row(this.first), Formula.operator("↔"), RowFormula.row(this.second)];
  }

  get text() {
    return `${RowOperation.rowName(this.first)} ↔ ${RowOperation.rowName(this.second)}`;
  }
}

/** Multiplies a row by a factor other than 0; the factor is null when the student typed no number. */
class RowScaling extends RowOperation {
  constructor(row, factor) {
    super();
    Object.assign(this, { row, factor });
  }

  get refusal() {
    return !this.factor || this.factor.isZero ? "factor_nudge" : null;
  }

  appliedTo(matrix) {
    return matrix.scaled(this.row, this.factor);
  }

  get formula() {
    return [RowFormula.row(this.row), Formula.operator("←"), ...RowFormula.multiple(this.factor, this.row)];
  }

  get text() {
    return `${RowOperation.rowName(this.row)} ← ${RowOperation.multipleName(this.factor, this.row)}`;
  }
}

/** Adds a multiple of another row to a row; the factor is null when the student typed no number. */
class RowAddition extends RowOperation {
  constructor(row, factor, other) {
    super();
    Object.assign(this, { row, factor, other });
  }

  get refusal() {
    if (this.row === this.other) return "same_row_nudge";
    return !this.factor || this.factor.isZero ? "factor_nudge" : null;
  }

  appliedTo(matrix) {
    return matrix.combined(this.row, this.factor, this.other);
  }

  /** The sign between the row and what is added to it: a negative factor reads as a subtraction. */
  get sign() {
    return this.factor.isNegative ? "−" : "+";
  }

  get formula() {
    const added = RowFormula.multiple(this.factor.size, this.other);
    return [RowFormula.row(this.row), Formula.operator("←"), RowFormula.row(this.row), Formula.operator(this.sign), ...added];
  }

  get text() {
    const added = RowOperation.multipleName(this.factor.size, this.other);
    return `${RowOperation.rowName(this.row)} ← ${RowOperation.rowName(this.row)} ${this.sign} ${added}`;
  }
}

/** The controls that spell out one row operation: its kind, its rows and its factor, then a button to apply it. */
class OperationPicker {
  // For each kind of operation: its button's label, its controls in the order they read, and the operation they spell.
  static KINDS = {
    swap: {
      button: "swap_button",
      sentence: ({ row, other }) => [row, "↔", other],
      operation: ({ row, other }) => new RowSwap(row, other),
    },
    scale: {
      button: "scale_button",
      sentence: ({ row, factor, rowAgain }) => [row, "←", factor, "·", rowAgain],
      operation: ({ row, factor }) => new RowScaling(row, factor),
    },
    add: {
      button: "add_button",
      sentence: ({ row, rowAgain, factor, other }) => [row, "←", rowAgain, "+", factor, "·", other],
      operation: ({ row, factor, other }) => new RowAddition(row, factor, other),
    },
  };
  // What the controls open on: adding to the second row a multiple of the first.
  static OPENING = { kind: "add", row: 1, other: 0 };

  /**
   * `onApply` gets the operation the controls spell, and says whether it was applied; `onChange` hears of every change
   * the student makes to the controls.
   */
  constructor(rowCount, labels, onApply, onChange) {
    Object.assign(this, { onApply, onChange });
    this.controls = {
      row: OperationPicker.rowSelect(rowCount, OperationPicker.OPENING.row, labels.changed_row_label),
      other: OperationPicker.rowSelect(rowCount, OperationPicker.OPENING.other, labels.other_row_label),
      // The full keyboard: a phone's decimal pad has no minus or slash, which most factors need.
      factor: Object.assign(document.createElement("input"), { type: "text", size: 5 }),
      // The row being changed, named again where the operation reads it.
      rowAgain: Object.assign(document.createElement("span"), { className: "row-again" }),
    };
    this.controls.factor.setAttribute("aria-label", labels.factor_label);
    this.controls.row.addEventListener("change", () => {
      this.showRowAgain();
      this.onChange();
    });
    this.controls.other.addEventListener("change", () => this.onChange());
    this.controls.factor.addEventListener("input", () => this.onChange());
    this.controls.factor.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      this.apply();
    });
    this.applyButton = Object.assign(document.createElement("button"), {
      type: "button",
      className: "check",
      textContent: labels.apply_button,
    });
    this.applyButton.addEventListener("click", () => this.apply());
    this.kindButtons = Object.fromEntries(
      Object.entries(OperationPicker.KINDS).map(([kind, { button }]) => [kind, this.kindButton(kind, labels[button])]),
    );
    const kinds = Object.assign(document.createElement("div"), { className: "kinds" });
    kinds.append(...Object.values(this.kindButtons));
    this.sentence = Object.assign(document.createElement("div"), { className: "sentence" });
    this.element = Object.assign(document.createElement("div"), { className: "operation" });
    this.element.append(kinds, this.sentence);
    this.showRowAgain();
    this.show(OperationPicker.OPENING.kind);
  }

  /** A select of every row by name, opening on the row at `opening`. */
  static rowSelect(rowCount, opening, label) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", label);
    for (let position = 0; position < rowCount; position += 1) {
      const name = RowOperation.rowName(position);
      select.append(Object.assign(document.createElement("option"), { value: String(position), textContent: name }));
    }
    select.value = String(opening);
    return select;
  }

  kindButton(kind, label) {
    const button = Object.assign(document.createElement("button"), { type: "button", className: "kind", textContent: label });
    button.addEventListener("click", () => this.choose(kind));
    return button;
  }

  /** The operation the controls now spell. */
  get operation() {
    const { row, other, factor } = this.controls;
    const choice = { row: Number(row.value), other: Number(other.value), factor: Fraction.parse(factor.value) };
    return OperationPicker.KINDS[this.kind].operation(choice);
  }

  /** The student picks the operation `kind`. */
  choose(kind) {
    this.show(kind);
    this.onChange();
  }

  /** Shows the controls of the operation `kind`, in the order it reads. */
  show(kind) {
    this.kind = kind;
    for (const [name, button] of Object.entries(this.kindButtons)) button.setAttribute("aria-pressed", String(name === kind));
    const parts = OperationPicker.KINDS[kind].sentence(this.controls).map((part) =>
      typeof part === "string" ? Object.assign(document.createElement("span"), { className: "sign", textContent: part }) : part,
    );
    this.sentence.replaceChildren(...parts, this.applyButton);
  }

  showRowAgain() {
    this.controls.rowAgain.textContent = RowOperation.rowName(Number(this.controls.row.value));
  }

  /** Hands the operation over, and empties the factor's box once it is applied. */
  apply() {
    if (this.onApply(this.operation)) this.controls.factor.value = "";
  }

  /** Puts the kind, the rows and the factor back as they opened. */
  reset() {
    this.controls.row.value = String(OperationPicker.OPENING.row);
    this.controls.other.value = String(OperationPicker.OPENING.other);
    this.controls.factor.value = "";
    this.showRowAgain();
    this.show(OperationPicker.OPENING.kind);
  }
}

/** A matrix the student reduces by rows: they spell out each operation, and the page applies it in exact fractions. */
class RowReduction extends Widget {
  // For each form the student can be asked to reach: the label that states it, and whether it is the reduced one.
  static GOALS = {
    echelon: { label: "echelon_goal", reduced: false },
    reduced_echelon: { label: "reduced_echelon_goal", reduced: true },
  };
  // For each rule of the form a matrix can break, the label that says what the form asks for there.
  static NUDGES = {
    zero_row_above: "zero_row_nudge",
    leading_entry_order: "leading_order_nudge",
    leading_entry_not_one: "leading_one_nudge",
    leading_column_not_clear: "leading_column_nudge",
  };

  constructor(spec) {
    super(spec);
    const { labels } = spec;
    this.opening = FractionMatrix.of(spec.entries, spec.columns);
    // How many columns stand left of the bar, which is only drawn: the check reads every column.
    this.leftWidth = spec.columns - spec.right_hand_side_columns;
    this.goal = RowReduction.GOALS[spec.goal];
    // The operations applied so far, each with the matrix it gave.
    this.steps = [];
    // Whether the matrix was checked since it last changed, and the rule it then broke, if any.
    this.checked = false;
    this.broken = null;
    this.picker = new OperationPicker(
      spec.rows,
      labels,
      (operation) => this.apply(operation),
      () => this.dropRefusal(),
    );
    this.table = Object.assign(document.createElement("div"), { className: "matrix-table" });
    this.table.style.setProperty("--columns", spec.columns);
    this.checkButton = Object.assign(document.createElement("button"), {
      type: "button",
      className: "check",
      textContent: labels.check,
    });
    this.checkButton.addEventListener("click", () => this.check());
    this.reachedBadge = Object.assign(document.createElement("span"), { className: "status" });
    this.reachedBadge.append(Icon.svg("check"), labels.goal_reached);
    this.checkFeedback = Object.assign(document.createElement("p"), { className: "feedback" });
    this.refusalLine = Object.assign(document.createElement("p"), { className: "feedback" });
    this.stepList = Object.assign(document.createElement("ol"), { className: "steps" });
    this.undoButton = Icon.button("undo", labels.undo);
    this.undoButton.addEventListener("click", () => this.undo());
    this.history = Object.assign(document.createElement("div"), { className: "history" });
    this.history.append(this.stepList, this.undoButton);
  }

  /** The matrix as it now stands. */
  get matrix() {
    return this.steps.length ? this.steps.at(-1).matrix : this.opening;
  }

  /** Whether the last check found the matrix in the form asked for. */
  get inGoalForm() {
    return this.checked && !this.broken;
  }

  stage() {
    const goalLine = Object.assign(document.createElement("div"), { className: "goal" });
    goalLine.append(this.spec.labels[this.goal.label], this.checkButton, this.reachedBadge);
    const stage = document.createElement("div");
    stage.append(goalLine, this.table, this.checkFeedback);
    return stage;
  }

  /** The operation's controls, then the steps taken so far. */
  controlsView(controls) {
    controls.append(this.picker.element, this.refusalLine, this.history);
    return controls;
  }

  /** Applies `operation` when it can be, or says why not; true when it was applied. */
  apply(operation) {
    const { refusal } = operation;
    this.refusalLine.textContent = refusal ? this.spec.labels[refusal] : "";
    if (refusal) return false;
    this.steps.push({ operation, matrix: operation.appliedTo(this.matrix) });
    this.forgetCheck();
    return true;
  }

  undo() {
    this.steps.pop();
    this.dropRefusal();
    this.forgetCheck();
  }

  /** Clears the reason the last operation was refused, which the student has since moved on from. */
  dropRefusal() {
    this.refusalLine.textContent = "";
  }

  /** Puts the matrix and the controls back as they opened. */
  reset() {
    this.steps = [];
    this.dropRefusal();
    this.picker.reset();
    this.forgetCheck();
  }

  /** Tells whether the matrix is in the form asked for, and marks the first row that breaks a rule of it. */
  check() {
    this.dropRefusal();
    this.broken = this.matrix.brokenRule(this.goal.reduced);
    this.checked = true;
    this.draw();
  }

  /** Drops the last check's verdict, which the matrix has outgrown. */
  forgetCheck() {
    this.checked = false;
    this.broken = null;
    this.draw();
  }

  /** The steps taken, then the matrix they gave. */
  details() {
    return [...this.steps.map(({ operation }) => operation.text), this.matrix.text(this.leftWidth)];
  }

  draw() {
    const { labels } = this.spec;
    const leading = this.inGoalForm ? this.matrix.leadingColumns() : [];
    this.table.replaceChildren(...this.matrix.rows.flatMap((entries, row) => this.rowView(entries, row, leading[row])));
    this.checkButton.hidden = this.inGoalForm;
    this.reachedBadge.hidden = !this.inGoalForm;
    this.checkFeedback.textContent = this.broken ? labels[RowReduction.NUDGES[this.broken.rule]] : "";
    this.stepList.replaceChildren(...this.steps.map(({ operation }) => RowReduction.stepView(operation)));
    this.history.hidden = !this.steps.length;
  }

  /** The cells of the row at `row`: its name, then its entries, the one in column `leading` marked when there is one. */
  rowView(entries, row, leading) {
    const name = Object.assign(document.createElement("span"), { className: "row-name" });
    name.append(Formula.math(RowFormula.row(row)));
    const cells = entries.map((entry, column) => {
      const cell = Object.assign(document.createElement("span"), { className: "entry" });
      cell.dataset.edges = this.edges(row, column).join(" ");
      if (column === leading) cell.dataset.leading = "";
      cell.append(Formula.math(RowFormula.fraction(entry)));
      return cell;
    });
    const flagged = this.broken && this.broken.row === row;
    if (flagged) for (const cell of cells) cell.dataset.flagged = "";
    return [name, ...cells];
  }

  /** The sides of the matrix the entry at (`row`, `column`) lies on, and "bar" when the bar stands on its left. */
  edges(row, column) {
    const { rows, columns } = this.spec;
    const sides = { top: row === 0, bottom: row === rows - 1, left: column === 0, right: column === columns - 1 };
    const bar = column === this.leftWidth ? ["bar"] : [];
    return [...Object.keys(sides).filter((side) => sides[side]), ...bar];
  }

  /** One step in the list, typeset. */
  static stepView(operation) {
    const step = document.createElement("li");
    step.append(Formula.math(...operation.formula));
    return step;
  }
}
