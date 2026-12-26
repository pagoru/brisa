//! On a real server, which has to be running: `S3_TEST=http://localhost:9000 S3_TEST_KEY=… S3_TEST_SECRET=… cargo test s3`.
//! Without it they do nothing.

use super::{
    bucket,
    client::{Client, Creds, Flow},
    files::{self, Side},
    store::{Connection, Kind},
    transfer::{self, Job, What},
    *,
};
use serde_json::json;
use std::{fs, sync::atomic::AtomicU32};

struct Place {
    client: Client,
    bucket: String,
    folder: PathBuf,
}

fn client() -> Option<Client> {
    let var = |name: &str| std::env::var(name).ok();
    let connection = Connection { kind: Kind::Other, endpoint: var("S3_TEST")?, region: "us-east-1".into(), path_style: true, ..Connection::default() };
    Some(Client::new("", connection, Some(Creds { key: var("S3_TEST_KEY")?, secret: var("S3_TEST_SECRET")?, token: None, until: None })))
}

/// Runs a test in a bucket of its own.
fn with(versions: bool, test: impl AsyncFnOnce(&Place)) {
    static LAST: AtomicU32 = AtomicU32::new(0);
    let Some(client) = client() else { return };
    let name = format!("brisa-test-{}-{}", std::process::id(), LAST.fetch_add(1, Relaxed));
    let place = Place { client, folder: std::env::temp_dir().join(&name), bucket: name };
    fs::create_dir_all(&place.folder).unwrap();
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        bucket::create(&place.client, &place.bucket, "us-east-1", versions).await.unwrap();
        test(&place).await;
        bucket::remove(&place.client, &place.bucket).await.unwrap();
        assert!(!bucket::all(&place.client).await.unwrap().iter().any(|b| b.name == place.bucket));
    });
    fs::remove_dir_all(&place.folder).unwrap();
}

impl Place {
    async fn put(&self, key: &str, text: &str) {
        files::write(&self.client, &self.bucket, key, text.into(), None).await.unwrap();
    }

    async fn text(&self, key: &str) -> String {
        match files::preview(&self.client, &self.bucket, key, None).await.unwrap() {
            Preview::Text { text, .. } => text,
            other => panic!("{other:?}"),
        }
    }

    async fn list(&self, prefix: &str, gone: bool) -> Value {
        let all = serde_json::to_value(files::list(&self.client, &self.bucket, prefix, gone, None).await.unwrap()).unwrap();
        let files: Vec<_> = all["files"].as_array().unwrap().iter().map(|f| f["key"].as_str().unwrap().to_owned() + if f["gone"] == true { " gone" } else { "" }).collect();
        json!([all["folders"], files])
    }

    async fn all(&self) -> Vec<String> {
        files::below(&self.client, &self.bucket, "", &Flow::default()).await.unwrap().into_iter().map(|e| e.key).collect()
    }

    fn side(&self) -> Side<'_> {
        Side { client: &self.client, bucket: &self.bucket }
    }
}

const ODD: &str = "año/a b+c & <d>'\"%2F=?#.txt";

#[test]
fn lists_and_edits_files() {
    with(false, async |p| {
        for key in ["a.txt", "docs/one.md", "docs/two.md", "docs/in/three.md", ODD] {
            p.put(key, key).await;
        }
        assert_eq!(p.list("", false).await, json!([["año/", "docs/"], ["a.txt"]]));
        assert_eq!(p.list("docs/", false).await, json!([["docs/in/"], ["docs/one.md", "docs/two.md"]]));
        assert_eq!(p.list("año/", false).await, json!([[], [ODD]]));
        assert_eq!(p.text(ODD).await, ODD);
        let (found, looked) = files::search(&p.client, &p.bucket, "docs/", "TH").await.unwrap();
        assert_eq!((found.len(), found[0].key.as_str(), looked), (1, "docs/in/three.md", 3));

        // Only while nobody changed it.
        let Preview::Text { etag, .. } = files::preview(&p.client, &p.bucket, "a.txt", None).await.unwrap() else { panic!() };
        p.put("a.txt", "theirs").await;
        let mine = files::write(&p.client, &p.bucket, "a.txt", "mine".into(), Some(etag)).await;
        assert!(matches!(mine, Err(Failure::Changed { .. })), "{mine:?}");
        assert_eq!(p.text("a.txt").await, "theirs");

        files::make_folder(&p.client, &p.bucket, "new/").await.unwrap();
        assert!(files::make_folder(&p.client, &p.bucket, "docs/").await.is_err());
        assert_eq!(p.list("new/", false).await, json!([[], []]));
        let missing = files::preview(&p.client, &p.bucket, "none", None).await;
        assert!(missing.as_ref().is_err_and(files::is_missing), "{missing:?}");
    });
}

