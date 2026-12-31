# Extract Variable

Cmd+Option+V (Alt+Shift+L in the Eclipse keymap), or **Extract Variable** in the menu of a name. Works in JavaScript, TypeScript, JSX, Rust, PHP and Lua, without a language server.

- With an expression selected, it declares it above the statement and puts the name in its place. The selection has to be a whole expression: in `a + b + c`, `b + c` is not one.
- Without a selection it lists the expressions around the cursor, from the smallest.
- When the same expression is there more than once in the function, it asks: only this one, or all of them. The places where a name in it is another one, or has changed since, are left out.
- The name is suggested from the expression, never one that is taken. Every place has a cursor, so typing changes all of them. Esc leaves one cursor. Undo takes one step.

A statement that is only the expression becomes the declaration. An arrow function, a closure, a `match` arm, or an `if` without braces gets them. In Rust, a field that a method is called on is borrowed (`&a.b`).

## Refused, with the reason

- The condition of a loop: it is worked out on each turn. Also the one of an `elseif`.
- In Rust, what a method that may change it is called on, such as `a.items` in `a.items.push(1)`.
- Default values of parameters, class properties and constants, macros in Rust, `fn` and `<?= ?>` in PHP.
- What is called (`a.b` in `a.b()`), written to, or part of an optional chain.

## Limits

- An expression after `&&`, `||` or `?` is worked out earlier than before: `a && a.b` with `a.b` taken out fails when there is no `a`.
- It cannot know whether a call changes what the expression reads, so look before replacing all.
- In Lua, a call that gives several values keeps only the first one.

## Code

`app/client/editor/extract/`: `extract.ts` (where it goes and what changes), `names.ts`, `lua.ts` (a small parser, as the editor's Lua has no syntax tree) and `command.ts`.
