/** A formula's tree, as `Expression.tree()` writes it, evaluated wherever the student moves a slider. */
class Expression {
  // Twins of `Sum.MAX_TERMS` and `Expression.MAX_FACTORIAL` in `expression.py`: change both together.
  static MAX_TERMS = 60;
  static MAX_FACTORIAL = 170;
  // How far from the point the curve is read, on each side, to find its limit.
  // Uneven, so a curve that wiggles can't fool it.
  static LIMIT_NEIGHBORHOOD = [1e-4, 7e-5, 3.7e-5, 1.3e-5];
  // How far a reading may stray from the straight line through all of them; any further, and there is no limit.
  static LIMIT_TOLERANCE = 0.01;
  // How far from the point the curve is read along one side, nearest last; at ±∞, it is read at ± their reciprocals.
  // About a factor 6 apart and at no round number, so a curve that wiggles in step with powers of ten can't fool it.
  static LIMIT_APPROACH = [1.7e-2, 2.9e-3, 4.7e-4, 7.7e-5, 1.3e-5, 2.1e-6];
  // How close the three nearest readings must lie to each other to have settled on the limit.
  static LIMIT_SETTLED = 0.002;
  // How short a step between readings may get, as a share of the step before, for them to still run off.
  static LIMIT_MIN_STEP_SHARE = 0.9;
  // How many evenly spaced points a maximum or minimum is searched among.
  static EXTREMUM_SAMPLES = 2001;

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

  /** The limit as `variable` tends to `at` from `sides`, -1 below, 1 above; ±Infinity if it runs off, NaN if unsure. */
  limit(values, variable, at, sides = [-1, 1]) {
    const readingsFrom = (side) =>
      this.readings(values, variable, Expression.LIMIT_APPROACH.map((distance) => at + side * distance));
    if (sides.length === 1) return Expression.tendency(readingsFrom(sides[0]));
    const value = this.fittedLimit(values, variable, at);
    // With no line through both sides, the limit is not finite once either side runs off.
    const runsOff = (side) => Math.abs(Expression.divergence(readingsFrom(side))) === Infinity;
    return Number.isNaN(value) && sides.some(runsOff) ? Infinity : value;
  }

  /** The limit as `variable` tends to ∞ in `direction`, 1 or -1; ±Infinity if it runs off, NaN if unsure. */
  limitAtInfinity(values, variable, direction) {
    const points = Expression.LIMIT_APPROACH.map((distance) => direction / distance);
    return Expression.tendency(this.readings(values, variable, points));
  }

  /** The limit as `variable` tends to `at`; NaN when the readings either side of it don't lie on one line. */
  fittedLimit(values, variable, at) {
    const offsets = Expression.LIMIT_NEIGHBORHOOD.flatMap((distance) => [-1, 1].map((side) => side * distance));
    const readings = offsets.map((offset) => this.at({ ...values, [variable]: at + offset }));
    if (!readings.every(Number.isFinite)) return NaN;
    const sum = (terms) => terms.reduce((total, term) => total + term, 0);
    // The straight line through the readings, so a steep curve that settles still passes.
    const height = sum(readings) / readings.length;
    const slope =
      sum(offsets.map((offset, offsetIdx) => offset * readings[offsetIdx])) /
      sum(offsets.map((offset) => offset * offset));
    const fits = readings.every(
      (reading, readingIdx) => Math.abs(reading - height - slope * offsets[readingIdx]) <= Expression.LIMIT_TOLERANCE,
    );
    // The value comes from the two closest readings, which a cusp such as √|x| bends least.
    const closest = Math.min(...Expression.LIMIT_NEIGHBORHOOD);
    const nearest = readings.filter((_, readingIdx) => Math.abs(offsets[readingIdx]) === closest);
    return fits ? sum(nearest) / nearest.length : NaN;
  }

  /** The formula's value at each `variable` in `points`. */
  readings(values, variable, points) {
    return points.map((point) => this.at({ ...values, [variable]: point }));
  }

  // SHORTCUT: a limit reached as slowly as 1/sqrt(x), or up a steep slope, reads NaN; upgrade: Aitken's extrapolation.
  /** What `readings`, nearest last, tend to: the nearest once the last three have settled, else their divergence. */
  static tendency(readings) {
    const nearest = readings.slice(-3);
    const spread = Math.max(...nearest) - Math.min(...nearest);
    const settled = nearest.every(Number.isFinite) && spread <= Expression.LIMIT_SETTLED;
    return settled ? nearest.at(-1) : Expression.divergence(readings);
  }

  /** ±Infinity when `readings`, nearest last, run off one way, as a pole or a logarithm does; NaN otherwise. */
  static divergence(readings) {
    // Past what a float holds a curve stays there, so the readings up to the first infinite one decide.
    const overflowIdx = readings.findIndex((reading) => !Number.isFinite(reading));
    const kept = overflowIdx < 0 ? readings : readings.slice(0, overflowIdx + 1);
    if (!readings.slice(kept.length).every((reading) => reading === kept.at(-1))) return NaN;
    // Infinite from the farthest reading on.
    if (kept.length === 1) return kept[0];
    const steps = kept.slice(1).map((reading, previousIdx) => reading - kept[previousIdx]);
    const direction = Math.sign(steps[0]);
    // One way, each step material and not much shorter than the last: a curve heading for a large value slows down.
    const runsOff = steps.every(
      (step, stepIdx) =>
        direction * step >= Expression.LIMIT_TOLERANCE &&
        (stepIdx === 0 || direction * step >= Expression.LIMIT_MIN_STEP_SHARE * direction * steps[stepIdx - 1]),
    );
    return runsOff ? direction * Infinity : NaN;
  }

  /** The local maximum reached by walking uphill from `near`, between `start` and `stop`; NaN at either edge. */
  maximumNear(values, variable, near, start, stop) {
    return this.peakNear(values, variable, near, start, stop, 1);
  }

  /** The local minimum reached by walking downhill from `near`, between `start` and `stop`; NaN at either edge. */
  minimumNear(values, variable, near, start, stop) {
    return this.peakNear(values, variable, near, start, stop, -1);
  }

  /** Where a walk from `near` stops, uphill or down by `direction`; NaN at an edge or beside a gap. */
  peakNear(values, variable, near, start, stop, direction) {
    const lastIdx = Expression.EXTREMUM_SAMPLES - 1;
    const spacing = (stop - start) / lastIdx;
    // Flipped upside down for a minimum, so the same uphill walk finds it.
    const heights = Array.from({ length: lastIdx + 1 }, (_, sampleIdx) =>
      direction * this.at({ ...values, [variable]: start + sampleIdx * spacing }),
    );
    let currentIdx = Math.min(Math.max(Math.floor((near - start) / spacing + 0.5), 0), lastIdx);
    while (0 < currentIdx && currentIdx < lastIdx) {
      const nextIdx = heights[currentIdx + 1] > heights[currentIdx - 1] ? currentIdx + 1 : currentIdx - 1;
      if (!(heights[nextIdx] > heights[currentIdx])) {
        return direction * Expression.parabolaTop(...heights.slice(currentIdx - 1, currentIdx + 2));
      }
      currentIdx = nextIdx;
    }
    return NaN;
  }

  /** The top of the parabola through three evenly spaced heights, the middle one highest; NaN if one is missing. */
  static parabolaTop(before, peak, after) {
    if (![before, peak, after].every(Number.isFinite)) return NaN;
    const [rise, curvature] = [after - before, before - 2 * peak + after];
    return curvature < 0 ? peak - (rise * rise) / (8 * curvature) : peak;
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
