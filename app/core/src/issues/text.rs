//! The text of an issue file and of `INDEX.md`. Only what a change needs to touch is touched.

/// The front matter's lines, without the `---` around them, and where they are.
fn head(text: &str) -> Option<std::ops::Range<usize>> {
    let start = text.strip_prefix("---\n").map(|_| 4).or_else(|| text.strip_prefix("---\r\n").map(|_| 5))?;
    let end = text[start..].find("\n---")?;
    Some(start..start + end)
}

pub fn field(text: &str, name: &str) -> String {
    let Some(head) = head(text) else { return String::new() };
    let value = text[head]
        .lines()
        .find_map(|line| line.strip_prefix(name)?.strip_prefix(':'))
        .unwrap_or_default()
        .trim();
    if value.len() > 1 && value.starts_with('"') && value.ends_with('"') {
        return serde_json::from_str(value).unwrap_or_else(|_| value[1..value.len() - 1].to_owned());
    }
    // Some keep the template's note after the value.
    value.split(" #").next().unwrap_or_default().trim_end().to_owned()
}

/// `value` is always quoted, as an id has to be.
pub fn set_field(text: &str, name: &str, value: &str) -> String {
    let Some(head) = head(text) else { return text.to_owned() };
    let line = format!("{name}: {}", serde_json::Value::from(value));
    let mut found = false;
    let mut lines: Vec<&str> = text[head.clone()]
        .split('\n')
        .map(|old| {
            if !found && old.strip_prefix(name).is_some_and(|rest| rest.starts_with(':')) {
                found = true;
                return line.as_str();
            }
            old
        })
        .collect();
    if !found {
        lines.push(&line);
    }
    format!("{}{}{}", &text[..head.start], lines.join("\n"), &text[head.end..])
}

/// `Fix: the "tab" bar` is `fix-the-tab-bar`; at most six words.
pub fn slug(summary: &str) -> String {
    let words: Vec<String> = summary
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .take(6)
        .map(str::to_ascii_lowercase)
        .collect();
    let slug: String = words.join("-").chars().take(60).collect();
    if slug.is_empty() { "issue".into() } else { slug.trim_end_matches('-').into() }
}

/// The number a file name starts with.
pub fn number(path: &str) -> Option<u32> {
    let name = path.rsplit('/').next()?;
    let digits = name.find(|c: char| !c.is_ascii_digit()).unwrap_or(name.len());
    name[..digits].parse().ok()
}

/// The cells of a row of a Markdown table. `\|` is part of a cell.
fn cells(line: &str) -> Option<Vec<String>> {
    let inner = line.trim().strip_prefix('|')?.strip_suffix('|')?;
    let mut cells = vec![String::new()];
    let mut chars = inner.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\\' if chars.peek() == Some(&'|') => cells.last_mut()?.push(chars.next()?),
            '|' => cells.push(String::new()),
            c => cells.last_mut()?.push(c),
        }
    }
    Some(cells.iter().map(|cell| cell.trim().to_owned()).collect())
}

/// The highest number in the index's rows, and the one before its `Next id`.
pub fn last_number(index: &str) -> u32 {
    index
        .lines()
        .filter_map(|line| match line.strip_prefix("Next id:") {
            Some(next) => next.trim().parse::<u32>().ok()?.checked_sub(1),
            None => cells(line)?.first()?.parse().ok(),
        })
        .max()
        .unwrap_or(0)
}

/// The index with the row of `issue`. `old` is the text its row was made of, when it has one. An index
/// without a table with an `Id` column is left alone.
pub fn index(index: &str, issue: &str, old: Option<&str>) -> String {
    let mut lines: Vec<String> = index.lines().map(str::to_owned).collect();
    let Some((at, names)) = lines.iter().enumerate().find_map(|(i, line)| {
        let names: Vec<String> = cells(line)?.iter().map(|name| name.to_lowercase()).collect();
        (names.first()? == "id").then_some((i, names))
    }) else {
        return index.to_owned();
    };
    let row = |text: &str| -> Vec<String> { names.iter().map(|name| field(text, name)).collect() };
    let new = format!("| {} |", row(issue).iter().map(|cell| cell.replace('|', "\\|")).collect::<Vec<_>>().join(" | "));
    let id = field(issue, "id");
    let rows: Vec<usize> = (at + 1..lines.len())
        .filter(|i| cells(&lines[*i]).is_some_and(|cells| cells.first() == Some(&id)))
        .collect();
    // Two issues can have one number: then the row that has the same summary.
    let summary = names.iter().position(|name| name == "summary");
    let same = old.zip(summary).and_then(|(old, column)| {
        let was = field(old, "summary");
        rows.iter().copied().find(|i| cells(&lines[*i]).is_some_and(|cells| cells.get(column) == Some(&was)))
    });
    match old.and(same.or(if rows.len() == 1 { Some(rows[0]) } else { None })) {
        Some(i) => lines[i] = new,
        None => {
            let end = (at + 1..lines.len()).take_while(|i| lines[*i].trim_start().starts_with('|')).last().unwrap_or(at);
            lines.insert(end + 1, new);
        }
    }
    let next = last_number(&lines.iter().filter(|l| !l.starts_with("Next id:")).cloned().collect::<Vec<_>>().join("\n")) + 1;
    if let Some(line) = lines.iter_mut().find(|line| line.starts_with("Next id:")) {
        *line = format!("Next id: {next:04}");
    }
    lines.join("\n") + "\n"
}
