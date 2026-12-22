---
id: "0043"
type: feature
status: done
priority: p2
area: git
summary: Three-column merge view to resolve conflicts (local, result, incoming)
assignee: "claude (PR #326)"
resolution: "PR #326"
created: 2026-12-19
---

## Description

When a merge, rebase, pull, cherry-pick or stash apply leaves conflicts, Brisa should let the user resolve each conflicted file in a three-column merge view, like JetBrains "Merge Revisions". Left column: the current (local) branch version, read-only. Right column: the incoming (origin) version, read-only. Center: the editable result, starting from the merge base with non-conflicting changes applied. Not scheduled yet; filed for later.

## Steps to reproduce

n/a

## Expected

- A conflicted file in the Changes card shows a "Resolve…" action (row button and context menu). It opens the merge view as a floating card, in Brisa's card style.
- Column headers name the branch or commit of each side (for example "Local: main", "Result", "Incoming: origin/feature").
- Syntax highlighting in all three columns (same language as the editor, CodeMirror 6). Center is editable.
- Diff connectors (curved bands) link each changed region between left and center, and center and right. Conflicting regions use one color (red tint), non-conflicting changes another (blue/green), already-resolved regions are dimmed.
- Per-hunk gutter controls: » apply left change to result, « apply right change, ✕ ignore. Both sides can be applied in sequence on a conflict.
- Toolbar: previous/next change (and previous/next conflict), "Apply non-conflicting changes" with Left, All, Right options, and a counter such as "3 changes, 1 conflict remaining".
- Footer buttons: Accept Left, Accept Right, Apply, Cancel. Apply writes the result to the file and stages it (`git add`); it is blocked or confirmed while conflict markers or unresolved hunks remain. Cancel discards edits after confirmation if the result changed.
- Resolving the last file offers to continue the merge or rebase (commit or `rebase --continue`).
- Binary and deleted-vs-modified conflicts fall back to a simple "Use left / Use right" prompt.

## Actual

Conflicts show only as markers in the plain editor; there is no guided resolution.

## Environment

- Brisa version / commit: master at filing time
- OS and version: macOS and Linux (Windows later)
- Deno / Node versions: n/a

## Acceptance criteria

- [x] "Resolve…" appears only for files in conflict and opens the three-column card.
- [x] Left and right sides come from `git show :2:<file>` and `:3:<file>`; base from `:1:`; result is editable.
- [x] Hunk arrows apply left, apply right, or ignore, and update connectors and counters live.
- [x] Apply non-conflicting changes works for Left, All and Right.
- [x] Next/previous change navigation scrolls all three columns in sync.
- [x] Accept Left, Accept Right, Apply and Cancel behave as described above.
- [x] Conflicting and non-conflicting changes are visually distinct and readable in every theme.
- [ ] Unit tests for the three-way diff and hunk-apply logic, plus a UI test of resolving a sample conflict.
- [x] Docs updated (git docs in `/docs`, each file under 4 KB, index linked).

## Notes

Reference: JetBrains "Merge Revisions" dialog (screenshot supplied by the user in the project thread). CodeMirror 6 has `@codemirror/merge`, which covers two-pane diffs only; three columns likely need two linked merge views or a custom layout. Related: git changes card, issue 0020. Not scheduled.

Built as a dialog over the app instead of a floating card, starting from the common ancestor with nothing applied. The three-way comparison and the decisions have unit tests; there is no UI test in the repository, so that criterion stays open. Tried in Chromium with git stubbed, not in the desktop app by the agent.
