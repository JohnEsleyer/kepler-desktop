package services

import (
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type dbPointerConfig struct {
	DBPath string `json:"dbPath"`
}

type VaultService struct {
	app       *application.App
	db        *sql.DB
	dbPath    string
	rootName  string
	activeWS  string // active workspace ID
	configDir string
	mu        sync.RWMutex
	appMu     sync.RWMutex
	logMu     sync.Mutex
}

func NewVaultService() *VaultService {
	vs := &VaultService{}
	vs.initDefaultVault()
	return vs
}

func (s *VaultService) SetApp(app *application.App) {
	s.appMu.Lock()
	s.app = app
	s.appMu.Unlock()
}

func (s *VaultService) getApp() *application.App {
	s.appMu.RLock()
	defer s.appMu.RUnlock()
	return s.app
}

func (s *VaultService) dbPointerPath() string {
	return filepath.Join(s.configDir, "db_pointer.json")
}

func (s *VaultService) loadDBPointer() string {
	data, err := os.ReadFile(s.dbPointerPath())
	if err != nil {
		return ""
	}
	var cfg dbPointerConfig
	if json.Unmarshal(data, &cfg) != nil || strings.TrimSpace(cfg.DBPath) == "" {
		return ""
	}
	return filepath.Clean(cfg.DBPath)
}

func (s *VaultService) persistDBPointer(dbPath string) {
	cfg := dbPointerConfig{DBPath: filepath.Clean(dbPath)}
	data, _ := json.MarshalIndent(cfg, "", "  ")
	_ = os.WriteFile(s.dbPointerPath(), data, 0644)
}

func (s *VaultService) initDefaultVault() {
	configDir, err := os.UserConfigDir()
	if err != nil {
		configDir = os.TempDir()
	}
	s.configDir = filepath.Join(configDir, "Kepler")
	_ = os.MkdirAll(s.configDir, 0755)

	targetPath := s.loadDBPointer()
	if targetPath == "" {
		targetPath = filepath.Join(s.configDir, "kepler.db")
	}
	if err := s.openAndBindDB(targetPath); err != nil {
		fallback := filepath.Join(s.configDir, "kepler.db")
		if fallback != targetPath {
			_ = s.openAndBindDB(fallback)
		}
	}
}

func (s *VaultService) openAndBindDB(dbPath string) error {
	clean := filepath.Clean(dbPath)
	db, err := openSQLiteDB(clean)
	if err != nil {
		return err
	}

	rootName := strings.TrimSpace(getSetting(db, "root_name", ""))
	if rootName == "" {
		rootName = "Kepler-Main"
		_ = setSetting(db, "root_name", rootName)
	}
	activeWS := strings.TrimSpace(getSetting(db, "active_workspace_id", ""))
	activeWS = resolveActiveWorkspaceID(db, activeWS)
	_ = setSetting(db, "active_workspace_id", activeWS)

	s.mu.Lock()
	old := s.db
	s.db = db
	s.dbPath = clean
	s.rootName = rootName
	s.activeWS = activeWS
	s.mu.Unlock()

	if old != nil {
		_ = old.Close()
	}
	s.persistDBPointer(clean)
	return nil
}

func resolveActiveWorkspaceID(db *sql.DB, candidate string) string {
	if candidate != "" {
		var exists string
		if err := db.QueryRow("SELECT id FROM workspaces WHERE id = ?", candidate).Scan(&exists); err == nil {
			return exists
		}
	}
	rows, err := db.Query("SELECT id, name FROM workspaces")
	if err != nil {
		return ""
	}
	defer rows.Close()
	type wsPair struct{ id, name string }
	var list []wsPair
	for rows.Next() {
		var p wsPair
		if rows.Scan(&p.id, &p.name) == nil {
			list = append(list, p)
		}
	}
	if len(list) == 0 {
		return ""
	}
	sort.Slice(list, func(i, j int) bool {
		return naturalLess(strings.ToLower(list[i].name), strings.ToLower(list[j].name))
	})
	return list[0].id
}

func (s *VaultService) GetActiveVault() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.activeWS
}

// GetRootDirectory returns the path to the active SQLite database file.
func (s *VaultService) GetRootDirectory() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.dbPath
}

// GetDBPath returns the active SQLite database path.
func (s *VaultService) GetDBPath() string {
	return s.GetRootDirectory()
}

// GetDBSize returns the size of the active SQLite database file (plus WAL/SHM sidecars) in bytes.
func (s *VaultService) GetDBSize() (int64, error) {
	dbPath := s.GetDBPath()
	if dbPath == "" {
		return 0, nil
	}
	var total int64
	for _, p := range []string{dbPath, dbPath + "-wal", dbPath + "-shm"} {
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			total += info.Size()
		}
	}
	return total, nil
}

// ChooseAndReplaceDB opens a file picker for a .db backup, validates it, and replaces the active database atomically.
// The selected backup file itself is copied (never moved or deleted).
func (s *VaultService) ChooseAndReplaceDB() (*VaultScanResult, error) {
	app := s.getApp()
	if app == nil {
		return nil, fmt.Errorf("app not initialized")
	}
	dialog := app.Dialog.OpenFile().
		SetTitle("Select Kepler SQLite Database (.db) to Restore").
		CanChooseDirectories(false).
		CanChooseFiles(true).
		AddFilter("SQLite Database (*.db, *.sqlite, *.sqlite3)", "*.db;*.sqlite;*.sqlite3")
	chosen, err := dialog.PromptForSingleSelection()
	if err != nil || strings.TrimSpace(chosen) == "" {
		return nil, err
	}

	if err := validateSQLiteFile(chosen); err != nil {
		return nil, fmt.Errorf("invalid database file: %w", err)
	}

	livePath := s.GetDBPath()
	if livePath == "" {
		livePath = filepath.Join(s.configDir, "kepler.db")
	}
	parentDir := filepath.Dir(livePath)
	if err := os.MkdirAll(parentDir, 0755); err != nil {
		return nil, err
	}

	tempFile, err := os.CreateTemp(parentDir, ".kepler-restore-*.db")
	if err != nil {
		return nil, err
	}
	tempPath := tempFile.Name()
	defer os.Remove(tempPath)

	src, err := os.Open(chosen)
	if err != nil {
		_ = tempFile.Close()
		return nil, err
	}
	if _, err := io.Copy(tempFile, src); err != nil {
		_ = src.Close()
		_ = tempFile.Close()
		return nil, err
	}
	_ = src.Close()
	if err := tempFile.Close(); err != nil {
		return nil, err
	}

	if err := s.ReplaceDatabaseFromFile(tempPath); err != nil {
		return nil, err
	}
	return s.ReloadAfterSync(), nil
}

// GetRootName returns the workspace root name used for LAN sync matching.
func (s *VaultService) GetRootName() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.rootName
}

// SetRootName updates the workspace root name used for LAN sync matching.
func (s *VaultService) SetRootName(name string) (string, error) {
	clean := strings.TrimSpace(name)
	if clean == "" {
		return "", fmt.Errorf("root name cannot be empty")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return "", fmt.Errorf("database is not initialized")
	}
	if err := setSetting(s.db, "root_name", clean); err != nil {
		return "", err
	}
	s.rootName = clean
	return clean, nil
}

// SnapshotDB produces a self-contained single-file SQLite snapshot via VACUUM INTO.
func (s *VaultService) SnapshotDB(destPath string) error {
	s.mu.RLock()
	db := s.db
	s.mu.RUnlock()
	if db == nil {
		return fmt.Errorf("database is not initialized")
	}
	return snapshotSQLiteDB(db, destPath)
}

