// Runs one regex search for gutenberg.js, off the page's thread, so that a regex that takes forever
// can be stopped (gutenberg.js terminates this worker after a time limit) without freezing the page.
import { findSpans } from "./gutenberg.js";

self.onmessage = ({ data: { text, source } }) => {
  try {
    const spans = findSpans(text, source);
    self.postMessage({ ok: true, spans }, [spans.buffer]);
  } catch (e) {
    self.postMessage({ ok: false, error: e.message });
  }
};
