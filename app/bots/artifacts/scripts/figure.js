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

  /** The window `reach` above and below the origin, `aspect` times as wide as tall, so both axes share one scale. */
  static around(reach, aspect) {
    return new Viewport(-reach * aspect, reach * aspect, -reach, reach);
  }

  /** The round values between `min` and `max` worth a grid line: about `count` of them. */
  static ticks(min, max, count = 8) {
    const rough = (max - min) / count;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map((multiple) => multiple * power).find((candidate) => candidate >= rough);
    const first = Math.ceil(min / step);
    return Array.from({ length: Math.floor(max / step) - first + 1 }, (_, offset) => (first + offset) * step);
  }
}

/** A canvas that draws lines in a viewport, over a grid and its axes, sharp on any screen. */
class Figure {
  // The colour of each line drawn, in order, as a CSS variable of the page.
  static PALETTE = ["--curve-1", "--curve-2", "--curve-3"];
  static NUMBER = new Intl.NumberFormat("en", { maximumSignificantDigits: 3, useGrouping: false });
  // The height of a tick label, in pixels.
  static LABEL_SIZE = 12;

  constructor(viewport, label) {
    this.viewport = viewport;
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

  /** Calls `draw` again each time the canvas changes size. */
  onResize(draw) {
    new ResizeObserver(draw).observe(this.canvas);
  }

  /** Wipes the canvas, sized to the screen's pixels, and draws the grid and the axes. */
  clear() {
    const scale = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.width * scale);
    this.canvas.height = Math.round(this.height * scale);
    this.pen.setTransform(scale, 0, 0, scale, 0, 0);
    this.drawGrid();
  }

  /** Draws `points` as one line, broken wherever a point has no value, in the palette's `index`th colour. */
  line(points, index) {
    this.path(points, Figure.PALETTE[index], 2);
  }

  /** Draws `points` as one line, broken wherever a point has no value, `width` pixels wide in the page's `colour`. */
  path(points, colour, width = 1, dashed = false) {
    const pen = this.pen;
    // Far off the canvas a line only needs to leave it; nearer coordinates keep the canvas exact.
    const limit = 4 * this.height;
    pen.strokeStyle = this.colour(colour);
    pen.lineWidth = width;
    pen.setLineDash(dashed ? [6, 4] : []);
    pen.beginPath();
    let previous = null;
    // Where the last segment drawn ended, so the next one carries on from it and the line keeps its joins.
    let penAt = null;
    for (const point of points) {
      const pixel = Number.isFinite(point[1]) ? this.viewport.toPixel(point, this.width, this.height) : null;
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

  drawGrid() {
    const { pen, viewport, width, height } = this;
    const size = Figure.LABEL_SIZE;
    // The x labels sit along the bottom edge; each y label sits above its line.
    const xBaseline = height - 4;
    pen.font = `${size}px system-ui, sans-serif`;
    pen.fillStyle = this.colour("--muted");
    for (const tick of Viewport.ticks(viewport.xMin, viewport.xMax)) {
      const [px] = viewport.toPixel([tick, 0], width, height);
      this.rule(px, 0, px, height, tick === 0 ? "--muted" : "--grid");
      pen.fillText(Figure.NUMBER.format(tick), px + 3, xBaseline);
    }
    for (const tick of Viewport.ticks(viewport.yMin, viewport.yMax)) {
      const [, py] = viewport.toPixel([0, tick], width, height);
      this.rule(0, py, width, py, tick === 0 ? "--muted" : "--grid");
      // Not where it would be cut off at the top or overlap the x labels at the bottom.
      const yBaseline = py - 3;
      if (size <= yBaseline && yBaseline <= xBaseline - size) pen.fillText(Figure.NUMBER.format(tick), 3, yBaseline);
    }
  }

  rule(x1, y1, x2, y2, colour) {
    this.pen.strokeStyle = this.colour(colour);
    this.pen.lineWidth = 1;
    this.pen.beginPath();
    this.pen.moveTo(x1, y1);
    this.pen.lineTo(x2, y2);
    this.pen.stroke();
  }

  colour(variable) {
    return getComputedStyle(document.documentElement).getPropertyValue(variable);
  }
}
