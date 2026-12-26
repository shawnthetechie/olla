use std::{fs::DirBuilder, path::PathBuf};

use axum::http::uri::Authority;
use clap::{Parser, Subcommand, ValueEnum};
use directories::ProjectDirs;
use serde::Serialize;

use crate::{Result, store::Store};

#[derive(Debug, Clone, Copy, ValueEnum, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Local,
    Accounts,
    Browser,
    Temporary,
}

#[derive(Debug, Clone, Copy, ValueEnum, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Guests {
    Off,
    Browser,
    Temporary,
}

#[derive(Debug, Clone, Copy, Default, ValueEnum, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AccountStorage {
    #[default]
    Database,
    Browser,
    Temporary,
}

#[derive(Debug, Clone, Copy, Default, ValueEnum, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Registration {
    #[default]
    Open,
    Invite,
    Closed,
}

#[derive(Subcommand)]
pub enum Admin {
    /// Print a single-use invitation for a new account. Expires in 30 minutes.
    Invite { email: String },
    /// Print a single-use password reset code. Expires in 30 minutes.
    ResetPassword { email: String },
}

#[derive(Parser)]
#[command(version, about)]
pub struct Options {
    /// Serve on 127.0.0.1 at this port. Use 0 to choose an available port.
    #[arg(long, default_value_t = 4173, env = "OLLA_PORT")]
    pub port: u16,

    /// Local single-user SQLite, isolated accounts, browser storage or a temporary tab.
    #[arg(long, value_enum, default_value = "local", env = "OLLA_MODE")]
    pub mode: Mode,

    /// Who can create an account (accounts mode only, default open).
    #[arg(long, value_enum, env = "OLLA_REGISTRATION")]
    pub registration: Option<Registration>,

    /// Allow account-free workspaces alongside accounts.
    #[arg(long, value_enum, default_value = "off", env = "OLLA_GUESTS")]
    pub guests: Guests,

    /// Where signed-in users save workspaces (accounts mode only, default database).
    #[arg(long, value_enum, env = "OLLA_ACCOUNT_STORAGE")]
    pub account_storage: Option<AccountStorage>,

    /// External HTTPS origin behind a reverse proxy that preserves Host.
    #[arg(long, value_parser = parse_origin, env = "OLLA_ORIGIN")]
    pub origin: Option<String>,

    /// SQLite directory for local and accounts modes.
    #[arg(long, env = "OLLA_DATA_DIR")]
    pub data_dir: Option<PathBuf>,

    /// Launch the default browser.
    #[arg(long)]
    pub open: bool,

    #[command(subcommand)]
    pub admin: Option<Admin>,
}

fn parse_origin(input: &str) -> std::result::Result<String, &'static str> {
    let host = input
        .strip_prefix("https://")
        .ok_or("Use an HTTPS origin, e.g. https://olla.example.org")?;
    let host = host.strip_suffix('/').unwrap_or(host);
    let authority = host
        .parse::<Authority>()
        .map_err(|_| "Expected a hostname and optional port")?;
    let expected = match authority.port_u16() {
        Some(port) => format!("{}:{port}", authority.host()),
        None => authority.host().to_owned(),
    };
    if host != expected || authority.host().is_empty() || authority.port_u16() == Some(0) {
        return Err("Invalid HTTPS origin");
    }
    let canonical = host
        .strip_suffix(":443")
        .unwrap_or(host)
        .to_ascii_lowercase();
    Ok(format!("https://{canonical}"))
}

impl Options {
    pub fn database(&self) -> Result<Option<Store>> {
        if self.admin.is_some() && self.mode != Mode::Accounts {
            return Err("Account administration requires --mode accounts".into());
        }
        if self.registration.is_some() && self.mode != Mode::Accounts {
            return Err("--registration requires --mode accounts".into());
        }
        if self.account_storage.is_some() && self.mode != Mode::Accounts {
            return Err("--account-storage requires --mode accounts".into());
        }
        if self.guests != Guests::Off && self.mode != Mode::Accounts {
            return Err("--guests requires --mode accounts".into());
        }
        if self.origin.is_some() && self.mode == Mode::Local {
            return Err("Local mode is single-user. Use --mode accounts, browser or temporary with --origin.".into());
        }
        if matches!(self.mode, Mode::Browser | Mode::Temporary) {
            return Ok(None);
        }
        let dir = match self.data_dir.clone() {
            Some(path) => path,
            None => ProjectDirs::from("", "", "olla")
                .ok_or("No local application data folder. Please specify --data-dir.")?
                .data_local_dir()
                .to_owned(),
        };
        let mut builder = DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.recursive(true).create(&dir)?;
        let file = dir.join("olla.sqlite3");
        // --data-dir can point to an existing directory with broader access.
        // Start new database files private, independently of the user's umask.
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            std::fs::OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(false)
                .mode(0o600)
                .open(&file)?;
        }
        let store = Store::open(&file)?;
        if self.admin.is_none() {
            println!("Database: {}", file.display());
        }
        Ok(Some(store))
    }
}