// ReplaceDatabaseFromFile validates a received SQLite snapshot and swaps it in atomically.
func (s *VaultService) ReplaceDatabaseFromFile(srcPath string) error {
	if err := validateSQLiteFile(srcPath); err != nil {
		return fmt.Errorf("invalid incoming database: %w", err)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	livePath := s.dbPath
	if livePath == "" {
		livePath = filepath.Join(s.configDir, "kepler.db")
	}
	backupPath := fmt.Sprintf("%s.bak-%d", livePath, time.Now().UnixNano())

	if s.db != nil {
		// Flush WAL contents into the main database file before moving it
		// aside, so the retained .bak backup is complete and consistent.
		_, _ = s.db.Exec("PRAGMA wal_checkpoint(TRUNCATE);")
		_ = s.db.Close()
		s.db = nil
	}

	hadLive := false
	if _, err := os.Stat(livePath); err == nil {
		if err := os.Rename(livePath, backupPath); err != nil {
			// Reopen old db so app stays usable
			if reopened, openErr := openSQLiteDB(livePath); openErr == nil {
				s.db = reopened
			}
			return fmt.Errorf("failed to move current database aside: %w", err)
		}
		hadLive = true
	}
	removeSQLiteSidecars(livePath)

	if err := os.Rename(srcPath, livePath); err != nil {
		if hadLive {
			_ = os.Rename(backupPath, livePath)
		}
		if reopened, openErr := openSQLiteDB(livePath); openErr == nil {
			s.db = reopened
		}
		return fmt.Errorf("failed to install incoming database: %w", err)
	}

	newDB, err := openSQLiteDB(livePath)
	if err != nil {
		_ = os.Remove(livePath)
		removeSQLiteSidecars(livePath)
		if hadLive {
			_ = os.Rename(backupPath, livePath)
			if restored, rErr := openSQLiteDB(livePath); rErr == nil {
				s.db = restored
			}
		}
		return fmt.Errorf("failed to open installed database: %w", err)
	}

	if err := newDB.Ping(); err != nil {
		_ = newDB.Close()
		_ = os.Remove(livePath)
		removeSQLiteSidecars(livePath)
		if hadLive {
			_ = os.Rename(backupPath, livePath)
			if restored, rErr := openSQLiteDB(livePath); rErr == nil {
				s.db = restored
			}
		}
		return fmt.Errorf("installed database ping failed: %w", err)
	}

	s.db = newDB
	s.dbPath = livePath
	s.rootName = strings.TrimSpace(getSetting(newDB, "root_name", s.rootName))
	if s.rootName == "" {
		s.rootName = "Kepler-Main"
		_ = setSetting(newDB, "root_name", s.rootName)
	}
	s.activeWS = resolveActiveWorkspaceID(newDB, getSetting(newDB, "active_workspace_id", ""))
	_ = setSetting(newDB, "active_workspace_id", s.activeWS)
	s.persistDBPointer(livePath)

	// Keep backupPath so a destructive incoming snapshot can always be rolled
	// back manually; the previous implementation deleted it immediately.
	return nil
}

// ------------------------------------------------------------- activity logs

func (s *VaultService) bookLogPrefixLocked(bookID string) string {
	var wsName, bookTitle string
	err := s.db.QueryRow(
		`SELECT w.name, b.title
		 FROM books b
		 JOIN workspaces w ON w.id = b.workspace_id
		 WHERE b.id = ?`,
		bookID,
	).Scan(&wsName, &bookTitle)
	if err != nil {
		return bookID
	}
	return wsName + "/" + bookTitle
}

func (s *VaultService) appendActivityLog(action, targetPath string) {
	action = strings.ToUpper(strings.TrimSpace(action))
	if action != "ADD" && action != "DELETE" {
		return
	}
	cleanPath := strings.Trim(
		strings.NewReplacer("\r", " ", "\n", " ").Replace(strings.TrimSpace(targetPath)),
		"/",
	)
	if cleanPath == "" {
		return
	}

	s.mu.RLock()
	db := s.db
	s.mu.RUnlock()
	if db == nil {
		return
	}

	s.logMu.Lock()
	_, _ = db.Exec(
		"INSERT INTO activity_logs(action, target_path, created_at) VALUES(?, ?, ?)",
		action, cleanPath, nowMillis(),
	)
	s.logMu.Unlock()

	line := fmt.Sprintf("- %s - %s", action, cleanPath)
	if app := s.getApp(); app != nil {
		app.Event.Emit("activity:logged", line)
	}
}

// GetActivityLogs returns the plain-text activity log, oldest first.
func (s *VaultService) GetActivityLogs() ([]string, error) {
	s.mu.RLock()
	db := s.db
	s.mu.RUnlock()
	if db == nil {
		return []string{}, nil
	}

	s.logMu.Lock()
	defer s.logMu.Unlock()

	rows, err := db.Query("SELECT action, target_path FROM activity_logs ORDER BY id ASC")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	lines := make([]string, 0)
	for rows.Next() {
		var action, target string
		if err := rows.Scan(&action, &target); err == nil {
			lines = append(lines, fmt.Sprintf("- %s - %s", action, target))
		}
	}
	return lines, nil
}

// ClearActivityLogs removes all recorded activity log entries.
func (s *VaultService) ClearActivityLogs() error {
	s.mu.RLock()
	db := s.db
	s.mu.RUnlock()
	if db == nil {
		return nil
	}

	s.logMu.Lock()
	defer s.logMu.Unlock()
	_, err := db.Exec("DELETE FROM activity_logs")
	return err
}

// --------------------------------------------------------------- root / file

func (s *VaultService) OpenTerminalPath(targetPath string) string {
	clean := filepath.Clean(strings.Trim(strings.TrimSpace(targetPath), `"'`))
	if clean != "" {
		if info, err := os.Stat(clean); err == nil {
			var candidate string
			if info.IsDir() {
				candidate = filepath.Join(clean, "kepler.db")
			} else if ok, _ := hasSQLiteHeader(clean); ok {
				candidate = clean
			}
			if candidate != "" {
				if _, err := os.Stat(candidate); err == nil {
					_ = s.openAndBindDB(candidate)
				}
			}
		}
	}
	active := s.GetActiveVault()
	if app := s.getApp(); app != nil {
		app.Event.Emit("workspace:opened", active)
	}
	return active
}

// SetRootDirectory selects (or creates) a SQLite DB file path, or `<dir>/kepler.db` if a directory is passed.
func (s *VaultService) SetRootDirectory(dir string) (*VaultScanResult, error) {
	trimmed := strings.TrimSpace(dir)
	if trimmed == "" {
		return nil, fmt.Errorf("database path is required")
	}
	abs, err := filepath.Abs(trimmed)
	if err != nil {
		return nil, err
	}
	abs = filepath.Clean(abs)

	dbPath := abs
	if info, statErr := os.Stat(abs); statErr == nil && info.IsDir() {
		dbPath = filepath.Join(abs, "kepler.db")
	} else if !strings.HasSuffix(strings.ToLower(abs), ".db") &&
		!strings.HasSuffix(strings.ToLower(abs), ".sqlite") &&
		!strings.HasSuffix(strings.ToLower(abs), ".sqlite3") {
		dbPath = filepath.Join(abs, "kepler.db")
	}

	if err := s.openAndBindDB(dbPath); err != nil {
		return nil, err
	}
	return s.ScanVault()
}

func (s *VaultService) ChooseRootFolder() (string, error) {
	app := s.getApp()
	current := s.GetRootDirectory()
	if app == nil {
		return current, fmt.Errorf("app not initialized")
	}
	dialog := app.Dialog.OpenFile().
		SetTitle("Select Kepler Database Folder (contains kepler.db)").
		CanChooseDirectories(true).
		CanChooseFiles(true)
	chosen, err := dialog.PromptForSingleSelection()
	if err != nil || chosen == "" {
		return current, err
	}
	res, err := s.SetRootDirectory(chosen)
	if err != nil {
		return current, err
	}
	if app != nil {
		app.Event.Emit("root:changed", res.RootPath)
	}
	return res.RootPath, nil
}

func (s *VaultService) ChooseVaultFolder() (string, error) {
	return s.ChooseRootFolder()
}

// --------------------------------------------------------------- workspaces

func (s *VaultService) CreateWorkspace(name string) (*VaultScanResult, error) {
	cleanName := strings.TrimSpace(name)
	cleanName = regexp.MustCompile(`[\\/:*?"<>|]+`).ReplaceAllString(cleanName, "_")
	if cleanName == "" || cleanName == "." || cleanName == ".." || strings.HasPrefix(cleanName, ".") {
		return nil, fmt.Errorf("invalid workspace name")
	}

	s.mu.Lock()
	var existingID string
	_ = s.db.QueryRow("SELECT id FROM workspaces WHERE lower(name) = lower(?)", cleanName).Scan(&existingID)
	if existingID != "" {
		s.activeWS = existingID
		_ = setSetting(s.db, "active_workspace_id", existingID)
		s.mu.Unlock()
		return s.ScanVault()
	}

	wsID := "ws-" + randomHex(4)
	ts := nowMillis()
	var maxPos int
	_ = s.db.QueryRow("SELECT COALESCE(MAX(position), -1) FROM workspaces").Scan(&maxPos)
	if _, err := s.db.Exec(
		"INSERT INTO workspaces(id, name, position, created_at, updated_at) VALUES(?, ?, ?, ?, ?)",
		wsID, cleanName, maxPos+1, ts, ts,
	); err != nil {
		s.mu.Unlock()
		return nil, fmt.Errorf("failed to create workspace: %w", err)
	}
	s.activeWS = wsID
	_ = setSetting(s.db, "active_workspace_id", wsID)
	s.mu.Unlock()

	s.appendActivityLog("ADD", cleanName)
	return s.ScanVault()
}

func (s *VaultService) DeleteWorkspace(dir string) (*VaultScanResult, error) {
	s.mu.Lock()
	var name string
	if err := s.db.QueryRow("SELECT name FROM workspaces WHERE id = ?", dir).Scan(&name); err != nil {
		s.mu.Unlock()
		return nil, fmt.Errorf("workspace not found")
	}
	if _, err := s.db.Exec("DELETE FROM workspaces WHERE id = ?", dir); err != nil {
		s.mu.Unlock()
		return nil, fmt.Errorf("failed to delete workspace: %w", err)
	}
	if s.activeWS == dir {
		s.activeWS = resolveActiveWorkspaceID(s.db, "")
		_ = setSetting(s.db, "active_workspace_id", s.activeWS)
	}
	s.mu.Unlock()

	s.appendActivityLog("DELETE", name)
	return s.ScanVault()
}

func (s *VaultService) SwitchWorkspace(dir string) (*VaultScanResult, error) {
	s.mu.Lock()
	var exists string
	if err := s.db.QueryRow("SELECT id FROM workspaces WHERE id = ?", dir).Scan(&exists); err != nil {
		s.mu.Unlock()
		return nil, fmt.Errorf("workspace not found: %s", dir)
	}
	s.activeWS = exists
	_ = setSetting(s.db, "active_workspace_id", exists)
	s.mu.Unlock()
	return s.ScanVault()
}

func (s *VaultService) CloseWorkspace(dir string) (*VaultScanResult, error) {
	return s.ScanVault()
}

// ----------------------------------------------------------------- scanning

func (s *VaultService) ScanVault() (*VaultScanResult, error) {
	s.mu.Lock()
	db := s.db
	dbPath := s.dbPath
	rootName := s.rootName
	if db == nil {
		s.mu.Unlock()
		return &VaultScanResult{
			RootPath:   dbPath,
			RootName:   rootName,
			Books:      []Book{},
			Tags:       []string{},
			Workspaces: []WorkspaceEntry{},
		}, nil
	}
	activeWS := resolveActiveWorkspaceID(db, s.activeWS)
	if activeWS != s.activeWS {
		s.activeWS = activeWS
		_ = setSetting(db, "active_workspace_id", activeWS)
	}
	s.mu.Unlock()

	s.mu.RLock()
	defer s.mu.RUnlock()

	wsEntries, err := s.queryWorkspacesLocked()
	if err != nil {
		return nil, err
	}

	if activeWS == "" {
		return &VaultScanResult{
			VaultPath:       "",
			RootPath:        dbPath,
			RootName:        rootName,
			Books:           []Book{},
			Tags:            []string{},
			Workspaces:      wsEntries,
			ActiveWorkspace: "",
		}, nil
	}

	books, tagsList, err := s.queryBooksForWorkspaceLocked(activeWS)
	if err != nil {
		return nil, err
	}

	return &VaultScanResult{
		VaultPath:       activeWS,
		RootPath:        dbPath,
		RootName:        rootName,
		Books:           books,
		Tags:            tagsList,
		Workspaces:      wsEntries,
		ActiveWorkspace: activeWS,
	}, nil
}

func (s *VaultService) queryWorkspacesLocked() ([]WorkspaceEntry, error) {
	rows, err := s.db.Query(
		`SELECT w.id, w.name, COUNT(b.id)
		 FROM workspaces w
		 LEFT JOIN books b ON b.workspace_id = w.id
		 GROUP BY w.id, w.name`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	entries := make([]WorkspaceEntry, 0)
	for rows.Next() {
		var e WorkspaceEntry
		if err := rows.Scan(&e.Path, &e.Name, &e.BookCount); err == nil {
			entries = append(entries, e)
		}
	}
	sort.Slice(entries, func(i, j int) bool {
		return naturalLess(strings.ToLower(entries[i].Name), strings.ToLower(entries[j].Name))
	})
	return entries, nil
}

func (s *VaultService) queryBooksForWorkspaceLocked(workspaceID string) ([]Book, []string, error) {
	rows, err := s.db.Query(
		`SELECT id, title, description, cover_preset, cover_blob, cover_mime,
		        show_title_on_cover, tags_json, is_pinned, created_at, updated_at,
		        last_opened_at, chapter_default_views_json
		 FROM books
		 WHERE workspace_id = ?
		 ORDER BY created_at DESC`,
		workspaceID,
	)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	type rawBook struct {
		meta      BookMeta
		coverBlob []byte
		coverMime sql.NullString
		tagsJSON  string
		viewsJSON string
	}
	var rawBooks []rawBook
	for rows.Next() {
		var rb rawBook
		var showTitle, isPinned int
		if err := rows.Scan(
			&rb.meta.ID,
			&rb.meta.Title,
			&rb.meta.Description,
			&rb.meta.CoverPreset,
			&rb.coverBlob,
			&rb.coverMime,
			&showTitle,
			&rb.tagsJSON,
			&isPinned,
			&rb.meta.CreatedAt,
			&rb.meta.UpdatedAt,
			&rb.meta.LastOpenedAt,
			&rb.viewsJSON,
		); err != nil {
			continue
		}
		rb.meta.ShowTitleOnCover = showTitle != 0
		rb.meta.IsPinned = isPinned != 0
		if rb.meta.CoverPreset == "" {
			rb.meta.CoverPreset = "celestial"
		}
		rawBooks = append(rawBooks, rb)
	}

	allTags := make(map[string]bool)
	books := make([]Book, 0, len(rawBooks))

	for _, rb := range rawBooks {
		meta := rb.meta
		var tags []string
		_ = json.Unmarshal([]byte(rb.tagsJSON), &tags)
		if len(tags) == 0 {
			tags = []string{"General"}
		}
		meta.Tags = tags
		for _, t := range tags {
			allTags[t] = true
		}

		if len(rb.coverBlob) > 0 {
			mime := rb.coverMime.String
			if mime == "" {
				mime = sniffImageMime(rb.coverBlob)
			}
			uri := fmt.Sprintf("data:%s;base64,%s", mime, base64.StdEncoding.EncodeToString(rb.coverBlob))
			meta.CoverImage = &uri
		} else {
			meta.CoverImage = nil
		}

		if rb.viewsJSON != "" && rb.viewsJSON != "{}" {
			var views map[string]string
			if json.Unmarshal([]byte(rb.viewsJSON), &views) == nil && len(views) > 0 {
				meta.ChapterDefaultViews = views
			}
		}

		chapters, chVols := s.queryChaptersLocked(meta.ID)
		volumes := s.queryVolumesLocked(meta.ID, chVols)
		defaultVol := volumes[0].Number
		for i := range chapters {
			if chapters[i].Volume < 1 {
				chapters[i].Volume = defaultVol
			}
		}
		meta.Volumes = volumes
		if len(chVols) > 0 {
			meta.ChapterVolumes = chVols
		}

		subpages := s.querySubpagesLocked(meta.ID)
		questions := s.queryQuestionsLocked(meta.ID)
		visuals := s.queryVisualsLocked(meta.ID)

		books = append(books, Book{
			Meta:      meta,
			Path:      meta.ID,
			Chapters:  chapters,
			Subpages:  subpages,
			Questions: questions,
			Visuals:   visuals,
		})
	}

	tagsList := make([]string, 0, len(allTags))
	for t := range allTags {
		tagsList = append(tagsList, t)
	}
	sort.Strings(tagsList)
	return books, tagsList, nil
}

func (s *VaultService) queryVolumesLocked(bookID string, chVols map[string]int) []BookVolume {
	rows, err := s.db.Query(
		"SELECT number, title FROM volumes WHERE book_id = ? ORDER BY number ASC",
		bookID,
	)
	var raw []BookVolume
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var v BookVolume
			if rows.Scan(&v.Number, &v.Title) == nil {
				raw = append(raw, v)
			}
		}
	}
	return NormalizeVolumes(raw, chVols)
}

