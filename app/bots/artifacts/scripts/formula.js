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

  /** `base` with `below` written small under it, as lim takes the x → a it is taken at. */
  static under(base, below) {
    return Formula.node("munder", base, below);
  }

  /** `name` with the whole number `index` written small below its right: λ₁. */
  static subscript(name, index) {
    return Formula.node("msub", Formula.name(name), Formula.node("mn", String(index)));
  }

  /** `value` as `format` prints it, a negative one led by a true minus sign. */
  static number(value, format = Slider.NUMBER) {
    const digits = Formula.node("mn", format.format(Math.abs(value)));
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
