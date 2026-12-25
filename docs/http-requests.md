# HTTP Requests card

The project's requests as a form, in the style of Insomnia. It keeps nothing of its own: every request is a block of a `.http` or `.rest` file ([http.md](http.md)), and every change is an edit of that file's text. Open it from the rail.

## Parts

- **List**: the request files of the project as a folder tree, also not committed ones, without what git ignores. A folder holding only one folder is joined with it. Click a request to open it, double-click to go to its line in the file, right-click for Send, Copy as cURL, Rename, Duplicate and Delete. **+** adds a request to the selected file, or a new file.
- **Form**: method, address, Params, Headers, Auth and Body (JSON, Form, XML, Text or a File).
- **Response**: the same tabs and history as the HTTP card. Picking a request shows its last kept response.

**Folder: whole project** limits the list to one folder. It is the [folder filter](search.md) of the searches, the tasks and the Project card, so it changes in all of them; a folder's menu has **Filter from Here** too. The tree then starts inside that folder and new requests go there, while the open request stays open.

The lines between the parts can be dragged. A narrower card puts the response under the form, and a narrow one hides the list behind **All requests**. ⌘⏎ sends.

## What an edit changes

- Only its own lines. Comments, order, response scripts and line endings stay.
- Unchecking a header comments its line out (`# X-Debug: 1`). A commented header shows unchecked.
- Auth is the `Authorization` header, and the body type sets `Content-Type`.
- An address written over several lines stays that way.
- If the file is open in an editor, the edit is made there: undo has it, and it is saved as typing is. Otherwise it is written after a short pause. If another program changed the file meanwhile, its version stays and the card says so.
- Typing in the file updates the form.

Variables are colored. One without a value is underlined, and pointing at one shows its value.

## New request files

A request file can be in any folder, beside the code it is for. Right-click a folder in the Project card > **New Request File…**, or use **+** in the card, which lists the project's folders with a filter.

## Environments

The gear beside the environment list edits `http-client.env.json` and `http-client.private.env.json` as a table: a row for each variable, a column for each environment.

- **All** is `$shared`: used where an environment has no value of its own.
- **Private** moves a variable to the private file. If git does not ignore that file, a button adds it to `.gitignore`.
- **Kept in** picks the folder: the files apply to the requests in it and in the folders inside it.
- Click an environment's name to use, rename or delete it.
- Rows and columns stay in place when something changes. The order is remembered on this computer, since two files have none between them.

Comments and the order of the files are kept. A file that is not valid JSON, or cannot be read, is not edited. Removing a private variable asks first, as git does not have it.

## Code

In `plugins/brisa/http/src/`, with the stores and the editor in `app/client/http/`:

| File | What |
| --- | --- |
| `RequestsCard.tsx` | List, menus and layout |
| `RequestForm.tsx`, `Field.tsx` | The form, and a field with colored variables |
| `edit.ts` | Changes one part of a request in a file's text (tests beside it) |
| `requestTree.ts` | The rows of the tree, from `git/changeTree.ts` (tests beside it) |
| `requestFiles.ts` | Reads the files, and writes edits to the editor or the disk |
| `NewFileDialog.tsx` | Name and folder of a new file |
| `EnvironmentsDialog.tsx`, `environments.ts` | The table, and its edits of the two JSON files |

`editor/buffers.ts` has the open editors: `edit` types into one, `onBuffer` tells when one changed.
