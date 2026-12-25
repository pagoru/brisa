//! Just enough of SQL's surface to find where a statement starts and ends, and whether it can only read.

use serde::Serialize;
use std::ops::Range;

#[derive(Debug, PartialEq)]
pub struct Statement {
    /// In bytes, without the `;`.
    pub range: Range<usize>,
    /// Lowercase, outside strings, names in backticks and comments.
    words: Vec<String>,
    /// It has a `/*! ... */` comment, which MySQL runs.
    hidden: bool,
    /// A `;` follows.
    ended: bool,
}

const READS: [&str; 9] = [
    "select", "show", "describe", "desc", "explain", "with", "table", "values", "help",
];

impl Statement {
    /// Whether it runs without asking. The session is read only as well, so this only has to catch what
    /// such a session lets through: files written by the server, `SET GLOBAL`, `KILL`...
    pub fn only_reads(&self) -> bool {
        let first = self.words.first().map(String::as_str).unwrap_or_default();
        READS.contains(&first)
            && !self.hidden
            && !self.words.iter().any(|w| w == "outfile" || w == "dumpfile")
    }

    pub fn starts_with(&self, word: &str) -> bool {
        self.words.first().is_some_and(|w| w == word)
    }

    /// Its body has statements of its own, each with a `;`.
    fn is_routine(&self) -> bool {
        self.starts_with("create")
            && self.words.iter().take(8).any(|w| {
                ["procedure", "function", "trigger", "event"].contains(&w.as_str())
            })
    }
}

/// The end of what a quote at `at` opens. A doubled quote is part of it; so is an escaped one, except in names.
pub fn quoted(bytes: &[u8], at: usize) -> usize {
    let quote = bytes[at];
    let mut i = at + 1;
    while i < bytes.len() {
        if bytes[i] == b'\\' && quote != b'`' {
            i += 2;
        } else if bytes[i] != quote {
            i += 1;
        } else if bytes.get(i + 1) == Some(&quote) {
            i += 2;
        } else {
            return i + 1;
        }
    }
    bytes.len()
}

pub fn find(bytes: &[u8], from: usize, end: &[u8]) -> usize {
    bytes[from.min(bytes.len())..]
        .windows(end.len())
        .position(|w| w == end)
        .map_or(bytes.len(), |n| from + n + end.len())
}

/// Follows a trigger, a routine or an event, whose body may have statements of its own, each with a `;`. The app does the
/// same for its migrations (`split` in `mysql/app.ts.txt`).
#[derive(Default)]
struct Body {
    /// Known once a word says what is made.
    routine: Option<bool>,
    /// The blocks that are open. `true` for a `CASE` that is a value and not a statement.
    open: Vec<bool>,
    before: String,
}

const ROUTINES: [&str; 4] = ["procedure", "function", "trigger", "event"];
const NOT_ROUTINES: [&str; 13] = ["table", "view", "index", "unique", "fulltext", "spatial", "temporary", "database", "schema", "user", "role", "server", "tablespace"];
/// After these comes a statement.
const STARTS: [&str; 11] = [";", ":", ")", "begin", "then", "else", "do", "loop", "repeat", "row", "deterministic"];

impl Body {
    /// Takes a word in lowercase, or a sign, outside strings, names in backticks and comments.
    fn take(&mut self, part: &str) {
        if self.before.is_empty() {
            self.routine = (part != "create").then_some(false);
        } else if self.routine.is_none() {
            self.routine = if ROUTINES.contains(&part) { Some(true) } else { NOT_ROUTINES.contains(&part).then_some(false) };
        } else if self.routine == Some(true) && self.before != "end" {
            let value = self.open.last() == Some(&true);
            let starts = STARTS.contains(&self.before.as_str()) && !(value && ["then", "else", ")"].contains(&self.before.as_str()));
            match part {
                "begin" => self.open.push(false),
                "case" => self.open.push(!starts),
                "if" | "while" | "loop" | "repeat" if starts => self.open.push(false),
                "end" => drop(self.open.pop()),
                _ => {}
            }
        }
        part.clone_into(&mut self.before);
    }
}

