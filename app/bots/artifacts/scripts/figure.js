/** The window of the plane a figure shows, and where its points land on a canvas. */
class Viewport {
  constructor(xMin, xMax, yMin, yMax) {
    Object.assign(this, { xMin, xMax, yMin, yMax });
  }

  /** `count` + 1 evenly spaced values of x, from one edge of the window to the other. */
  xs(count) {
    return Array.from({ length: count + 1 }, (_, position) => this.xMin + (position * (this.xMax - this.xMin)) / count);
  }

  /** Where the point (`across`, `up`) lands on a canvas `width` × `height` pixels. */
  toPixel([across, up], width, height) {
    return [
      ((across - this.xMin) / (this.xMax - this.xMin)) * width,
      height - ((up - this.yMin) / (this.yMax - this.yMin)) * height,
    ];
  }

  /** The point of the plane under the pixel (`right`, `down`) of a canvas `width` × `height` pixels. */
  toPlane([right, down], width, height) {
    return [
      this.xMin + (right / width) * (this.xMax - this.xMin),
      this.yMin + ((height - down) / height) * (this.yMax - this.yMin),
    ];
  }

  /** The window `reach` above and below the origin, `aspect` times as wide as tall, so both axes share one scale. */
  static around(reach, aspect) {
    return new Viewport(-reach * aspect, reach * aspect, -reach, reach);
  }

  /** The round values between `min` and `max` worth a grid line, about `count` of them, or `split` times as many. */
  static ticks(min, max, count = 8, split = 1) {
    const rough = (max - min) / count;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map((multiple) => multiple * power).find((candidate) => candidate >= rough) / split;
    const first = Math.ceil(min / step);
    return Array.from({ length: Math.floor(max / step) - first + 1 }, (_, offset) => (first + offset) * step);
  }
}

/**
 * A canvas that draws in a viewport, over a grid and its axes, sharp on any screen. Its numbers sit in margins left of
 * and under the plot, or, on a figure of the plane, beside the axes themselves.
 */
class Figure {
  // The colour of each line drawn, in order, as a CSS variable of the page.
  static PALETTE = ["--curve-1", "--curve-2", "--curve-3"];
  static NUMBER = new Intl.NumberFormat("en", { maximumSignificantDigits: 3, useGrouping: false });
  // The height of a tick label, in pixels.
  static LABEL_SIZE = 12;
  // About how many numbered grid lines cross the window; a fine line runs halfway between each two.
  static TICKS = 8;
  static FINE = 2;
  // The room under the plot for the x numbers, the gap the y numbers keep from it, and its corners, in pixels.
  static FOOT = 22;
  static GAP = 8;
  static RADIUS = 10;
  // How far a number beside the axes keeps from a point the figure is asked to keep clear, in pixels.
  static CLEARANCE = 16;

  // A figure with `whole` set numbers its x-axis only at whole numbers, the only x its points take.
  constructor(viewport, label, { fine = true, margins = true, whole = false } = {}) {
    Object.assign(this, { viewport, fine, margins, whole });
    // Whether it writes its numbers; a figure hiding a value holds them back until the student works it out.
    this.showsNumbers = true;
    // How far the plot sits from the canvas's left and bottom edges, measured at each clear.
    this.left = 0;
    this.foot = 0;
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", label);
    this.pen = this.canvas.getContext("2d");
  }

  get width() {
    return this.canvas.clientWidth;
  }

  get height() {
    return this.canvas.clientHeight;
  }

  /** The plot's width, inside its margins. */
  get plotWidth() {
    return this.width - this.left;
  }

  /** The plot's height, inside its margins. */
  get plotHeight() {
    return this.height - this.foot;
  }

  /** Calls `draw` again each time the canvas changes size. */
  onResize(draw) {
    new ResizeObserver(draw).observe(this.canvas);
  }

