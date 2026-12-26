# Running Olla

Choose where work should live before sending anyone a link. This guide covers the Rust server, which serves the editor and API from one binary and listens on `127.0.0.1`.

| Mode              | Who can use it                         | Where the workspace lives                                                                                | History                                      |
| ----------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `local` (default) | Anyone who can reach the local process | One shared SQLite workspace on this computer                                                             | 50 saves                                     |
| `accounts`        | Anyone who signs up or signs in        | SQLite by default, optionally the browser profile or tab                                                 | 50 saves with SQLite, current copy otherwise |
| `browser`         | Anyone, without signing up             | Browser profile, in [localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) | Current copy                                 |
| `temporary`       | Anyone, without signing up             | Current tab, in [sessionStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage) | Current copy                                 |

For **no signups and no server database**, choose `browser` or `temporary`. Both load the policy from `GET /api/session`. They skip data directory creation and expose no workspace, history or account endpoints. Both store the workspace under `olla.workspace.v1` in their respective storage areas. A different protocol, hostname or port opens a different storage area.

Browser limits apply. Clearing site data can erase work. Temporary work survives a reload, and the browser may restore a tab session. Export work before closing the tab.

## Build and configure

From the project root, build the editor first so Cargo embeds it. Repeat both builds after updating the source.

```sh
npm ci
npm run build
cargo build --release --locked
./target/release/olla --open
```

The examples below assume the release executable is on your `PATH`. Run `olla --help` for all options. Command-line flags take precedence over environment variables. Restart Olla after changing the configuration.

| Flag                | Environment            | Default and behavior                                                                                  |
| ------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------- |
| `--mode`            | `OLLA_MODE`            | `local` by default. Also accepts `accounts`, `browser` or `temporary`                                 |
| `--account-storage` | `OLLA_ACCOUNT_STORAGE` | Accounts mode only. Signed-in users save to `database` by default, or choose `browser` or `temporary` |
| `--guests`          | `OLLA_GUESTS`          | `off` by default. In accounts mode, set `browser` or `temporary` to offer guest access                |
| `--port`            | `OLLA_PORT`            | `4173`. Use `0` to pick an available port                                                             |
| `--data-dir`        | `OLLA_DATA_DIR`        | Directory containing `olla.sqlite3` in local and accounts modes                                       |
| `--origin`          | `OLLA_ORIGIN`          | Unset for loopback. Accept one external HTTPS origin with no path. Local mode rejects this option     |
| `--open`            | —                      | Launch the default browser on startup                                                                 |

### Choose storage for accounts and guests

Set the two policies independently. This configuration keeps signed-in work in the browser profile and guest work in the current tab.

```sh
olla --mode accounts --account-storage browser --guests temporary
```

In accounts mode, SQLite always stores email addresses, password hashes and session records. Setting `--account-storage browser` or `temporary` disables the workspace and history endpoints for everyone. The editor saves separately by email in `localStorage` or `sessionStorage`. Work stays on that device without sync or server backups. **Anyone using the same browser profile can read this data**, even after sign-out.

Guests can choose **Settings → Return to sign in**. Their work stays in its original storage area. Changing policies also leaves existing data in place. To move work, export a backup before switching, then import it at the destination. Import replaces the destination workspace.

## Serve HTTPS with Caddy

**Keep local mode private.** For a hosted instance, choose accounts, browser or temporary mode. Accounts mode allows open registration. Limit access at the network or proxy if registration should be private. See [security guidance](../SECURITY.md).

Run Olla as an unprivileged service user with write access to its private data directory. Replace `olla.example.org` with a dedicated hostname you control.

```sh
olla --mode accounts --guests temporary \
  --origin https://olla.example.org --data-dir /var/lib/olla
```

Point DNS at the proxy. For [automatic HTTPS](https://caddyserver.com/docs/automatic-https), allow Caddy to receive traffic on ports 80 and 443. On the same host, add this site to the Caddyfile.

```caddyfile
olla.example.org {
	reverse_proxy 127.0.0.1:4173
}
```

[Caddy preserves the incoming Host header](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#defaults) for this HTTP upstream. Keep the external host and any nonstandard port intact. Olla checks `Host` and any supplied `Origin` directly. Leave `/api/` uncached and avoid logging cookies, request bodies or `X-Olla-User`.

After loading the proxy configuration, check the policy without a cookie.

```sh
curl -fsS https://olla.example.org/api/session
```

Expect `{"mode":"accounts","guests":"temporary","user":null}` in any key order. For browser or tab storage on authenticated accounts, the response also includes `accountStorage` set to `browser` or `temporary`. A 403 usually means the incoming host or origin differs from the configured address.

## Data and recovery

Olla prints the database path on startup. The default directory belongs to the user running Olla.

| Platform | Directory                                      |
| -------- | ---------------------------------------------- |
| Linux    | `$XDG_DATA_HOME/olla` or `~/.local/share/olla` |
| macOS    | `~/Library/Application Support/olla`           |
| Windows  | `%LOCALAPPDATA%\olla\data`                     |

Keep the database on a local disk. SQLite [write-ahead logging](https://www.sqlite.org/wal.html) can leave committed changes in a separate WAL file. Copying just the live database can lose those changes.

### Recover one workspace

**Settings → Export backup** downloads an unencrypted `.olla.json` file with all pages, folders and trash. Credentials and previous revisions stay out of the file. Export before reloading after a save conflict. Olla rejects stale writes with HTTP 409.

Use **Settings → Import backup** or, for SQLite workspaces, **Settings → Workspace history**. Back up the current workspace before confirming replacement. History includes the current revision and up to 49 earlier saves. Frequent autosaves can shorten the recovery window.

The import limit is 32 MiB. The server limits the entire save request to 32 MiB including its JSON wrapper. Leave room for that overhead and check the save status after import.

### Recover the installation

Use a current [SQLite CLI](https://www.sqlite.org/cli.html) to capture server workspaces, history, accounts and session records. Browser and tab workspaces require separate exports. Run the following in a private backup directory with `OLLA_DATA_DIR` set to the actual data directory.

```sh
(
  set -eu
  umask 077
  test -f "$OLLA_DATA_DIR/olla.sqlite3"
  backup=$(mktemp -d ./olla-backup.XXXXXXXX)
  sqlite3 "$OLLA_DATA_DIR/olla.sqlite3" ".backup $backup/olla.sqlite3"
  sqlite3 "$backup/olla.sqlite3" 'PRAGMA integrity_check'
  printf 'Backup in %s\n' "$backup"
)
```

Check for `ok`. Keep encrypted copies off the server and test a restore before upgrading.

1. Stop Olla and preserve the current data directory intact.
2. Copy the verified backup as `olla.sqlite3` into a fresh, private directory owned by the service user.
3. In that new directory, run `sqlite3 olla.sqlite3 'DELETE FROM sessions'` to prevent restoring previously revoked sessions. Everyone must sign in again.
4. Start the matching Olla version with the restored directory and original mode and storage settings. Verify access, saved work and history before reopening the proxy.
