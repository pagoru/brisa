# S3 Buckets: how it works

`app/core/src/s3/` talks to the storage, `plugins/brisa/s3/src/` is the panel. `api.ts` lists every command.

| File | What it has |
| --- | --- |
| `client.rs` | Signing (SigV4), requests, retries, links |
| `files.rs` | Lists, versions, copies, deletes, text |
| `transfer.rs` | Uploads, downloads, folder sync |
| `bucket.rs` | What a bucket is set to |
| `admin.rs`, `sealed.rs` | Managing a MinIO or RustFS server: [s3-server.md](s3-server.md) |
| `store.rs`, `find.rs` | Connections and keys, and what is found on the computer |

## Requests

- No SDK: a few signed requests over the `reqwest` that Brisa has already. The signing test has the examples of AWS's documentation.
- Busy servers and lost connections are tried again, 5 times at most. When a server says that a bucket is in another region, that one is remembered and used.
- Redirects are not followed, so a signature goes nowhere else.
- Names with `.` or `..` between slashes cannot be reached: web addresses cannot hold them. They can be deleted with their folder.

## Files

- S3 has no folders and no move. Moving copies everything first and only then deletes. Over 1 GB a copy is made in parts.
- A copy keeps type, cache, metadata and storage class, and in AWS and Spaces whether the file is public.
- Files over 32 MB are uploaded in parts of 16 MB or more. When one fails or is stopped, its parts are deleted.
- Downloads go to a `.part` file next to their place, and go on where they were after a lost connection. Names that this computer cannot have get a `_`.

## Folder sync

A file is the same when its size and its tag are. The tag is the MD5, or for uploads in parts the MD5 of their MD5s, tried with the usual part sizes. What cannot be told, as with files encrypted by KMS, counts as changed. A folder has to be inside the project.

## Bucket settings

Rules that the panel does not show (tags, transitions, CORS headers) are written back as they came. "Public" adds a rule named `BrisaPublicRead` to the policy, and on AWS turns off the two blocks about policies. "Private" takes away rules that only let anyone read.

## Tests

`cargo test s3` in `app/core`. The ones against a real server need one, and do nothing without:

```sh
S3_TEST=http://localhost:9000 S3_TEST_KEY=… S3_TEST_SECRET=… cargo test s3
```

They were run on MinIO and RustFS. AWS, R2, Spaces and B2 were not tried yet.
