---
id: "0014"
type: feature
status: in-progress
priority: p3
area: editor
summary: Infer PHP array keys and types like deep-assoc-completion
assignee: "cout970"
resolution: ""
created: 2026-12-18
---

## Description

PHP code passes data in associative arrays whose keys no type describes, so completion knows nothing about them. The JetBrains plugin [deep-assoc-completion](https://plugins.jetbrains.com/plugin/9927-deep-assoc-completion) infers them from the code. Brisa should do the same.

Brisa has no plugin system, and this issue does not ask for one: build it as a part of Brisa of its own, beside the PHP language server, with a setting to turn it off.

## Steps to reproduce

n/a

## Expected

- Inside `$user['']`, completion lists the keys `$user` has, with the type of each, even when the array was built in another function or file.
- Go to definition on a key goes to where it is set.
- A value that is an object completes its methods and properties: `$row['user']->`.
- Keys come from array literals, later assignments (`$a['x'] = …`), returned values, the arguments callers pass to a function, common built-ins (`array_map`, `array_merge`, `array_column`, `array_filter`…) and PHPDoc: `@return array ['ok' => true]`, `@param $x = Some::expression()` and array shapes (`array{id: int}`).
- String values a variable is compared with or assigned are offered too.

## Actual

n/a

## Environment

- Brisa version / commit: master 840dbf9
- OS and version: Arch Linux, kernel 6.18.68-2-lts
- Deno / Node versions: Deno 2.9.3, Node 25.1.0

## Acceptance criteria

- [ ] Each source of keys above has a test.
- [ ] Works across files, with and without a language server installed; its items join the server's without duplicates.
- [ ] The search has a depth and time limit, never blocks typing, and recursive code does not hang it.
- [ ] Docs added.

## Notes

Source and behavior to compare with: https://github.com/klesun/deep-assoc-completion (check its license before reusing code). Its other features (PHPUnit data set navigation, transpiling to JS) are out of scope. Keys of `PDOStatement::fetch()` can come after 0015.

Depends on 0005 for PHP projects. Language servers: `app/client/lsp/`.
