#!/bin/sh
# Serve the repo at http://localhost:PORT/ (default 8000) for editing the lectures (dayN/lecture.html)
# and worksheets (dayN/worksheet.md, shown as dayN/worksheet.html): they reload when saved.
#
#     ./dev-view.sh [PORT]
#
# Needs python3 with markdown-it-py (pip install markdown-it-py), or uv to supply it.
cd "$(dirname "$0")" || exit 1
if python3 -c "import markdown_it" 2>/dev/null; then
  exec python3 tools/dev-view.py "$@"
elif command -v uv >/dev/null 2>&1; then
  exec uv run --quiet --with markdown-it-py python3 tools/dev-view.py "$@"
else
  echo "dev-view.sh needs markdown-it-py: pip install markdown-it-py" >&2
  exit 1
fi
