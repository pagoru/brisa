# Managing a MinIO or RustFS server

Connect with the login of the server's admin: the name and the password of its web page work as access key and secret (not those of a company sign-in). **Server**, above its buckets, then has the tabs below. With other keys, or on another kind of server, it says why it cannot be managed. The bar of a bucket says when keys may do less than everything, such as **Only look**.

| Tab | What it has |
| --- | --- |
| Overview | Health, space, drives, repair, export and import of who gets in, restart |
| Buckets | Size, limit, and who gets into each one |
| Users | People and programs with a password, and groups of them |
| Access Keys | One for each app, with what it can do and until when |
| Permissions | What may be done and where. MinIO calls them policies |
| Requests | What apps ask, as it happens. Nothing is kept. Only MinIO |
| Settings | Those of the server, and other storage for files that are rarely used |

## Give access

**Connect an app**, **Add a person** or **Give Access** in a bucket ask three things: who, which buckets or folder, and what. They make the key or the user with its permission. The secret shows only then. **Add to .env** never replaces a variable, and does not write to a `.env` that git keeps.

Every permission is told in plain words, worked out from its policy. A table changes it, and JSON is there for what the table cannot say.

A key never does more than its user. A key of the admin with its own permission does only that.

## How it works

`admin.rs` calls the admin API (`/minio/admin/v3` or `/rustfs/admin/v3`), signed as S3 is. `server` asks once which of them runs there. `sealed.rs` opens and seals the parts with secrets: Argon2id, and AES-256-GCM or ChaCha20-Poly1305 in pieces of 16 KB. `rights.ts` reads policies.

- **A change of a key without its policy takes the policy away**, and the key may then do all that its user may. So `set_key` always sends it along.
- The account that the server tells for a key is the one of its user. `me` asks for the key too, so a small key of the admin is not taken for the admin.
- `accountinfo` learns of new buckets some seconds late, so the list comes from S3.
- Changes look at **Read only** in the app too.

## RustFS

It copies MinIO's API, with these differences:

- Nothing is sealed under `/rustfs/admin/v3`. It answers `/minio/admin/v3` too, but seals it in another way. So new passwords go as they are: use an address with `https`.
- Some names are other: `account_name`, a limit that is only a number, `info` one step deeper.
- It does not tell a limited key what it may do. So such a key never counts as an admin's.
- The policy of a key stays until an empty one comes, and its end can only move: "never" is the year 9999.
- It cannot start itself again and sends no requests to watch, so **Restart** and **Requests** do not show.

Garage and SeaweedFS have no such API, so only their buckets show. A new key of Garage sees no buckets and may not make any, until `garage key allow --create-bucket` or `garage bucket allow`.

## Tests

`cargo test s3` with the variables of [s3-code.md](s3-code.md) and the login of an admin. `S3_TEST_SET` is the address of a second MinIO with four drives, to repair and restart. Remove a file from one drive first.

They pass on MinIO and on RustFS 1.1.0. Users, groups, keys and permissions were tried from RustFS 1.0.0-alpha.90 on.
