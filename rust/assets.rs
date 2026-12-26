use axum::{
    http::{
        StatusCode, Uri,
        header::{CACHE_CONTROL, CONTENT_TYPE},
    },
    response::{IntoResponse, Response},
};
use include_dir::Dir;

#[cfg(has_ui)]
static UI: Dir = include_dir::include_dir!("$CARGO_MANIFEST_DIR/dist");
#[cfg(not(has_ui))]
static UI: Dir = Dir::new("", &[]);

pub async fn serve(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };
    let Some(file) = UI.get_file(path) else {
        if path == "index.html" {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                "The Olla API is running. Run `npm run build` and rebuild Olla to include the editor.",
            )
                .into_response();
        }
        return StatusCode::NOT_FOUND.into_response();
    };
    let cache = if path.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    (
        [(CONTENT_TYPE, mime.as_ref()), (CACHE_CONTROL, cache)],
        file.contents(),
    )
        .into_response()
}
