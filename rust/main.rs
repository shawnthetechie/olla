mod assets;
mod auth;
mod config;
mod policy;
mod store;
#[cfg(test)]
mod tests;

use std::{
    net::Ipv4Addr,
    sync::{Arc, Mutex},
};

use axum::{
    Extension, Json, Router,
    extract::{DefaultBodyLimit, Path, State},
    http::StatusCode,
    middleware,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use clap::Parser;
use serde_json::json;
use tokio::net::TcpListener;
use tower::limit::GlobalConcurrencyLimitLayer;

use config::{AccountStorage, Mode, Options, Registration};
use store::{Edit, Owner, Save, Store};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
type ApiResult<T> = std::result::Result<T, ApiError>;

#[derive(Clone)]
struct Server {
    db: Arc<Mutex<Store>>,
    mode: Mode,
    registration: Registration,
    guests: config::Guests,
    account_storage: AccountStorage,
    secure: bool,
    limiter: Arc<auth::Limiter>,
}

#[tokio::main(worker_threads = 2)]
async fn main() -> Result<()> {
    let options = Options::parse();
    if let Some(admin) = &options.admin {
        let mut store = options.database()?.ok_or("Missing account database")?;
        println!("{}", auth::issue_code(&mut store, admin)?);
        return Ok(());
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, options.port)).await?;
    let port = listener.local_addr()?.port();
    let router = router(&options, port, options.database()?);
    let url = options
        .origin
        .clone()
        .unwrap_or_else(|| format!("http://127.0.0.1:{port}"));
    println!("Olla {} at {url}/", env!("CARGO_PKG_VERSION"));
    if options.open
        && let Err(err) = open::that_detached(url)
    {
        eprintln!("Could not open the browser: {err}");
    }
    axum::serve(listener, router)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}

fn router(options: &Options, port: u16, store: Option<Store>) -> Router {
    let mode = options.mode;
    let guests = options.guests;
    let routes = if let Some(store) = store {
        let server = Server {
            db: Arc::new(Mutex::new(store)),
            mode,
            registration: options.registration.unwrap_or_default(),
            guests,
            account_storage: options.account_storage.unwrap_or_default(),
            secure: options.origin.is_some(),
            limiter: Arc::new(auth::Limiter::new()),
        };
        let mut private = Router::new();
        // An account can authenticate against SQLite while all its content
        // stays in the browser. Omit the routes even for authenticated users.
        if server.account_storage == AccountStorage::Database {
            private = private
                .route("/api/workspace", get(load).put(save))
                .route("/api/history", get(history))
                .route("/api/history/{revision}", get(version))
                .layer(DefaultBodyLimit::max(store::MAX_BYTES))
                .layer(GlobalConcurrencyLimitLayer::new(4));
        }
        let mut public = Router::new().route("/api/session", get(auth::session));
        if mode == Mode::Accounts {
            private = private.merge(
                Router::new()
                    .route("/api/logout", post(auth::logout))
                    .route("/api/logout-all", post(auth::logout_all))
                    .route("/api/change-password", post(auth::change_password))
                    .layer(DefaultBodyLimit::max(4096)),
            );
            public = public
                .route("/api/signup", post(auth::signup))
                .route("/api/login", post(auth::login))
                .route("/api/reset-password", post(auth::reset_password))
                .layer(DefaultBodyLimit::max(4096));
        }
        let protected = private.route_layer(middleware::from_fn_with_state(
            server.clone(),
            auth::require_owner,
        ));
        public
            .merge(protected)
            .layer(GlobalConcurrencyLimitLayer::new(16))
            .with_state(server)
    } else {
        // No account, workspace or history endpoints in stateless modes.
        Router::new().route(
            "/api/session",
            get(move || async move { Json(json!({"mode":mode,"guests":guests,"user":null})) }),
        )
    };
    routes
        .fallback(get(assets::serve))
        .layer(middleware::from_fn_with_state(
            policy::Policy::new(port, options.origin.clone()),
            policy::apply,
        ))
}

#[derive(Debug)]
struct ApiError(StatusCode, &'static str);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error": self.1}))).into_response()
    }
}

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T> + Send + 'static,
) -> ApiResult<T> {
    match tokio::task::spawn_blocking(job).await {
        Ok(Ok(value)) => return Ok(value),
        Ok(Err(err)) => eprintln!("Server error: {err}"),
        Err(err) => eprintln!("Worker error: {err}"),
    }
    Err(ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Could not complete the request",
    ))
}

impl Server {
    // Keep SQLite, compression and serialization off the async executor.
    async fn query<T: Send + 'static>(
        &self,
        action: impl FnOnce(&mut Store) -> Result<T> + Send + 'static,
    ) -> ApiResult<T> {
        let db = self.db.clone();
        blocking(move || {
            let mut store = db.lock().map_err(|_| "database lock poisoned")?;
            action(&mut store)
        })
        .await
    }
}

async fn load(
    State(server): State<Server>,
    Extension(owner): Extension<Owner>,
) -> ApiResult<Response> {
    server
        .query(move |store| {
            Ok(Json(store.read(owner.id(), None)?.unwrap_or_default()).into_response())
        })
        .await
}

async fn save(
    State(server): State<Server>,
    Extension(owner): Extension<Owner>,
    input: std::result::Result<Json<Edit>, axum::extract::rejection::JsonRejection>,
) -> ApiResult<Response> {
    let Json(edit) = input.map_err(|rejection| {
        let status = rejection.status();
        let message = match status {
            StatusCode::PAYLOAD_TOO_LARGE => {
                "Workspace exceeds 32 MiB. Export a backup before closing."
            }
            StatusCode::UNSUPPORTED_MEDIA_TYPE => "Expected application/json",
            _ => "Invalid workspace request",
        };
        ApiError(status, message)
    })?;
    // RawValue avoids materializing a second tree of all strokes and blocks.
    if edit.revision < 0 {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Expected a nonnegative revision",
        ));
    }
    if !edit.workspace.get().starts_with('{') {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Expected a workspace object",
        ));
    }
    match server.query(move |store| store.save(owner, edit)).await? {
        Save::Saved(revision) => Ok(Json(json!({"revision":revision})).into_response()),
        Save::Conflict => Err(ApiError(
            StatusCode::CONFLICT,
            "A newer revision has already been saved",
        )),
        Save::Revoked => Err(auth::UNAUTHORIZED),
    }
}

async fn history(
    State(server): State<Server>,
    Extension(owner): Extension<Owner>,
) -> ApiResult<Response> {
    let versions = server.query(move |store| store.history(owner.id())).await?;
    Ok(Json(json!({"versions":versions})).into_response())
}

async fn version(
    State(server): State<Server>,
    Extension(owner): Extension<Owner>,
    Path(revision): Path<i64>,
) -> ApiResult<Response> {
    server
        .query(move |store| {
            Ok(store
                .read(owner.id(), Some(revision))?
                .map(|snapshot| Json(snapshot).into_response()))
        })
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Revision not found"))
}
