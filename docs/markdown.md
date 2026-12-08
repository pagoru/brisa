# Markdown

`.md` and `.markdown` files have three buttons above the text:

| Button | Shows |
| --- | --- |
| Editor Only | The text. The default |
| Editor and Preview | Both, side by side |
| Preview Only | The rendered document |

The choice is remembered per file on this computer. Jumping to a line from a search while in Preview Only shows the editor that one time.

## Preview

- Follows the text as you type, saved or not.
- Tables, task lists, strikethrough, and colored code blocks. Front matter shows as YAML.
- Relative links open the file; `#heading` links scroll to it. A leading `/` is the project folder.
- Web links open in the [Web Preview card](preview.md). Sites that forbid framing stay blank there.
- Images are shown when they are files on disk.

## Limits

- Raw HTML is not rendered, only its text. A file must not be able to run anything inside the app.
- Remote images, such as badges, show their alternative text. The app does not fetch them.
- The two sides scroll on their own, and the split is always half and half.
- An image changed on disk shows after reopening the file.

Code: `app/client/markdown/`. Tests: `markdown/render.test.ts`.
