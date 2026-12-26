//! Account authentication. Cookies contain opaque random tokens. Only their
//! digests reach SQLite, and the request's owner always comes from a session.

use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier},
};
use axum::{
    Json,
    extract::{Request, State},
    http::{HeaderMap, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use crate::{
    AccountStorage, ApiError, ApiResult, Mode, Server, blocking,
    store::{LOCAL, User},
};

const TTL: i64 = 7 * 24 * 60 * 60;
const UNAUTHORIZED: ApiError = ApiError(StatusCode::UNAUTHORIZED, "Please sign in again");
const BUSY: ApiError = ApiError(
    StatusCode::TOO_MANY_REQUESTS,
    "Too many attempts. Try again in a minute.",
);

// Bounded per-process budget for both signup and login. A proxy can also
// rate-limit by client IP. We don't trust caller-provided forwarding headers.
pub struct Limiter {
    attempts: Mutex<VecDeque<(Instant, String)>>,
    workers: Arc<Semaphore>,
}

impl Limiter {
    pub fn new() -> Self {
        Self {
            attempts: Mutex::new(VecDeque::new()),
            workers: Arc::new(Semaphore::new(2)),
        }
    }

    pub fn acquire(&self, email: &str) -> ApiResult<OwnedSemaphorePermit> {
        let permit = self.workers.clone().try_acquire_owned().map_err(|_| BUSY)?;
        let mut recent = self.attempts.lock().map_err(|_| BUSY)?;
        let now = Instant::now();
        while recent
            .front()
            .is_some_and(|(start, _)| now.duration_since(*start) >= Duration::from_secs(60))
        {
            recent.pop_front();
        }
        if recent.len() >= 60 || recent.iter().filter(|(_, key)| key == email).count() >= 8 {
            return Err(BUSY);
        }
        recent.push_back((now, email.to_owned()));
        Ok(permit)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Credentials {
    email: String,
    password: String,
}

fn valid_email(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    email.len() <= 254
        && (1..=64).contains(&local.len())
        && !local.starts_with('.')
        && !local.ends_with('.')
        && !local.contains("..")
        && local
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".!#$%&'*+-/=?^_`{|}~".contains(&b))
        && domain.split('.').all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

impl Server {
    fn cookie_name(&self) -> &'static str {
        if self.secure {
            "__Host-olla"
        } else {
            "olla_session"
        }
    }

    fn cookie(&self, token: &str, ttl: i64) -> String {
        let secure = if self.secure { "; Secure" } else { "" };
        format!(
            "{}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={ttl}{secure}",
            self.cookie_name()
        )
    }

    fn token_hash(&self, headers: &HeaderMap) -> Option<[u8; 32]> {
        let (_, value) = headers
            .get_all(header::COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(';'))
            .filter_map(|pair| pair.trim().split_once('='))
            .find(|(key, _)| *key == self.cookie_name())?;
        if value.len() != 64 || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        Some(Sha256::digest(value.as_bytes()).into())
    }

    async fn user(&self, headers: &HeaderMap) -> ApiResult<Option<User>> {
        if self.mode == Mode::Accounts
            && let Some(hash) = self.token_hash(headers)
        {
            return self.query(move |db| db.session(&hash)).await;
        }
        Ok(None)
    }
}

pub async fn session(State(server): State<Server>, headers: HeaderMap) -> ApiResult<Response> {
    let user = server.user(&headers).await?;
    let mut session = json!({"mode": server.mode, "guests": server.guests, "user": user});
    if server.account_storage != AccountStorage::Database {
        session["accountStorage"] = json!(server.account_storage);
    }
    Ok(Json(session).into_response())
}

pub async fn require_owner(
    State(server): State<Server>,
    mut request: Request,
    next: Next,
) -> ApiResult<Response> {
    // A second tab may have changed the browser's cookie. An explicit account
    // check prevents stale tabs from saving over another person's workspace.
    let expected = request.headers().get("x-olla-user");
    let owner = if server.mode == Mode::Accounts {
        let user = server.user(request.headers()).await?.ok_or(UNAUTHORIZED)?;
        if expected.is_none_or(|e| e != user.email.as_str()) {
            return Err(UNAUTHORIZED);
        }
        user.id
    } else {
        if expected.is_some() {
            return Err(UNAUTHORIZED);
        }
        LOCAL
    };
    request.extensions_mut().insert(owner);
    Ok(next.run(request).await)
}

pub async fn signup(
    State(server): State<Server>,
    headers: HeaderMap,
    Json(credentials): Json<Credentials>,
) -> ApiResult<Response> {
    authenticate(server, headers, credentials, true).await
}

pub async fn login(
    State(server): State<Server>,
    headers: HeaderMap,
    Json(credentials): Json<Credentials>,
) -> ApiResult<Response> {
    authenticate(server, headers, credentials, false).await
}

async fn authenticate(
    server: Server,
    headers: HeaderMap,
    credentials: Credentials,
    register: bool,
) -> ApiResult<Response> {
    let email = credentials.email.trim().to_ascii_lowercase();
    if !valid_email(&email) {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Enter a valid email address",
        ));
    }
    let password = credentials.password;
    if !(12..=128).contains(&password.len()) {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Use a password of 12–128 UTF-8 bytes",
        ));
    }
    let permit = server.limiter.acquire(&email)?;
    let previous = server.token_hash(&headers);
    let key = email.clone();
    let stored = if register {
        None
    } else {
        server.query(move |db| db.password_hash(&key)).await?
    };
    // Hold the permit until this worker actually finishes, even if the client
    // disconnects. Don't hold the SQLite lock during password hashing.
    let (accepted, new_hash) = blocking(move || {
        let _permit = permit;
        let hasher = Argon2::default();
        if let Some(hash) = stored {
            return Ok((
                hasher
                    .verify_password(password.as_bytes(), hash.as_str())
                    .is_ok(),
                None,
            ));
        }
        // Unknown logins do the same expensive work as valid usernames.
        let hash = hasher.hash_password(password.as_bytes())?.to_string();
        Ok((register, Some(hash)))
    })
    .await?;
    if !accepted {
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "Incorrect email or password",
        ));
    }

    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not create a session",
        )
    })?;
    let token = hex::encode(bytes);
    let hash = Sha256::digest(token.as_bytes()).into();
    let key = email.clone();
    let created = server
        .query(move |db| db.start_session(&key, new_hash, previous, hash, TTL))
        .await?;
    if !created {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "An account already exists for this email",
        ));
    }
    Ok((
        [(header::SET_COOKIE, server.cookie(&token, TTL))],
        Json(json!({"user":{"email":email}})),
    )
        .into_response())
}

pub async fn logout(State(server): State<Server>, headers: HeaderMap) -> ApiResult<Response> {
    let hash = server.token_hash(&headers).ok_or(UNAUTHORIZED)?;
    server.query(move |db| db.end_session(&hash)).await?;
    Ok((
        StatusCode::NO_CONTENT,
        [(header::SET_COOKIE, server.cookie("", 0))],
    )
        .into_response())
}
