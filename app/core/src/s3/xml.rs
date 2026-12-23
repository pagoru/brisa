//! The XML that S3 speaks: small answers, read whole. Namespaces and attributes say nothing that Brisa needs.

use quick_xml::{Reader, escape::escape, events::Event};

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Node {
    pub name: String,
    pub text: String,
    pub inside: Vec<Node>,
}

impl Node {
    pub fn parse(text: &str) -> Result<Node, String> {
        let mut reader = Reader::from_str(text);
        // The first holds the root.
        let mut open = vec![Node::default()];
        loop {
            let event = reader.read_event().map_err(|e| e.to_string())?;
            let now = open.last_mut().unwrap();
            match event {
                Event::Start(e) => open.push(Node { name: e.local_name().as_ref().to_owned(), ..Node::default() }),
                Event::Empty(e) => now.inside.push(Node { name: e.local_name().as_ref().to_owned(), ..Node::default() }),
                Event::Text(e) => now.text.push_str(&e.xml10_content()),
                Event::CData(e) => now.text.push_str(&e.xml10_content()),
                Event::GeneralRef(e) => match e.resolve_char_ref().map_err(|e| e.to_string())? {
                    Some(c) => now.text.push(c),
                    None => now.text.push_str(match e.xml10_content().as_ref() {
                        "amp" => "&",
                        "lt" => "<",
                        "gt" => ">",
                        "quot" => "\"",
                        "apos" => "'",
                        _ => "",
                    }),
                },
                Event::End(_) => {
                    let mut done = open.pop().unwrap();
                    if !done.inside.is_empty() {
                        done.text.clear();
                    }
                    open.last_mut().ok_or("It ends too early.")?.inside.push(done);
                }
                Event::Eof => break,
                _ => {}
            }
        }
        if open.len() != 1 { Err("It is cut off.".into()) } else { open.pop().unwrap().inside.into_iter().next().ok_or("It is empty.".into()) }
    }

    /// The texts of an object. MinIO's admin API says in JSON what went wrong.
    pub fn from_json(text: &[u8]) -> Option<Node> {
        let all: serde_json::Map<String, serde_json::Value> = serde_json::from_slice(text).ok()?;
        let inside = all.into_iter().filter_map(|(name, value)| Some(Node { text: value.as_str()?.to_owned(), name, inside: Vec::new() }));
        Some(Node { name: "Error".into(), text: String::new(), inside: inside.collect() })
    }

    pub fn get(&self, name: &str) -> Option<&Node> {
        self.inside.iter().find(|n| n.name == name)
    }

    pub fn all<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Node> {
        self.inside.iter().filter(move |n| n.name == name)
    }

    /// The text of a child. Empty when it is not there.
    pub fn text(&self, name: &str) -> &str {
        self.get(name).map_or("", |n| &n.text)
    }

    pub fn texts(&self, name: &str) -> Vec<String> {
        self.all(name).map(|n| n.text.clone()).collect()
    }

    /// As it was, without namespaces.
    pub fn write(&self) -> String {
        let inside = if self.inside.is_empty() { escape(&*self.text).into_owned() } else { self.inside.iter().map(Node::write).collect() };
        format!("<{0}>{inside}</{0}>", self.name)
    }
}

pub fn tag(name: &str, text: impl std::fmt::Display) -> String {
    format!("<{name}>{}</{name}>", escape(text.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_and_writes() {
        let text = "<?xml version=\"1.0\"?>\n<R xmlns=\"x\">\n  <A>a &amp; &#98;&quot;</A><B/><A> c</A><C><D>1</D></C>\n</R>";
        let node = Node::parse(text).unwrap();
        assert_eq!((node.name.as_str(), node.texts("A"), node.text("B")), ("R", vec!["a & b\"".into(), " c".into()], ""));
        assert_eq!(node.get("C").unwrap().text("D"), "1");
        assert_eq!(Node::parse(&node.write()), Ok(node));
        assert!(Node::parse("<R><A>").is_err() && Node::parse("").is_err() && Node::parse("not found").is_err());
    }
}
