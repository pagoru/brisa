//! The queries of a connection, each a file in `queries/<connection>/<database>/<name>.sql` next to the user's settings,
//! so they outlive their cards and no repository brings one along. Without a database they are in the folder `%`.
//! The calls of the Deno KRV and Deno KV databases are the project's: `<folder>/<name>.ts`, for a connection named `krv:<folder>`.
//! So are the queries of the SQLite ones: `<folder>/<name>.sql`, for `sqlite:<folder>`.

use super::Result;
use serde::Serialize;
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

/// What the name of a connection starts with when its folder is of the project, and how the files there end.
const OF_PROJECT: [(&str, &str); 2] = [("krv:", ".ts"), ("sqlite:", ".sql")];

#[derive(Debug, PartialEq, Serialize)]
pub struct Query {
    schema: String,
    name: String,
}

pub struct Queries {
    folder: PathBuf,
    /// One folder without databases, in the project.
    flat: bool,
    end: &'static str,
}

/// Any name as one that every system takes for a file. `%` starts what was replaced.
fn encode(name: &str) -> Result<String> {
    let last = name.chars().count().saturating_sub(1);
    let mut text = String::new();
    for (i, c) in name.chars().enumerate() {
        let edge = (c == '.' && (i == 0 || i == last)) || (c == ' ' && i == last);
        if edge || c.is_ascii_control() || "/\\:*?\"<>|%".contains(c) {
            text += &format!("%{:02x}", c as u32);
        } else {
            text.push(c);
        }
    }
    if text.len() > 200 {
        return Err("This name is too long.".into());
    }
    Ok(if text.is_empty() { "%".into() } else { text })
}

/// `None` for a file that is not from here.
fn decode(text: &str) -> Option<String> {
    if text == "%" {
        return Some(String::new());
    }
    let mut parts = text.split('%');
    let mut name = parts.next()?.to_owned();
    for part in parts {
        name.push(u8::from_str_radix(part.get(..2)?, 16).ok()? as char);
        name += &part[2..];
    }
    Some(name)
}

fn err(e: impl std::fmt::Display) -> super::Failure {
    e.to_string().into()
}

