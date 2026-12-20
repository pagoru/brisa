//! Rows as text for the clipboard, to paste in a file or a spreadsheet.

use serde::Deserialize;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Csv,
    Tsv,
    Json,
    /// One object, from two columns.
    Object,
    Sql,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Field {
    /// It was not chosen, though others of its row and column were.
    Absent,
    Null,
    Number(String),
    Text(String),
    /// In hexadecimal, after `0x`.
    Binary(String),
    /// A shape, in words.
    Shape(String),
}

impl Field {
    /// `None` for `NULL`, and what was not chosen.
    fn text(&self) -> Option<&str> {
        match self {
            Field::Null | Field::Absent => None,
            Field::Number(text) | Field::Text(text) | Field::Binary(text) | Field::Shape(text) => Some(text),
        }
    }
}

/// A number that can go without quotes. `007` is not one.
pub fn number(text: &str) -> Field {
    let plain = serde_json::from_str::<serde_json::Number>(text).is_ok();
    if plain { Field::Number(text.into()) } else { Field::Text(text.into()) }
}

/// CSV or TSV with a header. `NULL` is nothing at all, and an empty text is `""`.
pub fn separated(names: &[String], rows: &[Vec<Field>], separator: char) -> String {
    let quote = |text: &str| {
        let special = |c: char| c == separator || matches!(c, '"' | '\r' | '\n');
        if text.is_empty() || text.contains(special) || text.trim() != text {
            format!("\"{}\"", text.replace('"', "\"\""))
        } else {
            text.to_owned()
        }
    };
    let separator = separator.to_string();
    let line = |cells: Vec<String>| cells.join(&separator) + "\n";
    let mut all = line(names.iter().map(|n| quote(n)).collect());
    for row in rows {
        all += &line(row.iter().map(|f| f.text().map(quote).unwrap_or_default()).collect());
    }
    all
}

fn quoted(text: &str) -> String {
    serde_json::Value::from(text).to_string()
}

/// In JSON. A number is as the server wrote it, with all its digits.
fn value(field: &Field) -> String {
    match field {
        Field::Number(number) => number.clone(),
        field => field.text().map_or("null".into(), quoted),
    }
}

/// One object: the first column has its keys and the second their values. Refuses what would lose some.
pub fn object(names: &[String], rows: &[Vec<Field>]) -> Result<String, String> {
    if names.len() != 2 || rows.iter().flatten().any(|f| *f == Field::Absent) {
        return Err("A JSON object takes two columns, with the same rows in both: the first has the keys and the second the values.".into());
    }
    let mut seen = std::collections::HashSet::new();
    let mut lines = Vec::new();
    for row in rows {
        let key = row[0].text().ok_or_else(|| format!("{} is NULL in some row, and a key of a JSON object cannot be.", names[0]))?;
        if !seen.insert(key) {
            let key: String = key.chars().take(80).collect();
            return Err(format!("{} has {} more than once, and a JSON object would keep only one. Use a JSON array.", names[0], quoted(&key)));
        }
        lines.push(format!("  {}: {}", quoted(key), value(&row[1])));
    }
    Ok(if lines.is_empty() { "{}\n".into() } else { format!("{{\n{}\n}}\n", lines.join(",\n")) })
}

/// A list with an object for each row, in the order of the columns. A repeated name gets a number.
pub fn json(names: &[String], rows: &[Vec<Field>]) -> String {
    let mut keys: Vec<String> = Vec::new();
    for name in names {
        let mut key = name.clone();
        let mut n = 1;
        while keys.contains(&key) || (n > 1 && names.contains(&key)) {
            n += 1;
            key = format!("{name}_{n}");
        }
        keys.push(key);
    }
    let object = |row: &Vec<Field>| {
        let fields: Vec<_> = keys
            .iter()
            .zip(row)
            .map(|(key, field)| format!("{}: {}", quoted(key), value(field)))
            .collect();
        format!("  {{{}}}", fields.join(", "))
    };
    if rows.is_empty() {
        return "[]\n".into();
    }
    format!("[\n{}\n]\n", rows.iter().map(object).collect::<Vec<_>>().join(",\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(all: &[&str]) -> Vec<String> {
        all.iter().map(|n| n.to_string()).collect()
    }

    #[test]
    fn separated_text_comes_back_the_same() {
        let text = |t: &str| Field::Text(t.into());
        let rows = [vec![number("1"), Field::Null, text("")], vec![text("a,b"), text("say \"hi\"\nñ"), text(" x")], vec![text("a\tb"), text("'"), text("ok")]];
        let head = names(&["id", "a,b", "c"]);
        assert_eq!(separated(&head, &rows, ','), "id,\"a,b\",c\n1,,\"\"\n\"a,b\",\"say \"\"hi\"\"\nñ\",\" x\"\na\tb,',ok\n");
        assert_eq!(separated(&head[..1], &[vec![text("a\tb")], vec![text("a,b")]], '\t'), "id\n\"a\tb\"\na,b\n");
    }

    #[test]
    fn json_keeps_digits_and_every_column() {
        let row = vec![number("18446744073709551615"), number("1.50"), number("007"), Field::Null, Field::Text("a\"\n🌊".into())];
        let text = json(&names(&["id", "id", "id_2", "n", "t"]), &[row]);
        assert_eq!(text, "[\n  {\"id\": 18446744073709551615, \"id_3\": 1.50, \"id_2\": \"007\", \"n\": null, \"t\": \"a\\\"\\n🌊\"}\n]\n");
        serde_json::from_str::<serde_json::Value>(&text).unwrap();
        assert_eq!(json(&names(&["a"]), &[]), "[]\n");
    }

    #[test]
    fn two_columns_make_one_object() {
        let head = names(&["k", "v"]);
        let text = |t: &str| Field::Text(t.into());
        let rows = [vec![number("1"), text("a \"b\"")], vec![text(""), Field::Null], vec![text("ñ"), number("2.50")]];
        let made = object(&head, &rows).unwrap();
        assert_eq!(made, "{\n  \"1\": \"a \\\"b\\\"\",\n  \"\": null,\n  \"ñ\": 2.50\n}\n");
        serde_json::from_str::<serde_json::Value>(&made).unwrap();
        assert_eq!(object(&head, &[]).unwrap(), "{}\n");

        let refused = |names: &[String], rows: &[Vec<Field>]| object(names, rows).unwrap_err();
        assert!(refused(&head[..1], &[]).contains("two columns"));
        assert!(refused(&head, &[vec![text("a"), Field::Absent]]).contains("two columns"));
        assert!(refused(&head, &[vec![Field::Null, text("a")]]).contains("k is NULL"));
        assert!(refused(&head, &[vec![text("a"), text("1")], vec![text("a"), text("2")]]).contains("k has \"a\" more than once"));
    }
}