/// The statements of a text. One with only comments is none.
pub fn statements(text: &str) -> Vec<Statement> {
    let bytes = text.as_bytes();
    let is_word = |b: u8| b.is_ascii_alphanumeric() || b == b'_' || b == b'$' || b >= 0x80;
    let mut found = Vec::new();
    let mut words = Vec::new();
    let mut body = Body::default();
    let mut hidden = false;
    let mut start: Option<usize> = None;
    let mut end = 0;
    let mut i = 0;
    while i <= bytes.len() {
        if i < bytes.len() && bytes[i] == b';' && !body.open.is_empty() {
            body.take(";");
            i += 1;
            end = i;
            continue;
        }
        if i == bytes.len() || bytes[i] == b';' {
            body = Body::default();
            if let Some(from) = start.take() {
                found.push(Statement {
                    range: from..end,
                    words: std::mem::take(&mut words),
                    hidden: std::mem::take(&mut hidden),
                    ended: i < bytes.len(),
                });
            }
            i += 1;
            continue;
        }
        let rest = &bytes[i..];
        let dashes = rest.starts_with(b"--") && rest.get(2).is_none_or(|b| b.is_ascii_whitespace() || b.is_ascii_control());
        if bytes[i].is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if bytes[i] == b'#' || dashes {
            i = find(bytes, i, b"\n");
            continue;
        }
        let comment = rest.starts_with(b"/*");
        // MariaDB's own mark is `/*M!`.
        let runs = rest.starts_with(b"/*!") || rest.starts_with(b"/*M!");
        if comment && !runs {
            i = find(bytes, i + 2, b"*/");
            continue;
        }
        start.get_or_insert(i);
        if comment {
            hidden = true;
            i = find(bytes, i + 2, b"*/");
        } else if matches!(bytes[i], b'\'' | b'"' | b'`') {
            i = quoted(bytes, i).min(bytes.len());
            body.take("'");
        } else if is_word(bytes[i]) {
            let from = i;
            while i < bytes.len() && is_word(bytes[i]) {
                i += 1;
            }
            let word = text[from..i].to_lowercase();
            body.take(&word);
            words.push(word);
        } else {
            body.take(if bytes[i] == b')' { ")" } else if bytes[i] == b':' { ":" } else { "." });
            i += 1;
        }
        end = i;
    }
    found
}

/// The one statement to run: where the cursor is (in UTF-16 units, as the editor counts), or the whole text.
pub fn pick(text: &str, cursor: Option<usize>) -> Result<(String, Statement), String> {
    let mut all = statements(text);
    let chosen = match cursor {
        Some(cursor) => {
            let mut units = 0;
            let at = text
                .char_indices()
                .find(|(_, c)| {
                    units += c.len_utf16();
                    units > cursor
                })
                .map_or(text.len(), |(i, _)| i);
            // Right after a `;` the statement before it counts, as long as the cursor is on its line.
            let near = |s: &Statement| {
                s.range.end < at && text[s.range.end..at].chars().all(|c| c == ';' || c == ' ' || c == '\t')
            };
            all.iter()
                .position(|s| s.range.start <= at && at <= s.range.end)
                .or_else(|| all.iter().position(near))
                .or_else(|| all.iter().position(|s| s.range.start > at))
                .or(all.len().checked_sub(1))
        }
        None if all.first().is_some_and(Statement::is_routine) => {
            let end = all.last().map_or(0, |s| s.range.end);
            all[0].range.end = end;
            // Its last `END;` may be followed by nothing, so the text ends where the routine does.
            Some(0)
        }
        None if all.len() > 1 => return Err("Select one statement at a time.".into()),
        None => (!all.is_empty()).then_some(0),
    };
    let statement = all.swap_remove(chosen.ok_or("There is no statement to run.")?);
    Ok((text[statement.range.clone()].to_owned(), statement))
}

