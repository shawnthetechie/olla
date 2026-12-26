use super::*;
use axum::body::{Body, to_bytes};
use axum::{
    extract::Request,
    http::{HeaderValue, header},
};
use serde_json::Value;
use tower::ServiceExt;

const HOST: &str = "127.0.0.1:4173";
const WORKSPACE: &str = "/api/workspace";

fn options(mode: Mode) -> Options {
    Options {
        port: 4173,
        mode,
        registration: None,
        admin: None,
        guests: config::Guests::Off,
        account_storage: None,
        origin: None,
        data_dir: None,
        open: false,
    }
}

fn app(store: Store, port: u16) -> Router {
    router(&options(Mode::Local), port, Some(store))
}

fn fixture() -> Router {
    app(Store::open(std::path::Path::new(":memory:")).unwrap(), 4173)
}

#[cfg(unix)]
#[test]
fn new_databases_are_private_even_in_existing_directories() {
    use std::os::unix::fs::PermissionsExt;
    let tmp = tempfile::tempdir().unwrap();
    let mut config = options(Mode::Accounts);
    config.data_dir = Some(tmp.path().to_owned());
    let _db = config.database().unwrap();
    let permissions = tmp
        .path()
        .join("olla.sqlite3")
        .metadata()
        .unwrap()
        .permissions();
    assert_eq!(permissions.mode() & 0o077, 0);
}

fn get_request(path: &str) -> Request {
    Request::get(path)
        .header(header::HOST, HOST)
        .body(Body::empty())
        .unwrap()
}

fn put_request(body: impl Into<Body>) -> Request {
    Request::put(WORKSPACE)
        .header(header::HOST, HOST)
        .header(header::ORIGIN, "http://127.0.0.1:4173")
        .header(header::CONTENT_TYPE, "application/json")
        .body(body.into())
        .unwrap()
}

fn edit(revision: u64, title: &str) -> Request {
    put_request(json!({"revision":revision, "workspace":{"title":title}}).to_string())
}

async fn send(router: &Router, request: Request) -> Response {
    router.clone().oneshot(request).await.unwrap()
}

async fn fetch(router: &Router, request: Request) -> Value {
    let response = send(router, request).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    let bytes = to_bytes(response.into_body(), store::MAX_BYTES)
        .await
        .unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[tokio::test]
async fn round_trip_after_reopening_the_database() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("workspace.sqlite3");
    let first = app(Store::open(&file).unwrap(), 4173);
    assert_eq!(
        fetch(&first, get_request(WORKSPACE)).await,
        json!({"revision": 0, "workspace": null})
    );
    let workspace =
        json!({"pages": [{"title": "Boceto 📝\nHola", "points": [[1.25,-25.5], [0,1]]}]});
    let body = json!({"revision": 0, "workspace":workspace});
    assert_eq!(
        fetch(&first, put_request(body.to_string())).await,
        json!({"revision":1})
    );
    drop(first);
    let reopened = app(Store::open(&file).unwrap(), 4173);
    assert_eq!(
        fetch(&reopened, get_request(WORKSPACE)).await,
        json!({"revision":1,"workspace":workspace})
    );
}

#[tokio::test]
async fn concurrent_processes_cannot_overwrite_the_same_revision() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("workspace.sqlite3");
    let left = app(Store::open(&file).unwrap(), 4173);
    let right = app(Store::open(&file).unwrap(), 4173);
    let (a, b) = tokio::join!(send(&left, edit(0, "left")), send(&right, edit(0, "right")));
    let mut statuses = [a.status(), b.status()];
    statuses.sort();
    assert_eq!(statuses, [StatusCode::OK, StatusCode::CONFLICT]);
    let winner = if a.status().is_success() {
        "left"
    } else {
        "right"
    };
    assert_eq!(
        fetch(&left, get_request(WORKSPACE)).await,
        json!({"revision":1,"workspace":{"title":winner}})
    );
    assert_eq!(
        fetch(&right, get_request("/api/history/1")).await["workspace"]["title"],
        winner
    );
}

