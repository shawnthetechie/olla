//! Authentication state transitions. Password hashing runs outside SQLite.
//! All changes re-check their authority under the SQLite writer lock.

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::Serialize;

use super::{Result, Store};

pub type TokenHash = [u8; 32];

#[derive(Clone, Serialize)]
pub struct User {
    #[serde(skip)]
    pub id: i64,
    pub email: String,
}

#[derive(Clone)]
pub enum Owner {
    Local,
    Account { user: User, token: TokenHash },
}

impl Owner {
    pub fn id(&self) -> i64 {
        match self {
            Self::Local => 0,
            Self::Account { user, .. } => user.id,
        }
    }

    pub fn valid(&self, db: &Connection) -> Result<bool> {
        let Self::Account { user, token } = self else {
            return Ok(true);
        };
        Ok(db.query_row(
            "SELECT EXISTS(SELECT 1 FROM sessions
                WHERE owner = ?1 AND token_hash = ?2 AND expires > unixepoch())",
            params![user.id, token],
            |row| row.get(0),
        )?)
    }
}

#[derive(Clone, Copy)]
pub enum Purpose {
    Invite,
    Reset,
}

impl Purpose {
    fn name(self) -> &'static str {
        match self {
            Self::Invite => "invite",
            Self::Reset => "reset",
        }
    }
}

pub struct Login {
    pub hash: String,
    pub generation: i64,
}

pub enum SignIn {
    Register {
        hash: String,
        invite: Option<TokenHash>,
    },
    Verified {
        generation: i64,
    },
}

pub enum SessionResult {
    Created,
    Duplicate,
    InvalidInvite,
    Stale,
}

pub enum PasswordProof {
    Current(Owner),
    Reset { email: String, code: TokenHash },
}

impl Store {
    pub fn issue_code(&mut self, email: &str, purpose: Purpose, digest: TokenHash) -> Result<()> {
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM users WHERE email = ?1)",
            [email],
            |row| row.get(0),
        )?;
        match (purpose, exists) {
            (Purpose::Invite, true) => {
                return Err("An account already exists for this email".into());
            }
            (Purpose::Reset, false) => return Err("No account exists for this email".into()),
            _ => {}
        }
        tx.execute("DELETE FROM account_codes WHERE expires <= unixepoch()", [])?;
        // Email is the primary key. Issuing a second code invalidates the first.
        tx.execute(
            "INSERT OR REPLACE INTO account_codes(email,purpose,code_hash,expires)
             VALUES (?1,?2,?3,unixepoch()+1800)",
            params![email, purpose.name(), digest],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn login(&self, email: &str) -> Result<Option<Login>> {
        Ok(self
            .0
            .query_row(
                "SELECT password_hash, generation FROM users WHERE email = ?1",
                [email],
                |row| {
                    Ok(Login {
                        hash: row.get(0)?,
                        generation: row.get(1)?,
                    })
                },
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

    pub fn start_session(
        &mut self,
        email: &str,
        proof: SignIn,
        previous: Option<TokenHash>,
        token_hash: TokenHash,
        ttl: i64,
    ) -> Result<SessionResult> {
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        match proof {
            SignIn::Register { hash, invite } => {
                if let Some(digest) = invite
                    && !consume(&tx, email, Purpose::Invite, digest)?
                {
                    return Ok(SessionResult::InvalidInvite);
                }
                let inserted = tx.execute(
                    "INSERT INTO users(email,password_hash) VALUES (?1,?2) ON CONFLICT(email) DO NOTHING",
                    params![email,hash],
                )?;
                if inserted == 0 {
                    return Ok(SessionResult::Duplicate);
                }
                // Open registration can also supersede an outstanding invitation.
                tx.execute("DELETE FROM account_codes WHERE email = ?1", [email])?;
            }
            SignIn::Verified { generation } => {
                // A concurrent password change or global sign-out invalidates
                // credential checks that began before it committed.
                let current: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM users WHERE email = ?1 AND generation = ?2)",
                    params![email, generation],
                    |row| row.get(0),
                )?;
                if !current {
                    return Ok(SessionResult::Stale);
                }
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
        Ok(SessionResult::Created)
    }

    pub fn end_session(&self, token_hash: &[u8]) -> Result<()> {
        self.0
            .execute("DELETE FROM sessions WHERE token_hash = ?1", [token_hash])?;
        Ok(())
    }

    pub fn logout_all(&mut self, owner: Owner) -> Result<bool> {
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if matches!(owner, Owner::Local) || !owner.valid(&tx)? {
            return Ok(false);
        }
        revoke_sessions(&tx, owner.id())?;
        tx.commit()?;
        Ok(true)
    }

    pub fn replace_password(&mut self, proof: PasswordProof, hash: String) -> Result<bool> {
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let email = match proof {
            PasswordProof::Current(owner) => {
                if !owner.valid(&tx)? {
                    return Ok(false);
                }
                let Owner::Account { user, .. } = owner else {
                    return Ok(false);
                };
                user.email
            }
            PasswordProof::Reset { email, code } => {
                if !consume(&tx, &email, Purpose::Reset, code)? {
                    return Ok(false);
                }
                email
            }
        };
        let owner = tx.query_row(
            "UPDATE users SET password_hash = ?1 WHERE email = ?2 RETURNING id",
            params![hash, email],
            |row| row.get(0),
        )?;
        tx.execute("DELETE FROM account_codes WHERE email = ?1", [email])?;
        revoke_sessions(&tx, owner)?;
        tx.commit()?;
        Ok(true)
    }
}

fn consume(tx: &Transaction<'_>, email: &str, purpose: Purpose, digest: TokenHash) -> Result<bool> {
    Ok(tx.execute(
        "DELETE FROM account_codes
         WHERE email = ?1 AND purpose = ?2 AND code_hash = ?3 AND expires > unixepoch()",
        params![email, purpose.name(), digest],
    )? == 1)
}

fn revoke_sessions(tx: &Transaction<'_>, owner: i64) -> Result<()> {
    tx.execute(
        "UPDATE users SET generation = generation + 1 WHERE id = ?1",
        [owner],
    )?;
    tx.execute("DELETE FROM sessions WHERE owner = ?1", [owner])?;
    Ok(())
}