fn names(folder: &Path) -> Result<Vec<String>> {
    match fs::read_dir(folder) {
        Ok(all) => Ok(all.flatten().filter_map(|e| e.file_name().into_string().ok()).collect()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(err(e)),
    }
}

impl Queries {
    pub fn of(connection: &str) -> Result<Self> {
        if let Some((folder, end)) = OF_PROJECT.iter().find_map(|(start, end)| Some((connection.strip_prefix(start)?, *end))) {
            return Ok(Self { folder: folder.into(), flat: true, end });
        }
        Ok(Self { folder: crate::settings::folder()?.join("queries").join(encode(connection)?), flat: false, end: ".sql" })
    }

    fn end(&self) -> &'static str {
        self.end
    }

    fn inside(&self, schema: &str) -> Result<PathBuf> {
        Ok(if self.flat { self.folder.clone() } else { self.folder.join(encode(schema)?) })
    }

    fn file(&self, schema: &str, name: &str) -> Result<PathBuf> {
        if name.trim().is_empty() {
            return Err("A query needs a name.".into());
        }
        Ok(self.inside(schema)?.join(encode(name)? + self.end()))
    }

    fn found(&self, schema: &str, name: &str) -> Result<PathBuf> {
        let file = self.file(schema, name)?;
        if file.is_file() { Ok(file) } else { Err(format!("The query {name} was removed.").into()) }
    }

    pub fn list(&self) -> Result<Vec<Query>> {
        let mut all = Vec::new();
        let folders = if self.flat { vec!["%".into()] } else { names(&self.folder)? };
        for schema in folders.iter().filter_map(|f| decode(f)) {
            for file in names(&self.inside(&schema)?).unwrap_or_default() {
                if let Some(name) = file.strip_suffix(self.end()).and_then(decode) {
                    all.push(Query { schema: schema.clone(), name });
                }
            }
        }
        all.sort_by_cached_key(|q| (q.schema.clone(), q.name.to_lowercase(), q.name.clone()));
        Ok(all)
    }

    /// The first free one of `name`, `name 2`, `name 3`...
    fn free(&self, schema: &str, name: &str) -> Result<String> {
        for n in 1.. {
            let name = if n == 1 { name.to_owned() } else { format!("{name} {n}") };
            if !self.file(schema, &name)?.exists() {
                return Ok(name);
            }
        }
        unreachable!()
    }

    /// The one of a database that was written last.
    pub fn latest(&self, schema: &str) -> Result<Option<String>> {
        let time = |q: &Query| self.file(schema, &q.name).ok()?.metadata().ok()?.modified().ok();
        Ok(self.list()?.into_iter().filter(|q| q.schema == schema).max_by_key(time).map(|q| q.name))
    }

    pub fn create(&self, schema: &str, name: &str, text: &str) -> Result<String> {
        let name = self.free(schema, name)?;
        let file = self.file(schema, &name)?;
        fs::create_dir_all(file.parent().unwrap()).map_err(err)?;
        fs::write(file, text).map_err(err)?;
        Ok(name)
    }

    pub fn read(&self, schema: &str, name: &str) -> Result<String> {
        fs::read_to_string(self.found(schema, name)?).map_err(err)
    }

    /// Only one that is still there: a card that closes late does not bring back what was removed.
    pub fn write(&self, schema: &str, name: &str, text: &str) -> Result<()> {
        let file = self.found(schema, name)?;
        let temporary = file.with_extension(format!("{}.tmp", std::process::id()));
        fs::write(&temporary, text).map_err(err)?;
        fs::rename(&temporary, &file).map_err(err)
    }

    /// Renames it, or moves it to another database, where it gets another name if its own is taken. Answers its name.
    pub fn rename(&self, schema: &str, name: &str, to: &str, new: &str) -> Result<String> {
        let from = self.found(schema, name)?;
        if (schema, name) == (to, new) {
            return Ok(new.into());
        }
        let new = if schema == to { new.to_owned() } else { self.free(to, new)? };
        let file = self.file(to, &new)?;
        // Where case does not count, a name is already there when only its case changes.
        if file.exists() && new.to_lowercase() != name.to_lowercase() {
            return Err(format!("There is already a query named {new}.").into());
        }
        fs::create_dir_all(file.parent().unwrap()).map_err(err)?;
        fs::rename(from, file).map_err(err)?;
        Ok(new)
    }

    /// The file of a query, to remove it.
    pub fn path(&self, schema: &str, name: &str) -> Result<PathBuf> {
        self.found(schema, name)
    }

    /// The folder of all of them, if there is one.
    pub fn folder(self) -> Option<PathBuf> {
        self.folder.is_dir().then_some(self.folder)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn any_name_is_a_file_and_comes_back() {
        for name in ["", "a", "a/b", "../x", ".hidden", "50%", "a:b*?", "ventas ñ", "end.", "end ", "%41"] {
            let file = encode(name).unwrap();
            assert!(!file.contains(['/', '\\', ':']) && !file.starts_with('.'), "{file}");
            assert_eq!(decode(&file).as_deref(), Some(name), "{file}");
        }
        assert!(encode(&"x".repeat(300)).is_err());
        assert_eq!((decode("a%zz"), decode("a%4"), decode("%ñ")), (None, None, None));
    }

    #[test]
    fn queries_stay_with_their_database() {
        let folder = std::env::temp_dir().join(format!("brisa-queries-{}", std::process::id()));
        let all = Queries { folder: folder.clone(), flat: false, end: ".sql" };
        assert_eq!(all.list().unwrap(), []);
        assert_eq!(all.create("shop", "Query", "select 1").unwrap(), "Query");
        assert_eq!(all.create("shop", "Query", "").unwrap(), "Query 2");
        assert_eq!(all.create("", "Query", "").unwrap(), "Query");
        all.write("shop", "Query", "select 'ñ'").unwrap();
        assert_eq!(all.read("shop", "Query").unwrap(), "select 'ñ'");
        assert!(all.write("shop", "gone", "x").is_err());

        let old = fs::File::options().write(true).open(all.path("shop", "Query 2").unwrap()).unwrap();
        old.set_modified(std::time::SystemTime::UNIX_EPOCH).unwrap();
        assert_eq!(all.latest("shop").unwrap().as_deref(), Some("Query"));
        assert_eq!(all.latest("gone").unwrap(), None);

        assert!(all.rename("shop", "Query", "shop", "Query 2").is_err());
        assert!(all.rename("shop", "Query", "shop", " ").is_err());
        assert_eq!(all.rename("shop", "Query", "shop", "a/b").unwrap(), "a/b");
        assert_eq!(all.rename("", "Query", "shop", "Query 2").unwrap(), "Query 2 2");
        let names: Vec<_> = all.list().unwrap().into_iter().map(|q| (q.schema, q.name)).collect();
        assert_eq!(names, [("shop", "a/b"), ("shop", "Query 2"), ("shop", "Query 2 2")].map(|(s, n)| (s.into(), n.into())));
        for name in ["a/b", "Query 2", "Query 2 2"] {
            fs::remove_file(all.path("shop", name).unwrap()).unwrap();
        }
        for inner in ["shop", "%"] {
            fs::remove_dir(folder.join(inner)).unwrap();
        }
        fs::remove_dir(folder).unwrap();
    }

    #[test]
    fn calls_are_files_of_the_project() {
        let folder = std::env::temp_dir().join(format!("brisa-calls-{}", std::process::id()));
        let all = Queries::of(&format!("krv:{}", folder.display())).unwrap();
        assert_eq!(all.list().unwrap(), []);
        assert_eq!(all.create("", "Paid orders", "1;").unwrap(), "Paid orders");
        assert_eq!(fs::read_to_string(folder.join("Paid orders.ts")).unwrap(), "1;");
        assert_eq!(all.list().unwrap(), [Query { schema: String::new(), name: "Paid orders".into() }]);
        let sql = Queries::of(&format!("sqlite:{}", folder.display())).unwrap();
        assert_eq!(sql.list().unwrap(), []);
        sql.create("", "Paid", "SELECT 1;").unwrap();
        assert!(folder.join("Paid.sql").exists());
        fs::remove_dir_all(folder).unwrap();
    }
}
