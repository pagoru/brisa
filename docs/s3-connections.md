# S3 connections

## Where they show

| Shows in | Written in | Other computers |
| --- | --- | --- |
| Every project | `s3.json` next to [`settings.json`](settings.md) | Yes, with [settings sync](sync/README.md) |
| Only this project | `s3-projects.json`, in the same folder | No |
| This project, for the whole team | `brisa.json` under `s3.connections`, without where the keys are | Everyone with the project |

Folders to sync are in `brisa.json` under `s3.sync`, by connection.

## Keys

They come from variables of `.env` (read each time, so only for one project), from a profile of AWS, or are typed. A profile with a sign-in needs the AWS command line, and the panel can open the browser for it. Typed keys are kept in one of these:

| Save them | Where |
| --- | --- |
| System keychain | This computer. Others ask for the keys once |
| Encrypted, on all my computers | Inside `s3.json`, encrypted. Only for connections of every project |
| Encrypted file | Brisa's own file: see [secrets.md](secrets.md) |
| Don't save | Nowhere. Forgotten when Brisa closes |

## Synced keys

- They have a password of their own, as they leave this computer. The first one asks to choose it. Each computer asks for it once each time Brisa runs.
- Same format as the encrypted file: Argon2id and AES-256-GCM. Each connection is encrypted alone, so two computers can change different ones.
- Whoever can read the repository can try passwords on it, so the repository should be private and the password long.
- A forgotten password cannot be brought back: type the keys again.
- When both computers changed a connection, the newer change wins, whole.

## A project cannot take your keys

`brisa.json` can name any address, and any variable of `.env`. So a connection from it is not used until you press **Connect**, which shows the address. It asks again when the address, the region or the source of the keys changes. The agreement is in `s3-projects.json`.

Addresses are `http` or `https`, without a name or password in them.