#[test]
fn says_how_files_are_served() {
    with(false, async |p| {
        p.put("a.html", "<p>").await;
        let set = async |part: Value| files::set_head(&p.client, &p.bucket, "a.html", &serde_json::from_value(part).unwrap()).await.unwrap();
        let head = async || serde_json::to_value(files::head(&p.client, &p.bucket, "a.html").await.unwrap()).unwrap();
        assert_eq!(head().await["type"], "text/html; charset=utf-8");
        set(json!({ "cache": "no-cache", "attachment": true })).await;
        set(json!({ "meta": [["owner", "me  too"]] })).await;
        set(json!({ "type": "text/plain" })).await;
        let now = head().await;
        assert_eq!((&now["type"], &now["cache"], &now["attachment"], &now["size"], &now["versions"]), (&json!("text/plain"), &json!("no-cache"), &json!(true), &json!(3), &Value::Null));
        // Spaces inside a header are one for the signature.
        assert_eq!(now["meta"][0][0], "owner");
        // A new text keeps them.
        p.put("a.html", "<b>").await;
        assert_eq!(head().await["cache"], "no-cache");
        set(json!({ "attachment": false, "meta": [] })).await;
        assert_eq!((&head().await["attachment"], &head().await["meta"]), (&json!(false), &json!([])));
    });
}

#[test]
fn moves_copies_and_renames() {
    with(false, async |p| {
        for key in ["a.txt", "in/a.txt", "in/b/c.txt"] {
            p.put(key, key).await;
        }
        let copy = async |names: &[&str], to: &str, moves: bool| files::copy(p.side(), &names.iter().map(|n| n.to_string()).collect::<Vec<_>>(), p.side(), to, moves).await;
        assert!(copy(&["a.txt"], "in/", true).await.is_err_and(|e| e.said().contains("is there already")));
        copy(&["a.txt"], "in/", false).await.unwrap();
        copy(&["in/"], "", false).await.unwrap();
        assert_eq!(p.all().await, ["a.txt", "in-2/a-2.txt", "in-2/a.txt", "in-2/b/c.txt", "in/a-2.txt", "in/a.txt", "in/b/c.txt"]);
        assert!(copy(&["in/"], "in/b/", true).await.is_err());
        copy(&["in/b/", "a.txt"], "z/", true).await.unwrap();
        files::rename(&p.client, &p.bucket, "in-2/", ODD.replace(".txt", "/").as_str()).await.unwrap();
        files::rename(&p.client, &p.bucket, "z/a.txt", "z/ñ.txt").await.unwrap();
        assert!(files::rename(&p.client, &p.bucket, "in/a.txt", "in/a-2.txt").await.is_err());
        assert_eq!((p.all().await.len(), p.text("z/ñ.txt").await, p.text("z/b/c.txt").await), (7, "a.txt".into(), "in/b/c.txt".into()));

        // To another server, by this computer.
        let other = client().unwrap();
        files::copy(p.side(), &["z/".into()], Side { client: &other, bucket: &p.bucket }, "far/", false).await.unwrap();
        assert_eq!((p.text("far/z/ñ.txt").await, files::measure(&other, &p.bucket, &["far/".into()]).await.unwrap().files), ("a.txt".into(), 2));
        files::delete_all(&p.client, &p.bucket, &["far/".into(), "z/ñ.txt".into(), ODD.replace(".txt", "/")]).await.unwrap();
        assert_eq!(p.all().await, ["in/a-2.txt", "in/a.txt", "z/b/c.txt"]);
    });
}

