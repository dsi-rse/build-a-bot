#!/usr/bin/env python3
"""Turn a worksheet's Markdown (dayN/worksheet.md) into its HTML page (dayN/worksheet.html).

    python3 tools/worksheet.py            builds every */worksheet.md in the repo
    python3 tools/worksheet.py FILE.md    builds just that one (next to it, as worksheet.html)

Needs markdown-it-py (pip install markdown-it-py). The GitHub Pages workflow runs this before
deploying; ./dev-view.sh renders the same pages on the fly instead (nothing is written to disk).

Problems: a heading whose text starts with "Problem" (after an optional section number, as in
"## 3. Problem: ...") begins a problem, which runs until the next heading of the same or a higher
level, or until a --- line (which then isn't drawn as a rule). Each problem becomes a
<section class="problem"> with a checkbox in its heading; common/worksheet.js greys out checked
problems and remembers them in localStorage.
"""

import html
import os
import re
import sys

from markdown_it import MarkdownIt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = "worksheet.md"
TARGET = "worksheet.html"

PROBLEM = re.compile(r"^(\d+(\.\d+)*\.?\s+)?Problem\b")
UNTITLED = re.compile(r"(\d+(\.\d+)*\.?\s+)?Problem(\s+\d+)?[.:]?")   # no title of its own

md = MarkdownIt("commonmark", {"html": True}).enable(["table", "strikethrough"])


def slug(text):
    s = re.sub(r"[^\w\s-]", "", text.lower()).strip()
    return re.sub(r"[\s_-]+", "-", s) or "problem"


def body_html(text):
    """The worksheet's Markdown as HTML, with its problems wrapped; returns (html, title)."""
    tokens = md.parse(text)
    # links in headings (the apps the students run alongside the worksheet) open in a new tab, and
    # their headings get class="app-link" (no top margin, so a pair of them stays grouped)
    for heading, inline in zip(tokens, tokens[1:]):
        if heading.type == "heading_open":
            for child in inline.children or []:
                if child.type == "link_open":
                    child.attrSet("target", "_blank")
                    child.attrSet("rel", "noopener")
                    heading.attrSet("class", "app-link")
    out = []         # tokens, plus ("open", level, id) / ("close",) markers
    open_level = None  # the heading level of the problem being written, if any
    ids = set()
    sections = []      # the headings (level, slug) enclosing the current position
    title = None
    i = 0
    while i < len(tokens):
        t = tokens[i]
        if t.type == "heading_open":
            level = int(t.tag[1])
            inline = tokens[i + 1]
            if title is None and level == 1:
                title = inline.content
            if not PROBLEM.match(inline.content):
                while sections and sections[-1][0] >= level:
                    sections.pop()
                sections.append((level, slug(inline.content)))
            if open_level is not None and level <= open_level:
                out.append(("close",))
                open_level = None
            if open_level is None and PROBLEM.match(inline.content):
                base = slug(inline.content)
                # a heading that's just "Problem" (or "Problem 2") is named by the section it's in
                if UNTITLED.fullmatch(inline.content.strip()):
                    parent = next((s for lv, s in reversed(sections) if lv < level), None)
                    if parent:
                        base = f"{parent}--{base}"
                pid, n = base, 2
                while pid in ids:
                    pid, n = f"{base}-{n}", n + 1
                ids.add(pid)
                out.append(("open", level, pid))
                open_level = level
                out.extend(tokens[i:i + 3])
                i += 3
                continue
        elif t.type == "hr" and open_level is not None:
            out.append(("close",))   # a --- that ends a problem isn't drawn
            open_level = None
            i += 1
            continue
        out.append(t)
        i += 1
    if open_level is not None:
        out.append(("close",))

    # render runs of tokens, with the problems' wrappers between them
    parts, run, heading_next = [], [], False
    def flush():
        if run:
            parts.append(md.renderer.render(run, md.options, {}))
            run.clear()
    for item in out:
        if isinstance(item, tuple):
            flush()
            if item[0] == "open":
                parts.append(f'<section class="problem" id="{item[2]}">\n')
                heading_next = True
            else:
                parts.append("</section>\n")
        else:
            run.append(item)
            if heading_next and item.type == "heading_open":
                # the checkbox goes inside the heading, before its text
                flush()
                parts[-1] = parts[-1].rstrip("\n") + '<input type="checkbox" class="done" aria-label="done">'
                heading_next = False
    flush()
    return "".join(parts), title


def render(text, page_path):
    """The whole HTML page for a worksheet at page_path (used for its relative links and its key)."""
    rel = os.path.relpath(os.path.abspath(page_path), ROOT)
    depth = rel.count(os.sep)
    up = "../" * depth
    key = "build-a-bot-worksheet:" + os.path.dirname(rel).replace(os.sep, "/")
    body, title = body_html(text)
    title = html.escape(re.sub(r"[*_`]", "", title or "Worksheet"))
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>{title}</title>
<link rel="stylesheet" href="{up}common/worksheet.css">
</head>
<body data-key="{html.escape(key)}">
<main>
{body}</main>
<script src="{up}common/worksheet.js"></script>
</body>
</html>
"""


def build(md_path):
    out_path = os.path.join(os.path.dirname(md_path), TARGET)
    with open(md_path, encoding="utf-8") as f:
        page = render(f.read(), out_path)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(page)
    return out_path


def sources():
    skip = {".git", "node_modules", "FOR-REFERENCE", "lib"}
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = sorted(d for d in dirnames if d not in skip and not d.startswith("."))
        if SOURCE in filenames:
            yield os.path.join(dirpath, SOURCE)


if __name__ == "__main__":
    paths = sys.argv[1:] or list(sources())
    for p in paths:
        print("wrote", os.path.relpath(build(p), ROOT))
