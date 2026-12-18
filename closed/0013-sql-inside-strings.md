---
id: "0013"
type: feature
status: done
priority: p3
area: editor
summary: Color and complete SQL inside strings
assignee: "cout970"
resolution: "PR #277"
created: 2026-12-18
---

## Description

SQL written inside a string of another language is plain string color. Detect it by its content and treat it as SQL, as IntelliJ's language injection does.

## Steps to reproduce

n/a

## Expected

- In TypeScript, JavaScript, PHP and Rust strings (also template literals, heredocs and raw strings), text that is a SQL statement gets SQL colors: `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `REPLACE`, `WITH`, `CREATE`, `ALTER`, `DROP`, `TRUNCATE`.
- Detection ignores case, leading whitespace and SQL comments, and wants the shape of a statement, not only its first word: `SELECT … FROM`, `INSERT INTO`, `UPDATE … SET`. "Select an option" and "Update failed" stay strings.
- Interpolations (`${id}`, `$id`, `{$row['id']}`) keep the colors of their language. Placeholders (`?`, `:name`, `$1`) are not errors.
- Completion offers SQL keywords inside the string.
- A setting turns it off.

## Actual

n/a

## Environment

- Brisa version / commit: master 840dbf9
- OS and version: Arch Linux, kernel 6.18.68-2-lts
- Deno / Node versions: Deno 2.9.3, Node 25.1.0

## Acceptance criteria

- [ ] SQL is colored in each language above, also over several lines.
- [ ] Ordinary sentences that start with a SQL word are not colored.
- [ ] Interpolations and placeholders are handled.
- [ ] Typing stays responsive in large files (docs/typing.md).
- [ ] Tests for detection; docs/editor.md and docs/settings.md updated.

## Notes

Grammars: `app/client/editor/language.ts`; colors: `app/client/editor/syntax.ts`. `@codemirror/lang-sql` has the grammar, and Lezer's `parseMixed` nests one. Table and column names from a real database can come after 0015.
