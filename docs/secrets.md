# Saved secrets

Where Brisa keeps passwords. The [Database card](database.md) and the [chat](chat.md) use it, with the same file and the same master password. The chat has no choice to make: it takes the keychain, or the file where there is none. The [S3 panel](s3-connections.md) uses it too, and can encrypt keys in the same way for other computers, with a password of their own.

## Places

| Choice | Where |
| --- | --- |
| Don't save | Nowhere. Asked for when needed |
| System keychain | Keychain on macOS, Credential Manager on Windows, the Secret Service (KWallet, GNOME Keyring) on Linux. Shown as not available without one |
| Encrypted file | `secrets.json` next to [`settings.json`](settings.md), on this computer only |

## The encrypted file

- One **master password** opens every secret in it. The first secret asks you to choose it.
- It is asked for in a popup when something first needs the file, and then not again until Brisa stops. A project in another window is a process of its own, which asks once too.
- It is not saved anywhere. If you forget it, the secrets are lost: delete `secrets.json` to start again.
- Removing a secret does not ask for it: while the file is closed, the secret is marked and goes the next time it opens.

## Format

- AES-256-GCM over all secrets together with their names, with a new random nonce on every write. The header is authenticated too.
- The key comes from the master password with Argon2id: 64 MiB, 3 passes, a random salt of 16 bytes. The file says its cost, so it can grow later.
- A file that was changed is refused and never written over. Only the user can read it (mode 600 on Linux and macOS).
- The key stays in the memory of the process. This does not protect from a program that can read it, or from a weak master password.

## Code

`app/core/src/vault.rs` (`VAULT.get`, `set`, `forget`), `app/client/vault.ts` (the popup). A command that needs the file fails with `{ kind: "vault", exists }`; call it through `withVault`, which asks and runs it again. `RING` in the same file is for secrets that travel with settings sync. Name a secret after its owner, as `database <id>`.