#[tokio::test]
async fn history_lists_the_latest_fifty_revisions_without_mutating_the_head() {
    let router = fixture();
    for revision in 0..51 {
        fetch(&router, edit(revision, &format!("v{}", revision + 1))).await;
    }
    let history = fetch(&router, get_request("/api/history")).await;
    let versions = history["versions"].as_array().unwrap();
    assert_eq!(versions.len(), 50);
    assert_eq!(versions[0]["revision"], 51);
    assert!(versions[0]["updatedAt"].as_i64().unwrap() > 1_000_000_000_000);
    assert_eq!(versions[49]["revision"], 2);
    assert_eq!(
        send(&router, get_request("/api/history/1")).await.status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        fetch(&router, get_request("/api/history/2")).await["workspace"]["title"],
        "v2"
    );
    assert_eq!(
        fetch(&router, get_request(WORKSPACE)).await["workspace"]["title"],
        "v51"
    );
}

#[tokio::test]
async fn invalid_edits_leave_the_workspace_untouched() {
    let router = fixture();
    for body in [
        r#"{"revision":-1,"workspace":{}}"#,
        r#"{"revision":0,"workspace":null}"#,
        r#"{"revision":0,"workspace":[]}"#,
        r#"{"revision":0,"workspace":true}"#,
        r#"{"workspace":{}}"#,
        "{",
    ] {
        assert!(
            send(&router, put_request(body))
                .await
                .status()
                .is_client_error()
        );
    }
    let mut bad_type = edit(0, "Plain text");
    bad_type
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static("text/plain"));
    assert_eq!(
        send(&router, bad_type).await.status(),
        StatusCode::UNSUPPORTED_MEDIA_TYPE
    );
    let too_big = put_request(vec![b' '; store::MAX_BYTES + 1]);
    assert_eq!(
        send(&router, too_big).await.status(),
        StatusCode::PAYLOAD_TOO_LARGE
    );
    assert_eq!(fetch(&router, get_request(WORKSPACE)).await["revision"], 0);
}

#[tokio::test]
async fn browser_requests_are_restricted_to_the_loopback_origin() {
    let router = fixture();
    for (header, value) in [
        ("host", "example.com:4173"),
        ("host", "127.0.0.1:8080"),
        ("origin", "http://localhost:2222"),
        ("origin", "null"),
        ("origin", "http://127.0.0.1:4173.example.com"),
        ("sec-fetch-site", "cross-site"),
        ("sec-fetch-site", "same-site"),
    ] {
        for mut request in [get_request(WORKSPACE), edit(0, "hello")] {
            request
                .headers_mut()
                .insert(header, HeaderValue::from_static(value));
            assert_eq!(send(&router, request).await.status(), StatusCode::FORBIDDEN);
        }
    }
    let mut vite = edit(0, "development");
    vite.headers_mut().insert(
        header::ORIGIN,
        HeaderValue::from_static("http://localhost:5173"),
    );
    vite.headers_mut()
        .insert("sec-fetch-site", HeaderValue::from_static("same-origin"));
    assert_eq!(
        send(&router, vite).await.status(),
        if cfg!(debug_assertions) {
            StatusCode::OK
        } else {
            StatusCode::FORBIDDEN
        }
    );
}

#[tokio::test]
async fn static_files_stay_within_the_embedded_ui() {
    let router = fixture();
    for path in [
        "/Cargo.toml",
        "/../Cargo.toml",
        "/olla.sqlite3",
        "/api/missing",
    ] {
        assert_eq!(
            send(&router, get_request(path)).await.status(),
            StatusCode::NOT_FOUND
        );
    }
    let index = send(&router, get_request("/")).await;
    assert_eq!(index.headers()[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    assert!(
        index
            .headers()
            .contains_key(header::CONTENT_SECURITY_POLICY)
    );
    if cfg!(has_ui) {
        assert_eq!(index.status(), StatusCode::OK);
        assert_eq!(index.headers()[header::CONTENT_TYPE], "text/html");
    } else {
        assert_eq!(index.status(), StatusCode::SERVICE_UNAVAILABLE);
    }
}

mod accounts;
