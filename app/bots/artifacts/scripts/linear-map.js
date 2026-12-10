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
  // The numbers the readout can show.
  static NUMBERS = ["determinant", "eigenvalues"];
  // What working out each unknown shows: the eigenvalues give the determinant too, as their product.
  static REVEALS = { determinant: ["determinant"], eigenvalues: ["determinant", "eigenvalues"] };

  constructor(spec) {
    super(spec);
    this.sliders = spec.sliders.map((slider) => new Slider(slider));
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
    this.figure = new Figure(Viewport.around(this.reach, 16 / 9), spec.title);
    this.readout = Object.assign(document.createElement("p"), { className: "readout" });
    this.goal = this.target
      ? Object.assign(document.createElement("p"), { className: "goal", textContent: this.goalText(this.target) })
      : null;
    // On a hinting bot the student works the target out first: until then the figure shows no number.
    this.prediction = this.target && spec.unknown ? this.predictionFor(spec.unknown, this.target) : null;
    this.shown = new Set(this.prediction ? [] : LinearMap.NUMBERS);
    this.figure.onResize(() => this.draw());
  }

  /** The matrix as the sliders now stand, entries in the order a11, a12, a21, a22. */
  get matrix() {
    return new Matrix2x2(...this.sliders.map((slider) => slider.value));
  }

  stage() {
    const { labels } = this.spec;
    const legend = Object.assign(document.createElement("ul"), { className: "legend" });
    const entries = [
      ["Ae₁", `var(${Figure.PALETTE[0]})`],
      ["Ae₂", `var(${Figure.PALETTE[1]})`],
      [labels.unit_circle, `var(${Figure.PALETTE[2]})`],
      [labels.eigenvectors, "var(--muted)"],
    ];
    const items = entries.map(([label, swatch]) => {
      const entry = Object.assign(document.createElement("li"), { textContent: label });
      entry.style.setProperty("--swatch", swatch);
      return entry;
    });
    legend.append(...items);
    this.eigenvectorsEntry = items.at(-1);
    const stage = document.createElement("div");
    if (this.goal) stage.append(this.goal);
    stage.append(this.figure.canvas, legend, this.readout);
    if (this.prediction) stage.append(this.prediction.element);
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
    const pairs = this.shown.has("eigenvalues") ? matrix.eigenpairs() : [];
    for (const { vector } of pairs) {
      const [across, up] = vector.map((part) => part * 2 * reach);
      figure.path([[-across, -up], [across, up]], "--muted", 1.5, true);
    }
    figure.line(this.circle.map((point) => matrix.apply(point)), 2);
    figure.line([[0, 0], matrix.apply([1, 0])], 0);
    figure.line([[0, 0], matrix.apply([0, 1])], 1);
    this.readout.textContent = this.describe(matrix.determinant, pairs);
    if (this.eigenvectorsEntry) this.eigenvectorsEntry.hidden = !this.shown.has("eigenvalues");
  }

  /** What the student works out about the `target` before any number shows: its determinant or its eigenvalues. */
  predictionFor(unknown, target) {
    const { labels } = this.spec;
    const onRight = () => {
      this.shown = new Set(LinearMap.REVEALS[unknown]);
      this.draw();
    };
    if (unknown === "determinant") {
      const [prompt, nudge, answer] = [labels.determinant_prompt, labels.determinant_nudge, [target.determinant]];
      return new Prediction({ labels, prompt, nudge, symbol: "det A", fields: 1, none: null, answer, onRight });
    }
    const answer = [...new Set(target.eigenpairs().map(({ value }) => value))];
    const [prompt, nudge, none] = [labels.eigenvalues_prompt, labels.eigenvalues_nudge, labels.no_real_eigenvalue];
    return new Prediction({ labels, prompt, nudge, symbol: "λ", fields: 2, none, answer, onRight });
  }

  /** The slider states, then the student's last answer, if any, for the ask button. */
  details() {
    const attempt = this.prediction && this.prediction.attempt;
    return attempt ? [...super.details(), `${this.spec.labels.my_answer} ${attempt}`] : super.details();
  }

  /** The line above the figure naming the matrix the student slides to. */
  goalText({ a11, a12, a21, a22 }) {
    const rows = [[a11, a12], [a21, a22]].map((row) => row.map((entry) => Slider.NUMBER.format(entry)).join(", "));
    const [top, bottom] = rows;
    return `${this.spec.labels.goal_prefix} A = [[${top}], [${bottom}]]`;
  }

  /** The numbers shown so far, the determinant then the real eigenvalues, as the readout under the figure has them. */
  describe(determinant, pairs) {
    // Rounding leaves a zero as a speck such as 1e-17, or as -0: both print as 0.
    const number = (value) => Slider.NUMBER.format(Math.abs(value) < Matrix2x2.TOLERANCE ? 0 : value);
    const values = [...new Set(pairs.map(({ value }) => number(value)))];
    const parts = {
      determinant: `det A = ${number(determinant)}`,
      eigenvalues: values.length ? `λ = ${values.join(", ")}` : this.spec.labels.no_real_eigenvalue,
    };
    return LinearMap.NUMBERS.filter((name) => this.shown.has(name)).map((name) => parts[name]).join(" · ");
  }
}

Widget.start(LinearMap);
