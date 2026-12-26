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

pub const MAX_BYTES: usize = 32 * 1024 * 1024;
const RETAIN: i64 = 50;
pub const LOCAL: i64 = 0;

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

#[derive(Clone, Serialize)]
pub struct User {
    #[serde(skip)]
    pub id: i64,
    pub email: String,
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
        if version > 1 {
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
    /// two Olla processes share a data directory. None means the edit is stale.
    pub fn save(&mut self, owner: i64, edit: Edit) -> Result<Option<i64>> {
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(edit.workspace.get().as_bytes())?;
        let compressed = encoder.finish()?;
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let current: i64 = tx.query_row(
            "SELECT COALESCE(MAX(revision), 0) FROM snapshots WHERE owner = ?1",
            [owner],
            |row| row.get(0),
        )?;
        if current != edit.revision {
            return Ok(None);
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
        Ok(Some(revision))
    }

    pub fn password_hash(&self, email: &str) -> Result<Option<String>> {
        Ok(self
            .0
            .query_row(
                "SELECT password_hash FROM users WHERE email = ?1",
                [email],
                |row| row.get(0),
            )
            .optional()?)
    }

    pub fn session(&self, token_hash: &[u8]) -> Result<Option<User>> {
        Ok(self
            .0
            .query_row(
                "SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.owner
             WHERE sessions.token_hash = ?1 AND sessions.expires > unixepoch()",
                [token_hash],
                |row| {
                    Ok(User {
                        id: row.get(0)?,
                        email: row.get(1)?,
                    })
                },
            )
            .optional()?)
    }

    /// Register and sign in atomically. A duplicate registration must never
    /// establish a session for the account that already exists.
    pub fn start_session(
        &mut self,
        email: &str,
        new_password_hash: Option<String>,
        previous: Option<[u8; 32]>,
        token_hash: [u8; 32],
        ttl: i64,
    ) -> Result<bool> {
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(hash) = new_password_hash {
            let inserted = tx.execute(
                "INSERT INTO users(email,password_hash) VALUES (?1,?2) ON CONFLICT(email) DO NOTHING",
                params![email, hash],
            )?;
            if inserted == 0 {
                return Ok(false);
            }
        }
        tx.execute(
            "DELETE FROM sessions WHERE expires <= unixepoch() OR token_hash = ?1",
            [previous],
        )?;
        tx.execute(
            "INSERT INTO sessions(token_hash,owner,expires)
             VALUES (?1,(SELECT id FROM users WHERE email = ?2),unixepoch() + ?3)",
            params![token_hash, email, ttl],
        )?;
        tx.commit()?;
        Ok(true)
    }

    pub fn end_session(&self, token_hash: &[u8]) -> Result<()> {
        self.0
            .execute("DELETE FROM sessions WHERE token_hash = ?1", [token_hash])?;
        Ok(())
    }
}