func (s *VaultService) queryChaptersLocked(bookID string) ([]Chapter, map[string]int) {
	rows, err := s.db.Query(
		`SELECT id, file_name, title, content, position, volume
		 FROM chapters
		 WHERE book_id = ?
		 ORDER BY position ASC, file_name ASC`,
		bookID,
	)
	chapters := make([]Chapter, 0)
	chVols := make(map[string]int)
	if err != nil {
		return chapters, chVols
	}
	defer rows.Close()

	for rows.Next() {
		var ch Chapter
		if err := rows.Scan(&ch.ID, &ch.FileName, &ch.Title, &ch.Content, &ch.Position, &ch.Volume); err != nil {
			continue
		}
		ch.BookID = bookID
		if ch.Volume >= 1 {
			stable := extractStableChapterID(ch.FileName)
			chVols[stable] = ch.Volume
		}
		chapters = append(chapters, ch)
	}
	return chapters, chVols
}

func (s *VaultService) querySubpagesLocked(bookID string) []Subpage {
	rows, err := s.db.Query(
		"SELECT id, file_name, title, content FROM subpages WHERE book_id = ? ORDER BY id ASC",
		bookID,
	)
	out := make([]Subpage, 0)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var sp Subpage
		if rows.Scan(&sp.ID, &sp.FileName, &sp.Title, &sp.Content) == nil {
			sp.BookID = bookID
			out = append(out, sp)
		}
	}
	return out
}

func (s *VaultService) queryQuestionsLocked(bookID string) []Question {
	rows, err := s.db.Query(
		"SELECT id, title, answer, position FROM questions WHERE book_id = ? ORDER BY position ASC, id ASC",
		bookID,
	)
	out := make([]Question, 0)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var q Question
		if rows.Scan(&q.ID, &q.Title, &q.Answer, &q.Position) == nil {
			out = append(out, q)
		}
	}
	return out
}

