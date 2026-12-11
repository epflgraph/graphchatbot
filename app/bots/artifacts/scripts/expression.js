/** A formula's tree, as `Expression.tree()` writes it, evaluated wherever the student moves a slider. */
class Expression {
  // Twins of `Sum.MAX_TERMS` and `Expression.MAX_FACTORIAL` in `expression.py`: change both together.
  static MAX_TERMS = 60;
  static MAX_FACTORIAL = 170;

  // Twin of `OPERATIONS` in `expression.py`, which validates the block before it is sent: change both together.
  static OPERATIONS = {
    add: (left, right) => left + right,
    sub: (left, right) => left - right,
    mul: (left, right) => left * right,
    div: (left, right) => left / right,
    floordiv: (left, right) => Math.floor(left / right),
    pow: Math.pow,
    neg: (value) => -value,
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
    sign: Math.sign,
    factorial: (num) => Expression.factorial(num),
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
    if (name === "sum") return Expression.sum(operands, values);
    return Expression.OPERATIONS[name](...operands.map((operand) => Expression.evaluate(operand, values)));
  }

  /** `term` added up for each whole `index` from `start` up to, not including, `stop`; NaN past the caps. */
  static sum([index, start, stop, term], values) {
    // Rounded half up, as `expression.py` rounds them.
    const [first, end] = [start, stop].map((bound) => Math.floor(Expression.evaluate(bound, values) + 0.5));
    // Past the safe integers `current += 1` no longer moves `current`, so the loop would never end.
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(end) || end - first > Expression.MAX_TERMS) return NaN;
    let total = 0;
    for (let current = first; current < end; current += 1) {
      total += Expression.evaluate(term, { ...values, [index]: current });
    }
    return total;
  }

  /** The factorial of a whole `num` from 0, multiplied up as `expression.py` does; NaN for any other `num`. */
  static factorial(num) {
    if (num < 0 || num !== Math.floor(num)) return NaN;
    if (num > Expression.MAX_FACTORIAL) return Infinity;
    let product = 1;
    for (let factor = 2; factor <= num; factor += 1) product *= factor;
    return product;
  }
}