  /** Wipes the canvas at the screen's pixel size and draws the grid and axes; what follows stays in the plot. */
  clear() {
    const scale = window.devicePixelRatio || 1;
    const pen = this.pen;
    this.canvas.width = Math.round(this.width * scale);
    this.canvas.height = Math.round(this.height * scale);
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.font = Figure.font();
    const widest = Math.max(...this.yTicks().map((tick) => pen.measureText(Figure.NUMBER.format(tick)).width));
    [this.left, this.foot] = this.margins ? [Math.ceil(widest) + 2 * Figure.GAP, Figure.FOOT] : [0, 0];
    this.outline();
    pen.fillStyle = this.colour("--plot");
    pen.fill();
    pen.save();
    pen.clip();
    this.drawGrid();
  }

  /** Ends drawing in the plot, frames it, and writes the numbers over everything, so no line hides one. */
  finish(clear = []) {
    const pen = this.pen;
    pen.restore();
    this.outline();
    pen.strokeStyle = this.colour("--line");
    pen.lineWidth = 1;
    pen.stroke();
    if (!this.showsNumbers) return;
    if (this.margins) this.drawMarginLabels();
    else this.drawAxisLabels(clear);
  }

  /** Draws `points` as one line, broken wherever a point has no value, in the palette's `index`th colour. */
  line(points, index, width = 2.5) {
    this.path(points, Figure.PALETTE[index], width);
  }

  /** A stem from the x-axis to `point`, with a dot on it inside the window, in the palette's `index`th colour. */
  stem(point, index) {
    const [across, up] = point;
    if (!Number.isFinite(up)) return;
    const colour = Figure.PALETTE[index];
    this.path([[across, 0], point], colour, 2);
    if (this.viewport.yMin <= up && up <= this.viewport.yMax) this.dot(point, colour, 3);
  }

  /** Draws `points` as one line, broken wherever a point has no value, `width` pixels wide in the page's `colour`. */
  path(points, colour, width = 1, dashed = false) {
    const pen = this.pen;
    // Far off the canvas a line only needs to leave it; nearer coordinates keep the canvas exact.
    const limit = 4 * this.height;
    pen.strokeStyle = this.colour(colour);
    pen.lineWidth = width;
    pen.lineCap = "round";
    pen.lineJoin = "round";
    pen.setLineDash(dashed ? [6, 5] : []);
    pen.beginPath();
    let previous = null;
    // Where the last segment drawn ended, so the next one carries on from it and the line keeps its joins.
    let penAt = null;
    for (const point of points) {
      const pixel = Number.isFinite(point[1]) ? this.pixel(point) : null;
      const segment = previous && pixel ? Figure.clip(previous, pixel, limit) : null;
      if (segment) {
        const [start, end] = segment;
        if (start !== penAt) pen.moveTo(...start);
        pen.lineTo(...end);
        penAt = end;
      }
      previous = pixel;
    }
    pen.stroke();
    pen.setLineDash([]);
  }

  /** Fills the polygon through `points` in the page's `colour`. */
  fill(points, colour) {
    const pen = this.pen;
    pen.fillStyle = this.colour(colour);
    pen.beginPath();
    for (const point of points) pen.lineTo(...this.pixel(point));
    pen.closePath();
    pen.fill();
  }

  /** An arrow from `from` to `to`, with its head on `to`; a dashed one gets an open head. */
  arrow(from, to, colour, width = 2.5, dashed = false) {
    const pen = this.pen;
    const [startAcross, startDown] = this.pixel(from);
    const [endAcross, endDown] = this.pixel(to);
    const length = Math.hypot(endAcross - startAcross, endDown - startDown);
    if (length < 1) return;
    const head = Math.min(12, length / 2);
    const [along, fall] = [(endAcross - startAcross) / length, (endDown - startDown) / length];
    const [baseAcross, baseDown] = [endAcross - along * head, endDown - fall * head];
    const wing = 0.45 * head;
    pen.strokeStyle = pen.fillStyle = this.colour(colour);
    pen.lineWidth = width;
    pen.lineCap = "round";
    pen.lineJoin = "round";
    pen.setLineDash(dashed ? [5, 4] : []);
    pen.beginPath();
    pen.moveTo(startAcross, startDown);
    pen.lineTo(baseAcross, baseDown);
    pen.stroke();
    pen.setLineDash([]);
    pen.beginPath();
    pen.moveTo(endAcross, endDown);
    pen.lineTo(baseAcross - fall * wing, baseDown + along * wing);
    pen.lineTo(baseAcross + fall * wing, baseDown - along * wing);
    pen.closePath();
    if (dashed) {
      pen.lineWidth = 1.5;
      pen.stroke();
    } else {
      pen.fill();
    }
  }