func (s *VaultService) queryVisualsLocked(bookID string) []Visual {
	rows, err := s.db.Query(
		"SELECT file_name, title, kind, assigned_chapter, content FROM visuals WHERE book_id = ? ORDER BY assigned_chapter ASC, file_name ASC",
		bookID,
	)
	out := make([]Visual, 0)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var v Visual
		if rows.Scan(&v.FileName, &v.Title, &v.Kind, &v.AssignedCh, &v.Content) == nil {
			out = append(out, v)
		}
	}
	return out
}

// ListRootNotebooks returns a lightweight index of all notebooks across every workspace.
func (s *VaultService) ListRootNotebooks() ([]RootBookEntry, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.db == nil {
		return []RootBookEntry{}, nil
	}

	rows, err := s.db.Query(
		`SELECT b.id, b.title, b.description, b.tags_json,
		        w.id, w.name,
		        (SELECT COUNT(*) FROM chapters c WHERE c.book_id = b.id) AS chapter_count
		 FROM books b
		 JOIN workspaces w ON w.id = b.workspace_id`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := make([]RootBookEntry, 0)
	for rows.Next() {
		var e RootBookEntry
		var tagsJSON string
		if err := rows.Scan(&e.ID, &e.Title, &e.Description, &tagsJSON, &e.WorkspacePath, &e.WorkspaceName, &e.ChapterCount); err != nil {
			continue
		}
		e.BookPath = e.ID
		var tags []string
		_ = json.Unmarshal([]byte(tagsJSON), &tags)
		if tags == nil {
			tags = []string{}
		}
		e.Tags = tags
		results = append(results, e)
	}

	sort.SliceStable(results, func(i, j int) bool {
		if results[i].WorkspaceName != results[j].WorkspaceName {
			return naturalLess(strings.ToLower(results[i].WorkspaceName), strings.ToLower(results[j].WorkspaceName))
		}
		return naturalLess(strings.ToLower(results[i].Title), strings.ToLower(results[j].Title))
	})
	return results, nil
}

// ----------------------------------------------------------- notebook volumes

var stableChapterIDRe = regexp.MustCompile(`^(?:0*\d+_)?(ch-[a-zA-Z0-9]+)(?:_|$)`)

func extractStableChapterID(fileName string) string {
	base := strings.TrimSuffix(fileName, filepath.Ext(fileName))
	if m := stableChapterIDRe.FindStringSubmatch(base); len(m) > 1 {
		return m[1]
	}
	return base
}

func NormalizeVolumes(raw []BookVolume, chapterVolumes map[string]int) []BookVolume {
	byNum := make(map[int]BookVolume)
	for _, v := range raw {
		if v.Number < 1 {
			continue
		}
		if _, exists := byNum[v.Number]; exists {
			continue
		}
		title := strings.TrimSpace(v.Title)
		if title == "" {
			title = fmt.Sprintf("Volume %d", v.Number)
		}
		byNum[v.Number] = BookVolume{Number: v.Number, Title: title}
	}
	for _, volNum := range chapterVolumes {
		if volNum < 1 {
			continue
		}
		if _, exists := byNum[volNum]; !exists {
			byNum[volNum] = BookVolume{Number: volNum, Title: fmt.Sprintf("Volume %d", volNum)}
		}
	}
	if len(byNum) == 0 {
		byNum[1] = BookVolume{Number: 1, Title: "Volume 1"}
	}
	out := make([]BookVolume, 0, len(byNum))
	for _, v := range byNum {
		out = append(out, v)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Number < out[j].Number })
	return out
}

func NextVolumeNumber(volumes []BookVolume) int {
	maxNum := 0
	for _, v := range volumes {
		if v.Number > maxNum {
			maxNum = v.Number
		}
	}
	return maxNum + 1
}

func FallbackVolumeAfterDelete(volumes []BookVolume, deleted int) (int, bool) {
	remaining := make([]BookVolume, 0, len(volumes))
	for _, v := range volumes {
		if v.Number != deleted {
			remaining = append(remaining, v)
		}
	}
	if len(remaining) == 0 {
		return 0, false
	}
	sort.Slice(remaining, func(i, j int) bool { return remaining[i].Number < remaining[j].Number })
	bestSmaller := 0
	for _, v := range remaining {
		if v.Number < deleted {
			bestSmaller = v.Number
		}
	}
	if bestSmaller > 0 {
		return bestSmaller, true
	}
	return remaining[0].Number, true
}

func resolveChapterVolume(bookID, fileName string, volumes []BookVolume, chapterVolumes map[string]int) int {
	defaultVol := 1
	if len(volumes) > 0 {
		defaultVol = volumes[0].Number
	}
	if len(chapterVolumes) == 0 {
		return defaultVol
	}
	base := strings.TrimSuffix(fileName, filepath.Ext(fileName))
	stable := extractStableChapterID(fileName)
	candidates := []string{
		stable,
		fmt.Sprintf("ch-%s-%s", bookID, base),
		base,
		fileName,
	}
	for _, key := range candidates {
		if v, ok := chapterVolumes[key]; ok && v >= 1 {
			return v
		}
	}
	return defaultVol
}

func (s *VaultService) ensureVolumesLoadedLocked(bookID string) []BookVolume {
	chRows, err := s.db.Query("SELECT DISTINCT volume FROM chapters WHERE book_id = ? AND volume >= 1", bookID)
	chVols := make(map[string]int)
	if err == nil {
		idx := 0
		for chRows.Next() {
			var v int
			if chRows.Scan(&v) == nil && v >= 1 {
				chVols[fmt.Sprintf("v-%d", idx)] = v
				idx++
			}
		}
		_ = chRows.Close()
	}
	return s.queryVolumesLocked(bookID, chVols)
}

func (s *VaultService) CreateVolume(bookPath string, title string) (*BookVolume, error) {
	s.mu.Lock()
	current := s.ensureVolumesLoadedLocked(bookPath)
	nextNum := NextVolumeNumber(current)
	volTitle := strings.TrimSpace(title)
	if volTitle == "" {
		volTitle = fmt.Sprintf("Volume %d", nextNum)
	}
	created := BookVolume{Number: nextNum, Title: volTitle}

	tx, err := s.db.Begin()
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	// Persist normalized existing volumes too (important if book had implicit Volume 1)
	for _, v := range current {
		_, _ = tx.Exec(
			"INSERT OR IGNORE INTO volumes(book_id, number, title) VALUES(?, ?, ?)",
			bookPath, v.Number, v.Title,
		)
	}
	if _, err := tx.Exec(
		"INSERT INTO volumes(book_id, number, title) VALUES(?, ?, ?)",
		bookPath, created.Number, created.Title,
	); err != nil {
		_ = tx.Rollback()
		s.mu.Unlock()
		return nil, err
	}
	_, _ = tx.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookPath)
	if err := tx.Commit(); err != nil {
		s.mu.Unlock()
		return nil, err
	}
	prefix := s.bookLogPrefixLocked(bookPath)
	s.mu.Unlock()

	s.appendActivityLog("ADD", prefix+"/"+created.Title)
	return &created, nil
}

func (s *VaultService) RenameVolume(bookPath string, volumeNumber int, newTitle string) error {
	cleanTitle := strings.TrimSpace(newTitle)
	if cleanTitle == "" {
		return fmt.Errorf("volume title cannot be blank")
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	res, err := s.db.Exec(
		"UPDATE volumes SET title = ? WHERE book_id = ? AND number = ?",
		cleanTitle, bookPath, volumeNumber,
	)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		// Implicit Volume 1 row may not exist yet for a legacy book.
		if volumeNumber == 1 {
			if _, err := s.db.Exec(
				"INSERT INTO volumes(book_id, number, title) VALUES(?, 1, ?)",
				bookPath, cleanTitle,
			); err != nil {
				return err
			}
		} else {
			return fmt.Errorf("volume %d not found", volumeNumber)
		}
	}
	_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookPath)
	return nil
}

func (s *VaultService) DeleteVolume(bookPath string, volumeNumber int) (int, error) {
	s.mu.Lock()
	current := s.ensureVolumesLoadedLocked(bookPath)
	fallback, ok := FallbackVolumeAfterDelete(current, volumeNumber)
	if !ok {
		s.mu.Unlock()
		return 0, fmt.Errorf("cannot delete the last remaining volume")
	}

	deletedTitle := fmt.Sprintf("Volume %d", volumeNumber)
	found := false
	for _, v := range current {
		if v.Number == volumeNumber {
			deletedTitle = v.Title
			found = true
			break
		}
	}
	if !found {
		s.mu.Unlock()
		return 0, fmt.Errorf("volume %d not found", volumeNumber)
	}

	tx, err := s.db.Begin()
	if err != nil {
		s.mu.Unlock()
		return 0, err
	}
	for _, v := range current {
		if v.Number == volumeNumber {
			continue
		}
		_, _ = tx.Exec(
			"INSERT OR IGNORE INTO volumes(book_id, number, title) VALUES(?, ?, ?)",
			bookPath, v.Number, v.Title,
		)
	}
	if _, err := tx.Exec(
		"UPDATE chapters SET volume = ? WHERE book_id = ? AND volume = ?",
		fallback, bookPath, volumeNumber,
	); err != nil {
		_ = tx.Rollback()
		s.mu.Unlock()
		return 0, err
	}
	if _, err := tx.Exec(
		"DELETE FROM volumes WHERE book_id = ? AND number = ?",
		bookPath, volumeNumber,
	); err != nil {
		_ = tx.Rollback()
		s.mu.Unlock()
		return 0, err
	}
	_, _ = tx.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookPath)
	if err := tx.Commit(); err != nil {
		s.mu.Unlock()
		return 0, err
	}
	prefix := s.bookLogPrefixLocked(bookPath)
	s.mu.Unlock()

	s.appendActivityLog("DELETE", prefix+"/"+deletedTitle)
	return fallback, nil
}

