/** The line icons a widget shows, as inline SVG in the colour of the text around it. */
class Icon {
  static PATHS = {
    reset: "M4 12a8 8 0 1 0 2.4-5.7M4 4.5V9h4.5",
    undo: "M8.5 6.5L4 11l4.5 4.5M4 11h10.5a5 5 0 0 1 0 10H11",
    redo: "M15.5 6.5L20 11l-4.5 4.5M20 11H9.5a5 5 0 0 0 0 10H13",
    plus: "M12 5.5v13M5.5 12h13",
    close: "M7 7l10 10M17 7L7 17",
    grip: "M7.3 6a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0M13.3 6a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0M7.3 12a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0M13.3 12a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0M7.3 18a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0M13.3 18a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0",
    play: "M8 5.5v13l10.5-6.5z",
    pause: "M7.5 5.5h3v13h-3zM13.5 5.5h3v13h-3z",
    ask: "M4.5 5.5h15v10h-9l-4.5 4v-4h-1.5z",
    lock: "M6.5 11h11v8.5h-11zM8.5 11V8.5a3.5 3.5 0 0 1 7 0V11",
    check: "M5 12.5l4.5 4.5L19 7.5",
  };
  // The icons drawn as solid shapes; the rest are outlines.
  static SOLID = new Set(["play", "pause", "grip"]);
  static OUTLINE = { stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" };

  static svg(name) {
    const space = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(space, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(space, "path");
    path.setAttribute("d", Icon.PATHS[name]);
    const solid = Icon.SOLID.has(name);
    path.setAttribute("fill", solid ? "currentColor" : "none");
    if (!solid) for (const [attribute, value] of Object.entries(Icon.OUTLINE)) path.setAttribute(attribute, value);
    svg.append(path);
    return svg;
  }

  /** A square button showing the icon `name`, with `label` as its tooltip and for screen readers. */
  static button(name, label) {
    const button = Object.assign(document.createElement("button"), { type: "button", className: "icon", title: label });
    button.setAttribute("aria-label", label);
    button.append(Icon.svg(name));
    return button;
  }
}
