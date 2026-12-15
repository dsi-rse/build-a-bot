// The worksheets' problem checkboxes: a checked problem goes grey, and which ones are checked is
// remembered in localStorage (one key per worksheet, from <body data-key>: a list of problem ids).
(() => {
  const key = document.body.dataset.key;
  let done;
  try { done = new Set(JSON.parse(localStorage.getItem(key)) || []); } catch (e) { done = new Set(); }
  const save = () => { try { localStorage.setItem(key, JSON.stringify([...done])); } catch (e) {} };
  for (const box of document.querySelectorAll(".problem input.done")) {
    const problem = box.closest(".problem");
    const show = () => problem.classList.toggle("checked", box.checked);
    box.checked = done.has(problem.id);
    show();
    box.addEventListener("change", () => {
      if (box.checked) done.add(problem.id); else done.delete(problem.id);
      save();
      show();
    });
  }
})();
