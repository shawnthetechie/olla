use super::*;
use crate::{
    config::Admin,
    store::{PasswordProof, SessionResult, SignIn},
};
use rusqlite::Connection;
use sha2::{Digest, Sha256};

const NEW: &str = "some-new-password";
const RESET: &str = "/api/reset-password";
const CHANGE: &str = "/api/change-password";
const ALL: &str = "/api/logout-all";

fn post(path: &str, body: Value) -> Request {
    Request::post(path)
        .header(header::HOST, HOST)
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap()
}

fn coded(path: &str, email: &str, code: &str) -> Request {
    post(path, json!({"email":email,"code":code,"password":NEW}))
}

fn invite(email: &str) -> Admin {
    Admin::Invite {
        email: email.to_owned(),
    }
}
fn reset(email: &str) -> Admin {
    Admin::ResetPassword {
        email: email.to_owned(),
    }
}

fn signed_out(response: &Response) {
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert!(
        response.headers()[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
}

async fn user(app: &Router, token: &str) -> Value {
    fetch(app, with_cookie(get_request(SESSION), token)).await["user"].take()
}

#[test]
fn only_accounts_mode_accepts_registration_policy_or_admin_commands() {
    for mode in [Mode::Local, Mode::Temporary, Mode::Browser] {
        let mut config = options(mode);
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("must-stay-absent");
        config.data_dir = Some(path.clone());
        config.registration = Some(Registration::Invite);
        assert!(config.database().is_err());
        config.registration = None;
        for command in [invite(ALICE), reset(ALICE)] {
            config.admin = Some(command);
            assert!(config.database().is_err());
        }
        assert!(!path.exists());
    }
}

#[tokio::test]
async fn invitations_expire_rotate_and_work_once_for_the_intended_email() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("admin.sqlite3");
    let mut admin = Store::open(&file).unwrap();
    let mut config = options(Mode::Accounts);
    config.registration = Some(Registration::Invite);
    let app = router(&config, 4173, Some(Store::open(&file).unwrap()));
    assert_eq!(
        fetch(&app, get_request(SESSION)).await["registration"],
        "invite"
    );
    assert!(auth::issue_code(&mut admin, &reset(ALICE)).is_err());
    assert!(auth::issue_code(&mut admin, &invite("no-email")).is_err());
    assert_eq!(
        send(&app, signup(ALICE)).await.status(),
        StatusCode::BAD_REQUEST
    );

    let expired = auth::issue_code(&mut admin, &invite(ALICE)).unwrap();
    let db = Connection::open(&file).unwrap();
    db.execute("UPDATE account_codes SET expires = unixepoch()", [])
        .unwrap();
    assert_eq!(
        send(&app, coded("/api/signup", ALICE, &expired))
            .await
            .status(),
        StatusCode::BAD_REQUEST
    );
    let old = auth::issue_code(&mut admin, &invite(ALICE)).unwrap();
    let latest = auth::issue_code(&mut admin, &invite(" Alice@Example.ORG ")).unwrap();
    assert_eq!(latest.len(), 64);
    assert_ne!(old, latest);
    let stored: Vec<u8> = db
        .query_row(
            "SELECT code_hash FROM account_codes WHERE email=?1",
            [ALICE],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(stored, Sha256::digest(latest.as_bytes()).to_vec());
    for wrong in [
        coded("/api/signup", ALICE, &old),
        coded("/api/signup", BOB, &latest),
        coded(RESET, ALICE, &latest),
    ] {
        assert_eq!(send(&app, wrong).await.status(), StatusCode::BAD_REQUEST);
    }

    let req = || coded("/api/signup", ALICE, &format!(" {latest} "));
    let other = router(&config, 4173, Some(Store::open(&file).unwrap()));
    let (first, second) = tokio::join!(send(&app, req()), send(&other, req()));
    let mut results = [first.status(), second.status()];
    results.sort();
    assert_eq!(results, [StatusCode::OK, StatusCode::BAD_REQUEST]);
    assert!(auth::issue_code(&mut admin, &invite(ALICE)).is_err());
}

#[tokio::test]
async fn closed_registration_allows_an_admin_reset_that_revokes_only_the_owners_sessions() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("admin.sqlite3");
    let mut admin = Store::open(&file).unwrap();
    let mut config = options(Mode::Accounts);
    let open = router(&config, 4173, Some(Store::open(&file).unwrap()));
    let alice = cookie(&send(&open, signup(ALICE)).await);
    let bob = cookie(&send(&open, signup(BOB)).await);
    fetch(&open, signed(edit(0, "retained"), &alice, ALICE)).await;
    config.registration = Some(Registration::Closed);
    let app = router(&config, 4173, Some(Store::open(&file).unwrap()));
    assert_eq!(
        fetch(&app, get_request(SESSION)).await["registration"],
        "closed"
    );
    assert_eq!(
        send(&app, signup("new@example.org")).await.status(),
        StatusCode::FORBIDDEN
    );
    let other = cookie(&send(&app, account_action("/api/login", ALICE, PASSWORD)).await);
    let code = auth::issue_code(&mut admin, &reset(ALICE)).unwrap();
    assert_eq!(
        send(&app, coded(RESET, BOB, &code)).await.status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(user(&app, &alice).await["email"], ALICE);

    let response = send(&app, coded(RESET, ALICE, &code)).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert!(!response.headers().contains_key(header::SET_COOKIE));
    for token in [&alice, &other] {
        assert!(user(&app, token).await.is_null());
    }
    assert_eq!(user(&app, &bob).await["email"], BOB);
    assert_eq!(
        send(&app, coded(RESET, ALICE, &code)).await.status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        send(&app, account_action("/api/login", ALICE, PASSWORD))
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    let fresh = cookie(&send(&app, account_action("/api/login", ALICE, NEW)).await);
    assert_eq!(
        fetch(&app, signed(get_request(WORKSPACE), &fresh, ALICE)).await["workspace"]["title"],
        "retained"
    );
}

#[tokio::test]
async fn client_storage_accounts_can_change_password_and_sign_out_everywhere() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("admin.sqlite3");
    let mut admin = Store::open(&file).unwrap();
    let mut config = options(Mode::Accounts);
    config.account_storage = Some(AccountStorage::Temporary);
    let app = router(&config, 4173, Some(Store::open(&file).unwrap()));
    let alice = cookie(&send(&app, signup(ALICE)).await);
    let other = cookie(&send(&app, account_action("/api/login", ALICE, PASSWORD)).await);
    let pending = auth::issue_code(&mut admin, &reset(ALICE)).unwrap();
    let change = |current: &str| post(CHANGE, json!({"currentPassword":current,"password":NEW}));
    let all = || post(ALL, json!({}));
    for stale in [all(), change(PASSWORD)] {
        assert_eq!(
            send(&app, signed(stale, &alice, BOB)).await.status(),
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        send(&app, signed(change("wrong"), &alice, ALICE))
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(user(&app, &other).await["email"], ALICE);
    signed_out(&send(&app, signed(change(PASSWORD), &alice, ALICE)).await);
    assert!(user(&app, &alice).await.is_null());
    assert!(user(&app, &other).await.is_null());
    assert_eq!(
        send(&app, coded(RESET, ALICE, &pending)).await.status(),
        StatusCode::BAD_REQUEST
    );
    let login = || account_action("/api/login", ALICE, NEW);
    let one = cookie(&send(&app, login()).await);
    let two = cookie(&send(&app, login()).await);
    signed_out(&send(&app, signed(all(), &one, ALICE)).await);
    assert!(user(&app, &one).await.is_null());
    assert!(user(&app, &two).await.is_null());
}

#[test]
fn migration_preserves_v1_sessions_credentials_and_history_and_rejects_stale_writes() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("legacy.sqlite3");
    let legacy = Connection::open(&file).unwrap();
    legacy.execute_batch(include_str!("v1.sql")).unwrap();
    let token = [42u8; 32];
    legacy
        .execute(
            "INSERT INTO sessions VALUES(?1,1,unixepoch()+3600)",
            [token],
        )
        .unwrap();
    let mut first = Store::open(&file).unwrap();
    let mut second = Store::open(&file).unwrap();
    let version: i64 = legacy
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .unwrap();
    assert_eq!(version, 2);
    assert_eq!(first.history(1).unwrap().len(), 1);
    let snapshot = serde_json::to_value(first.read(1, None).unwrap()).unwrap();
    assert_eq!(
        snapshot,
        json!({"revision":8,"workspace":{"title":"example"}})
    );
    let user = first.session(&token).unwrap().unwrap();
    assert_eq!(user.email, ALICE);
    let login = first.login(ALICE).unwrap().unwrap();
    assert_eq!(login.hash, "legacy password hash");
    let owner = Owner::Account { user, token };

    // Simulate a second server revoking the session while an operation is in flight.
    assert!(second.logout_all(owner.clone()).unwrap());
    let proof = SignIn::Verified {
        generation: login.generation,
    };
    assert!(matches!(
        first
            .start_session(ALICE, proof, None, [71; 32], 300)
            .unwrap(),
        SessionResult::Stale
    ));
    let edit: Edit = serde_json::from_str(r#"{"revision":8,"workspace":{}}"#).unwrap();
    assert!(matches!(
        first.save(owner.clone(), edit).unwrap(),
        Save::Revoked
    ));
    assert!(
        !first
            .replace_password(PasswordProof::Current(owner), "stale".into())
            .unwrap()
    );
    assert_eq!(first.login(ALICE).unwrap().unwrap().hash, login.hash);
    assert_eq!(first.history(1).unwrap().len(), 1);
}