#[test]
fn brings_old_versions_back() {
    with(true, async |p| {
        for text in ["one", "two"] {
            p.put("a.txt", text).await;
        }
        p.put("a.txt2", "other").await;
        let versions = async || serde_json::to_value(files::head(&p.client, &p.bucket, "a.txt").await.unwrap()).unwrap()["versions"].as_array().unwrap().clone();
        let old = versions().await;
        assert_eq!((old.len(), &old[0]["latest"]), (2, &json!(true)));
        files::restore(&p.client, &p.bucket, "a.txt", old[1]["id"].as_str().map(str::to_owned)).await.unwrap();
        assert_eq!((p.text("a.txt").await, versions().await.len()), ("one".into(), 3));
        files::delete_all(&p.client, &p.bucket, &["a.txt".into()]).await.unwrap();
        assert_eq!((p.list("", false).await, p.list("", true).await), (json!([[], ["a.txt2"]]), json!([[], ["a.txt gone", "a.txt2"]])));
        assert_eq!(versions().await[0]["gone"], true);
        files::restore(&p.client, &p.bucket, "a.txt", None).await.unwrap();
        assert_eq!(p.text("a.txt").await, "one");
    });
}

#[test]
fn sends_and_gets_files() {
    with(false, async |p| {
        let from = p.folder.join("shop");
        fs::create_dir_all(from.join("in")).unwrap();
        // In parts, and not the same in any of them.
        let big: Vec<u8> = (0..40_000_000u32).map(|n| (n >> 8) as u8 ^ n as u8).collect();
        fs::write(from.join("big.bin"), &big).unwrap();
        fs::write(from.join("in/a.png"), "a").unwrap();
        fs::write(from.join("empty"), "").unwrap();
        fs::write(from.join(".DS_Store"), "x").unwrap();
        p.put("up/shop/in/a.png", "old").await;
        let sent = transfer::plan(&p.client, &p.bucket, "up/", vec![from.to_string_lossy().into()]).await.unwrap();
        assert_eq!(sent.iter().map(|s| (s.key.as_str(), s.exists)).collect::<Vec<_>>(), [("up/shop/big.bin", false), ("up/shop/empty", false), ("up/shop/in/a.png", true)]);
        let job = Job::default();
        transfer::upload(&p.client, &p.bucket, sent.clone(), 3, &job).await.unwrap();
        assert_eq!((job.files.load(Relaxed), job.flow.bytes.load(Relaxed)), (3, 40_000_001));
        assert_eq!(serde_json::to_value(files::head(&p.client, &p.bucket, "up/shop/in/a.png").await.unwrap()).unwrap()["type"], "image/png");

        let to = p.folder.join("down");
        fs::create_dir_all(to.join("shop")).unwrap();
        fs::write(to.join("a.png"), "mine").unwrap();
        let job = Job::default();
        transfer::download(&p.client, &p.bucket, vec!["up/shop/".into(), "up/shop/in/a.png".into()], &to, 3, &job).await.unwrap();
        assert!(fs::read(to.join("shop (2)/big.bin")).unwrap() == big);
        assert_eq!([fs::read(to.join("shop (2)/in/a.png")).unwrap(), fs::read(to.join("a.png")).unwrap(), fs::read(to.join("a (2).png")).unwrap()], [b"a".to_vec(), b"mine".to_vec(), b"a".to_vec()]);
        assert_eq!((job.files.load(Relaxed), job.flow.bytes.load(Relaxed), fs::read_dir(&to).unwrap().count()), (4, 40_000_002, 4));

        // Stopped: no part stays there.
        let job = Job::default();
        job.flow.stop.store(true, Relaxed);
        assert_eq!(transfer::upload(&p.client, &p.bucket, sent, 3, &job).await, Err(Failure::Cancelled));
        assert_eq!(serde_json::to_value(bucket::details(&p.client, &p.bucket).await.unwrap()).unwrap()["unfinished"], json!([]));
    });
}

