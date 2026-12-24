# S3 connections

## Where they show

| Shows in | Written in | Other computers |
| --- | --- | --- |
| Every project, on all my computers | `s3.json` next to [`settings.json`](settings.md) | Yes, with [settings sync](sync/README.md) |
| Every project on this computer | `s3-projects.json`, in the same folder. For keys in `.env` | No |
| Only this project | `s3-projects.json` | No |
| This project, for the whole team | `brisa.json` under `s3.connections`, without where the keys are | Everyone with the project |

Folders to sync are in `brisa.json` under `s3.sync`, by connection.

## Keys

They come from variables of `.env`, from a profile of AWS, or are typed. `.env` is read each time, that of the project where the connection is from, also when another project uses it. For other computers its keys are copied, as they may not have that file: when they change there, change them in the connection too. A profile with a sign-in needs the AWS command line, and the panel can open the browser for it. Typed keys are kept in one of these:

| Save them | Where |
| --- | --- |
| System keychain | This computer. Others ask for the keys once |
| Encrypted, on all my computers | Inside `s3.json`, encrypted. Only for connections of every project, and what they start with |
| Encrypted file | Brisa's own file: see [secrets.md](secrets.md) |
| Don't save | Nowhere. Forgotten when Brisa closes |

## On another computer

1. Turn on [settings sync](sync/README.md) on both, with the same repository.
2. Choose a password for the keys when Brisa asks, the first time it saves some.
3. On the other computer, open the connection and type the same password.

Connections that read a `.env` are not on other computers. **Use on All Computers** below the list moves them, with their synced folders. Storage on this computer is only for its project. The menu of a connection has the same.

## Synced keys

- They have a password of their own, as they leave this computer. The first one asks to choose it. Each computer asks for it once each time Brisa runs.
- Same format as the encrypted file: Argon2id and AES-256-GCM. Each connection is encrypted alone, so two computers can change different ones.
- Whoever can read the repository can try passwords on it, so the repository should be private and the password long.
- A connection from `.env` also has a short hash of its access key, never of the secret. It tells other projects with the same keys not to offer them again.
- A forgotten password cannot be brought back: type the keys again.
- When both computers changed a connection, the newer change wins, whole.

## A project cannot take your keys

`brisa.json` can name any address, and any variable of `.env`. So a connection from it is not used until you press **Connect**, which shows the address. It asks again when the address, the region or the source of the keys changes. The agreement is in `s3-projects.json`.

Addresses are `http` or `https`, without a name or password in them.
