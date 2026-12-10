/** The matrix [[a11, a12], [a21, a22]], acting on points of the plane. */
class Matrix2x2 {
  // How near zero a number may be and still count as zero, against rounding.
  static TOLERANCE = 1e-9;

  constructor(a11, a12, a21, a22) {
    Object.assign(this, { a11, a12, a21, a22 });
  }

  get determinant() {
    return this.a11 * this.a22 - this.a12 * this.a21;
  }

  get trace() {
    return this.a11 + this.a22;
  }

  /** Where the matrix sends the point (`across`, `up`). */
  apply([across, up]) {
    return [this.a11 * across + this.a12 * up, this.a21 * across + this.a22 * up];
  }

  /** Its real eigenvalues, largest first, each with a unit eigenvector; none when they are complex. */
  eigenpairs() {
    const discriminant = this.trace ** 2 - 4 * this.determinant;
    if (discriminant < -Matrix2x2.TOLERANCE) return [];
    const spread = Math.sqrt(Math.max(discriminant, 0)) / 2;
    const middle = this.trace / 2;
    // Tested before the square root, which would grow rounding noise of 1e-15 into a spread of 1e-8.
    if (discriminant > Matrix2x2.TOLERANCE) {
      return [middle + spread, middle - spread].map((value) => ({ value, vector: this.eigenvector(value) }));
    }
    // A repeated eigenvalue: the matrix scales every direction alike, or keeps only one.
    const scalesEveryDirection = [this.a12, this.a21, this.a11 - this.a22].every((entry) => Math.abs(entry) <= Matrix2x2.TOLERANCE);
    if (scalesEveryDirection) {
      return [{ value: middle, vector: [1, 0] }, { value: middle, vector: [0, 1] }];
    }
    return [{ value: middle, vector: this.eigenvector(middle) }];
  }

  /** A unit vector the matrix sends to `value` times itself, read off the larger row of the matrix minus `value`. */
  eigenvector(value) {
    const top = [this.a12, value - this.a11];
    const bottom = [value - this.a22, this.a21];
    const [across, up] = Math.hypot(...top) >= Math.hypot(...bottom) ? top : bottom;
    const length = Math.hypot(across, up);
    return [across / length, up / length];
  }
}