#[test]
fn keeps_a_folder_in_step() {
    with(false, async |p| {
        let root = p.folder.to_str().unwrap();
        let dist = p.folder.join("dist");
        fs::create_dir_all(dist.join("assets")).unwrap();
        fs::write(dist.join("index.html"), "<p>").unwrap();
        fs::write(dist.join("assets/app-B4x9kQ2f.js"), vec![7; 40_000_000]).unwrap();
        for key in ["web/old.html", "web/came.html", "other.txt"] {
            p.put(key, "old").await;
        }
        let folder: Folder = serde_json::from_value(json!({ "folder": "dist", "prefix": "web/", "cache": "hashed" })).unwrap();
        let look = async || transfer::compare(&p.client, &p.bucket, root, &folder).await.unwrap();
        let (changes, same) = look().await;
        assert_eq!((changes.iter().map(|c| (c.path.as_str(), c.what)).collect::<Vec<_>>(), same), (vec![("assets/app-B4x9kQ2f.js", What::New), ("index.html", What::New), ("came.html", What::Gone), ("old.html", What::Gone)], 0));
        fs::write(dist.join("came.html"), "new").unwrap();
        transfer::sync(&p.client, &p.bucket, root, &folder, changes, 4, &Job::default()).await.unwrap();
        assert_eq!(p.all().await, ["other.txt", "web/assets/app-B4x9kQ2f.js", "web/came.html", "web/index.html"]);
        let cache = async |key: &str| serde_json::to_value(files::head(&p.client, &p.bucket, key).await.unwrap()).unwrap()["cache"].clone();
        assert_eq!([cache("web/assets/app-B4x9kQ2f.js").await, cache("web/index.html").await], ["public, max-age=31536000, immutable", "no-cache"]);
        let (changes, same) = look().await;
        // Same size, other text.
        assert_eq!((changes.len(), changes[0].path.as_str(), changes[0].what, same), (1, "came.html", What::Changed, 2));
        let out = transfer::Change { path: "../x".into(), what: What::New, size: 1 };
        fs::write(p.folder.join("x"), "x").unwrap();
        assert!(transfer::sync(&p.client, &p.bucket, root, &folder, vec![out], 4, &Job::default()).await.is_err());
    });
}

#[test]
fn sets_a_bucket_and_shares() {
    with(false, async |p| {
        let details = async || serde_json::to_value(bucket::details(&p.client, &p.bucket).await.unwrap()).unwrap();
        let set = async |part: Value| bucket::set(&p.client, &p.bucket, serde_json::from_value(part).unwrap()).await;
        let get = async |url: &str| reqwest::get(url).await.unwrap();
        p.put(ODD, "hello").await;
        let old = details().await;
        assert_eq!((&old["versions"], &old["public"], &old["expiry"]), (&json!("off"), &json!("private"), &json!([])), "{old}");

        let open = format!("{}/{}/{}", p.client.connection.endpoint, p.bucket, client::encode(ODD, true));
        assert_eq!(get(&open).await.status(), 403);
        set(json!({ "public": "public" })).await.unwrap();
        assert_eq!((details().await["public"].clone(), get(&open).await.status().as_u16()), (json!("public"), 200));
        set(json!({ "public": "private", "versions": "on" })).await.unwrap();
        assert_eq!((details().await["public"].clone(), details().await["versions"].clone(), get(&open).await.status().as_u16()), (json!("private"), json!("on"), 403));

        set(json!({ "expiry": [{ "prefix": "tmp/", "days": 7, "old": false }, { "prefix": "", "days": 30, "old": true }] })).await.unwrap();
        let rules = details().await["expiry"].clone();
        assert_eq!((rules.as_array().unwrap().len(), &rules[0]["days"], &rules[1]["old"]), (2, &json!(7), &json!(true)), "{rules}");
        set(json!({ "expiry": [] })).await.unwrap();
        assert_eq!(details().await["expiry"], json!([]));
        eprintln!("CORS: {:?} {:?}", details().await["cors"], set(json!({ "cors": [{ "origins": ["http://a"], "methods": ["GET"] }] })).await);

        let (link, _, early) = p.client.link("GET", &p.bucket, ODD, 60, vec![("response-content-disposition", "attachment".into())]).await.unwrap();
        let answer = get(&link).await;
        assert_eq!((answer.headers()["content-disposition"].to_str().unwrap(), early), ("attachment", false));
        assert_eq!(answer.text().await.unwrap(), "hello");
        assert_eq!(get(&link.replace("Expires=60", "Expires=61")).await.status(), 403);
        let (link, ..) = p.client.link("PUT", &p.bucket, "in/x.txt", 60, Vec::new()).await.unwrap();
        assert!(reqwest::Client::new().put(link).body("sent").send().await.unwrap().status().is_success());
        assert_eq!(p.text("in/x.txt").await, "sent");
    });
}