func (s *VaultService) MoveChapterToVolume(bookPath string, fileName string, targetVolume int) error {
	if targetVolume < 1 {
		return fmt.Errorf("invalid target volume: %d", targetVolume)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	_, _ = tx.Exec(
		"INSERT OR IGNORE INTO volumes(book_id, number, title) VALUES(?, ?, ?)",
		bookPath, targetVolume, fmt.Sprintf("Volume %d", targetVolume),
	)
	if _, err := tx.Exec(
		"UPDATE chapters SET volume = ?, updated_at = ? WHERE book_id = ? AND file_name = ?",
		targetVolume, nowMillis(), bookPath, fileName,
	); err != nil {
		_ = tx.Rollback()
		return err
	}
	_, _ = tx.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookPath)
	return tx.Commit()
}

// ------------------------------------------------------------ book metadata

func (s *VaultService) TouchBookOpened(bookPath string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, err := s.db.Exec(
		"UPDATE books SET last_opened_at = ? WHERE id = ?",
		nowMillis(), bookPath,
	)
	return err
}

func (s *VaultService) SetChapterDefaultView(bookPath, fileName, view string) error {
	switch view {
	case "editor_full", "split", "companion_full":
	default:
		return fmt.Errorf("invalid chapter view: %s", view)
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	var raw string
	if err := s.db.QueryRow("SELECT chapter_default_views_json FROM books WHERE id = ?", bookPath).Scan(&raw); err != nil {
		return err
	}
	views := make(map[string]string)
	_ = json.Unmarshal([]byte(raw), &views)
	views[fileName] = view
	encoded, err := json.Marshal(views)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(
		"UPDATE books SET chapter_default_views_json = ?, updated_at = ? WHERE id = ?",
		string(encoded), nowMillis(), bookPath,
	)
	return err
}

func (s *VaultService) ReloadAfterSync() *VaultScanResult {
	s.mu.Lock()
	if s.db != nil {
		s.rootName = strings.TrimSpace(getSetting(s.db, "root_name", s.rootName))
		s.activeWS = resolveActiveWorkspaceID(s.db, getSetting(s.db, "active_workspace_id", s.activeWS))
		_ = setSetting(s.db, "active_workspace_id", s.activeWS)
	}
	s.mu.Unlock()

	res, _ := s.ScanVault()
	if app := s.getApp(); app != nil {
		app.Event.Emit("vault:refreshed", res)
	}
	return res
}

func (s *VaultService) UpdateBookMeta(bookPath string, meta BookMeta) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	var coverBlob []byte
	var coverMime *string
	if meta.CoverImage != nil && strings.TrimSpace(*meta.CoverImage) != "" {
		if raw, ok := decodeCoverData(*meta.CoverImage); ok {
			mime := sniffImageMime(raw)
			coverBlob = raw
			coverMime = &mime
		}
	}

	tags := meta.Tags
	if len(tags) == 0 {
		tags = []string{"General"}
	}
	tagsJSON, _ := json.Marshal(tags)
	showTitle := 0
	if meta.ShowTitleOnCover {
		showTitle = 1
	}
	isPinned := 0
	if meta.IsPinned {
		isPinned = 1
	}

	_, err := s.db.Exec(
		`UPDATE books
		 SET title = ?, description = ?, cover_preset = ?,
		     cover_blob = ?, cover_mime = ?, show_title_on_cover = ?,
		     tags_json = ?, is_pinned = ?, updated_at = ?
		 WHERE id = ?`,
		meta.Title, meta.Description, meta.CoverPreset,
		coverBlob, coverMime, showTitle,
		string(tagsJSON), isPinned, nowMillis(), bookPath,
	)
	return err
}

func (s *VaultService) CreateBook(title, description, tags, preset string, showTitleOnCover bool, coverDataUri string) (string, error) {
	s.mu.Lock()
	wsID := s.activeWS
	if wsID == "" {
		s.mu.Unlock()
		return "", fmt.Errorf("create or select a workspace before creating notebooks")
	}

	tagList := make([]string, 0)
	for _, t := range strings.Split(tags, ",") {
		if clean := strings.TrimSpace(t); clean != "" {
			tagList = append(tagList, clean)
		}
	}
	if len(tagList) == 0 {
		tagList = []string{"General"}
	}
	tagsJSON, _ := json.Marshal(tagList)

	var coverBlob []byte
	var coverMime *string
	if strings.TrimSpace(coverDataUri) != "" {
		if raw, ok := decodeCoverData(coverDataUri); ok {
			mime := sniffImageMime(raw)
			coverBlob = raw
			coverMime = &mime
		}
	}

	if preset == "" {
		preset = "celestial"
	}
	showTitle := 0
	if showTitleOnCover {
		showTitle = 1
	}
	bookID := "book-" + randomHex(4)
	ts := nowMillis()

	tx, err := s.db.Begin()
	if err != nil {
		s.mu.Unlock()
		return "", err
	}
	if _, err := tx.Exec(
		`INSERT INTO books(id, workspace_id, title, description, cover_preset, cover_blob, cover_mime,
		                   show_title_on_cover, tags_json, is_pinned, created_at, updated_at, last_opened_at, chapter_default_views_json)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, '{}')`,
		bookID, wsID, title, description, preset, coverBlob, coverMime, showTitle, string(tagsJSON), ts, ts,
	); err != nil {
		_ = tx.Rollback()
		s.mu.Unlock()
		return "", err
	}
	if _, err := tx.Exec(
		"INSERT INTO volumes(book_id, number, title) VALUES(?, 1, 'Volume 1')",
		bookID,
	); err != nil {
		_ = tx.Rollback()
		s.mu.Unlock()
		return "", err
	}

	chID := "ch-" + randomHex(3)
	safeIntro := regexp.MustCompile(`[\\/:*?"<>| ]+`).ReplaceAllString(title, "_")
	fileName := fmt.Sprintf("01_%s_%s.md", chID, safeIntro)
	ch1 := fmt.Sprintf("# %s\n\nWelcome to your new interactive notebook.", title)
	if _, err := tx.Exec(
		`INSERT INTO chapters(book_id, file_name, id, title, content, position, volume, updated_at)
		 VALUES(?, ?, ?, ?, ?, 0, 1, ?)`,
		bookID, fileName, fmt.Sprintf("ch-%s-%s", bookID, strings.TrimSuffix(fileName, ".md")),
		extractTitle(ch1, fileName, 0), ch1, ts,
	); err != nil {
		_ = tx.Rollback()
		s.mu.Unlock()
		return "", err
	}

	var wsName string
	_ = tx.QueryRow("SELECT name FROM workspaces WHERE id = ?", wsID).Scan(&wsName)
	if err := tx.Commit(); err != nil {
		s.mu.Unlock()
		return "", err
	}
	s.mu.Unlock()

	s.appendActivityLog("ADD", wsName+"/"+title)
	return bookID, nil
}

func (s *VaultService) DeleteBook(bookPath string) error {
	s.mu.Lock()
	prefix := s.bookLogPrefixLocked(bookPath)
	_, err := s.db.Exec("DELETE FROM books WHERE id = ?", bookPath)
	s.mu.Unlock()
	if err != nil {
		return err
	}
	s.appendActivityLog("DELETE", prefix)
	return nil
}

// ----------------------------------------------------------------- chapters

func (s *VaultService) SaveChapter(bookPath, fileName, content string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	title := extractTitle(content, fileName, 0)
	ts := nowMillis()
	if _, err := s.db.Exec(
		"UPDATE chapters SET content = ?, title = ?, updated_at = ? WHERE book_id = ? AND file_name = ?",
		content, title, ts, bookPath, fileName,
	); err != nil {
		return err
	}
	_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", ts, bookPath)
	return nil
}

func (s *VaultService) CreateChapter(bookPath, title string) (string, error) {
	return s.CreateChapterInVolume(bookPath, title, 0)
}

