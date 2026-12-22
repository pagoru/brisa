# Comments

Line comment (Cmd+/ or Ctrl+/) and block comment add markers, and remove them when run again. Markers never stack.

## JSX

Between JSX children, `//` would show up as text on the page, so each line gets `{/* */}`:

| Where the line is | Comment |
| --- | --- |
| Between children: elements, text, `{...}`, closing tags | `{/* <Card /> */}` |
| Attributes, and code inside braces | `// size="1"` |
| The outermost element, such as the one after `return (` | `// <div>` |

- A selection that starts at a child element is commented as a whole: its attribute and code lines get `{/* */}` too.
- The outermost element is in plain JavaScript, where `{/* */}` would be an empty object.
- A `*/` in the commented text becomes `*\/`, and turns back when uncommenting.
- Uncommenting works from anywhere in the comment, also one over several lines, and takes the braces away.
- Lines between children that start with `//` are uncommented too.

This works in `.tsx`, `.jsx`, `.js`, `.mjs` and `.cjs` files.

Code: `app/client/editor/comments.ts`. Tests: `comments.test.ts`.
