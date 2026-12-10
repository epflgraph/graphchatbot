/** The page's line to the chat around it. */
class Frame {
  /** Keeps the frame as tall as the page, as the page grows and shrinks. */
  followHeight() {
    const page = document.documentElement;
    const tellHeight = () => parent.postMessage({ type: "iframe:height", height: page.offsetHeight }, "*");
    new ResizeObserver(tellHeight).observe(page);
  }

  /** Puts `text` in the chat's message box, for the student to finish and send. */
  // SHORTCUT: an Open WebUI that ignores `input:prompt` leaves the button doing nothing; upgrade: show the text to copy.
  ask(text) {
    parent.postMessage({ type: "input:prompt", text }, "*");
  }
}
