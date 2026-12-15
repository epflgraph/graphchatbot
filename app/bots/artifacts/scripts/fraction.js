/** An exact fraction of two whole numbers, kept in lowest terms with its sign on the numerator. */
class Fraction {
  static DIGITS = "0123456789";

  constructor(numerator, denominator = 1n) {
    if (denominator === 0n) throw new RangeError("A fraction needs a denominator other than 0");
    const sign = denominator < 0n ? -1n : 1n;
    const divisor = Fraction.commonDivisor(numerator, denominator);
    this.numerator = (sign * numerator) / divisor;
    this.denominator = (sign * denominator) / divisor;
  }

  /** The largest whole number dividing both `first` and `second`, where `second` is not 0. */
  static commonDivisor(first, second) {
    let [larger, smaller] = [Fraction.sizeOf(first), Fraction.sizeOf(second)];
    while (smaller) [larger, smaller] = [smaller, larger % smaller];
    return larger;
  }

  /** The whole number `whole` without its sign. */
  static sizeOf(whole) {
    return whole < 0n ? -whole : whole;
  }

  /** The fraction `text` spells: a whole number, a decimal with a point or comma, or one fraction such as -3/2; else null. */
  static parse(text) {
    const [top, bottom = "1", ...rest] = text.replaceAll("−", "-").replaceAll(",", ".").split("/");
    const [numerator, denominator] = [Fraction.decimal(top.trim()), Fraction.decimal(bottom.trim())];
    if (rest.length || !numerator || !denominator || denominator.isZero) return null;
    return numerator.over(denominator);
  }

  /** The fraction a decimal such as -2, +3, 0.25 or .5 spells; null when `text` is not one. */
  static decimal(text) {
    const negative = text.startsWith("-");
    const signed = negative || text.startsWith("+");
    const [whole, digits = "", ...rest] = (signed ? text.slice(1) : text).split(".");
    const written = [...whole, ...digits];
    if (rest.length || !written.length || !written.every((character) => Fraction.DIGITS.includes(character))) return null;
    const size = new Fraction(BigInt(whole + digits), 10n ** BigInt(digits.length));
    return negative ? size.times(new Fraction(-1n)) : size;
  }

  get isZero() {
    return this.numerator === 0n;
  }

  get isOne() {
    return this.numerator === 1n && this.denominator === 1n;
  }

  get isWhole() {
    return this.denominator === 1n;
  }

  get isNegative() {
    return this.numerator < 0n;
  }

  /** Whether its numerator and denominator, written in lowest terms, are both at most `limit` in size. */
  fitsWithin(limit) {
    return Fraction.sizeOf(this.numerator) <= limit && this.denominator <= limit;
  }

  /** The fraction without its sign. */
  get size() {
    return new Fraction(Fraction.sizeOf(this.numerator), this.denominator);
  }

  plus(other) {
    return new Fraction(
      this.numerator * other.denominator + other.numerator * this.denominator,
      this.denominator * other.denominator,
    );
  }

  times(other) {
    return new Fraction(this.numerator * other.numerator, this.denominator * other.denominator);
  }

  /** The fraction divided by `other`, which is not 0. */
  over(other) {
    return new Fraction(this.numerator * other.denominator, this.denominator * other.numerator);
  }

  /** The fraction in plain text: 3, -3 or -3/2. */
  toString() {
    return this.isWhole ? String(this.numerator) : `${this.numerator}/${this.denominator}`;
  }
}

/** A matrix of fractions that never changes: each row operation gives a new matrix. */
class FractionMatrix {
  /** `rows` is the matrix's rows from the top, each an array of fractions. */
  constructor(rows) {
    this.rows = rows;
  }

  /** The matrix of `columns` columns holding the whole numbers `entries`, row by row. */
  static of(entries, columns) {
    const fractions = entries.map((entry) => new Fraction(BigInt(entry)));
    const rowCount = entries.length / columns;
    return new FractionMatrix(
      Array.from({ length: rowCount }, (_, row) => fractions.slice(row * columns, (row + 1) * columns)),
    );
  }

  /** The matrix with rows `first` and `second` exchanged. */
  swapped(first, second) {
    const rows = [...this.rows];
    [rows[first], rows[second]] = [rows[second], rows[first]];
    return new FractionMatrix(rows);
  }

  /** The matrix with row `row` multiplied by `factor`. */
  scaled(row, factor) {
    return this.withRow(row, this.rows[row].map((entry) => entry.times(factor)));
  }

  /** The matrix with `factor` times row `other` added to row `row`. */
  combined(row, factor, other) {
    const added = this.rows[other].map((entry) => entry.times(factor));
    return this.withRow(row, this.rows[row].map((entry, column) => entry.plus(added[column])));
  }

  withRow(row, entries) {
    return new FractionMatrix(this.rows.map((current, position) => (position === row ? entries : current)));
  }

  /** Whether every entry fits within `limit`, as `Fraction.fitsWithin` reads it. */
  fitsWithin(limit) {
    return this.rows.every((entries) => entries.every((entry) => entry.fitsWithin(limit)));
  }

  /** The column of each row's first entry other than 0; null for a row of zeros. */
  leadingColumns() {
    return this.rows.map((entries) => {
      const column = entries.findIndex((entry) => !entry.isZero);
      return column === -1 ? null : column;
    });
  }

  /**
   * The first rule of row echelon form the matrix breaks, or of reduced row echelon form when `reduced`, as the rule's
   * name, the row that breaks it, and the row it breaks it against: the nonzero row under a row of zeros, the row above
   * a leading entry out of order, or the row whose leading 1 shares a column; null for a leading entry that is not 1.
   * Null when the matrix is in that form. Every column counts, those right of a bar included, as the textbook reads an
   * augmented matrix: a leading entry right of the bar is how an inconsistent system shows.
   */
  brokenRule(reduced) {
    const leading = this.leadingColumns();
    for (let row = 1; row < leading.length; row += 1) {
      if (leading[row] === null) continue;
      if (leading[row - 1] === null) return { rule: "zero_row_above", row: row - 1, against: row };
      if (leading[row] <= leading[row - 1]) return { rule: "leading_entry_order", row, against: row - 1 };
    }
    if (!reduced) return null;
    for (const [row, column] of leading.entries()) {
      if (column === null) continue;
      if (!this.rows[row][column].isOne) return { rule: "leading_entry_not_one", row, against: null };
      const other = this.rows.findIndex((entries, position) => position !== row && !entries[column].isZero);
      if (other !== -1) return { rule: "leading_column_not_clear", row: other, against: row };
    }
    return null;
  }

  /** The matrix in plain text, row by row, with a bar after its first `width` columns: [[1, 2 | 3], [0, 1/2 | 4]]. */
  text(width) {
    const rows = this.rows.map((entries) => {
      const [left, right] = [entries.slice(0, width), entries.slice(width)];
      return `[${[left.join(", "), right.join(", ")].filter(Boolean).join(" | ")}]`;
    });
    return `[${rows.join(", ")}]`;
  }
}
