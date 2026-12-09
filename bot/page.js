// The block pages' elements (bot/ui.js finds them by id), so that each page (dev-test, days 2–4) is
// just its options. The page loads Blockly (lib/blockly: blockly_compressed.js, en.js,
// field_multilineinput.js) and bot.css first.
export function mountBotPage() {
  document.body.insertAdjacentHTML("afterbegin", `
<main>
  <div id="bar">
    <div id="tooltabs"></div>
    <div id="bardivider" title="drag to resize"></div>
    <div id="progtabs"></div>
    <button id="run"></button>
  </div>
  <div id="blockly">
    <div id="vdivider" title="drag to resize"></div>
    <div id="toolscroll"><div></div></div>
    <label id="showall" style="display: none"><input type="checkbox"> Show all</label>
    <svg id="trashballoon" style="display: none"><path/></svg>
    <div id="trashscroll" style="display: none"><div></div></div>
    <div id="convo">
      <div id="feed"></div>
      <div id="compose">
        <textarea id="reply" disabled></textarea>
        <button id="send" title="send (Enter); Shift+Enter makes a new line" disabled></button>
      </div>
    </div>
    <div id="view">
      <button id="step" title="one piece at a time"></button>
      <button id="restart" title="clear everything and start over"></button>
      <span class="gap"></span>
      <button id="fit" title="show everything"></button>
      <button id="zoomin" title="zoom in">+</button>
      <button id="zoomout" title="zoom out">−</button>
    </div>
    <div id="history">
      <button id="undo" title="undo (⌘Z or Ctrl+Z)">⌘Z undo</button>
      <button id="redo" title="redo (⌘Y or Ctrl+Y)">⌘Y redo</button>
    </div>
    <div id="status"></div>
    <div id="oops"></div>
  </div>
</main>`);
}
