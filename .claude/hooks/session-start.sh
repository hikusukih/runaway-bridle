#!/bin/bash
# Session startup hook for runaway-bridle.
# Runs on session start/resume in Claude Code.
#
# Always:
#   1. Fetch origin/main
#   2. Print branch + latest main
#   3. Fetch open GitHub issues and print summary

set -euo pipefail

REPO="hikusukih/runaway-bridle"

echo "=== Session Start ===" >&2
echo "Branch: $(git branch --show-current 2>/dev/null || echo unknown)" >&2

# ── 1. Fetch origin/main ──────────────────────────────────────────────────────
if git remote get-url origin &>/dev/null; then
  git fetch origin main --quiet 2>/dev/null || echo "Warning: could not fetch origin/main" >&2
fi

# ── 2. Base context ───────────────────────────────────────────────────────────
echo ""
echo "=== Session Context ==="
echo "Branch: $(git branch --show-current 2>/dev/null || echo unknown)"
echo "Latest main: $(git log origin/main --oneline -1 2>/dev/null || echo 'not fetched')"

# ── 3. GitHub issues ──────────────────────────────────────────────────────────
if [ -z "${GH_TOKEN:-}" ]; then
  echo ""
  echo "GH_TOKEN not set — skipping issue fetch."
  exit 0
fi

echo ""
echo "=== Open Issues ==="

curl -sf \
  -H "Authorization: token $GH_TOKEN" \
  -H "Accept: application/vnd.github.v3+json" \
  "https://api.github.com/repos/$REPO/issues?state=open&per_page=100&sort=updated&direction=desc" \
| python3 -c "
import sys, json

issues = [i for i in json.load(sys.stdin) if not i.get('pull_request')]

if not issues:
    print('No open issues.')
    sys.exit(0)

for i in issues:
    labels = ', '.join(l['name'] for l in i.get('labels', []))
    milestone = i['milestone']['title'] if i.get('milestone') else ''
    parts = [f\"#{i['number']}\", i['title']]
    if labels:
        parts.append(f'[{labels}]')
    if milestone:
        parts.append(f'({milestone})')
    print('  ' + '  '.join(parts))

print(f\"\nTotal: {len(issues)} open issue(s)\")
" 2>/dev/null || echo "Warning: failed to fetch or parse issues" >&2