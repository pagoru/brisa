# PHP array keys

Put the cursor between the quotes in `$row['']`. The completion popup shows the keys Brisa can infer and the type of each value. Ctrl+Space asks again. Tab accepts the selected row. Right after `$row[`, accepting a key adds the quotes too.

```php
<?php
// people.php
class User {
    public function name(): string { return 'Ana'; }
}
function person(int $id) {
    $row = ['id' => $id, 'user' => new User()];
    $row['active'] = true;
    return $row;
}
```

In another file in the same project, `$row = person(42);` gives you `id` (int), `user` (User) and `active` (bool). Type `$row['user']->` to see `name()`. Use [Go to Definition](symbols.md) on `active` to open the assignment in `people.php`.

**Settings > Languages > PHP > Infer array keys** (`languages.php.arrayKeys`, on by default) controls these suggestions and jumps. They work without Composer, PHP or a [language server](language-servers.md). When a server runs, its suggestions and Brisa's share one popup.

## What Brisa reads

- Array literals, assignments to individual keys, nested arrays, loops and destructuring.
- Function and method returns, the arguments callers pass, and object properties. Open editors take precedence over the saved files.
- Arguments taken by reference: after `fill($row)`, the keys that `function fill(&$row)` sets, also through methods and closures. `foreach ($rows as &$row)` changes `$rows`.
- Built-ins such as `array_map`, `array_merge`, `array_column` and `array_filter`. Try completion inside the callback of `array_filter` or the column name in `array_column($rows, '')` to see a row's keys.
- String literals assigned to a variable or compared with it. For example, after `$mode = 'draft';`, the comparison `$mode === ''` offers `draft`.

PHPDoc can supply missing information, including fields listed with `@type` inside a parameter block. These examples describe a return value, a parameter and a list of rows.

```php
/** @return array ['ok' => true] */
/** @param $options = Defaults::options() */
/** @var list<array{id: int, name?: string}> $users */
```

## Limits

Brisa reads code without running it. Several possible values may contribute keys. Dynamic names, runtime data such as database rows, and very deep calls can leave gaps.

The first request indexes declarations and calls in the project's file search results. The index skips symlinks and files over 500,000 bytes. After a file change only changed files need to be read again. A Web Worker parses files on demand.

Each pass follows up to 40 levels, checks up to 24 files on disk and spends up to 120 ms on inference. A request can make up to eight passes to load missing files. The editor stops waiting after three seconds. A large search can return a partial answer.

The index is in `app/core/src/php_index.rs`. The worker, editor integration and tests are in `app/client/php/arrays/`.