#[test]
fn says_what_is_wrong() {
    with(false, async |p| {
        let mut c = p.client.connection.clone();
        let test = async |c: &Connection, key: &str, secret: &str| bucket::all(&Client::new("", c.clone(), Some(Creds { key: key.into(), secret: secret.into(), ..Creds::default() }))).await.unwrap_err().said().to_owned();
        let key = std::env::var("S3_TEST_KEY").unwrap();
        assert_eq!(test(&c, "nobody", "x").await, "The server does not know this access key.");
        assert_eq!(test(&c, &key, "x").await, "The secret is not the one of this access key.");
        c.buckets = vec!["brisa-none".into()];
        assert_eq!(test(&c, &key, &std::env::var("S3_TEST_SECRET").unwrap()).await, "brisa-none: There is no such bucket.");
        c.buckets = vec![p.bucket.clone()];
        let mine = Client::new("", c.clone(), p.client.typed());
        assert_eq!(bucket::all(&mine).await.unwrap()[0].name, p.bucket);
        c.buckets.clear();
        c.endpoint = "http://localhost:1".into();
        assert_eq!(test(&c, "a", "b").await, "Nothing answers at localhost:1. Is the server running?");
    });
}

#[test]
fn many_names_come_in_parts() {
    with(true, async |p| {
        use futures_util::StreamExt;
        let mut all = futures_util::stream::iter((0..1203).map(|n| async move { p.put(&format!("many/{n:04}"), "x").await })).buffer_unordered(32);
        while all.next().await.is_some() {}
        let first = files::list(&p.client, &p.bucket, "many/", false, None).await.unwrap();
        let first = serde_json::to_value(first).unwrap();
        assert_eq!(first["files"].as_array().unwrap().len(), 1000);
        let rest = files::list(&p.client, &p.bucket, "many/", false, first["next"].as_str().map(str::to_owned)).await.unwrap();
        let rest = serde_json::to_value(rest).unwrap();
        assert_eq!((rest["files"].as_array().unwrap().len(), rest.get("next")), (203, None));
        assert_eq!(files::count(&p.client, &p.bucket).await.unwrap(), Total { files: 1203, size: 1203 });
        files::delete_all(&p.client, &p.bucket, &["many/".into()]).await.unwrap();
        assert!(p.all().await.is_empty());
    });
}

/// A server that says these things, one for each connection. Answers what it was asked.
async fn server(answers: Vec<String>) -> (Connection, tokio::task::JoinHandle<Vec<String>>) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}", listener.local_addr().unwrap());
    let asked = tokio::spawn(async move {
        let mut asked = Vec::new();
        for answer in answers {
            let (mut stream, _) = listener.accept().await.unwrap();
            let (mut text, mut buffer) = (String::new(), [0; 4096]);
            while !text.contains("\r\n\r\n") {
                let n = stream.read(&mut buffer).await.unwrap();
                text += &String::from_utf8_lossy(&buffer[..n]);
            }
            asked.push(text);
            stream.write_all(answer.as_bytes()).await.unwrap();
            stream.shutdown().await.unwrap();
        }
        asked
    });
    (Connection { kind: Kind::Other, endpoint, path_style: true, region: "us-east-1".into(), ..Connection::default() }, asked)
}

