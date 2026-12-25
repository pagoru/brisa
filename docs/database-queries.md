# Database queries and copying rows

Part of the [Database card](database.md).

## Queries

**New Query** is in the menu of a connection or database. Queries save themselves and are listed under their database, where you can rename them or move them to the Trash. They are files in `queries`, next to `settings.json`; removing their connection moves them to the Trash too.

One file can hold many queries. **To Query** of a table adds to the file of its database that was written last, after two empty lines, with the `;` that the query before may lack. Without a file it starts one.

Cmd/Ctrl+Enter runs what the green box shows: the statement at the cursor, or only the selected text. Tables, columns and aliases complete as you type.

- The first 1000 rows are shown; the rest is not read.
- The session stays the same between runs, so variables and transactions work.
- **What changes something asks first.** Sessions are read only on the server itself; a statement that could write runs in a writable one only after you confirm it.
- The body of a `CREATE PROCEDURE`, `FUNCTION`, `TRIGGER` or `EVENT` is part of it, with its semicolons.

## Selecting

As in a spreadsheet. Click a cell, the number of a row or the name of a column, or drag over several; the corner or Cmd/Ctrl+A selects everything.

- **Shift** with a click or the arrows moves the edge of the last area and keeps where it started, so the way back makes it smaller.
- **Cmd/Ctrl** with a click adds a cell, row or column, or takes it out if it was selected.
- The arrows, Page Up and Down, Home and End move the cursor; Cmd/Ctrl with them goes to the edge. Enter edits or opens the value, Escape selects nothing.
- With two numbers or more selected, their **Sum** shows below. Empty cells, `NULL` and other text do not count.

## Copying rows

Below the rows of a table or query, choose a format: **CSV**, **TSV**, **JSON array** with an object for each row, **JSON object** or **SQL inserts**, one statement with all rows. Cmd/Ctrl+C or **Copy Selected** puts what is selected on the clipboard, to paste in a file or a spreadsheet; **Copy All** takes the rows that are shown. Cmd/Ctrl+C on a single cell copies its value alone.

- The copy has every column with something selected. Where a row lacks one of them, CSV and TSV have nothing, JSON `null` and inserts `DEFAULT`, as if it were not named.
- **JSON object** makes one object of two columns: the one on the left has the keys, the other the values. It says so when the selection is something else, and refuses keys that repeat or are `NULL`, which would lose values.
- Long values are copied whole, up to 5 MB each and 64 MB in all.
- Changes that were not saved are not in the copy.
- In CSV and TSV, `NULL` is nothing and an empty text is `""`. Binary values are hexadecimal.
- Inserts leave out generated columns. A query over several tables says `table_name`, for you to change.
