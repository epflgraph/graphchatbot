/** A 2×2 matrix the student edits, drawn acting on a grid, the unit circle and the two basis vectors. */
class LinearMap extends Widget {
  static LAYOUT = "matrix";
  // How far the grid it moves reaches from the origin, in whole lines.
  static GRID_REACH = 10;
  static CIRCLE_POINTS = 120;
  // The least the window shows either side of the origin.
  static MIN_REACH = 2;
  // Room left around the starting picture, as a share of it.
  static MARGIN = 1.25;

  constructor(spec) {
    super(spec);
    this.sliders = spec.sliders.map((slider) => new Slider(slider));
    this.circle = Array.from({ length: LinearMap.CIRCLE_POINTS + 1 }, (_, index) => {
      const angle = (2 * Math.PI * index) / LinearMap.CIRCLE_POINTS;
      return [Math.cos(angle), Math.sin(angle)];
    });
    // The window stays put as the student edits, so a growing or shrinking picture reads as one.
    const farthest = Math.max(...this.circle.map((point) => Math.hypot(...this.matrix.apply(point))));
    this.reach = Math.max(LinearMap.MIN_REACH, LinearMap.MARGIN * farthest);
    this.figure = new Figure(Viewport.around(this.reach, 16 / 9), spec.title);
    this.readout = Object.assign(document.createElement("p"), { className: "readout" });
    this.figure.onResize(() => this.draw());
  }

  /** The matrix as the sliders now stand, entries in the order a11, a12, a21, a22. */
  get matrix() {
    return new Matrix2(...this.sliders.map((slider) => slider.value));
  }

  stage() {
    const legend = Object.assign(document.createElement("ul"), { className: "legend" });
    const entries = [
      ["Ae₁", `var(${Figure.PALETTE[0]})`],
      ["Ae₂", `var(${Figure.PALETTE[1]})`],
      ["unit circle under A", `var(${Figure.PALETTE[2]})`],
      ["eigenvectors", "var(--muted)"],
    ];
    for (const [label, swatch] of entries) {
      const entry = Object.assign(document.createElement("li"), { textContent: label });
      entry.style.setProperty("--swatch", swatch);
      legend.append(entry);
    }
    const stage = document.createElement("div");
    stage.append(this.figure.canvas, legend, this.readout);
    return stage;
  }

  draw() {
    const { figure, matrix } = this;
    figure.viewport = Viewport.around(this.reach, figure.width / figure.height || 16 / 9);
    figure.clear();
    const reach = LinearMap.GRID_REACH;
    for (let line = -reach; line <= reach; line += 1) {
      figure.path([matrix.apply([line, -reach]), matrix.apply([line, reach])], "--line");
      figure.path([matrix.apply([-reach, line]), matrix.apply([reach, line])], "--line");
    }
    const pairs = matrix.eigenpairs();
    for (const { vector } of pairs) {
      const [across, up] = vector.map((part) => part * 2 * reach);
      figure.path([[-across, -up], [across, up]], "--muted", 1.5, true);
    }
    figure.line(this.circle.map((point) => matrix.apply(point)), 2);
    figure.line([[0, 0], matrix.apply([1, 0])], 0);
    figure.line([[0, 0], matrix.apply([0, 1])], 1);
    this.readout.textContent = LinearMap.describe(matrix.determinant, pairs);
  }

  /** The determinant and the real eigenvalues, in symbols, as the readout under the figure shows them. */
  static describe(determinant, pairs) {
    // Rounding leaves a zero as a speck such as 1e-17, or as -0: both print as 0.
    const number = (value) => Slider.NUMBER.format(Math.abs(value) < Matrix2.TOLERANCE ? 0 : value);
    const values = [...new Set(pairs.map(({ value }) => number(value)))];
    const eigenvalues = values.length ? `λ = ${values.join(", ")}` : "no real eigenvalue";
    return `det A = ${number(determinant)} · ${eigenvalues}`;
  }
}

Widget.start(LinearMap);