#[tokio::test]
async fn goes_on_after_trouble() {
    let file = "HTTP/1.1 200 OK\r\nContent-Length: 10\r\nETag: \"x\"\r\n\r\nhello";
    let answers = vec![
        "HTTP/1.1 503 Slow Down\r\nContent-Length: 0\r\n\r\n".into(),
        "HTTP/1.1 400 Bad Request\r\nContent-Length: 98\r\n\r\n<Error><Code>AuthorizationHeaderMalformed</Code><Message>m</Message><Region>eu-1</Region></Error>".to_owned() + " ",
        // Cut off, and the rest of it.
        file.into(),
        "HTTP/1.1 206 Partial Content\r\nContent-Length: 5\r\nETag: \"x\"\r\n\r\nworld".into(),
    ];
    let (connection, asked) = server(answers).await;
    let client = Client::new("", connection, Some(Creds { key: "k".into(), secret: "s".into(), ..Creds::default() }));
    let (to, flow) = (transfer::Temp::new().unwrap(), Flow::default());
    transfer::fetch(&client, "b", "f", &to.0, &flow).await.unwrap();
    assert_eq!((fs::read_to_string(&to.0).unwrap(), flow.bytes.load(Relaxed)), ("helloworld".into(), 10));
    let asked = asked.await.unwrap();
    assert!(asked[1].contains("/us-east-1/s3/") && asked[2].contains("/eu-1/s3/"));
    let last = asked[3].to_lowercase();
    assert!(last.contains("range: bytes=5-") && last.contains("if-match: \"x\""), "{last}");
}

/// Another connection to the same server.
fn like(client: &Client, key: &str, secret: &str) -> Client {
    Client::new("", client.connection.clone(), Some(Creds { key: key.into(), secret: secret.into(), token: None, until: None }))
}

