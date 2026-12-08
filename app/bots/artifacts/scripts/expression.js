/** A formula's tree, as `Expression.tree()` writes it, evaluated wherever the student moves a slider. */
class Expression {
  // Twin of `OPERATIONS` in `expression.py`, which validates the block before it is sent: change both together.
  static OPERATIONS = {
    add: (a, b) => a + b,
    sub: (a, b) => a - b,
    mul: (a, b) => a * b,
    div: (a, b) => a / b,
    pow: Math.pow,
    neg: (a) => -a,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    exp: Math.exp,
    log: Math.log,
    sqrt: Math.sqrt,
    abs: Math.abs,
  };

  constructor(tree) {
    this.tree = tree;
  }

  /** The formula's value where each name it leaves open has its value in `values`. */
  at(values) {
    return Expression.evaluate(this.tree, values);
  }

  static evaluate(node, values) {
    if (typeof node === "number") return node;
    if (typeof node === "string") return values[node];
    const [name, ...operands] = node;
    return Expression.OPERATIONS[name](...operands.map((operand) => Expression.evaluate(operand, values)));
  }
}
