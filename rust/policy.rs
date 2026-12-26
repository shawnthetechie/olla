//! Accept only explicit browser origins, independent of proxy forwarding headers.

use axum::{
    extract::{Request, State},
    http::{HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};

#[derive(Clone)]
pub struct Policy {
    port: u16,
    origin: Option<String>,
}

impl Policy {
    pub fn new(port: u16, origin: Option<String>) -> Self {
        Self { port, origin }
    }

    fn allowed(&self, request: &Request) -> bool {
        let headers = request.headers();
        let Some(host) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) else {
            return false;
        };
        let origin = headers.get(header::ORIGIN);
        if let Some(external) = &self.origin {
            return external.strip_prefix("https://") == Some(host)
                && origin.is_none_or(|o| o == external.as_str());
        }
        let port = if self.port == 80 {
            String::new()
        } else {
            format!(":{}", self.port)
        };
        if host != format!("127.0.0.1{port}") && host != format!("localhost{port}") {
            return false;
        }
        // In debug builds Vite rewrites Host when proxying /api.
        origin.is_none_or(|o| {
            o == format!("http://{host}").as_str()
                || (cfg!(debug_assertions)
                    && (o == "http://127.0.0.1:5173" || o == "http://localhost:5173"))
        })
    }
}

pub async fn apply(State(policy): State<Policy>, request: Request, next: Next) -> Response {
    let api = request.uri().path().starts_with("/api/");
    let cross_origin = request
        .headers()
        .get("sec-fetch-site")
        .is_some_and(|v| v != "same-origin" && v != "none");
    if !policy.allowed(&request) || (api && cross_origin) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = next.run(request).await;
    if response.status() == StatusCode::TOO_MANY_REQUESTS {
        response
            .headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
    }
    let headers = response.headers_mut();
    if api {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(
        "cross-origin-resource-policy",
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; \
             form-action 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:",
        ),
    );
    response
}
