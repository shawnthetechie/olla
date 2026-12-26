//! Store the browser's exact JSON bytes, partitioned by workspace owner.
//! Revision checks and snapshot pruning run in the same transaction as writes.

use std::{
    io::{Read, Write},
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

use flate2::{Compression, read::ZlibDecoder, write::ZlibEncoder};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

use crate::Result;

mod accounts;
pub use accounts::*;

pub const MAX_BYTES: usize = 32 * 1024 * 1024;
const RETAIN: i64 = 50;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Edit {
    pub revision: i64,
    pub workspace: Box<RawValue>,
}

#[derive(Serialize, Default)]
pub struct Snapshot {
    revision: i64,
    workspace: Option<Box<RawValue>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    revision: i64,
    updated_at: i64,
}

pub enum Save {
    Saved(i64),
    Conflict,
    Revoked,
}

pub struct Store(Connection);

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        let mut db = Connection::open(path)?;
        db.execute_batch(
            "PRAGMA trusted_schema = OFF;
             PRAGMA foreign_keys = ON;
             PRAGMA journal_mode = WAL;
             PRAGMA synchronous = FULL;",
        )?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let version: i64 = tx.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        if version > 2 {
            return Err("Database requires a newer version of Olla".into());
        }
        if version == 0 {
            tx.execute_batch(
                "CREATE TABLE users (
                     id INTEGER PRIMARY KEY CHECK (id > 0),
                     email TEXT NOT NULL UNIQUE,
                     password_hash TEXT NOT NULL
                 ) STRICT;
                 CREATE TABLE sessions (
                     token_hash BLOB PRIMARY KEY,
                     owner INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                     expires INTEGER NOT NULL
                 ) STRICT;
                 CREATE INDEX session_expiry ON sessions(expires);
                 CREATE TABLE snapshots (
                     owner INTEGER NOT NULL,
                     revision INTEGER NOT NULL,
                     updated_at INTEGER NOT NULL,
                     workspace_zlib BLOB NOT NULL,
                     PRIMARY KEY (owner, revision)
                 ) STRICT;
                 PRAGMA user_version = 1;",
            )?;
        }
        if version < 2 {
            tx.execute_batch(
                "ALTER TABLE users ADD COLUMN generation INTEGER NOT NULL DEFAULT 0;
                 CREATE INDEX session_owner ON sessions(owner);
                 CREATE TABLE account_codes (
                     email TEXT PRIMARY KEY,
                     purpose TEXT NOT NULL CHECK (purpose IN ('invite','reset')),
                     code_hash BLOB NOT NULL,
                     expires INTEGER NOT NULL
                 ) STRICT;
                 PRAGMA user_version = 2;",
            )?;
        }
        tx.commit()?;
        Ok(Self(db))
    }

    pub fn history(&self, owner: i64) -> Result<Vec<Version>> {
        let mut stmt = self.0.prepare(
            "SELECT revision, updated_at FROM snapshots
             WHERE owner = ?1 ORDER BY revision DESC LIMIT ?2",
        )?;
        let versions = stmt.query_map([owner, RETAIN], |row| {
            Ok(Version {
                revision: row.get(0)?,
                updated_at: row.get(1)?,
            })
        })?;
        Ok(versions.collect::<rusqlite::Result<_>>()?)
    }

    /// None selects this owner's latest snapshot.
    pub fn read(&self, owner: i64, revision: Option<i64>) -> Result<Option<Snapshot>> {
        let row: Option<(i64, Vec<u8>)> = self
            .0
            .query_row(
                "SELECT revision, workspace_zlib FROM snapshots
                 WHERE owner = ?1 AND revision = COALESCE(
                    ?2, (SELECT MAX(revision) FROM snapshots WHERE owner = ?1)
                 )",
                params![owner, revision],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((revision, compressed)) = row else {
            return Ok(None);
        };

        let mut json = String::new();
        ZlibDecoder::new(compressed.as_slice())
            .take(MAX_BYTES as u64 + 1)
            .read_to_string(&mut json)?;
        if json.len() > MAX_BYTES {
            return Err("Snapshot exceeds the workspace limit".into());
        }
        Ok(Some(Snapshot {
            revision,
            workspace: Some(RawValue::from_string(json)?),
        }))
    }

    /// Acquire SQLite's writer lock *before* reading the head, including when
    /// two Olla processes share a data directory.
    pub fn save(&mut self, principal: Owner, edit: Edit) -> Result<Save> {
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(edit.workspace.get().as_bytes())?;
        let compressed = encoder.finish()?;
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        // A session may be revoked while a large request is in transit.
        if !principal.valid(&tx)? {
            return Ok(Save::Revoked);
        }
        let owner = principal.id();
        let current: i64 = tx.query_row(
            "SELECT COALESCE(MAX(revision), 0) FROM snapshots WHERE owner = ?1",
            [owner],
            |row| row.get(0),
        )?;
        if current != edit.revision {
            return Ok(Save::Conflict);
        }

        let revision = current + 1;
        let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as i64;
        tx.execute(
            "INSERT INTO snapshots (owner, revision, updated_at, workspace_zlib) VALUES (?1, ?2, ?3, ?4)",
            params![owner, revision, now, compressed],
        )?;
        tx.execute(
            "DELETE FROM snapshots WHERE owner = ?1 AND revision <= ?2",
            [owner, revision - RETAIN],
        )?;
        tx.commit()?;
        Ok(Save::Saved(revision))
    }
}
