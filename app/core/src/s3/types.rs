//! How files are served, by their name: a bucket says it to browsers as it was said when they were sent.

const TYPES: [(&str, &str); 52] = [
    ("html", "text/html; charset=utf-8"), ("htm", "text/html; charset=utf-8"), ("css", "text/css; charset=utf-8"), ("js", "text/javascript; charset=utf-8"),
    ("mjs", "text/javascript; charset=utf-8"), ("json", "application/json"), ("map", "application/json"), ("webmanifest", "application/manifest+json"),
    ("xml", "application/xml"), ("txt", "text/plain; charset=utf-8"), ("md", "text/markdown; charset=utf-8"), ("csv", "text/csv; charset=utf-8"),
    ("tsv", "text/tab-separated-values; charset=utf-8"), ("yaml", "application/yaml"), ("yml", "application/yaml"), ("toml", "application/toml"),
    ("log", "text/plain; charset=utf-8"), ("ics", "text/calendar; charset=utf-8"), ("wasm", "application/wasm"), ("pdf", "application/pdf"),
    ("png", "image/png"), ("jpg", "image/jpeg"), ("jpeg", "image/jpeg"), ("gif", "image/gif"), ("webp", "image/webp"), ("avif", "image/avif"),
    ("svg", "image/svg+xml"), ("ico", "image/x-icon"), ("bmp", "image/bmp"), ("tif", "image/tiff"), ("tiff", "image/tiff"), ("heic", "image/heic"),
    ("woff", "font/woff"), ("woff2", "font/woff2"), ("ttf", "font/ttf"), ("otf", "font/otf"), ("mp3", "audio/mpeg"), ("m4a", "audio/mp4"),
    ("ogg", "audio/ogg"), ("wav", "audio/wav"), ("flac", "audio/flac"), ("mp4", "video/mp4"), ("webm", "video/webm"), ("mov", "video/quicktime"),
    ("zip", "application/zip"), ("gz", "application/gzip"), ("tar", "application/x-tar"), ("7z", "application/x-7z-compressed"),
    ("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), ("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    ("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"), ("sql", "application/sql"),
];

pub fn of(name: &str) -> &'static str {
    let end = name.rsplit('/').next().unwrap_or_default().rsplit_once('.').map(|(_, end)| end.to_ascii_lowercase()).unwrap_or_default();
    TYPES.iter().find(|(e, _)| *e == end).map_or("application/octet-stream", |(_, kind)| kind)
}

/// The type of a picture that shows, by its name or by what the bucket says.
pub fn image(name: &str, said: &str) -> Option<String> {
    let shows = |kind: &str| ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml", "image/x-icon", "image/bmp"].contains(&kind);
    [of(name), said.split(';').next().unwrap_or_default().trim()].into_iter().find(|kind| shows(kind)).map(str::to_owned)
}

#[test]
fn knows_types() {
    assert_eq!([of("a/b.PNG"), of("a.b/c"), of("x.tar.gz")], ["image/png", "application/octet-stream", "application/gzip"]);
    assert_eq!((image("a", "image/png; x=1").as_deref(), image("a.txt", "text/html")), (Some("image/png"), None));
}
