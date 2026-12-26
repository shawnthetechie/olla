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
    Extension, Json,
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
    AccountStorage, ApiError, ApiResult, Mode, Registration, Server, blocking,
    config::Admin,
    store::{Owner, PasswordProof, Purpose, SessionResult, SignIn, Store, TokenHash, User},
};

const TTL: i64 = 7 * 24 * 60 * 60;
pub const UNAUTHORIZED: ApiError = ApiError(StatusCode::UNAUTHORIZED, "Please sign in again");
const INVALID_CODE: ApiError = ApiError(StatusCode::BAD_REQUEST, "Invalid or expired code");
const INVALID_LOGIN: ApiError = ApiError(StatusCode::UNAUTHORIZED, "Incorrect email or password");
const BUSY: ApiError = ApiError(
    StatusCode::TOO_MANY_REQUESTS,
    "Too many attempts. Try again in a minute.",
);

// Bounded per-process budget for password operations. A proxy can also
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
    code: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ChangePassword {
    current_password: String,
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

    fn token_hash(&self, headers: &HeaderMap) -> Option<TokenHash> {
        let (_, value) = headers
            .get_all(header::COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(';'))
            .filter_map(|pair| pair.trim().split_once('='))
            .find(|(key, _)| *key == self.cookie_name())?;
        digest(value)
    }

    async fn authenticated(&self, headers: &HeaderMap) -> ApiResult<Option<(User, TokenHash)>> {
        if self.mode == Mode::Accounts
            && let Some(hash) = self.token_hash(headers)
        {
            let user = self.query(move |db| db.session(&hash)).await?;
            return Ok(user.map(|user| (user, hash)));
        }
        Ok(None)
    }
}

pub async fn session(State(server): State<Server>, headers: HeaderMap) -> ApiResult<Response> {
    let user = server.authenticated(&headers).await?.map(|(user, _)| user);
    let mut session = json!({"mode": server.mode, "guests": server.guests, "user": user});
    if server.account_storage != AccountStorage::Database {
        session["accountStorage"] = json!(server.account_storage);
    }
    if server.registration != Registration::Open {
        session["registration"] = json!(server.registration);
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
        let (user, token) = server
            .authenticated(request.headers())
            .await?
            .ok_or(UNAUTHORIZED)?;
        if expected.is_none_or(|e| e != user.email.as_str()) {
            return Err(UNAUTHORIZED);
        }
        Owner::Account { user, token }
    } else {
        if expected.is_some() {
            return Err(UNAUTHORIZED);
        }
        Owner::Local
    };
    request.extensions_mut().insert(owner);
    Ok(next.run(request).await)
}

fn email_address(input: &str) -> ApiResult<String> {
    let email = input.trim().to_ascii_lowercase();
    if !valid_email(&email) {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Enter a valid email address",
        ));
    }
    Ok(email)
}

fn check_password(password: &str) -> ApiResult<()> {
    if !(12..=128).contains(&password.len()) {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Use a password of 12–128 UTF-8 bytes",
        ));
    }
    Ok(())
}

fn secret() -> crate::Result<(String, TokenHash)> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)?;
    let token = hex::encode(bytes);
    let digest = Sha256::digest(token.as_bytes()).into();
    Ok((token, digest))
}

fn digest(token: &str) -> Option<TokenHash> {
    if token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(Sha256::digest(token.as_bytes()).into())
}

fn required_code(code: Option<&str>) -> ApiResult<TokenHash> {
    code.and_then(|value| digest(value.trim()))
        .ok_or(INVALID_CODE)
}

pub fn issue_code(store: &mut Store, command: &Admin) -> crate::Result<String> {
    let (address, purpose) = match command {
        Admin::Invite { email } => (email, Purpose::Invite),
        Admin::ResetPassword { email } => (email, Purpose::Reset),
    };
    let email = email_address(address).map_err(|e| e.1)?;
    let (code, hash) = secret()?;
    store.issue_code(&email, purpose, hash)?;
    Ok(code)
}

async fn hash_password(password: String, permit: OwnedSemaphorePermit) -> ApiResult<String> {
    // Hold the permit until the worker exits, even if the client disconnects.
    blocking(move || {
        let _permit = permit;
        Ok(Argon2::default()
            .hash_password(password.as_bytes())?
            .to_string())
    })
    .await
}

pub async fn signup(
    State(server): State<Server>,
    headers: HeaderMap,
    Json(credentials): Json<Credentials>,
) -> ApiResult<Response> {
    if server.registration == Registration::Closed {
        return Err(ApiError(StatusCode::FORBIDDEN, "Registration is closed"));
    }
    let email = email_address(&credentials.email)?;
    check_password(&credentials.password)?;
    let permit = server.limiter.acquire(&email)?;
    let invite = if server.registration == Registration::Invite {
        Some(required_code(credentials.code.as_deref())?)
    } else {
        None
    };
    let hash = hash_password(credentials.password, permit).await?;
    sign_in(server, headers, email, SignIn::Register { hash, invite }).await
}

