# Running Olla

Choose where work should live before sending anyone a link. This guide covers the Rust server, which serves the editor and API from one binary and listens on `127.0.0.1`.

| Mode              | Who can use it                         | Where the workspace lives                                                                                | History                                      |
| ----------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `local` (default) | Anyone who can reach the local process | One shared SQLite workspace on this computer                                                             | 50 saves                                     |
| `accounts`        | Account holders and optional guests    | SQLite by default, optionally the browser profile or tab                                                 | 50 saves with SQLite, current copy otherwise |
| `browser`         | Anyone, without signing up             | Browser profile, in [localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) | Current copy                                 |
| `temporary`       | Anyone, without signing up             | Current tab, in [sessionStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage) | Current copy                                 |

For **no signups and no server database**, choose `browser` or `temporary`. Both load the policy from `GET /api/session`. They skip data directory creation and expose no workspace, history or account endpoints. Both store the workspace under `olla.workspace.v1` in their respective storage areas. A different protocol, hostname or port opens a different storage area.

Browser limits apply. Clearing site data can erase work. Temporary work survives a reload, and the browser may restore a tab session. Export work before closing the tab.

## Static site and offline use

The [hosted version of Olla](https://olla.fyi) saves work in your browser profile.

The **Publish browser-only Olla** GitHub Actions workflow asks where to save edits. It builds the static app with either `browser` (default) or `temporary`. To build and test a temporary deployment locally, use the following commands after `npm ci` and `npx playwright install chromium`.

```sh
export OLLA_PAGES_STORAGE=temporary
npm run build:pages
npm run check:pages
```

Serve the contents of `pages-dist/` over HTTPS or localhost. Give this app its own origin. Workspace keys include the project path, but browser storage is shared by scripts on the same origin. Anyone with access to the browser profile can read local data. Changing the deployment setting does not migrate or clear existing work.

To add your own markup to the page’s `<head>`, such as an analytics tag, set `OLLA_PAGES_HEAD` when you run `npm run build:pages`. It is empty by default. Scripts added this way can read workspaces saved in the browser, so pin third-party files with an `integrity` attribute. `npm run check:pages` rejects requests to other sites, so run it on a build without the variable.

Wait until **Settings** shows **Ready to work offline** before disconnecting. On supported devices, use the browser menu to add Olla to your home screen. The service worker caches only the editor, fonts and icons, including views you have not opened yet. Edits remain in the selected storage area. A temporary session can be lost when the tab or installed app closes. Export important work before closing or clearing site data.

After a deployment, close all tabs of the old app and reopen online to pick up the new offline bundle. Devices that remain offline can keep running the previous build and its storage policy. Host the Rust server separately to keep its policies independent. Rust deployments do not install the static site's service worker.

## Build and configure

From the project root, build the editor first so Cargo embeds it. Repeat both builds after updating the source.

```sh
npm ci
npm run build
cargo build --release --locked
./target/release/olla --open
```

The examples below assume the release executable is on your `PATH`. Run `olla --help` for all options. Command-line flags take precedence over environment variables. Restart Olla after changing the configuration.

| Flag                | Environment            | Default and behavior                                                                                           |
| ------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `--mode`            | `OLLA_MODE`            | `local` by default. Also accepts `accounts`, `browser` or `temporary`                                          |
| `--registration`    | `OLLA_REGISTRATION`    | Accounts mode only. `open` by default. Use `invite` to require an invitation or `closed` to block new accounts |
| `--account-storage` | `OLLA_ACCOUNT_STORAGE` | Accounts mode only. Signed-in users save to `database` by default, or choose `browser` or `temporary`          |
| `--guests`          | `OLLA_GUESTS`          | `off` by default. In accounts mode, set `browser` or `temporary` to offer guest access                         |
| `--port`            | `OLLA_PORT`            | `4173`. Use `0` to pick an available port                                                                      |
| `--data-dir`        | `OLLA_DATA_DIR`        | Directory containing `olla.sqlite3` in local and accounts modes                                                |
| `--origin`          | `OLLA_ORIGIN`          | Unset for loopback. Accept one external HTTPS origin with no path. Local mode rejects this option              |
| `--open`            | —                      | Launch the default browser on startup                                                                          |

### Choose storage for accounts and guests

Set the two policies independently. This configuration keeps signed-in work in the browser profile and guest work in the current tab.

```sh
olla --mode accounts --account-storage browser --guests temporary
```

In accounts mode, SQLite always stores email addresses, password hashes and session records. Setting `--account-storage browser` or `temporary` disables the workspace and history endpoints for everyone. The editor saves separately by email in `localStorage` or `sessionStorage`. Work stays on that device without sync or server backups. **Anyone using the same browser profile can read this data**, even after sign-out.

Guests can choose **Settings → Return to sign in**. Their work stays in its original storage area. Changing policies also leaves existing data in place. To move work, export a backup before switching, then import it at the destination. Import replaces the destination workspace.

For a single page, use **Export → Editable Olla page** and **New page → Import page**. Import creates a fresh page and preserves the other pages in the destination workspace. An optional title and folder in the new page dialog apply to the imported copy. **Export → Offline web page** makes an HTML document for reading or printing. Both formats include the current page’s notes and drawings. Links to other pages retain their visible text only. Review the content before sharing. Exports are unencrypted.

## Account administration

Start the server with `--mode accounts --registration invite` to require an invitation. Use `--registration closed` to block all signups, including invitations. Existing users can still sign in and reset passwords. Guest access is independent and defaults to `off`.

Run either command as the service user on the server, using the same data directory as the running instance.

```sh
olla --mode accounts --data-dir /var/lib/olla invite new@example.org
olla --mode accounts --data-dir /var/lib/olla reset-password existing@example.org
```

Each command prints one secret code to standard output and exits. **Verify the recipient independently**, then deliver the code through a private channel. Olla sends no email. Avoid shell transcripts and CI logs. Each code applies to one normalized email address and one purpose. It expires in 30 minutes or on first use. Issuing a replacement invalidates the old code.

Recipients select **Use invitation** for a new account or **Forgot password?** for an existing one. Signed-in users can choose **Settings → Change password** or **Settings → Sign out everywhere**. Password changes and resets revoke all sessions and pending codes for that account. Browser and tab data stay on the device.

### Account API

Read `GET /api/session` for the active policy and user. The server omits `registration` for open registration and otherwise returns `"invite"` or `"closed"`. Send JSON with `Content-Type: application/json`. Replace the placeholders below with actual values. Codes contain 64 lowercase hexadecimal characters.

| POST endpoint          | JSON body                                                                        | Success                      |
| ---------------------- | -------------------------------------------------------------------------------- | ---------------------------- |
| `/api/signup` (open)   | `{"email":"new@example.org","password":"<password>"}`                            | 200 and session cookie       |
| `/api/signup` (invite) | `{"email":"new@example.org","password":"<password>","code":"<invite code>"}`     | 200 and session cookie       |
| `/api/login`           | `{"email":"user@example.org","password":"<password>"}`                           | 200 and session cookie       |
| `/api/reset-password`  | `{"email":"user@example.org","code":"<reset code>","password":"<new password>"}` | 204, sign in again           |
| `/api/change-password` | `{"currentPassword":"<current password>","password":"<new password>"}`           | 204, sign in again           |
| `/api/logout-all`      | `{}`                                                                             | 204, all sessions revoked    |
| `/api/logout`          | `{}`                                                                             | 204, current session revoked |

Successful signup and login return `{"user":{"email":"user@example.org"}}` with the normalized address. Send the session cookie and `X-Olla-User` set to that address for password changes, both logout endpoints and all account workspace and history requests. A mismatched account returns 401. Invalid or expired codes return 400, closed registration returns 403 on signup, and throttled requests return 429.

## Serve HTTPS with Caddy

**Keep local mode private.** For a hosted instance, choose accounts, browser or temporary mode. Review the [security guidance](../SECURITY.md) and choose a registration policy before allowing traffic.

Run Olla as an unprivileged service user with write access to its private data directory. Replace `olla.example.org` with a dedicated hostname you control.

```sh
olla --mode accounts --registration invite --guests temporary \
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

Expect `{"mode":"accounts","registration":"invite","guests":"temporary","user":null}` in any key order. For browser or tab storage on authenticated accounts, the response also includes `accountStorage` set to `browser` or `temporary`. A 403 usually means the incoming host or origin differs from the configured address.

## Data and recovery

Olla prints the database path on startup. The default directory belongs to the user running Olla.

| Platform | Directory                                      |
| -------- | ---------------------------------------------- |
| Linux    | `$XDG_DATA_HOME/olla` or `~/.local/share/olla` |
| macOS    | `~/Library/Application Support/olla`           |
| Windows  | `%LOCALAPPDATA%\olla\data`                     |

Keep the database on a local disk. SQLite [write-ahead logging](https://www.sqlite.org/wal.html) can leave committed changes in a separate WAL file. Copying just the live database can lose those changes.

Before upgrading, stop the previous Olla version and back up the database. The first server start or admin command upgrades schema version 1 to version 2 in one transaction, retaining accounts, sessions and saved revisions. Keep a pre-upgrade backup for rollback.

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
3. In that new directory, run `sqlite3 olla.sqlite3 'DELETE FROM sessions'` to prevent restoring previously revoked sessions. For schema version 2, also run `sqlite3 olla.sqlite3 'DELETE FROM account_codes'` to invalidate old codes. Everyone must sign in again.
4. Start the matching Olla version with the restored directory and original mode and storage settings. Verify access, saved work and history before reopening the proxy.
