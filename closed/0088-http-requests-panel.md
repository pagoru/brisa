---
id: "0088"
type: feature
status: done
priority: p2
area: other
summary: HTTP Requests panel like Insomnia, as an interface over the project's .http files
assignee: "claude (PR 348)"
resolution: "PR #348"
created: 2026-12-22
---

## Description

A panel in the style of Insomnia to browse, edit and send the project's HTTP requests. It has no storage of its own: every request lives in a `.http` or `.rest` file, and every change made in the panel is an edit of that file's text. The user approved the mockup on 2026-12-22.

## Steps to reproduce

n/a

## Expected

- A card opened from the rail, with three parts: the project's request files and their requests, a form for the selected request, and its response.
- The form edits method, address, query parameters, headers, authorization and body. Unchecking a header comments its line out.
- An edit changes only the lines it is about. Comments, order and spacing of the rest of the file stay as they were.
- If the file is open in an editor, the edit goes through that editor (undo works), and typing there updates the form.
- A new request file can go in any folder of the project: a folder picker in the panel, and New Request File… on a folder in the Project card.
- New, rename, duplicate and delete a request; Copy as cURL; Open in File goes to its line.
- Environments dialog: variables by environment in a table, over http-client.env.json and its private twin, keeping their comments and order. Private moves a variable to the private file, and it offers to add that file to .gitignore.
- Environment picker, with variables without a value marked.

## Actual

`.http` files run from the editor's gutter, and the HTTP Responses card shows the response and the history (docs/http.md). There is no list of the project's requests and no form.

## Environment

- Brisa version / commit: master 733a724
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Mockup approved by the user.
- [x] All `.http` and `.rest` files of the project are listed, ignored ones left out.
- [x] Every form edit round-trips through the file, with unit tests that the other lines are byte for byte the same.
- [x] Sending uses the existing `runRequest`, so variables, history and named responses work the same.
- [x] Works in a narrow card.
- [x] Docs updated (docs/http.md, docs/rail.md).
- [x] Files shown as a folder tree, limited by the folder filter of the searches, tasks and Project card.

## Notes

PR: https://github.com/pagoru/brisa/pull/348 (branch `feat/0088-http-requests-panel`)

The user suggested https://github.com/restcli/restcli to run requests "if needed". Brisa already sends requests itself (`app/core/src/http.rs`), so it is not needed: its last tagged release is 2.0.1 (December 2021), and that version needs Java installed. What it would add is response handler scripts (`> {% %}`), which Brisa skips.
