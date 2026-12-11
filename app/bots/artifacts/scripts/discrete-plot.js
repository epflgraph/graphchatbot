/** Sequences, defined only at whole n, each drawn as a stem from the axis to its value at every n of the window. */
class DiscretePlot extends Plot {
  static VARIABLE = "n";
  // Only whole numbers along the axis, so no fine grid lines between them.
  static FIGURE = { fine: false, whole: true };
  // How far apart the stems of the curves shown stand at each n, in steps of n, so none hides another.
  static SPREAD = 0.2;
  // How far the window reaches past its first and last n, in steps of n, so their stems clear the frame.
  static MARGIN = 0.5;

  window() {
    const { x_min, x_max, y_min, y_max } = this.spec;
    return new Viewport(x_min - DiscretePlot.MARGIN, x_max + DiscretePlot.MARGIN, y_min, y_max);
  }

  /** The n of the window nearest `across`. */
  nearest(across) {
    return Math.min(Math.max(Math.round(across), this.spec.x_min), this.spec.x_max);
  }

  offset(position, count) {
    return (position - (count - 1) / 2) * DiscretePlot.SPREAD;
  }

  drawCurve(curve, parameters, offset) {
    for (let n = this.spec.x_min; n <= this.spec.x_max; n += 1) {
      this.figure.stem([n + offset, this.value(curve, parameters, n)], curve.index);
    }
  }
}

Widget.start(DiscretePlot);
