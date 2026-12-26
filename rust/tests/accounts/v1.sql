-- Original schema, with one synthetic user and one compressed snapshot.
CREATE TABLE users (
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
PRAGMA user_version = 1;
INSERT INTO users VALUES(1,'alice@example.org','legacy password hash');
INSERT INTO snapshots VALUES(1,8,1720000000000,X'789cab562ac92cc94955b2524aad48cc2dc84955aa0500436d06c9');
