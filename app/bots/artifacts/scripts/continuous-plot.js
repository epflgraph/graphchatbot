/** Functions of a real x, each drawn as a line through the x of every pixel across the plot. */
class ContinuousPlot extends Plot {
  drawCurve(curve, parameters) {
    const { figure } = this;
    const xs = figure.viewport.xs(Math.max(1, Math.round(figure.plotWidth)));
    figure.line(xs.map((across) => [across, this.value(curve, parameters, across)]), curve.index);
  }
}

Widget.start(ContinuousPlot);