func (s *VaultService) CreateChapterInVolume(bookPath, title string, volume int) (string, error) {
	s.mu.Lock()
	vols := s.ensureVolumesLoadedLocked(bookPath)
	targetVol := volume
	if targetVol < 1 {
		targetVol = vols[0].Number
	}

	var maxPos int
	_ = s.db.QueryRow("SELECT COALESCE(MAX(position), -1) FROM chapters WHERE book_id = ?", bookPath).Scan(&maxPos)
	nextPos := maxPos + 1
	nextNum := nextPos + 1

	chID := "ch-" + randomHex(3)
	safeTitle := regexp.MustCompile(`[\\/:*?"<>| ]+`).ReplaceAllString(title, "_")
	fileName := fmt.Sprintf("%02d_%s_%s.md", nextNum, chID, safeTitle)
	body := fmt.Sprintf("# %s\n\nWrite your thoughts, formulas, or code snippets here...", title)
	ts := nowMillis()

	tx, err := s.db.Begin()
	if err != nil {
		s.mu.Unlock()
		return "", err
	}
	_, _ = tx.Exec(
		"INSERT OR IGNORE INTO volumes(book_id, number, title) VALUES(?, ?, ?)",
		bookPath, targetVol, fmt.Sprintf("Volume %d", targetVol),
	)
	if _, err := tx.Exec(
		`INSERT INTO chapters(book_id, file_name, id, title, content, position, volume, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
		bookPath, fileName, fmt.Sprintf("ch-%s-%s", bookPath, strings.TrimSuffix(fileName, ".md")),
		title, body, nextPos, targetVol, ts,
	); err != nil {
		_ = tx.Rollback()
		s.mu.Unlock()
		return "", err
	}
	_, _ = tx.Exec("UPDATE books SET updated_at = ? WHERE id = ?", ts, bookPath)
	if err := tx.Commit(); err != nil {
		s.mu.Unlock()
		return "", err
	}
	prefix := s.bookLogPrefixLocked(bookPath)
	s.mu.Unlock()

	s.appendActivityLog("ADD", prefix+"/"+title)
	return fileName, nil
}

func (s *VaultService) DeleteChapter(bookPath, fileName string) error {
	s.mu.Lock()
	var chapterID, chapterTitle string
	_ = s.db.QueryRow(
		"SELECT id, title FROM chapters WHERE book_id = ? AND file_name = ?",
		bookPath, fileName,
	).Scan(&chapterID, &chapterTitle)
	if chapterTitle == "" {
		chapterTitle = extractTitle("", fileName, 0)
	}
	prefix := s.bookLogPrefixLocked(bookPath)
	_, err := s.db.Exec("DELETE FROM chapters WHERE book_id = ? AND file_name = ?", bookPath, fileName)
	if err == nil {
		if chapterID != "" {
			_, _ = s.db.Exec("DELETE FROM page_tags WHERE book_id = ? AND item_id = ?", bookPath, chapterID)
		}
		_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookPath)
	}
	s.mu.Unlock()
	if err != nil {
		return err
	}
	s.appendActivityLog("DELETE", prefix+"/"+chapterTitle)
	return nil
}

func (s *VaultService) ReorderChapters(bookPath string, fileNames []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	for idx, fn := range fileNames {
		if _, err := tx.Exec(
			"UPDATE chapters SET position = ? WHERE book_id = ? AND file_name = ?",
			idx, bookPath, fn,
		); err != nil {
			_ = tx.Rollback()
			return err
		}
	}
	_, _ = tx.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookPath)
	return tx.Commit()
}

// ----------------------------------------------------------------- subpages

func (s *VaultService) CreateSubpage(bookPath, initialTitle string) (Subpage, error) {
	id := "page-" + randomHex(4)
	fileName := id + ".md"
	title := strings.TrimSpace(initialTitle)
	if title == "" {
		title = "Untitled Page"
	}
	content := fmt.Sprintf("# %s\n\n", title)
	ts := nowMillis()

	s.mu.Lock()
	if _, err := s.db.Exec(
		`INSERT INTO subpages(book_id, id, file_name, title, content, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?)`,
		bookPath, id, fileName, title, content, ts,
	); err != nil {
		s.mu.Unlock()
		return Subpage{}, err
	}
	_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", ts, bookPath)
	prefix := s.bookLogPrefixLocked(bookPath)
	s.mu.Unlock()

	s.appendActivityLog("ADD", prefix+"/"+title)
	return Subpage{
		ID:       id,
		BookID:   bookPath,
		FileName: fileName,
		Title:    title,
		Content:  content,
	}, nil
}

func (s *VaultService) SaveSubpage(bookPath, subpageID, content string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	title := extractTitle(content, subpageID, 0)
	ts := nowMillis()
	if _, err := s.db.Exec(
		`INSERT INTO subpages(book_id, id, file_name, title, content, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?)
		 ON CONFLICT(book_id, id) DO UPDATE SET
		   title = excluded.title,
		   content = excluded.content,
		   updated_at = excluded.updated_at`,
		bookPath, subpageID, subpageID+".md", title, content, ts,
	); err != nil {
		return err
	}
	_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", ts, bookPath)
	return nil
}

func (s *VaultService) GetSubpage(bookPath, subpageID string) (Subpage, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	var sp Subpage
	err := s.db.QueryRow(
		"SELECT id, file_name, title, content FROM subpages WHERE book_id = ? AND id = ?",
		bookPath, subpageID,
	).Scan(&sp.ID, &sp.FileName, &sp.Title, &sp.Content)
	if err != nil {
		return Subpage{}, err
	}
	sp.BookID = bookPath
	return sp, nil
}

func (s *VaultService) DeleteSubpage(bookPath, subpageID string) error {
	s.mu.Lock()
	var subTitle string
	_ = s.db.QueryRow("SELECT title FROM subpages WHERE book_id = ? AND id = ?", bookPath, subpageID).Scan(&subTitle)
	if subTitle == "" {
		subTitle = subpageID
	}
	prefix := s.bookLogPrefixLocked(bookPath)
	_, err := s.db.Exec("DELETE FROM subpages WHERE book_id = ? AND id = ?", bookPath, subpageID)
	if err == nil {
		_, _ = s.db.Exec("DELETE FROM page_tags WHERE book_id = ? AND item_id = ?", bookPath, subpageID)
		_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookPath)
	}
	s.mu.Unlock()
	if err != nil {
		return err
	}
	s.appendActivityLog("DELETE", prefix+"/"+subTitle)
	return nil
}

type OrphanSubpageResult struct {
	BookTitle string  `json:"bookTitle"`
	BookPath  string  `json:"bookPath"`
	Subpage   Subpage `json:"subpage"`
}

func (s *VaultService) ScanWorkspaceOrphans() ([]OrphanSubpageResult, error) {
	s.mu.RLock()
	wsID := s.activeWS
	if wsID == "" || s.db == nil {
		s.mu.RUnlock()
		return []OrphanSubpageResult{}, nil
	}
	rows, err := s.db.Query("SELECT id, title FROM books WHERE workspace_id = ?", wsID)
	if err != nil {
		s.mu.RUnlock()
		return []OrphanSubpageResult{}, err
	}
	type bInfo struct{ id, title string }
	var bookList []bInfo
	for rows.Next() {
		var b bInfo
		if rows.Scan(&b.id, &b.title) == nil {
			bookList = append(bookList, b)
		}
	}
	_ = rows.Close()
	s.mu.RUnlock()

	var allOrphans []OrphanSubpageResult
	for _, b := range bookList {
		orphans, err := s.ScanOrphanSubpages(b.id)
		if err == nil && len(orphans) > 0 {
			for _, o := range orphans {
				allOrphans = append(allOrphans, OrphanSubpageResult{
					BookTitle: b.title,
					BookPath:  b.id,
					Subpage:   o,
				})
			}
		}
	}
	return allOrphans, nil
}

func (s *VaultService) ScanOrphanSubpages(bookPath string) ([]Subpage, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	subpages := s.querySubpagesLocked(bookPath)
	if len(subpages) == 0 {
		return []Subpage{}, nil
	}

	var combined strings.Builder
	chRows, err := s.db.Query("SELECT content FROM chapters WHERE book_id = ?", bookPath)
	if err == nil {
		for chRows.Next() {
			var c string
			if chRows.Scan(&c) == nil {
				combined.WriteString(c)
				combined.WriteByte('\n')
			}
		}
		_ = chRows.Close()
	}
	for _, sp := range subpages {
		combined.WriteString(sp.Content)
		combined.WriteByte('\n')
	}

	allRef := combined.String()
	orphans := make([]Subpage, 0)
	for _, sp := range subpages {
		if !strings.Contains(allRef, "kepler-page://"+sp.ID) {
			orphans = append(orphans, sp)
		}
	}
	return orphans, nil
}

// ---------------------------------------------------------------- page tags

func normalizeTagKeywords(raw []string) []string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		for _, part := range strings.FieldsFunc(item, func(r rune) bool {
			return r == ',' || r == ' ' || r == '\t' || r == '\n' || r == '\r'
		}) {
			clean := strings.TrimSpace(strings.TrimPrefix(part, "#"))
			if clean == "" {
				continue
			}
			key := strings.ToLower(clean)
			if seen[key] {
				continue
			}
			seen[key] = true
			out = append(out, clean)
		}
	}
	return out
}

func normalizeTagSentences(raw []string) []string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		clean := strings.TrimSpace(item)
		if clean == "" {
			continue
		}
		key := strings.ToLower(clean)
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, clean)
	}
	return out
}

func (s *VaultService) GetItemTags(bookPath, itemID string) ([]PageTag, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.db == nil || strings.TrimSpace(bookPath) == "" || strings.TrimSpace(itemID) == "" {
		return []PageTag{}, nil
	}

	rows, err := s.db.Query(
		`SELECT id, book_id, item_id, item_kind, emoji, color, keywords_json, sentences_json, updated_at
		 FROM page_tags
		 WHERE book_id = ? AND item_id = ?
		 ORDER BY updated_at ASC, id ASC`,
		bookPath, itemID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]PageTag, 0)
	for rows.Next() {
		var t PageTag
		var kwJSON, sentJSON string
		if err := rows.Scan(&t.ID, &t.BookID, &t.ItemID, &t.ItemKind, &t.Emoji, &t.Color, &kwJSON, &sentJSON, &t.UpdatedAt); err != nil {
			continue
		}
		t.Keywords = []string{}
		t.Sentences = []string{}
		_ = json.Unmarshal([]byte(kwJSON), &t.Keywords)
		_ = json.Unmarshal([]byte(sentJSON), &t.Sentences)
		if t.Keywords == nil {
			t.Keywords = []string{}
		}
		if t.Sentences == nil {
			t.Sentences = []string{}
		}
		if strings.TrimSpace(t.Color) == "" {
			t.Color = "indigo"
		}
		out = append(out, t)
	}
	return out, nil
}

func (s *VaultService) SaveItemTag(tag PageTag) (PageTag, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return PageTag{}, fmt.Errorf("database is not initialized")
	}
	bookID := strings.TrimSpace(tag.BookID)
	itemID := strings.TrimSpace(tag.ItemID)
	if bookID == "" || itemID == "" {
		return PageTag{}, fmt.Errorf("bookId and itemId are required")
	}

	kind := strings.ToLower(strings.TrimSpace(tag.ItemKind))
	if kind != "subpage" {
		kind = "chapter"
	}
	id := strings.TrimSpace(tag.ID)
	if id == "" {
		id = "tag-" + randomHex(4)
	}
	color := strings.TrimSpace(tag.Color)
	if color == "" {
		color = "indigo"
	}
	emoji := strings.TrimSpace(tag.Emoji)
	keywords := normalizeTagKeywords(tag.Keywords)
	sentences := normalizeTagSentences(tag.Sentences)
	kwJSON, _ := json.Marshal(keywords)
	sentJSON, _ := json.Marshal(sentences)
	ts := nowMillis()

	if _, err := s.db.Exec(
		`INSERT INTO page_tags(id, book_id, item_id, item_kind, emoji, color, keywords_json, sentences_json, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   emoji = excluded.emoji,
		   color = excluded.color,
		   keywords_json = excluded.keywords_json,
		   sentences_json = excluded.sentences_json,
		   updated_at = excluded.updated_at`,
		id, bookID, itemID, kind, emoji, color, string(kwJSON), string(sentJSON), ts,
	); err != nil {
		return PageTag{}, err
	}
	_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", ts, bookID)

	return PageTag{
		ID:        id,
		BookID:    bookID,
		ItemID:    itemID,
		ItemKind:  kind,
		Emoji:     emoji,
		Color:     color,
		Keywords:  keywords,
		Sentences: sentences,
		UpdatedAt: ts,
	}, nil
}

func (s *VaultService) DeleteItemTag(tagID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return fmt.Errorf("database is not initialized")
	}
	cleanID := strings.TrimSpace(tagID)
	if cleanID == "" {
		return nil
	}
	var bookID string
	_ = s.db.QueryRow("SELECT book_id FROM page_tags WHERE id = ?", cleanID).Scan(&bookID)
	if _, err := s.db.Exec("DELETE FROM page_tags WHERE id = ?", cleanID); err != nil {
		return err
	}
	if bookID != "" {
		_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookID)
	}
	return nil
}

// ListRootSearchEntries returns all chapters and subpages across every workspace
// under the root, enriched with their volume metadata and custom PageTags for
// Quick Switch querying (@id, #keyword, "sentence").
func (s *VaultService) ListRootSearchEntries() ([]RootSearchEntry, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.db == nil {
		return []RootSearchEntry{}, nil
	}

	// Load volumes by book_id -> number -> title.
	volTitles := make(map[string]map[int]string)
	if vRows, err := s.db.Query("SELECT book_id, number, title FROM volumes ORDER BY number ASC"); err == nil {
		for vRows.Next() {
			var bID, title string
			var num int
			if vRows.Scan(&bID, &num, &title) == nil {
				if volTitles[bID] == nil {
					volTitles[bID] = make(map[int]string)
				}
				volTitles[bID][num] = title
			}
		}
		_ = vRows.Close()
	}

	// Load tags by (book_id + "\x00" + item_id).
	tagsByKey := make(map[string][]PageTag)
	if tRows, err := s.db.Query(
		`SELECT id, book_id, item_id, item_kind, emoji, color, keywords_json, sentences_json, updated_at
		 FROM page_tags
		 ORDER BY updated_at ASC, id ASC`,
	); err == nil {
		for tRows.Next() {
			var t PageTag
			var kwJSON, sentJSON string
			if tRows.Scan(&t.ID, &t.BookID, &t.ItemID, &t.ItemKind, &t.Emoji, &t.Color, &kwJSON, &sentJSON, &t.UpdatedAt) != nil {
				continue
			}
			t.Keywords = []string{}
			t.Sentences = []string{}
			_ = json.Unmarshal([]byte(kwJSON), &t.Keywords)
			_ = json.Unmarshal([]byte(sentJSON), &t.Sentences)
			if t.Keywords == nil {
				t.Keywords = []string{}
			}
			if t.Sentences == nil {
				t.Sentences = []string{}
			}
			if strings.TrimSpace(t.Color) == "" {
				t.Color = "indigo"
			}
			k := t.BookID + "\x00" + t.ItemID
			tagsByKey[k] = append(tagsByKey[k], t)
		}
		_ = tRows.Close()
	}

	results := make([]RootSearchEntry, 0)

	// Chapters across all workspaces/books.
	chRows, err := s.db.Query(
		`SELECT c.id, c.file_name, c.title, c.position, c.volume,
		        b.id, b.title, w.id, w.name
		 FROM chapters c
		 JOIN books b ON b.id = c.book_id
		 JOIN workspaces w ON w.id = b.workspace_id
		 ORDER BY w.name ASC, b.title ASC, c.position ASC, c.file_name ASC`,
	)
	if err == nil {
		type rawCh struct {
			id, fileName, title, bookID, bookTitle, wsID, wsName string
			position, volume                                     int
		}
		byBook := make(map[string][]rawCh)
		bookOrder := make([]string, 0)
		for chRows.Next() {
			var r rawCh
			if chRows.Scan(&r.id, &r.fileName, &r.title, &r.position, &r.volume, &r.bookID, &r.bookTitle, &r.wsID, &r.wsName) != nil {
				continue
			}
			if _, exists := byBook[r.bookID]; !exists {
				bookOrder = append(bookOrder, r.bookID)
			}
			byBook[r.bookID] = append(byBook[r.bookID], r)
		}
		_ = chRows.Close()

		for _, bID := range bookOrder {
			list := byBook[bID]
			for idx, r := range list {
				volNum := r.volume
				if volNum < 1 {
					volNum = 1
				}
				volTitle := ""
				if m := volTitles[r.bookID]; m != nil && m[volNum] != "" {
					volTitle = m[volNum]
				} else {
					volTitle = fmt.Sprintf("Volume %d", volNum)
				}
				shortID := extractStableChapterID(r.fileName)
				if shortID == "" {
					shortID = r.id
				}
				tags := tagsByKey[r.bookID+"\x00"+r.id]
				if tags == nil {
					tags = []PageTag{}
				}
				results = append(results, RootSearchEntry{
					ID:            r.id,
					ShortID:       shortID,
					ItemKind:      "chapter",
					Title:         r.title,
					FileName:      r.fileName,
					ChapterIndex:  idx,
					WorkspaceName: r.wsName,
					WorkspacePath: r.wsID,
					BookID:        r.bookID,
					BookPath:      r.bookID,
					BookTitle:     r.bookTitle,
					VolumeNumber:  volNum,
					VolumeTitle:   volTitle,
					Tags:          tags,
				})
			}
		}
	}

	// Subpages across all workspaces/books.
	spRows, err := s.db.Query(
		`SELECT s.id, s.file_name, s.title,
		        b.id, b.title, w.id, w.name
		 FROM subpages s
		 JOIN books b ON b.id = s.book_id
		 JOIN workspaces w ON w.id = b.workspace_id
		 ORDER BY w.name ASC, b.title ASC, s.title ASC`,
	)
	if err == nil {
		for spRows.Next() {
			var spID, fileName, title, bID, bTitle, wsID, wsName string
			if spRows.Scan(&spID, &fileName, &title, &bID, &bTitle, &wsID, &wsName) != nil {
				continue
			}
			tags := tagsByKey[bID+"\x00"+spID]
			if tags == nil {
				tags = []PageTag{}
			}
			results = append(results, RootSearchEntry{
				ID:            spID,
				ShortID:       spID,
				ItemKind:      "subpage",
				Title:         title,
				FileName:      fileName,
				ChapterIndex:  -1,
				WorkspaceName: wsName,
				WorkspacePath: wsID,
				BookID:        bID,
				BookPath:      bID,
				BookTitle:     bTitle,
				VolumeNumber:  0,
				VolumeTitle:   "",
				Tags:          tags,
			})
		}
		_ = spRows.Close()
	}

	return results, nil
}

// ---------------------------------------------------------------- questions

func (s *VaultService) SaveQuestions(bookPath string, questionsJSON string) error {
	var newQs []Question
	if err := json.Unmarshal([]byte(questionsJSON), &newQs); err != nil {
		return fmt.Errorf("invalid questions JSON: %w", err)
	}

	s.mu.Lock()
	oldQs := s.queryQuestionsLocked(bookPath)
	prefix := s.bookLogPrefixLocked(bookPath)

	tx, err := s.db.Begin()
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if _, err := tx.Exec("DELETE FROM questions WHERE book_id = ?", bookPath); err != nil {
		_ = tx.Rollback()
		s.mu.Unlock()
		return err
	}
	for idx, q := range newQs {
		pos := q.Position
		if pos == 0 && idx > 0 {
			pos = idx
		}
		if _, err := tx.Exec(
			"INSERT INTO questions(book_id, id, title, answer, position) VALUES(?, ?, ?, ?, ?)",
			bookPath, q.ID, q.Title, q.Answer, pos,
		); err != nil {
			_ = tx.Rollback()
			s.mu.Unlock()
			return err
		}
	}
	_, _ = tx.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookPath)
	if err := tx.Commit(); err != nil {
		s.mu.Unlock()
		return err
	}
	s.mu.Unlock()

	oldByID := make(map[string]Question, len(oldQs))
	for _, q := range oldQs {
		oldByID[q.ID] = q
	}
	newByID := make(map[string]Question, len(newQs))
	for _, q := range newQs {
		newByID[q.ID] = q
	}
	for _, q := range newQs {
		if _, existed := oldByID[q.ID]; !existed {
			s.appendActivityLog("ADD", prefix+"/"+q.Title)
		}
	}
	for _, q := range oldQs {
		if _, stillExists := newByID[q.ID]; !stillExists {
			s.appendActivityLog("DELETE", prefix+"/"+q.Title)
		}
	}
	return nil
}

// ------------------------------------------------------------------ visuals

func parseVisualMeta(fileName string) (title, kind string, assigned int) {
	lower := strings.ToLower(fileName)
	kind = "html"
	if strings.HasSuffix(lower, ".json") {
		kind = "json"
	}
	assigned = 1
	matches := regexp.MustCompile(`^0*(\d+)`).FindStringSubmatch(fileName)
	if len(matches) > 1 {
		if parsed, err := strconv.Atoi(matches[1]); err == nil && parsed >= 1 {
			assigned = parsed
		}
	}
	title = strings.TrimSuffix(fileName, filepath.Ext(fileName))
	title = regexp.MustCompile(`^[0-9._\-\s]+`).ReplaceAllString(title, "")
	if title == "" {
		title = "Simulation"
	}
	return title, kind, assigned
}

func (s *VaultService) SaveVisual(bookPath, fileName, content string) error {
	title, kind, assigned := parseVisualMeta(fileName)
	ts := nowMillis()

	s.mu.Lock()
	var existing string
	err := s.db.QueryRow(
		"SELECT file_name FROM visuals WHERE book_id = ? AND file_name = ?",
		bookPath, fileName,
	).Scan(&existing)
	isNew := err != nil

	if _, err := s.db.Exec(
		`INSERT INTO visuals(book_id, file_name, title, kind, assigned_chapter, content, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(book_id, file_name) DO UPDATE SET
		   title = excluded.title,
		   kind = excluded.kind,
		   assigned_chapter = excluded.assigned_chapter,
		   content = excluded.content,
		   updated_at = excluded.updated_at`,
		bookPath, fileName, title, kind, assigned, content, ts,
	); err != nil {
		s.mu.Unlock()
		return err
	}
	_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", ts, bookPath)
	prefix := s.bookLogPrefixLocked(bookPath)
	s.mu.Unlock()

	if isNew {
		s.appendActivityLog("ADD", prefix+"/"+fileName)
	}
	return nil
}

func (s *VaultService) DeleteVisual(bookPath, fileName string) error {
	s.mu.Lock()
	prefix := s.bookLogPrefixLocked(bookPath)
	_, err := s.db.Exec("DELETE FROM visuals WHERE book_id = ? AND file_name = ?", bookPath, fileName)
	if err == nil {
		_, _ = s.db.Exec("UPDATE books SET updated_at = ? WHERE id = ?", nowMillis(), bookPath)
	}
	s.mu.Unlock()
	if err != nil {
		return err
	}
	s.appendActivityLog("DELETE", prefix+"/"+fileName)
	return nil
}

// ------------------------------------------------------------------- export

// ExportVaultZip exports a self-contained SQLite backup snapshot (.db) via VACUUM INTO.
func (s *VaultService) ExportVaultZip() (string, error) {
	home, _ := os.UserHomeDir()
	outPath := filepath.Join(home, "Downloads", fmt.Sprintf("kepler-backup-%d.db", time.Now().Unix()))
	if err := s.SnapshotDB(outPath); err != nil {
		return "", err
	}
	return outPath, nil
}

// ------------------------------------------------------------------ helpers

func sniffImageMime(b []byte) string {
	switch {
	case len(b) >= 8 && b[0] == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G':
		return "image/png"
	case len(b) >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF:
		return "image/jpeg"
	case len(b) >= 12 && string(b[8:12]) == "WEBP":
		return "image/webp"
	case len(b) >= 6 && string(b[0:3]) == "GIF":
		return "image/gif"
	}
	headLen := len(b)
	if headLen > 1024 {
		headLen = 1024
	}
	head := strings.ToLower(strings.TrimSpace(string(b[:headLen])))
	if strings.HasPrefix(head, "<svg") || strings.HasPrefix(head, "<?xml") || strings.Contains(head, "<svg") {
		return "image/svg+xml"
	}
	return "image/png"
}

func decodeCoverData(raw string) ([]byte, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, false
	}
	if strings.HasPrefix(trimmed, "data:") {
		comma := strings.IndexByte(trimmed, ',')
		if comma == -1 {
			return nil, false
		}
		meta := strings.ToLower(trimmed[:comma])
		payload := trimmed[comma+1:]
		if strings.Contains(meta, ";base64") {
			decoded, err := base64.StdEncoding.DecodeString(payload)
			if err != nil {
				return nil, false
			}
			return decoded, true
		}
		if unescaped, err := url.PathUnescape(payload); err == nil {
			return []byte(unescaped), true
		}
		return []byte(payload), true
	}
	lower := strings.ToLower(trimmed)
	if strings.HasPrefix(lower, "<svg") || strings.HasPrefix(lower, "<?xml") ||
		(strings.Contains(lower, "<svg") && strings.Contains(lower, "</svg>")) {
		return []byte(trimmed), true
	}
	return nil, false
}

func naturalLess(a, b string) bool {
	re := regexp.MustCompile(`(\d+|\D+)`)
	aParts := re.FindAllString(a, -1)
	bParts := re.FindAllString(b, -1)
	for i := 0; i < len(aParts) && i < len(bParts); i++ {
		ap, bp := aParts[i], bParts[i]
		an, errA := strconv.ParseInt(ap, 10, 64)
		bn, errB := strconv.ParseInt(bp, 10, 64)
		if errA == nil && errB == nil {
			if an != bn {
				return an < bn
			}
		} else {
			cmp := strings.Compare(strings.ToLower(ap), strings.ToLower(bp))
			if cmp != 0 {
				return cmp < 0
			}
		}
	}
	return len(aParts) < len(bParts)
}

func cleanTitleFormatting(s string) string {
	s = strings.TrimSpace(s)
	s = regexp.MustCompile(`^#+\s*`).ReplaceAllString(s, "")
	s = regexp.MustCompile("^(\\*\\*|__|\\*|_|`)").ReplaceAllString(s, "")
	s = regexp.MustCompile("(\\*\\*|__|\\*|_|`)$").ReplaceAllString(s, "")
	s = regexp.MustCompile(`\[([^\]]+)\]\([^)]+\)`).ReplaceAllString(s, "$1")
	return strings.TrimSpace(s)
}

func extractTitle(content string, fileName string, fallbackIndex int) string {
	lines := strings.Split(content, "\n")
	for _, l := range lines {
		l = strings.TrimSpace(l)
		if l == "" || strings.HasPrefix(l, "---") {
			continue
		}
		title := cleanTitleFormatting(l)
		if title != "" {
			return title
		}
	}
	clean := strings.TrimSuffix(fileName, filepath.Ext(fileName))
	clean = regexp.MustCompile(`^[0-9._\-\s]+`).ReplaceAllString(clean, "")
	if clean == "" {
		return fmt.Sprintf("Chapter %d", fallbackIndex+1)
	}
	return strings.ReplaceAll(clean, "_", " ")
}

func randomHex(bytes int) string {
	b := make([]byte, bytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
