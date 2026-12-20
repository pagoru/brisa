# Database queries and copying rows

Part of the [Database card](database.md).

## Queries

**New Query** is in the menu of a connection or database. Queries save themselves and are listed under their database, where you can rename them or move them to the Trash. They are files in `queries`, next to `settings.json`; removing their connection moves them to the Trash too.

One file can hold many queries. **To Query** of a table adds to the file of its database that was written last, after two empty lines, with the `;` that the query before may lack. Without a file it starts one.

Cmd/Ctrl+Enter runs what the green box shows: the statement at the cursor, or only the selected text. Tables, columns and aliases complete as you type.

- The first 1000 rows are shown; the rest is not read.
- The session stays the same between runs, so variables and transactions work.
- **What changes something asks first.** Sessions are read only on the server itself; a statement that could write runs in a writable one only after you confirm it.
- To run a `CREATE PROCEDURE` or another statement with `;` inside, select all of it.

## Copying rows

Below the rows of a table or query, choose a format: **CSV**, **TSV**, **JSON** or **SQL inserts**, one statement with all rows. **Copy All** puts the rows that are shown on the clipboard, to paste in a file or a spreadsheet.

Click a row to select it; Shift, Cmd/Ctrl or dragging over the row numbers select more, and Cmd/Ctrl+A or the corner selects all. Then Cmd/Ctrl+C or **Copy Selected** copies only those. Text marked inside a value is copied as it is.

- Long values are copied whole, up to 5 MB each and 64 MB in all.
- Changes that were not saved are not in the copy.
- In CSV and TSV, `NULL` is nothing and an empty text is `""`. Binary values are hexadecimal.
- Inserts leave out generated columns. A query over several tables says `table_name`, for you to change.
