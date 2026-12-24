# Example: CSV files as a database

A whole kind of database, in Rust: each `.csv` file of a folder is a table. Rust fits here, because drivers and big results stay out of the window. The API is in [database.md](database.md).

```rust
use brisa_api::prelude::*;

struct Csv {
    brisa: Brisa,
}

struct Folder {
    brisa: Brisa,
    path: String,
}

impl Folder {
    fn read(&self, table: &str) -> Result<Vec<Vec<String>>> {
        let text = self.brisa.files().read_text(&format!("{}/{table}.csv", self.path))?;
        Ok(text.lines().map(|line| line.split(',').map(String::from).collect()).collect())
    }
}

impl DatabaseKind for Csv {
    fn open(&self, options: &[(String, String)], _password: Option<&str>) -> Result<Box<dyn DatabaseSession>> {
        let path = options.iter().find(|(name, _)| name == "folder").map(|(_, value)| value.clone());
        Ok(Box::new(Folder { brisa: self.brisa.clone(), path: path.unwrap_or_default() }))
    }
}

impl DatabaseSession for Folder {
    fn tables(&self) -> Result<Vec<Table>> {
        let files = self.brisa.files().list(&format!("{}/*.csv", self.path), ListOptions::default())?;
        let name = |path: &str| path.rsplit('/').next().unwrap_or(path).trim_end_matches(".csv").to_string();
        Ok(files.iter().map(|it| Table { name: name(&it.path), ..Default::default() }).collect())
    }

    fn columns(&self, table: &str) -> Result<Vec<Column>> {
        let names = self.read(table)?.into_iter().next().unwrap_or_default();
        Ok(names.into_iter().map(|name| Column { name, kind: "text".into(), ..Default::default() }).collect())
    }

    fn rows(&self, table: &str, page: Page) -> Result<Rows> {
        let mut lines = self.read(table)?.into_iter();
        let columns = lines.next().unwrap_or_default();
        let mut rest = lines.skip(page.from as usize);
        let rows = rest.by_ref().take(page.count as usize);
        let rows = rows.map(|row| row.into_iter().map(Value::from).collect()).collect();
        Ok(Rows { columns, rows, more: rest.next().is_some(), changed: None })
    }

    fn query(&self, _text: &str, _values: &[Value]) -> Result<Rows> {
        Err(Error::failed("CSV files have no queries"))
    }
}

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let fields = vec![Setting::text("folder", "Folder", "data").about("Where the .csv files are.")];
    brisa.database()?.add_kind("csv", "CSV files", "table", fields, Csv { brisa: brisa.clone() })?;
    Ok(())
}
```

Its `plugin.json`:

```json
{
  "id": "csv",
  "name": "CSV Files",
  "version": "1.0.0",
  "brisa": "1",
  "about": "CSV files in the Database panel",
  "core": "core",
  "requires": { "database": "1" },
  "permissions": { "files": "read" },
  "changes": { "database": "A new kind of database" }
}
```
