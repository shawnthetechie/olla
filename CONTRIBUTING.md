# Contributing to Olla

Use Node.js 24, npm, stable Rust and the C toolchain for your platform. Install dependencies with `npm ci`. For development, run the Rust API and Vite in separate terminals.

```sh
cargo run --locked -- --data-dir target/dev-data
```

```sh
npm run dev
```

Open [127.0.0.1:5173](http://127.0.0.1:5173). Vite proxies the API to port 4173. Stop any other Olla process using that port first. Use `--mode browser`, `--mode temporary`, or `--mode accounts --guests temporary` to exercise different storage policies. Keep real data and development data separate.

## Project layout

- `rust/` contains the Axum server, browser request checks, authentication, SQLite storage and embedded assets.
- `src/App.tsx` loads the server policy. `src/Workspace.tsx` coordinates pages, tabs and commands. `src/storage.ts` serializes saves and handles revision conflicts.
- `src/board/` renders SVG and handles input and history. Keep geometry operations in `src/geometry.ts` independent of the DOM. Ink samples update a transient SVG path while drawing.
- `src/Notes.tsx` and `src/notes/` implement the block editor. Keep link handling and HTML import sanitization consistent.
- `src/model.ts` and `src/validation.ts` describe the versioned backup format. Test migrations against older exports before changing the schema.

## Check a change

```sh
npm run format:check
npm test
npm run build
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
npx playwright install chromium
npm run e2e
npm run build:pages
npm run check:pages
```

On Linux, use `npx playwright install --with-deps chromium` if browser libraries are missing. You can use installed Chrome with `OLLA_CHROME=chrome`. The browser tests use ports 4291 through 4299 with isolated test databases. Rebuild the debug executable after editor changes. For WebKit coverage, run `npx playwright install webkit` and `npm run e2e -- --browser webkit` with `OLLA_CHROME` unset.

The Pages check serves the generated site under `/olla/`, verifies the absence of API calls, checks the offline cache, edits and reloads a note offline, and measures 100 warm tab switches from click through layout. Browser paint and first-load costs are excluded. Compare repeated runs on the same hardware and browser. Repeat both Pages commands with `OLLA_PAGES_STORAGE=temporary` to test tab storage.

Include a regression test for behavior changes and desktop and narrow-screen screenshots for visible changes. Avoid committing generated bundles, local databases or personal exports. Report sensitive bugs using the [security process](SECURITY.md).
