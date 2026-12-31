package services

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

const sqliteMagic = "SQLite format 3\x00"

var requiredSQLiteTables = []string{
	"settings",
	"workspaces",
	"books",
	"volumes",
	"chapters",
	"subpages",
	"questions",
	"visuals",
	"activity_logs",
}

const schemaSQL = `
CREATE TABLE IF NOT EXISTS settings (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
	id         TEXT PRIMARY KEY,
	name       TEXT NOT NULL,
	position   INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS books (
	id                         TEXT PRIMARY KEY,
	workspace_id               TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
	title                      TEXT NOT NULL,
	description                TEXT NOT NULL DEFAULT '',
	cover_preset               TEXT NOT NULL DEFAULT 'celestial',
	cover_blob                 BLOB,
	cover_mime                 TEXT,
	show_title_on_cover        INTEGER NOT NULL DEFAULT 1,
	tags_json                  TEXT NOT NULL DEFAULT '["General"]',
	is_pinned                  INTEGER NOT NULL DEFAULT 0,
	created_at                 INTEGER NOT NULL,
	updated_at                 INTEGER NOT NULL,
	last_opened_at             INTEGER NOT NULL DEFAULT 0,
	chapter_default_views_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_books_workspace ON books(workspace_id);

CREATE TABLE IF NOT EXISTS volumes (
	book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
	number  INTEGER NOT NULL,
	title   TEXT NOT NULL,
	PRIMARY KEY (book_id, number)
);

CREATE TABLE IF NOT EXISTS chapters (
	book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
	file_name  TEXT NOT NULL,
	id         TEXT NOT NULL,
	title      TEXT NOT NULL,
	content    TEXT NOT NULL DEFAULT '',
	position   INTEGER NOT NULL DEFAULT 0,
	volume     INTEGER NOT NULL DEFAULT 1,
	updated_at INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (book_id, file_name)
);
CREATE INDEX IF NOT EXISTS idx_chapters_book_pos ON chapters(book_id, position);

CREATE TABLE IF NOT EXISTS subpages (
	book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
	id         TEXT NOT NULL,
	file_name  TEXT NOT NULL,
	title      TEXT NOT NULL,
	content    TEXT NOT NULL DEFAULT '',
	updated_at INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (book_id, id)
);

CREATE TABLE IF NOT EXISTS questions (
	book_id  TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
	id       TEXT NOT NULL,
	title    TEXT NOT NULL,
	answer   TEXT NOT NULL DEFAULT '',
	position INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (book_id, id)
);
CREATE INDEX IF NOT EXISTS idx_questions_book_pos ON questions(book_id, position);

CREATE TABLE IF NOT EXISTS visuals (
	book_id          TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
	file_name        TEXT NOT NULL,
	title            TEXT NOT NULL,
	kind             TEXT NOT NULL DEFAULT 'html',
	assigned_chapter INTEGER NOT NULL DEFAULT 1,
	content          TEXT NOT NULL DEFAULT '',
	updated_at       INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (book_id, file_name)
);
CREATE INDEX IF NOT EXISTS idx_visuals_book ON visuals(book_id);

CREATE TABLE IF NOT EXISTS activity_logs (
	id          INTEGER PRIMARY KEY AUTOINCREMENT,
	action      TEXT NOT NULL,
	target_path TEXT NOT NULL,
	created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS page_tags (
	id             TEXT PRIMARY KEY,
	book_id        TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
	item_id        TEXT NOT NULL,
	item_kind      TEXT NOT NULL DEFAULT 'chapter',
	emoji          TEXT NOT NULL DEFAULT '',
	color          TEXT NOT NULL DEFAULT 'indigo',
	keywords_json  TEXT NOT NULL DEFAULT '[]',
	sentences_json TEXT NOT NULL DEFAULT '[]',
	updated_at     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_page_tags_book_item ON page_tags(book_id, item_id);
`

func openSQLiteDB(dbPath string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0755); err != nil {
		return nil, fmt.Errorf("create db directory: %w", err)
	}
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite db: %w", err)
	}
	// Single-connection pool prevents SQLITE_BUSY write contention inside the app.
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA foreign_keys = ON;",
		"PRAGMA journal_mode = WAL;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA synchronous = NORMAL;",
	}
	for _, p := range pragmas {
		if _, err := db.Exec(p); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("apply pragma %q: %w", p, err)
		}
	}
	if _, err := db.Exec(schemaSQL); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("initialize schema: %w", err)
	}
	return db, nil
}

func hasSQLiteHeader(path string) (bool, error) {
	f, err := os.Open(path)
	if err != nil {
		return false, err
	}
	defer f.Close()
	buf := make([]byte, len(sqliteMagic))
	n, err := io.ReadFull(f, buf)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return false, err
	}
	return n == len(sqliteMagic) && string(buf) == sqliteMagic, nil
}

func validateSQLiteFile(path string) error {
	ok, err := hasSQLiteHeader(path)
	if err != nil {
		return fmt.Errorf("read database header: %w", err)
	}
	if !ok {
		return fmt.Errorf("file is not a valid SQLite 3 database")
	}

	probe, err := sql.Open("sqlite", path)
	if err != nil {
		return fmt.Errorf("open candidate database: %w", err)
	}
	probe.SetMaxOpenConns(1)
	defer probe.Close()

	var checkResult string
	if err := probe.QueryRow("PRAGMA quick_check;").Scan(&checkResult); err != nil {
		return fmt.Errorf("integrity check failed: %w", err)
	}
	if !strings.EqualFold(strings.TrimSpace(checkResult), "ok") {
		return fmt.Errorf("database integrity check returned: %s", checkResult)
	}

	rows, err := probe.Query("SELECT name FROM sqlite_master WHERE type = 'table'")
	if err != nil {
		return fmt.Errorf("inspect tables: %w", err)
	}
	defer rows.Close()

	present := make(map[string]bool)
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err == nil {
			present[name] = true
		}
	}
	for _, required := range requiredSQLiteTables {
		if !present[required] {
			return fmt.Errorf("missing required table %q in database", required)
		}
	}
	return nil
}

func snapshotSQLiteDB(db *sql.DB, destPath string) error {
	if err := os.MkdirAll(filepath.Dir(destPath), 0755); err != nil {
		return err
	}
	// VACUUM INTO fails if the destination file already exists.
	_ = os.Remove(destPath)
	escaped := strings.ReplaceAll(destPath, "'", "''")
	if _, err := db.Exec(fmt.Sprintf("VACUUM INTO '%s'", escaped)); err != nil {
		return fmt.Errorf("vacuum snapshot failed: %w", err)
	}
	return nil
}

func removeSQLiteSidecars(dbPath string) {
	_ = os.Remove(dbPath + "-wal")
	_ = os.Remove(dbPath + "-shm")
}

func getSetting(db *sql.DB, key, fallback string) string {
	var val string
	if err := db.QueryRow("SELECT value FROM settings WHERE key = ?", key).Scan(&val); err != nil {
		return fallback
	}
	return val
}

func setSetting(db *sql.DB, key, val string) error {
	_, err := db.Exec(
		`INSERT INTO settings(key, value) VALUES(?, ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		key, val,
	)
	return err
}

func nowMillis() int64 {
	return time.Now().UnixMilli()
}
