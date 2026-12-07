# Editor popups

For TypeScript and JavaScript.

## Completion

- Opens after a dot or while typing a name. Ctrl+Space asks for it.
- Each row has a round icon for its kind (method, function, property, variable, class, interface, type, enum), the name with the typed letters in bold, its parameters, and its type at the right.
- The selected row's signature and documentation show beside the list.
- Letters can skip: `gEBI` finds `getElementById`.
- Enter or Tab inserts. Esc closes.

Only the first 40 rows get parameters and a type, to stay fast. There is no automatic import yet.

Code: `app/client/editor/completion.ts`, and `app/core/types/main.ts` for the service.

## Hover

Resting the pointer on code shows its type and documentation, see [development.md](development.md).
