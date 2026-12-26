use super::*;
mod admin;

const ALICE: &str = "alice@example.org";
const BOB: &str = "bob@example.org";
const PASSWORD: &str = "a-long-test-password";
const SESSION: &str = "/api/session";

fn account_action(path: &str, email: &str, password: &str) -> Request {
    Request::post(path)
        .header(header::HOST, HOST)
        .header(header::ORIGIN, "http://127.0.0.1:4173")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            json!({"email":email,"password":password}).to_string(),
        ))
        .unwrap()
}

fn signup(email: &str) -> Request {
    account_action("/api/signup", email, PASSWORD)
}

fn with_cookie(mut req: Request, cookie: &str) -> Request {
    req.headers_mut()
        .insert(header::COOKIE, cookie.parse().unwrap());
    req
}

fn signed(mut req: Request, cookie: &str, email: &str) -> Request {
    req.headers_mut()
        .insert("x-olla-user", email.parse().unwrap());
    with_cookie(req, cookie)
}

fn cookie(response: &Response) -> String {
    assert_eq!(response.status(), StatusCode::OK);
    let value = response.headers()[header::SET_COOKIE].to_str().unwrap();
    assert!(value.contains("HttpOnly"));
    assert!(value.contains("SameSite=Strict"));
    assert!(value.contains("Path=/"));
    assert!(value.contains("Max-Age=604800"));
    value.split(';').next().unwrap().to_owned()
}

fn accounts() -> Router {
    let mut options = options(Mode::Accounts);
    options.guests = config::Guests::Temporary;
    router(
        &options,
        4173,
        Some(Store::open(std::path::Path::new(":memory:")).unwrap()),
    )
}

#[tokio::test]
async fn stateless_modes_never_touch_disk_or_serve_saved_data() {
    for mode in [Mode::Browser, Mode::Temporary] {
        let mut config = options(mode);
        let tmp = tempfile::tempdir().unwrap();
        let directory = tmp.path().join("must-stay-absent");
        config.data_dir = Some(directory.clone());
        let router = router(&config, 4173, config.database().unwrap());
        assert_eq!(
            fetch(&router, get_request(SESSION)).await,
            json!({"mode":mode,"guests":"off","user":null})
        );
        for request in [
            get_request(WORKSPACE),
            edit(0, "untitled"),
            get_request("/api/history"),
            get_request("/api/history/1"),
            signup(ALICE),
            account_action("/api/login", ALICE, PASSWORD),
            account_action("/api/reset-password", ALICE, PASSWORD),
            account_action("/api/change-password", ALICE, PASSWORD),
            account_action("/api/logout-all", ALICE, PASSWORD),
        ] {
            assert!(send(&router, request).await.status().is_client_error());
        }
        assert!(!directory.exists());
    }
}