  /** A dot on `point`, `radius` pixels wide: solid and ringed in the plot's colour, or an open ring. */
  dot(point, colour, radius = 4, open = false) {
    const pen = this.pen;
    const [across, down] = this.pixel(point);
    pen.setLineDash([]);
    pen.beginPath();
    pen.arc(across, down, radius, 0, 2 * Math.PI);
    pen.lineWidth = 2;
    if (open) {
      pen.strokeStyle = this.colour(colour);
      pen.stroke();
      return;
    }
    pen.fillStyle = this.colour(colour);
    pen.fill();
    pen.strokeStyle = this.colour("--plot");
    pen.stroke();
  }

  /** Writes `text` at the pixel (`across`, `down`) in the page's `colour`, on a halo of the plot's colour. */
  write(text, across, down, colour, align = "center", font = Figure.font()) {
    const pen = this.pen;
    pen.font = font;
    pen.textAlign = align;
    pen.textBaseline = "middle";
    pen.lineJoin = "round";
    pen.lineWidth = 4;
    pen.strokeStyle = this.colour("--plot");
    pen.setLineDash([]);
    pen.strokeText(text, across, down);
    pen.fillStyle = this.colour(colour);
    pen.fillText(text, across, down);
  }

  /** Where `point` of the plane lands on the canvas, past the margins. */
  pixel(point) {
    const [across, down] = this.viewport.toPixel(point, this.plotWidth, this.plotHeight);
    return [this.left + across, down];
  }

  /** The point of the plane under the pointer of `event`. */
  pointAt(event) {
    const box = this.canvas.getBoundingClientRect();
    const [across, down] = [event.clientX - box.left - this.left, event.clientY - box.top];
    return this.viewport.toPlane([across, down], this.plotWidth, this.plotHeight);
  }

  /** The part of the segment from `start` to `end` at most `limit` pixels above or below the canvas; null if none. */
  static clip(start, end, limit) {
    const [startAcross, startDown] = start;
    const [endAcross, endDown] = end;
    const fall = endDown - startDown;
    if (fall === 0) return Math.abs(startDown) <= limit ? [start, end] : null;
    // Where along the segment, from 0 at `start` to 1 at `end`, it crosses each edge of the band.
    const crossings = [-limit, limit].map((edge) => (edge - startDown) / fall);
    const enter = Math.max(0, Math.min(...crossings));
    const leave = Math.min(1, Math.max(...crossings));
    if (enter > leave) return null;
    const at = (share) => [startAcross + share * (endAcross - startAcross), startDown + share * fall];
    return [enter === 0 ? start : at(enter), leave === 1 ? end : at(leave)];
  }

  static font(size = Figure.LABEL_SIZE, weight = 400) {
    return `${weight} ${size}px system-ui, sans-serif`;
  }

  /** The plot's rounded rectangle, as the pen's current path. */
  outline() {
    this.pen.beginPath();
    this.pen.roundRect(this.left + 0.5, 0.5, this.plotWidth - 1, this.plotHeight - 1, Figure.RADIUS);
  }

  /** The x values worth a grid line, or `split` times as many; on a figure of whole x, only the whole ones. */
  xTicks(split = 1) {
    const ticks = Viewport.ticks(this.viewport.xMin, this.viewport.xMax, Figure.TICKS, split);
    return this.whole ? ticks.filter(Number.isInteger) : ticks;
  }

  yTicks() {
    return Viewport.ticks(this.viewport.yMin, this.viewport.yMax, Figure.TICKS);
  }