#[test]
fn manages_who_gets_in() {
    with(false, async |p| {
        let (c, b) = (&p.client, &p.bucket);
        let (ana, team, look) = (format!("ana-{b}"), format!("team-{b}"), format!("look-{b}"));
        let me = admin::me(c).await.unwrap();
        assert!(me.admin);
        let text = json!({ "Version": "2012-10-17", "Statement": [
            { "Effect": "Allow", "Action": ["s3:GetBucketLocation", "s3:ListBucket"], "Resource": [format!("arn:aws:s3:::{b}")] },
            { "Effect": "Allow", "Action": ["s3:GetObject"], "Resource": [format!("arn:aws:s3:::{b}/*")] },
        ] }).to_string();
        p.put("a.txt", "a").await;

        // A permission, and a user that has it.
        admin::set_policy(c, &look, &text).await.unwrap();
        let policies = admin::policies(c).await.unwrap();
        assert!(policies.iter().any(|p| p.name == look && !p.own) && policies.iter().any(|p| p.name == "readwrite" && p.own));
        admin::add_user(c, &ana, "secret-of-ana", &[look.clone()]).await.unwrap();
        assert!(admin::add_user(c, &ana, "another-secret", &[]).await.is_err());
        let hers = like(c, &ana, "secret-of-ana");
        let of = admin::me(&hers).await.unwrap();
        assert!(!of.admin && of.name == ana);
        assert!(admin::users(&hers).await.is_err());
        files::list(&hers, b, "", false, None).await.unwrap();
        assert!(files::write(&hers, b, "b.txt", "b".into(), None).await.is_err());

        // A group gives more.
        admin::set_group(c, &team, admin::GroupPart { policies: Some(vec!["readwrite".into()]), members: Some(vec![ana.clone()]), on: None }).await.unwrap();
        let group = admin::groups(c).await.unwrap().into_iter().find(|g| g.name == team).unwrap();
        assert_eq!((group.on, group.members, group.policies), (true, vec![ana.clone()], vec!["readwrite".to_owned()]));
        files::write(&hers, b, "b.txt", "b".into(), None).await.unwrap();
        admin::set_group(c, &team, admin::GroupPart { on: Some(false), ..Default::default() }).await.unwrap();
        assert!(files::write(&hers, b, "c.txt", "b".into(), None).await.is_err());
        admin::set_user(c, &ana, admin::UserPart { groups: Some(Vec::new()), policies: Some(vec!["readwrite".into()]), ..Default::default() }).await.unwrap();
        let user = admin::users(c).await.unwrap().into_iter().find(|u| u.name == ana).unwrap();
        assert_eq!((user.on, user.groups, user.policies), (true, vec![], vec!["readwrite".to_owned()]));

        // Off, another password, and on again.
        admin::set_user(c, &ana, admin::UserPart { on: Some(false), ..Default::default() }).await.unwrap();
        assert!(files::list(&hers, b, "", false, None).await.is_err());
        admin::set_user(c, &ana, admin::UserPart { secret: Some("a-new-secret".into()), ..Default::default() }).await.unwrap();
        assert!(!admin::users(c).await.unwrap().iter().any(|u| u.name == ana && u.on));
        admin::set_user(c, &ana, admin::UserPart { on: Some(true), ..Default::default() }).await.unwrap();
        assert!(files::list(&hers, b, "", false, None).await.is_err());
        files::list(&like(c, &ana, "a-new-secret"), b, "", false, None).await.unwrap();

        // A key of the admin that may do little.
        let until = client::now() / 1000 * 1000 + 3_600_000;
        let made = admin::add_key(c, admin::NewKey { user: me.name.clone(), name: "shop".into(), about: "Pictures".into(), until: Some(until), policy: Some(text.clone()) }).await.unwrap();
        let shop = like(c, &made.id, &made.secret);
        let of = admin::me(&shop).await.unwrap();
        assert!(!of.admin && of.name == me.name, "{of:?}");
        let find = async || admin::keys(c).await.unwrap().into_iter().find(|k| k.id == made.id);
        let key = find().await.unwrap();
        assert_eq!((key.name.as_str(), key.about.as_str(), key.on, key.until, &key.user), ("shop", "Pictures", true, Some(until), &me.name));
        let refused = async || {
            files::list(&shop, b, "", false, None).await.unwrap();
            assert!(files::write(&shop, b, "d.txt", "d".into(), None).await.is_err());
        };
        refused().await;
        // No other change may take its limits away.
        admin::set_key(c, &made.id, admin::KeyPart { about: Some(String::new()), until: Some(None), ..Default::default() }).await.unwrap();
        let key = find().await.unwrap();
        assert_eq!((key.about.as_str(), key.until, key.policy.is_some()), ("", None, true));
        refused().await;
        admin::set_key(c, &made.id, admin::KeyPart { on: Some(false), ..Default::default() }).await.unwrap();
        assert!(files::list(&shop, b, "", false, None).await.is_err() && !find().await.unwrap().on);
        admin::set_key(c, &made.id, admin::KeyPart { on: Some(true), ..Default::default() }).await.unwrap();
        refused().await;
        admin::set_key(c, &made.id, admin::KeyPart { policy: Some(None), ..Default::default() }).await.unwrap();
        assert_eq!(find().await.unwrap().policy, None);
        assert!(admin::me(&shop).await.unwrap().admin);
        files::write(&shop, b, "d.txt", "d".into(), None).await.unwrap();

        admin::remove_key(c, &made.id).await.unwrap();
        assert_eq!(find().await, None);
        admin::remove_user(c, &ana).await.unwrap();
        admin::remove_group(c, &team).await.unwrap();
        admin::remove_policy(c, &look).await.unwrap();
        assert!(!admin::groups(c).await.unwrap().iter().any(|g| g.name == team) && !admin::policies(c).await.unwrap().iter().any(|p| p.name == look));
    });
}

