# Security

## Report a vulnerability

Follow GitHub’s [private reporting instructions](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately) if **Report a vulnerability** is available in this repository. Otherwise, open a public issue asking for a private contact and keep the vulnerability details out of the issue.

Include the following in your private report.

- Olla version from `olla --version` or the commit ID
- Operating system, browser, storage mode, registration and guest policies, and relevant proxy settings
- Steps to reproduce using synthetic data in an instance you control
- Expected behavior, observed behavior and who could be affected

Remove passwords, cookies, invitation and reset codes, email addresses, private workspace content and database files. If the incident affects a hosted installation, notify its operator privately as well.

## Deployment boundaries

- **Local mode** has one unauthenticated workspace. Anyone able to connect to the loopback service can access it. Use this mode on a trusted machine.
- **Accounts mode** defaults to open registration. Use `--registration invite` or `closed` to restrict signup. Email addresses are unverified identifiers. Olla does not provide MFA or SSO.
- **Browser and tab storage** use the browser profile and site origin. With `--account-storage browser` or `temporary`, the editor separates work by email. Anyone using the same browser profile can still read that data. Signing out or leaving guest mode keeps the local copy. Use separate profiles for sensitive work.
- **Database use** continues for credentials and sessions in every accounts configuration. Choose `--mode browser` or `--mode temporary` for a deployment without a database.
- **Stored data** is readable by people with access to the database, browser profile or exports. Protect these with access controls and encryption at rest. Deleting a page can leave copies in previous revisions and backups.

## Account safeguards

Olla normalizes email addresses to lowercase and hashes passwords with Argon2id. The API accepts passwords of 12–128 UTF-8 bytes. Each process allows two concurrent password operations. Signup, login, reset and password changes share a rolling one-minute limit of eight attempts per email and 60 per process. Add per-client limits at the proxy and monitor disk usage.

**Protect administrator access to the database.** Anyone with write access can issue invitations and password resets. Verify the recipient through a trusted channel before sharing a code. Treat the code like a password and keep it out of logs. SQLite stores only a digest of the code. Each code expires after 30 minutes and works once. See the [administrator instructions](docs/deployment.md#account-administration).

Session tokens expire after seven days. SQLite stores token digests. Cookies use `HttpOnly` and `SameSite=Strict`. Configuring an external HTTPS origin adds `Secure` and the `__Host-` prefix. Signing out revokes the current session. Password changes, resets and **Sign out everywhere** revoke every session for the account. They cannot erase copies already open or stored in a browser.

Follow the [deployment guide](docs/deployment.md) for TLS, backup and recovery steps.
