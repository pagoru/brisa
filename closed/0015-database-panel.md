---
id: "0015"
type: feature
status: done
priority: p3
area: other
summary: Database panel, starting with MySQL
assignee: "cout970"
resolution: "PR #319"
created: 2026-12-18
---

## Description

A card to connect to databases and look inside them without leaving Brisa. MySQL first. PostgreSQL, SQLite and ClickHouse come later in their own issues, so the code must not assume MySQL outside its driver.

## Steps to reproduce

n/a

## Expected

- **Connections**: add, edit, test and remove. Host, port, user, password, database, TLS. Kept per project.
- **SSH tunnel**: optional per connection: host, port, user, and a key file or the SSH agent. `~/.ssh/config` hosts work. The tunnel opens with the connection and closes with it, and an unknown host key is asked about, never accepted silently.
- **Browse**: databases, tables and views; for each table its columns, indexes, foreign keys and `CREATE` statement.
- **Rows**: a paged grid with sorting and a filter. Large values are cut, with a way to see them whole.
- **Query**: an editor with SQL colors, run the statement at the cursor, results in the same grid, cancel a running query.
- Browsing is read only. A query that changes data or structure runs only from the query editor, and asks first.

## Actual

n/a

## Environment

- Brisa version / commit: master 840dbf9
- OS and version: Arch Linux, kernel 6.18.68-2-lts
- Deno / Node versions: Deno 2.9.3, Node 25.1.0

## Acceptance criteria

- [ ] Connects to MySQL 8 directly and through an SSH tunnel.
- [ ] Passwords and passphrases are in the system's keychain, never in `brisa.json`, `settings.json`, logs or errors.
- [x] Nothing connects by itself when a project opens, and `brisa.json` cannot add a connection that does.
- [ ] Tables of millions of rows open quickly: rows are read by page, never whole.
- [ ] No query or connection blocks the UI; a lost connection says so and offers to retry.
- [x] Databases sit behind one driver interface in `app/core`.
- [x] Tests against a MySQL container, skipped without Docker; docs added.

## Notes

The Docker card (0009) can later offer the databases of a project's containers. Editing cells in the grid is out of scope.

2026-12-20: implemented in PR #319. Editing cells and the rest of the second step are in 0073.

2026-12-22: PR #319 merged as 51fa981. The unticked criteria are built but not confirmed: the PR did not try a real SSH tunnel, a real keychain, TLS certificate verification, macOS or Windows, and does not report on very large tables or lost connections.