#[tokio::test]
async fn accounts_cannot_access_each_others_data_or_local_history() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("database.sqlite3");
    let local = app(Store::open(&file).unwrap(), 4173);
    fetch(&local, edit(0, "local")).await;
    let accounts = router(
        &options(Mode::Accounts),
        4173,
        Some(Store::open(&file).unwrap()),
    );
    for request in [
        get_request(WORKSPACE),
        edit(0, "anonymous"),
        get_request("/api/history"),
        get_request("/api/history/1"),
    ] {
        assert_eq!(
            send(&accounts, request).await.status(),
            StatusCode::UNAUTHORIZED
        );
    }
    let alice = cookie(&send(&accounts, signup(" Alice@example.org ")).await);
    let bob = cookie(&send(&accounts, signup(BOB)).await);
    assert_ne!(alice, bob);
    for (token, email) in [(&alice, ALICE), (&bob, BOB)] {
        let empty = fetch(&accounts, signed(get_request(WORKSPACE), token, email)).await;
        assert_eq!(empty, json!({"revision":0,"workspace":null}));
        assert_eq!(
            fetch(&accounts, signed(get_request("/api/history"), token, email)).await,
            json!({"versions":[]})
        );
        assert_eq!(
            send(
                &accounts,
                signed(get_request("/api/history/1"), token, email)
            )
            .await
            .status(),
            StatusCode::NOT_FOUND
        );
        fetch(&accounts, signed(edit(0, email), token, email)).await;
    }
    for (token, email) in [(&alice, ALICE), (&bob, BOB)] {
        for path in [WORKSPACE, "/api/history/1"] {
            let data = fetch(&accounts, signed(get_request(path), token, email)).await;
            assert_eq!(data, json!({"revision":1, "workspace":{"title":email}}));
        }
    }
    assert_eq!(
        fetch(&local, get_request(WORKSPACE)).await["workspace"]["title"],
        "local"
    );
    assert_eq!(
        send(&local, signed(edit(1, "wrong mode"), &alice, ALICE))
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        send(&accounts, with_cookie(get_request(WORKSPACE), &alice))
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    for stale in [
        get_request(WORKSPACE),
        edit(1, "stale"),
        get_request("/api/history"),
        get_request("/api/history/1"),
        account_action("/api/logout", ALICE, PASSWORD),
    ] {
        assert_eq!(
            send(&accounts, signed(stale, &bob, ALICE)).await.status(),
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        fetch(&accounts, signed(get_request(WORKSPACE), &bob, BOB)).await["workspace"]["title"],
        BOB
    );
}

#[tokio::test]
async fn signup_login_rotation_and_logout() {
    let app = accounts();
    let anonymous = json!({"mode":"accounts","guests":"temporary","user":null});
    assert_eq!(fetch(&app, get_request(SESSION)).await, anonymous);
    let old = cookie(&send(&app, signup(ALICE)).await);
    let user = fetch(&app, with_cookie(get_request(SESSION), &old)).await;
    assert_eq!(user["user"], json!({"email":ALICE}));
    let duplicate = send(&app, signup("ALICE@example.org")).await;
    assert_eq!(duplicate.status(), StatusCode::CONFLICT);
    assert!(!duplicate.headers().contains_key(header::SET_COOKIE));
    for login in [
        account_action("/api/login", ALICE, "a-different-password"),
        account_action("/api/login", BOB, PASSWORD),
    ] {
        let response = send(&app, login).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert!(!response.headers().contains_key(header::SET_COOKIE));
    }
    let current = cookie(
        &send(
            &app,
            with_cookie(account_action("/api/login", ALICE, PASSWORD), &old),
        )
        .await,
    );
    assert_ne!(current, old);
    assert_eq!(
        fetch(&app, with_cookie(get_request(SESSION), &old)).await,
        anonymous
    );
    let logout = send(
        &app,
        signed(
            account_action("/api/logout", ALICE, PASSWORD),
            &current,
            ALICE,
        ),
    )
    .await;
    assert_eq!(logout.status(), StatusCode::NO_CONTENT);
    assert!(
        logout.headers()[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
    assert_eq!(
        fetch(&app, with_cookie(get_request(SESSION), &current)).await,
        anonymous
    );
}

#[tokio::test]
async fn database_keeps_phc_hashes_and_session_digests_and_expiry_is_enforced() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("db");
    let router = router(
        &options(Mode::Accounts),
        4173,
        Some(Store::open(&file).unwrap()),
    );
    let token = cookie(&send(&router, signup(ALICE)).await);
    let db = rusqlite::Connection::open(file).unwrap();
    let hash: String = db
        .query_row("SELECT password_hash FROM users", [], |row| row.get(0))
        .unwrap();
    assert!(hash.starts_with("$argon2id$"));
    assert!(!hash.contains(PASSWORD));
    let digest: Vec<u8> = db
        .query_row("SELECT token_hash FROM sessions", [], |row| row.get(0))
        .unwrap();
    assert_eq!(digest.len(), 32);
    assert_ne!(hex::encode(digest), token.split_once('=').unwrap().1);
    db.execute("UPDATE sessions SET expires = unixepoch() - 1", [])
        .unwrap();
    assert_eq!(
        send(&router, signed(get_request(WORKSPACE), &token, ALICE))
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
}

#[test]
fn concurrent_and_repeated_login_attempts_are_bounded() {
    let limiter = auth::Limiter::new();
    let a = limiter.acquire(ALICE).unwrap();
    let b = limiter.acquire(BOB).unwrap();
    assert_eq!(
        limiter.acquire(ALICE).unwrap_err().0,
        StatusCode::TOO_MANY_REQUESTS
    );
    drop((a, b));
    for _ in 0..7 {
        drop(limiter.acquire(ALICE).unwrap());
    }
    assert_eq!(
        limiter.acquire(ALICE).unwrap_err().0,
        StatusCode::TOO_MANY_REQUESTS
    );
    for i in 0..51 {
        drop(limiter.acquire(&i.to_string()).unwrap());
    }
    assert_eq!(
        limiter.acquire(BOB).unwrap_err().0,
        StatusCode::TOO_MANY_REQUESTS
    );
}

#[tokio::test]
async fn credential_limits_apply_before_hashing() {
    let app = accounts();
    for request in [
        signup("bad-address"),
        signup("a@test@example.org"),
        signup("a@x."),
        signup("alice\n@example.org"),
        account_action("/api/signup", ALICE, "short"),
        account_action("/api/signup", ALICE, &"x".repeat(129)),
    ] {
        assert_eq!(
            send(&app, request).await.status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }
    assert_eq!(
        send(&app, signup(&"a".repeat(4096))).await.status(),
        StatusCode::PAYLOAD_TOO_LARGE
    );
}

#[tokio::test]
async fn proxy_requires_expected_https_host_and_sets_secure_cookie() {
    let mut config = options(Mode::Accounts);
    config.origin = Some("https://olla.example.org".into());
    let app = router(
        &config,
        4173,
        Some(Store::open(std::path::Path::new(":memory:")).unwrap()),
    );
    let mut request = get_request(SESSION);
    request.headers_mut().insert(
        "x-forwarded-host",
        HeaderValue::from_static("olla.example.org"),
    );
    assert_eq!(send(&app, request).await.status(), StatusCode::FORBIDDEN);
    let external = |origin| {
        let mut request = signup(ALICE);
        request
            .headers_mut()
            .insert(header::HOST, HeaderValue::from_static("olla.example.org"));
        request
            .headers_mut()
            .insert(header::ORIGIN, HeaderValue::from_static(origin));
        request
    };
    for invalid in [
        "http://olla.example.org",
        "https://other.example.org",
        "http://127.0.0.1:5173",
    ] {
        assert_eq!(
            send(&app, external(invalid)).await.status(),
            StatusCode::FORBIDDEN
        );
    }
    let response = send(&app, external("https://olla.example.org")).await;
    assert!(cookie(&response).starts_with("__Host-olla="));
    assert!(
        response.headers()[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("; Secure")
    );
}

#[test]
fn invalid_admin_configurations_fail_closed() {
    for origin in [
        "http://example.org",
        "https://user@example.org",
        "https://example.org/path",
        "https://example.org:65536",
    ] {
        assert!(Options::try_parse_from(["olla", "--origin", origin]).is_err());
    }
    let mut local = options(Mode::Local);
    local.origin = Some("https://example.org".into());
    assert!(local.database().is_err());
    let mut browser = options(Mode::Browser);
    browser.guests = config::Guests::Temporary;
    assert!(browser.database().is_err());
}

#[test]
fn account_storage_is_only_valid_in_accounts_mode() {
    for mode in [Mode::Local, Mode::Temporary, Mode::Browser] {
        for policy in [
            AccountStorage::Database,
            AccountStorage::Browser,
            AccountStorage::Temporary,
        ] {
            let mut config = options(mode);
            let tmp = tempfile::tempdir().unwrap();
            let path = tmp.path().join("untouched");
            config.data_dir = Some(path.clone());
            config.account_storage = Some(policy);
            assert!(config.database().is_err());
            assert!(!path.exists());
        }
    }
}

#[tokio::test]
async fn client_storage_preserves_authentication_but_disables_all_snapshot_access() {
    for policy in [AccountStorage::Browser, AccountStorage::Temporary] {
        let tmp = tempfile::tempdir().unwrap();
        let mut config = options(Mode::Accounts);
        config.data_dir = Some(tmp.path().to_owned());
        config.account_storage = Some(policy);
        config.guests = config::Guests::Browser;
        let app = router(&config, 4173, config.database().unwrap());
        let mut session =
            json!({"mode":"accounts","accountStorage":policy,"guests":"browser","user":null});
        assert_eq!(fetch(&app, get_request(SESSION)).await, session);
        let token = cookie(&send(&app, signup(ALICE)).await);
        session["user"] = json!({"email":ALICE});
        assert_eq!(
            fetch(&app, with_cookie(get_request(SESSION), &token)).await,
            session
        );
        for path in [WORKSPACE, "/api/history", "/api/history/1"] {
            assert_eq!(
                send(&app, signed(get_request(path), &token, ALICE))
                    .await
                    .status(),
                StatusCode::NOT_FOUND
            );
        }
        let attempted_save = send(&app, signed(edit(0, "client only"), &token, ALICE)).await;
        assert!(attempted_save.status().is_client_error());
        assert_eq!(
            send(
                &app,
                signed(
                    account_action("/api/logout", ALICE, PASSWORD),
                    &token,
                    ALICE
                )
            )
            .await
            .status(),
            StatusCode::NO_CONTENT
        );
        drop(app);

        // Account credentials survive a restart. The rejected save created no snapshots.
        let db = rusqlite::Connection::open(tmp.path().join("olla.sqlite3")).unwrap();
        let count: i64 = db
            .query_row("SELECT count(*) FROM snapshots", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
        let restarted = router(&config, 4173, config.database().unwrap());
        let login = send(&restarted, account_action("/api/login", ALICE, PASSWORD)).await;
        assert_eq!(
            fetch(
                &restarted,
                with_cookie(get_request(SESSION), &cookie(&login))
            )
            .await,
            session
        );
    }
}

#[tokio::test]
async fn changing_account_storage_preserves_existing_server_workspaces() {
    let tmp = tempfile::tempdir().unwrap();
    let mut config = options(Mode::Accounts);
    config.data_dir = Some(tmp.path().to_owned());
    let original = router(&config, 4173, config.database().unwrap());
    let token = cookie(&send(&original, signup(ALICE)).await);
    fetch(&original, signed(edit(0, "on disk"), &token, ALICE)).await;
    drop(original);

    config.account_storage = Some(AccountStorage::Browser);
    let client = router(&config, 4173, config.database().unwrap());
    for path in [WORKSPACE, "/api/history/1"] {
        assert_eq!(
            send(&client, signed(get_request(path), &token, ALICE))
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
    }
    drop(client);

    config.account_storage = Some(AccountStorage::Database);
    let restored = router(&config, 4173, config.database().unwrap());
    assert_eq!(
        fetch(&restored, get_request(SESSION)).await,
        json!({"mode":"accounts","guests":"off","user":null})
    );
    assert_eq!(
        fetch(&restored, signed(get_request(WORKSPACE), &token, ALICE)).await,
        json!({"revision":1,"workspace":{"title":"on disk"}})
    );
}
