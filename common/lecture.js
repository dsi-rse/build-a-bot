// The lectures' shared setup (dayN/lecture.html), from the ai-in-5-demos talk's index.html:
// Reveal on a fixed 1600 x 900 canvas, the keyboard handed to demo slides, and the hold-R frame.
//
//   startLecture({ warmUp: ["demos/…/page.html", …] })
//
// warmUp (optional) lists TensorFlow.js demos whose GPU programs are compiled at the start,
// unseen, so they don't freeze on first use; it needs TFHost (demos/common/tf-host.js).

function startLecture(opts) {
  opts = opts || {};
  Reveal.initialize({
    // a fixed 1600 x 900 canvas, like the demos, scaled to fit the window
    width: 1600,
    height: 900,
    margin: 0,
    minScale: 0.05,
    maxScale: 10,
    center: false,          // content starts at the top, where you put it (not vertically centered)
    hash: true,             // the URL tracks the slide, so a reload returns to it
    transition: "none",
    backgroundTransition: "none",
    controls: false,        // no on-screen arrows (they would sit on top of the demos)
    progress: true,         // thin progress bar along the bottom
    preloadIframes: false,  // a demo starts only when its slide is shown, and stops when you leave
  });

  // On a demo slide, hand the keyboard to the demo (so its keys, like the space bar, work at
  // once); the demo passes ←, →, PageUp, and PageDown back here (see demos/common/stage.js).
  // On any other slide, take the keyboard back.
  function focusSlide() {
    const slide = Reveal.getCurrentSlide();
    if (!slide.hasAttribute("data-background-iframe")) {
      if (document.activeElement && document.activeElement.tagName === "IFRAME") document.activeElement.blur();
      window.focus();
      return;
    }
    let tries = 0;
    const attempt = () => {
      const frame = Reveal.getSlideBackground(slide).querySelector("iframe");
      if (frame && frame.contentWindow) {
        const give = () => { frame.focus(); frame.contentWindow.focus(); };
        if (frame.contentDocument && frame.contentDocument.readyState === "complete") give();
        else frame.addEventListener("load", give, { once: true });
      } else if (tries++ < 50) setTimeout(attempt, 50);
    };
    attempt();
  }
  Reveal.on("ready", focusSlide);
  Reveal.on("slidechanged", focusSlide);
  if (opts.warmUp && opts.warmUp.length && window.TFHost) Reveal.on("ready", () => TFHost.warmUp(opts.warmUp));

  // While R is held down, outline the 1600 x 900 slide, shade the rest of the window, and say how
  // far the window is from 16:9, to help size a window when not in full screen. A demo that has the
  // keyboard passes R up as a {aspectFrame: true/false} message (see demos/common/stage.js).
  const aspectFrame = document.createElement("div");
  aspectFrame.id = "aspect-frame";
  aspectFrame.appendChild(document.createElement("div"));
  document.body.appendChild(aspectFrame);
  function showAspectFrame(on) {
    aspectFrame.classList.toggle("on", on);
    if (!on) return;
    const r = document.querySelector(".reveal .slides").getBoundingClientRect();
    const ww = window.innerWidth, wh = window.innerHeight;
    Object.assign(aspectFrame.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    const tall = Math.round(wh - ww * 9 / 16), wide = Math.round(ww - wh * 16 / 9);
    const fix = tall > 0 ? `${tall} px too tall` : wide > 0 ? `${wide} px too wide` : "16:9 exactly";
    // and whether the translation demo's model has loaded yet
    const mt = window.TranslatorHost ? ` · translation model: ${window.TranslatorHost.status}` : "";
    // and the base-LLM's (Day 2's last slide; see common/llm-host.js)
    const st = window.LLMHost && window.LLMHost.state;
    const llm = st ? ` · base-LLM: ${st.phase}${st.frac != null && st.phase !== "ready" ? " " + Math.floor(100 * st.frac) + "%" : ""}` : "";
    aspectFrame.firstChild.textContent = `window ${ww} × ${wh}: ${fix}${mt}${llm}`;
  }
  const isTyping = (t) => t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  const isR = (e) => e.key.toLowerCase() === "r" && !e.ctrlKey && !e.metaKey && !e.altKey;
  document.addEventListener("keydown", (e) => { if (isR(e) && !isTyping(e.target)) showAspectFrame(true); });
  document.addEventListener("keyup", (e) => { if (e.key.toLowerCase() === "r") showAspectFrame(false); });
  window.addEventListener("message", (e) => {
    if (e.data && typeof e.data === "object" && "aspectFrame" in e.data) showAspectFrame(!!e.data.aspectFrame);
  });
  window.addEventListener("blur", () => { if (!document.querySelector("iframe:focus")) showAspectFrame(false); });
  window.addEventListener("resize", () => { if (aspectFrame.classList.contains("on")) showAspectFrame(true); });
}