#[test]
fn looks_at_a_server() {
    with(true, async |p| {
        let (c, b) = (&p.client, &p.bucket);
        let (info, me) = (admin::info(c).await.unwrap(), admin::me(c).await.unwrap());
        assert!(!info.version.is_empty() && !info.admin.is_empty(), "{info:?}");
        let quota = async || admin::uses(c).await.unwrap().into_iter().find(|u| &u.name == b).unwrap().quota;
        assert_eq!(quota().await, None);
        admin::set_quota(c, b, Some(5_000_000)).await.unwrap();
        assert_eq!(quota().await, Some(5_000_000));
        admin::set_quota(c, b, None).await.unwrap();
        assert_eq!(quota().await, None);

        let all = admin::config(c).await.unwrap();
        let scanner = async || admin::config(c).await.unwrap().into_iter().find(|s| s.id == "scanner").unwrap().settings.into_iter().find(|s| s.key == "speed").unwrap().value;
        assert!(all.iter().any(|s| s.id == "notify_webhook"), "{all:?}");
        let old = scanner().await;
        for speed in ["slow", &old] {
            assert!(!admin::set_config(c, "scanner", &[("speed".to_owned(), speed.to_owned())].into()).await.unwrap());
            assert_eq!(scanner().await, speed);
        }
        assert!(admin::tiers(c).await.unwrap().is_empty());
        let zip = admin::export(c).await.unwrap();
        assert!(zip.starts_with(b"PK"));
        admin::import(c, zip).await.unwrap();

        if me.server == client::Server::Rustfs {
            return;
        }
        // It tells what others ask.
        let (flow, seen) = (Flow::default(), Mutex::new(Vec::new()));
        let ask = async {
            tokio::time::sleep(Duration::from_millis(700)).await;
            // The server may drop the line once.
            for _ in 0..3 {
                let _ = files::head(c, b, "nothing.txt").await;
                tokio::time::sleep(Duration::from_millis(600)).await;
            }
            flow.stop.store(true, Relaxed);
        };
        let (done, ()) = futures_util::join!(admin::watch(c, &flow, |calls| seen.lock().unwrap().extend(calls)), ask);
        done.unwrap();
        let seen = seen.into_inner().unwrap();
        assert!(seen.iter().any(|call| call.path.contains("nothing.txt") && call.status == 404), "{seen:?}");
    });
}

/// On a server of its own, as it restarts: `S3_TEST_SET=http://localhost:9101`, with four drives or more, the first one with a
/// file missing. The keys are the same.
#[test]
fn restarts_and_repairs() {
    let (Ok(endpoint), Some(mut client)) = (std::env::var("S3_TEST_SET"), client()) else { return };
    client.connection.endpoint = endpoint;
    let c = &client;
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        let healed = admin::heal(c, &Flow::default()).await.unwrap();
        assert!(healed.looked > 0 && healed.healed > 0, "{healed:?}");
        assert_eq!(admin::heal(c, &Flow::default()).await.unwrap().healed, 0);
        let tier = |name: &str| serde_json::from_value::<admin::Tier>(json!({ "name": name, "kind": "minio", "address": std::env::var("S3_TEST").unwrap(), "bucket": "releases" })).unwrap();
        let creds = c.creds().await.unwrap();
        admin::add_tier(c, tier("COLD"), &creds.key, &creds.secret).await.unwrap();
        let tiers = admin::tiers(c).await.unwrap();
        assert_eq!((tiers.len(), tiers[0].name.as_str(), tiers[0].bucket.as_str(), tiers[0].kind.as_str()), (1, "COLD", "releases", "minio"));
        admin::remove_tier(c, "COLD").await.unwrap();
        assert!(admin::tiers(c).await.unwrap().is_empty());
        admin::restart(c).await.unwrap();
        admin::info(c).await.unwrap();
    });
}
