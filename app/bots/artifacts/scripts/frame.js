/** The page's line to the chat around it. */
class Frame {
  /** Keeps the frame as tall as the page, as the page grows and shrinks. */
  followHeight() {
    const page = document.documentElement;
    const tellHeight = () => parent.postMessage({ type: "iframe:height", height: page.offsetHeight }, "*");
    new ResizeObserver(tellHeight).observe(page);
  }
}