/// What `pick` would run, in UTF-16 units. `None` when it would refuse.
pub fn outline(text: &str, cursor: Option<usize>) -> Option<(usize, usize)> {
    let (_, statement) = pick(text, cursor).ok()?;
    let units = |text: &str| text.encode_utf16().count();
    let from = units(&text[..statement.range.start]);
    Some((from, from + units(&text[statement.range])))
}

/// How to add a query after the others of a text. Places are in UTF-16 units.
#[derive(Debug, PartialEq, Serialize)]
pub struct Joined {
    /// Where the last statement lacks its `;`.
    end: Option<usize>,
    /// What follows here is only space, and gives way to `text`.
    from: usize,
    text: String,
}

/// With a `;` after the last statement if it has none, and two empty lines between.
pub fn join(text: &str, more: &str) -> Joined {
    let units = |text: &str| text.encode_utf16().count();
    let end = statements(text).last().filter(|s| !s.ended).map(|s| units(&text[..s.range.end]));
    let kept = text.trim_end();
    Joined { end, from: units(kept), text: if kept.is_empty() { more.into() } else { format!("\n\n\n{more}") } }
}

/// The statement with its `;`, which goes on a line of its own after a comment.
pub fn close(text: &str) -> String {
    let text = text.trim_end();
    let comment = statements(text).last().is_none_or(|s| s.range.end < text.len());
    format!("{text}{};\n", if comment { "\n" } else { "" })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(text: &str) -> Vec<&str> {
        statements(text).into_iter().map(|s| &text[s.range]).collect()
    }

    #[test]
    fn splits_outside_strings_and_comments() {
        assert_eq!(split("select 1; select 2 ;\n"), ["select 1", "select 2"]);
        assert_eq!(split(r#"select ';', "a\";", `b;``;` ; x"#), [r#"select ';', "a\";", `b;``;`"#, "x"]);
        assert_eq!(split("-- a;\nselect 1 # b;\n+ 1 /* c; */; -- d"), ["select 1 # b;\n+ 1"]);
        assert_eq!(split("select 5--1; select 2"), ["select 5--1", "select 2"]);
        assert_eq!(split("select 'ñ;🌊'; y"), ["select 'ñ;🌊'", "y"]);
        for open in ["select 'a\\", "select `a", "/* a", "/*! a", "--", "select \"", ";;;", ""] {
            statements(open);
        }
    }

    #[test]
    fn keeps_the_body_of_a_routine_whole() {
        let text = "create table a (event int, `begin` int); ";
        let bodies = [
            "CREATE TRIGGER t BEFORE INSERT ON a FOR EACH ROW SET NEW.x = 1",
            "create definer=`root`@`%` trigger t before insert on a for each row begin set new.x = 1; set new.y = ';'; end",
            "CREATE TRIGGER t AFTER UPDATE ON a FOR EACH ROW IF NEW.x > 1 THEN SET @a = 1; ELSE SET @a = 2; END IF",
            "create procedure p() begin declare exit handler for sqlexception begin rollback; end; x: loop if a then leave x; end if; end loop x; end",
            "create procedure p(n int) begin case n when 1 then select 1; else if n > 2 then select 2; end if; end case; select 3; end",
            "create function f(n int) returns int deterministic begin return case when n then if(n > 1, 1, 2) else if(n, 3, 4) end; end",
            "create function f(n int) returns int deterministic return case when (n) then if(n > 1, 1, 2) else 3 end",
            "create or replace procedure p() while a do set a = 0; end while",
            "create procedure if not exists p() begin repeat set @a = repeat('x', 3); until @a end repeat; /* end; */ -- end;\n end",
            "create event e on schedule every 1 day do begin delete from a; end",
        ];
        for body in bodies {
            assert_eq!(split(&format!("{text}{body};\nselect 1")), ["create table a (event int, `begin` int)", body, "select 1"]);
        }
        assert_eq!(split("begin; select 1; end; select case when 1 then 2 end; x"), ["begin", "select 1", "end", "select case when 1 then 2 end", "x"]);
        assert_eq!(split("create table a (b int); create trigger t begin a; b").len(), 2);
    }

    #[test]
    fn tells_reads_from_writes() {
        let reads = |text: &str| statements(text)[0].only_reads();
        assert!(reads("SELECT * FROM a"));
        assert!(reads("(select 1) union (select 2)"));
        assert!(reads("/* x */ show tables"));
        assert!(reads("select 'into outfile'"));
        for text in ["delete from a", "set global x = 1", "kill 3", "select 1 into outfile '/x'", "/*!50000 drop table a */", "select 1 /*! into outfile 'x' */", "begin"] {
            assert!(!reads(text), "{text}");
        }
    }

    #[test]
    fn joins_queries_in_one_text() {
        let joined = |text: &str| {
            let Joined { end, from, text: more } = join(text, "new;\n");
            let mut units: Vec<u16> = text.encode_utf16().take(from).collect();
            if let Some(end) = end {
                units.insert(end, b';' as u16);
            }
            String::from_utf16(&units).unwrap() + &more
        };
        assert_eq!(joined(""), "new;\n");
        assert_eq!(joined(" \n\n"), "new;\n");
        assert_eq!(joined("select 'ñ🌊'"), "select 'ñ🌊';\n\n\nnew;\n");
        assert_eq!(joined("select 1;\n\n\n\n\n"), "select 1;\n\n\nnew;\n");
        assert_eq!(joined("select 1; select 2 -- two\n"), "select 1; select 2; -- two\n\n\nnew;\n");
        assert_eq!(joined("select 1\n; -- done"), "select 1\n; -- done\n\n\nnew;\n");
        assert_eq!(joined("-- only a note"), "-- only a note\n\n\nnew;\n");
        assert_eq!((close("select 1\n"), close("select 1 -- all")), ("select 1;\n".into(), "select 1 -- all\n;\n".into()));
    }

    #[test]
    fn outlines_what_it_picks() {
        let text = "select 'ñ🌊';\n select * from a where id > 50;";
        let utf16: Vec<u16> = text.encode_utf16().collect();
        let shown = |cursor| outline(text, cursor).map(|(from, to)| String::from_utf16(&utf16[from..to]).unwrap());
        for cursor in [0, 13, 20, 99] {
            assert_eq!(shown(Some(cursor)), Some(pick(text, Some(cursor)).unwrap().0));
        }
        assert_eq!(shown(Some(20)).unwrap(), "select * from a where id > 50");
        assert_eq!(shown(None), None, "two statements are not run together");
        assert_eq!(outline(" select 1 ;", None), Some((1, 9)));
        assert_eq!(outline("-- nothing", Some(0)), None);
    }

    #[test]
    fn picks_the_statement_at_the_cursor() {
        let text = "select 'ñ🌊';\n\nselect 2; select 3";
        let at = |cursor| pick(text, Some(cursor)).unwrap().0;
        assert_eq!(at(0), "select 'ñ🌊'");
        assert_eq!(at(13), "select 'ñ🌊'");
        assert_eq!(at(14), "select 2");
        assert_eq!(at(17), "select 2");
        assert_eq!(at(100), "select 3");
        assert!(pick(text, None).is_err());
        assert!(pick(" -- nothing", Some(3)).is_err());
        assert_eq!(pick("select 1;", None).unwrap().0, "select 1");
        let routine = "create procedure p() begin select 1; select 2; end";
        let (text, statement) = pick(routine, None).unwrap();
        assert_eq!(text, routine);
        assert!(!statement.only_reads());
    }
}
