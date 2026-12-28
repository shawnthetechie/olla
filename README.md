# Olla

Write the brief, sketch a screen, and map the flow on the same page. Olla is an open source workspace built with Rust and SolidJS. Run one executable on your computer, host it for a team, or publish a browser-only version.

**[Open Olla at olla.fyi](https://olla.fyi)**

![Olla showing an editable onboarding flow with connected shapes, a sticky note and handwritten annotations](docs/olla.png)

## Run Olla

With a packaged build, extract the archive and run `./olla --open` on macOS or Linux, or `.\olla.exe --open` on Windows. Keep the process running while you work. By default, Olla serves one local workspace at [127.0.0.1:4173](http://127.0.0.1:4173) and saves it in SQLite.

To build from source, install Node.js 24, npm, stable Rust 1.89 or newer, and a C compiler. From the repository root, run the following commands.

```sh
npm ci
npm run build
cargo run --release --locked -- --open
```

Cargo embeds the compiled editor in the executable. After changing the frontend, rebuild it with `npm run build` before rebuilding Rust.

## Try it

The first workspace includes an editable **Onboarding flow** example. Select **Templates** to start from a sprint plan, service map, decision tree or user journey. Each template includes all three views.

- In **Diagram**, move the sign-up step. Its arrows stay attached. Drag from a side handle to create a new connection. Double-click a shape to edit its label. Hold Alt while dragging to ignore alignment guides. Shift-click shapes or use **Select multiple** on a phone, then choose **Align and distribute**.
- In **Sketch**, draw over the wireframes or move a screen as a group. Use a selection’s **More options** menu to copy objects between Sketch and Diagram.
- In **Notes**, type `/` to add headings, tasks, lists, links, and live previews of the page’s canvases. Open a preview to keep editing the original. Type `[[` to link to another page. Follow **Linked from** on the destination page to return to the source.
- Use **Search** to find a page by title, note text or shape label. Press **?** on a canvas to see shortcuts. On a phone, tap an item in the overview to zoom in, then pinch or pan.
- Choose **Export → Offline web page** to share a read-only HTML file with both drawings and the notes. Use **Editable Olla page** to send an editable copy. The recipient can use **New page → Import page**. Links to other pages become plain text in both files.
- **Export** also saves PNG or SVG artwork, plain text notes, or a complete workspace backup. Restoring a full backup in **Settings** replaces the workspace.

## Choose where edits are saved

| Goal                                            | Startup flags                               | Server database                             |
| ----------------------------------------------- | ------------------------------------------- | ------------------------------------------- |
| One personal workspace                          | No flags                                    | Workspace and history                       |
| Skip sign-up and keep work in the browser       | `--mode browser`                            | None                                        |
| Skip sign-up and keep work in the tab           | `--mode temporary`                          | None                                        |
| Require accounts and save across devices        | `--mode accounts`                           | Accounts, sessions and workspaces           |
| Require accounts and keep work on each device   | `--mode accounts --account-storage browser` | Accounts and sessions only                  |
| Offer account sync and a temporary guest option | `--mode accounts --guests temporary`        | Accounts, sessions and signed-in workspaces |

To require invitations while allowing guests to try Olla without creating an account, run the following command.

```sh
olla --mode accounts --registration invite --guests temporary
```

In accounts mode, registration defaults to `open`. Set it to `invite` or `closed` before hosting a private deployment. Administrators can [issue invitations and password reset codes](docs/deployment.md#account-administration). Users can change passwords and sign out everywhere from **Settings**.

Choose `database`, `browser` or `temporary` for `--account-storage`. Guest access is independently controlled by `--guests off|browser|temporary`. Browser storage belongs to the site and browser profile. Temporary storage survives reloads and may be recovered by browser session restore. Export important work before clearing data or closing a temporary tab.

Read the [deployment guide](docs/deployment.md) for environment variables, HTTPS, data locations and recovery. Review [security and access limits](SECURITY.md) before hosting. Local mode is for trusted machines. Account workspaces are individual. Olla does not yet support live multi-user editing, SSO, MFA, email verification or automated recovery emails.

## Publish on GitHub

- **Static site** — Set **Settings → Pages → Source** to **GitHub Actions** and run **Publish browser-only Olla** under **Actions**. Choose `browser` to keep work on the device or `temporary` to limit it to the current tab. Both options support [offline editing](docs/deployment.md#static-site-and-offline-use) without an API or database. Use a dedicated origin for sensitive data since different projects on a shared Pages domain can access the same storage.
- **Downloadable builds** — Run **Build downloadable packages** or push a version tag such as `v0.2.0`. Download the workflow artifacts for Linux, macOS and Windows. Each contains a tar archive with the executable, notices and documentation. Attach reviewed archives to a GitHub release. The workflow does not publish a release or sign binaries.
- **Hosted accounts** — Use the [Rust deployment](docs/deployment.md) on a server with a persistent volume and a dedicated HTTPS origin.

See [Contributing](CONTRIBUTING.md) for development, testing and performance checks. Olla is released under the [MIT license](LICENSE). Packaged dependency notices are available at `third-party.txt` alongside the editor.