pub async fn login(
    State(server): State<Server>,
    headers: HeaderMap,
    Json(credentials): Json<Credentials>,
) -> ApiResult<Response> {
    let email = email_address(&credentials.email)?;
    let password = credentials.password;
    check_password(&password)?;
    let permit = server.limiter.acquire(&email)?;
    let key = email.clone();
    let stored = server.query(move |db| db.login(&key)).await?;
    let proof = blocking(move || {
        let _permit = permit;
        let hasher = Argon2::default();
        let Some(login) = stored else {
            // Match the cost of rejecting a known account's password.
            hasher.hash_password(password.as_bytes())?;
            return Ok(None);
        };
        let valid = hasher
            .verify_password(password.as_bytes(), login.hash.as_str())
            .is_ok();
        Ok(valid.then_some(SignIn::Verified {
            generation: login.generation,
        }))
    })
    .await?
    .ok_or(INVALID_LOGIN)?;
    sign_in(server, headers, email, proof).await
}

async fn sign_in(
    server: Server,
    headers: HeaderMap,
    email: String,
    proof: SignIn,
) -> ApiResult<Response> {
    let previous = server.token_hash(&headers);
    let (token, hash) = secret().map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not create a session",
        )
    })?;
    let key = email.clone();
    match server
        .query(move |db| db.start_session(&key, proof, previous, hash, TTL))
        .await?
    {
        SessionResult::Created => Ok((
            [(header::SET_COOKIE, server.cookie(&token, TTL))],
            Json(json!({"user":{"email":email}})),
        )
            .into_response()),
        SessionResult::InvalidInvite => Err(INVALID_CODE),
        SessionResult::Duplicate => Err(ApiError(
            StatusCode::CONFLICT,
            "An account already exists for this email",
        )),
        SessionResult::Stale => Err(UNAUTHORIZED),
    }
}

pub async fn reset_password(
    State(server): State<Server>,
    Json(credentials): Json<Credentials>,
) -> ApiResult<StatusCode> {
    let email = email_address(&credentials.email)?;
    check_password(&credentials.password)?;
    let permit = server.limiter.acquire(&email)?;
    let code = required_code(credentials.code.as_deref())?;
    let hash = hash_password(credentials.password, permit).await?;
    let proof = PasswordProof::Reset { email, code };
    if !server
        .query(move |db| db.replace_password(proof, hash))
        .await?
    {
        return Err(INVALID_CODE);
    }
    // The administrator's code authorizes only the change. Require a fresh login.
    Ok(StatusCode::NO_CONTENT)
}

pub async fn change_password(
    State(server): State<Server>,
    Extension(owner): Extension<Owner>,
    Json(body): Json<ChangePassword>,
) -> ApiResult<Response> {
    let Owner::Account { user, .. } = &owner else {
        return Err(UNAUTHORIZED);
    };
    check_password(&body.password)?;
    let key = user.email.clone();
    let permit = server.limiter.acquire(&key)?;
    let stored = server
        .query(move |db| db.login(&key))
        .await?
        .ok_or(UNAUTHORIZED)?;
    let new_hash = blocking(move || {
        let _permit = permit;
        let hasher = Argon2::default();
        if hasher
            .verify_password(body.current_password.as_bytes(), stored.hash.as_str())
            .is_err()
        {
            return Ok(None);
        }
        Ok(Some(
            hasher.hash_password(body.password.as_bytes())?.to_string(),
        ))
    })
    .await?
    .ok_or(ApiError(
        StatusCode::UNAUTHORIZED,
        "Incorrect current password",
    ))?;
    let proof = PasswordProof::Current(owner);
    if !server
        .query(move |db| db.replace_password(proof, new_hash))
        .await?
    {
        return Err(UNAUTHORIZED);
    }
    Ok(signed_out(&server))
}

fn signed_out(server: &Server) -> Response {
    (
        StatusCode::NO_CONTENT,
        [(header::SET_COOKIE, server.cookie("", 0))],
    )
        .into_response()
}

pub async fn logout_all(
    State(server): State<Server>,
    Extension(owner): Extension<Owner>,
) -> ApiResult<Response> {
    if !server.query(move |db| db.logout_all(owner)).await? {
        return Err(UNAUTHORIZED);
    }
    Ok(signed_out(&server))
}

pub async fn logout(State(server): State<Server>, headers: HeaderMap) -> ApiResult<Response> {
    let hash = server.token_hash(&headers).ok_or(UNAUTHORIZED)?;
    server.query(move |db| db.end_session(&hash)).await?;
    Ok(signed_out(&server))
}