  drawGrid() {
    const { viewport } = this;
    const levels = this.fine ? [[Figure.FINE, "--grid-fine"], [1, "--grid"]] : [[1, "--grid"]];
    for (const [split, colour] of levels) {
      for (const tick of this.xTicks(split)) {
        this.rule([tick, viewport.yMin], [tick, viewport.yMax], colour);
      }
      for (const tick of Viewport.ticks(viewport.yMin, viewport.yMax, Figure.TICKS, split)) {
        this.rule([viewport.xMin, tick], [viewport.xMax, tick], colour);
      }
    }
    this.rule([0, viewport.yMin], [0, viewport.yMax], "--axis");
    this.rule([viewport.xMin, 0], [viewport.xMax, 0], "--axis");
  }

  /** The x numbers under the plot and the y numbers left of it. */
  drawMarginLabels() {
    const { pen } = this;
    pen.font = Figure.font();
    for (const tick of this.xTicks()) {
      const text = Figure.NUMBER.format(tick);
      const [across] = this.pixel([tick, 0]);
      // A number that would run past the canvas's right edge is left out rather than cut.
      if (across + pen.measureText(text).width / 2 > this.width) continue;
      this.write(text, across, this.plotHeight + Figure.FOOT / 2 + 1, "--muted");
    }
    for (const tick of this.yTicks()) {
      const [, down] = this.pixel([0, tick]);
      if (down < Figure.LABEL_SIZE / 2) continue;
      this.write(Figure.NUMBER.format(tick), this.left - Figure.GAP, down, "--muted", "right");
    }
  }

  /** The numbers beside each axis, or along the edge an axis lies beyond, leaving out any near a `clear` pixel. */
  drawAxisLabels(clear) {
    const { width, height, pen } = this;
    const size = Figure.LABEL_SIZE;
    const [originAcross, originDown] = this.pixel([0, 0]);
    const row = Math.min(Math.max(originDown + size, size), height - size);
    pen.font = Figure.font();
    // Each as [text, across, down, align].
    const labels = [];
    for (const tick of this.xTicks()) {
      const [across] = this.pixel([tick, 0]);
      if (tick === 0 || across < size || across > width - size) continue;
      labels.push([Figure.NUMBER.format(tick), across, row, "center"]);
    }
    for (const tick of this.yTicks()) {
      const [, down] = this.pixel([0, tick]);
      // Not where it would be cut off at an edge or sit on the x numbers.
      if (tick === 0 || down < size || down > height - size || Math.abs(down - row) < size) continue;
      const text = Figure.NUMBER.format(tick);
      const room = pen.measureText(text).width + Figure.GAP;
      if (originAcross - 6 >= room) labels.push([text, Math.min(originAcross - 6, width - 4), down, "right"]);
      else labels.push([text, 5, down, "left"]);
    }
    const originShows = 0 <= originAcross && originAcross <= width && 0 <= originDown && originDown <= height;
    if (originShows) labels.push(["0", originAcross - 6, row, "right"]);
    for (const [text, across, down, align] of labels) {
      const half = pen.measureText(text).width / 2;
      const middle = { left: across + half, center: across, right: across - half }[align];
      const near = ([clearAcross, clearDown]) => Math.hypot(clearAcross - middle, clearDown - down) < Figure.CLEARANCE;
      if (!clear.some(near)) this.write(text, across, down, "--muted", align);
    }
  }

  /** A one-pixel line from `from` to `to` in the page's `colour`, set on whole pixels so it stays sharp. */
  rule(from, to, colour) {
    const pen = this.pen;
    const [[startAcross, startDown], [endAcross, endDown]] = [this.pixel(from), this.pixel(to)];
    const sharp = (value) => Math.round(value) + 0.5;
    pen.strokeStyle = this.colour(colour);
    pen.lineWidth = 1;
    pen.beginPath();
    pen.moveTo(sharp(startAcross), sharp(startDown));
    pen.lineTo(sharp(endAcross), sharp(endDown));
    pen.stroke();
  }

  colour(variable) {
    return getComputedStyle(document.documentElement).getPropertyValue(variable);
  }
}
