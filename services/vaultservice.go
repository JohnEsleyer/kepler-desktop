package services

import (
	"archive/zip"
	"crypto/rand"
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

type VaultService struct {
	app             *application.App
	rootPath        string   // root directory; every non-hidden subfolder is a workspace
	activePath      string   // active workspace (direct subfolder of rootPath)
	savedWorkspaces []string // legacy workspaces.json entries (migration only)
	configDir       string
	mu              sync.RWMutex
	appMu           sync.RWMutex
	logMu           sync.Mutex
}

func NewVaultService() *VaultService {
	vs := &VaultService{
		savedWorkspaces: make([]string, 0),
	}
	vs.initDefaultVault()
	return vs
}

func (s *VaultService) SetApp(app *application.App) {
	s.appMu.Lock()
	s.app = app
	s.appMu.Unlock()
}

func (s *VaultService) GetActiveVault() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.activePath
}

func samePath(a, b string) bool {
	cleanA := filepath.Clean(strings.TrimSpace(a))
	cleanB := filepath.Clean(strings.TrimSpace(b))
	if cleanA == cleanB {
		return true
	}
	return strings.EqualFold(cleanA, cleanB)
}

func (s *VaultService) initDefaultVault() {
	configDir, err := os.UserConfigDir()
	if err != nil {
		configDir = os.TempDir()
	}
	s.configDir = filepath.Join(configDir, "Kepler")
	_ = os.MkdirAll(s.configDir, 0755)

	oldWsFile := filepath.Join(configDir, "EsperApp", "workspaces.json")
	newWsFile := filepath.Join(s.configDir, "workspaces.json")
	if _, err := os.Stat(newWsFile); os.IsNotExist(err) {
		if data, err := os.ReadFile(oldWsFile); err == nil {
			_ = os.WriteFile(newWsFile, data, 0644)
		}
	}

	s.loadRootConfig()
	if s.rootPath == "" {
		// One-time migration from the legacy explicit workspace list.
		if s.loadWorkspacesList(); len(s.savedWorkspaces) > 0 {
			first := filepath.Clean(s.savedWorkspaces[0])
			if _, err := os.Stat(filepath.Join(first, "book.json")); err == nil {
				s.rootPath = filepath.Dir(first)
				s.activePath = first
			} else {
				s.rootPath = first
				s.activePath = ""
			}
			s.persistRootConfig()
		}
	}
	if s.rootPath != "" {
		if info, err := os.Stat(s.rootPath); err != nil || !info.IsDir() {
			s.rootPath = ""
			s.activePath = ""
		}
	}
	if s.rootPath != "" && s.activePath == "" {
		s.activePath = firstWorkspaceUnder(s.rootPath)
	}

	// Auto-migrate legacy covers (cover.png -> book.cover) in the default
	// ~/Documents/001-Kepler data root if it exists.
	go s.migrateLegacyWorkspaceCovers()
}

type rootConfig struct {
	RootPath        string `json:"rootPath"`
	ActiveWorkspace string `json:"activeWorkspace"`
}

func (s *VaultService) rootConfigPath() string {
	return filepath.Join(s.configDir, "root.json")
}

func (s *VaultService) loadRootConfig() {
	data, err := os.ReadFile(s.rootConfigPath())
	if err != nil {
		return
	}
	var cfg rootConfig
	if json.Unmarshal(data, &cfg) != nil {
		return
	}
	if cfg.RootPath != "" {
		s.rootPath = filepath.Clean(cfg.RootPath)
	}
	if cfg.ActiveWorkspace != "" {
		s.activePath = filepath.Clean(cfg.ActiveWorkspace)
	}
}

func (s *VaultService) persistRootConfig() {
	cfg := rootConfig{RootPath: s.rootPath, ActiveWorkspace: s.activePath}
	data, _ := json.MarshalIndent(cfg, "", "  ")
	_ = os.WriteFile(s.rootConfigPath(), data, 0644)
}

// ------------------------------------------------------------- activity logs

func (s *VaultService) activityLogPath() string {
	return filepath.Join(s.configDir, "activity_logs.txt")
}

func (s *VaultService) bookLogPrefix(bookPath string) string {
	wsName := filepath.Base(filepath.Dir(bookPath))
	bookTitle := filepath.Base(bookPath)
	if raw, err := os.ReadFile(filepath.Join(bookPath, "book.json")); err == nil {
		var meta BookMeta
		if json.Unmarshal(raw, &meta) == nil && strings.TrimSpace(meta.Title) != "" {
			bookTitle = strings.TrimSpace(meta.Title)
		}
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

	line := fmt.Sprintf("- %s - %s", action, cleanPath)

	s.logMu.Lock()
	logPath := s.activityLogPath()
	_ = os.MkdirAll(filepath.Dir(logPath), 0755)
	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644)
	if err == nil {
		_, _ = f.WriteString(line + "\n")
		_ = f.Close()
	}
	s.logMu.Unlock()

	s.appMu.RLock()
	app := s.app
	s.appMu.RUnlock()
	if app != nil {
		app.Event.Emit("activity:logged", line)
	}
}

// GetActivityLogs returns the plain-text activity log, oldest first.
func (s *VaultService) GetActivityLogs() ([]string, error) {
	s.logMu.Lock()
	defer s.logMu.Unlock()

	data, err := os.ReadFile(s.activityLogPath())
	if err != nil {
		if os.IsNotExist(err) {
			return []string{}, nil
		}
		return nil, err
	}

	rawLines := strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
	lines := make([]string, 0, len(rawLines))
	for _, l := range rawLines {
		if strings.TrimSpace(l) != "" {
			lines = append(lines, l)
		}
	}
	return lines, nil
}

// ClearActivityLogs removes all recorded activity log entries.
func (s *VaultService) ClearActivityLogs() error {
	s.logMu.Lock()
	defer s.logMu.Unlock()

	err := os.Remove(s.activityLogPath())
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

// workspacePathUnderRoot validates that candidate is a direct, non-hidden
// child folder of rootPath (strictly relative to the root).
func workspacePathUnderRoot(root, candidate string) (string, bool) {
	if root == "" || candidate == "" {
		return "", false
	}
	rootClean := filepath.Clean(root)
	candClean := filepath.Clean(candidate)
	rel, err := filepath.Rel(rootClean, candClean)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", false
	}
	if strings.ContainsAny(rel, `/\`) || strings.HasPrefix(rel, ".") {
		return "", false
	}
	return filepath.Join(rootClean, rel), true
}

// listWorkspacesUnderRoot returns every non-hidden direct subfolder of root
// sorted naturally.
func listWorkspacesUnderRoot(root string) []string {
	entries, err := os.ReadDir(root)
	if err != nil {
		return []string{}
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() && !strings.HasPrefix(e.Name(), ".") {
			names = append(names, e.Name())
		}
	}
	sort.Slice(names, func(i, j int) bool { return naturalLess(strings.ToLower(names[i]), strings.ToLower(names[j])) })
	out := make([]string, 0, len(names))
	for _, n := range names {
		out = append(out, filepath.Join(root, n))
	}
	return out
}

func firstWorkspaceUnder(root string) string {
	list := listWorkspacesUnderRoot(root)
	if len(list) > 0 {
		return list[0]
	}
	return ""
}

func (s *VaultService) migrateLegacyWorkspaceCovers() {
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	targetDir := filepath.Join(home, "Documents", "001-Kepler")
	if info, err := os.Stat(targetDir); err == nil && info.IsDir() {
		s.migrateCoversInDir(targetDir)
	}
}

// migrateCoversInDir walks a directory tree and migrates every notebook folder
// found (a directory containing book.json) from legacy cover files to the
// canonical book.cover file. Workspaces may nest books one or more levels deep.
func (s *VaultService) migrateCoversInDir(dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		child := filepath.Join(dir, entry.Name())
		if _, err := os.Stat(filepath.Join(child, "book.json")); err == nil {
			s.migrateBookCovers(child)
		} else {
			s.migrateCoversInDir(child)
		}
	}
}

func (s *VaultService) migrateBookCovers(bookDir string) {
	legacyCovers := []string{"cover.png", "cover.jpg", "cover.jpeg", "cover.webp", "cover.gif"}
	newPath := filepath.Join(bookDir, "book.cover")
	migrated := false
	for _, legacy := range legacyCovers {
		oldPath := filepath.Join(bookDir, legacy)
		if _, err := os.Stat(oldPath); err == nil {
			if _, err := os.Stat(newPath); os.IsNotExist(err) {
				_ = os.Rename(oldPath, newPath)
			} else {
				_ = os.Remove(oldPath)
			}
			migrated = true
		}
	}
	if !migrated {
		return
	}
	metaPath := filepath.Join(bookDir, "book.json")
	data, err := os.ReadFile(metaPath)
	if err != nil {
		return
	}
	var meta BookMeta
	if err := json.Unmarshal(data, &meta); err == nil {
		coverName := "book.cover"
		meta.CoverImage = &coverName
		updated, _ := json.MarshalIndent(meta, "", "  ")
		_ = os.WriteFile(metaPath, updated, 0644)
	}
}

// sniffImageMime detects the image MIME type from magic bytes so extensionless
// book.cover files render with the correct data URI type.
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

// decodeCoverData decodes base64 data URIs, UTF-8/URL-encoded SVG data URIs,
// or raw SVG markup into raw file bytes for extensionless book.cover storage.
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

type workspacesConfig struct {
	Active     string   `json:"active"`
	Workspaces []string `json:"workspaces"`
}

func (s *VaultService) loadWorkspacesList() {
	wsFile := filepath.Join(s.configDir, "workspaces.json")
	data, err := os.ReadFile(wsFile)
	if err != nil {
		return
	}
	var cfg workspacesConfig
	if err := json.Unmarshal(data, &cfg); err == nil && len(cfg.Workspaces) > 0 {
		seen := make(map[string]bool)
		for _, ws := range cfg.Workspaces {
			clean := filepath.Clean(strings.TrimSpace(ws))
			if clean == "" || clean == "." || seen[clean] || strings.Contains(clean, "EsperVault") {
				continue
			}
			seen[clean] = true
			s.savedWorkspaces = append(s.savedWorkspaces, clean)
		}
		if cfg.Active != "" {
			cleanActive := filepath.Clean(strings.TrimSpace(cfg.Active))
			if _, statErr := os.Stat(cleanActive); statErr == nil {
				s.activePath = cleanActive
			}
		}
		return
	}
	var raw []string
	if err := json.Unmarshal(data, &raw); err != nil {
		return
	}
	seen := make(map[string]bool)
	for _, ws := range raw {
		clean := filepath.Clean(strings.TrimSpace(ws))
		if clean == "" || clean == "." || seen[clean] || strings.Contains(clean, "EsperVault") {
			continue
		}
		seen[clean] = true
		s.savedWorkspaces = append(s.savedWorkspaces, clean)
	}
}
func (s *VaultService) persistWorkspacesList() {
	s.persistRootConfig()
}
func normalizeWorkspacePath(targetPath string) (string, error) {
	targetPath = strings.TrimSpace(targetPath)
	targetPath = strings.Trim(targetPath, `"'`)
	if targetPath == "" {
		return "", fmt.Errorf("empty workspace path")
	}

	if targetPath == "~" || strings.HasPrefix(targetPath, "~/") {
		home, err := os.UserHomeDir()
		if err == nil {
			if targetPath == "~" {
				targetPath = home
			} else {
				targetPath = filepath.Join(home, targetPath[2:])
			}
		}
	}

	abs, err := filepath.Abs(targetPath)
	if err != nil {
		return "", err
	}
	return filepath.Clean(abs), nil
}

func (s *VaultService) OpenTerminalPath(targetPath string) string {
	abs, err := normalizeWorkspacePath(targetPath)
	if err != nil {
		return s.GetActiveVault()
	}
	_ = os.MkdirAll(abs, 0755)

	s.mu.Lock()
	// A path pointing at a notebook folder or an existing workspace under a
	// root is treated as that workspace; otherwise it becomes the root.
	if _, statErr := os.Stat(filepath.Join(abs, "book.json")); statErr == nil {
		s.rootPath = filepath.Dir(abs)
		s.activePath = abs
	} else if s.rootPath != "" {
		if ws, ok := workspacePathUnderRoot(s.rootPath, abs); ok {
			s.activePath = ws
		} else if info, e := os.Stat(abs); e == nil && info.IsDir() {
			s.rootPath = abs
			s.activePath = firstWorkspaceUnder(abs)
		}
	} else {
		s.rootPath = abs
		s.activePath = firstWorkspaceUnder(abs)
	}
	s.persistRootConfig()
	active := s.activePath
	s.mu.Unlock()

	if s.app != nil {
		s.app.Event.Emit("workspace:opened", active)
	}
	return active
}

// GetRootDirectory returns the configured root directory.
func (s *VaultService) GetRootDirectory() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.rootPath
}

// GetRootName returns the basename of the configured root directory.
func (s *VaultService) GetRootName() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.rootPath == "" {
		return ""
	}
	return filepath.Base(s.rootPath)
}

// SetRootDirectory sets (and creates if needed) the root directory. Every
// non-hidden subfolder under it is automatically a workspace.
func (s *VaultService) SetRootDirectory(dir string) (*VaultScanResult, error) {
	abs, err := normalizeWorkspacePath(dir)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(abs, 0755); err != nil {
		return nil, fmt.Errorf("failed to create root directory: %w", err)
	}
	if info, err := os.Stat(abs); err != nil || !info.IsDir() {
		return nil, fmt.Errorf("root path is not a directory")
	}
	s.mu.Lock()
	s.rootPath = abs
	// Keep active workspace if it is still under the new root; otherwise pick
	// the first available workspace.
	if ws, ok := workspacePathUnderRoot(abs, s.activePath); ok {
		if info, err := os.Stat(ws); err == nil && info.IsDir() {
			s.activePath = ws
		} else {
			s.activePath = firstWorkspaceUnder(abs)
		}
	} else {
		s.activePath = firstWorkspaceUnder(abs)
	}
	s.persistRootConfig()
	s.mu.Unlock()
	return s.ScanVault()
}

func (s *VaultService) ChooseRootFolder() (string, error) {
	s.mu.RLock()
	app := s.app
	root := s.rootPath
	s.mu.RUnlock()
	if app == nil {
		return root, fmt.Errorf("app not initialized")
	}
	dialog := app.Dialog.OpenFile().
		SetTitle("Select Kepler Root Directory").
		CanChooseDirectories(true).
		CanChooseFiles(false)
	dir, err := dialog.PromptForSingleSelection()
	if err != nil || dir == "" {
		return root, err
	}
	if _, err := s.SetRootDirectory(dir); err != nil {
		return root, err
	}
	if s.app != nil {
		s.app.Event.Emit("root:changed", filepath.Clean(dir))
	}
	return filepath.Clean(dir), nil
}

func (s *VaultService) ChooseVaultFolder() (string, error) {
	s.mu.RLock()
	app := s.app
	active := s.activePath
	s.mu.RUnlock()
	if app == nil {
		return active, fmt.Errorf("app not initialized")
	}
	dialog := app.Dialog.OpenFile().
		SetTitle("Select Kepler Workspace Folder").
		CanChooseDirectories(true).
		CanChooseFiles(false)
	dir, err := dialog.PromptForSingleSelection()
	if err != nil || dir == "" {
		return active, err
	}
	clean := filepath.Clean(dir)
	s.mu.Lock()
	if root := s.rootPath; root != "" {
		if ws, ok := workspacePathUnderRoot(root, clean); ok {
			s.activePath = ws
			s.persistRootConfig()
			s.mu.Unlock()
			return ws, nil
		}
	}
	// Outside root: treat chosen folder as a new root directory.
	s.mu.Unlock()
	if _, err := s.SetRootDirectory(clean); err != nil {
		return active, err
	}
	return clean, nil
}

// CreateWorkspace creates a new workspace folder directly under the root.
// A root directory must be selected first.
func (s *VaultService) CreateWorkspace(name string) (*VaultScanResult, error) {
	cleanName := strings.TrimSpace(name)
	cleanName = regexp.MustCompile(`[\\/:*?"<>|]+`).ReplaceAllString(cleanName, "_")
	if cleanName == "" || cleanName == "." || cleanName == ".." || strings.HasPrefix(cleanName, ".") {
		return nil, fmt.Errorf("invalid workspace name")
	}
	s.mu.Lock()
	root := s.rootPath
	if root == "" {
		s.mu.Unlock()
		return nil, fmt.Errorf("select a root directory before creating a workspace")
	}
	dir := filepath.Join(root, cleanName)
	if err := os.MkdirAll(dir, 0755); err != nil {
		s.mu.Unlock()
		return nil, fmt.Errorf("failed to create workspace: %w", err)
	}
	s.activePath = dir
	s.persistRootConfig()
	s.mu.Unlock()
	s.appendActivityLog("ADD", cleanName)
	return s.ScanVault()
}

// DeleteWorkspace permanently removes a workspace folder under the root.
func (s *VaultService) DeleteWorkspace(dir string) (*VaultScanResult, error) {
	s.mu.Lock()
	cleanTarget, ok := workspacePathUnderRoot(s.rootPath, dir)
	if !ok {
		s.mu.Unlock()
		return nil, fmt.Errorf("workspace must be a subfolder of the root directory")
	}
	if err := os.RemoveAll(cleanTarget); err != nil {
		s.mu.Unlock()
		return nil, fmt.Errorf("failed to delete workspace directory: %w", err)
	}
	if samePath(s.activePath, cleanTarget) {
		s.activePath = firstWorkspaceUnder(s.rootPath)
	}
	s.persistRootConfig()
	s.mu.Unlock()
	s.appendActivityLog("DELETE", filepath.Base(cleanTarget))
	return s.ScanVault()
}

func (s *VaultService) SwitchWorkspace(dir string) (*VaultScanResult, error) {
	clean := filepath.Clean(dir)
	s.mu.Lock()
	ws, ok := workspacePathUnderRoot(s.rootPath, clean)
	if !ok {
		s.mu.Unlock()
		return nil, fmt.Errorf("workspace must be a subfolder of the root directory")
	}
	if info, err := os.Stat(ws); err != nil || !info.IsDir() {
		s.mu.Unlock()
		return nil, fmt.Errorf("workspace does not exist: %s", ws)
	}
	s.activePath = ws
	s.persistRootConfig()
	s.mu.Unlock()
	return s.ScanVault()
}

// CloseWorkspace is retained for compatibility; under the root-directory
// model all subfolders are always visible, so closing only switches away.
func (s *VaultService) CloseWorkspace(dir string) (*VaultScanResult, error) {
	clean := filepath.Clean(dir)
	s.mu.Lock()
	if samePath(s.activePath, clean) {
		s.mu.Unlock()
		return s.ScanVault()
	}
	s.mu.Unlock()
	return s.ScanVault()
}

func (s *VaultService) ScanVault() (*VaultScanResult, error) {
	s.mu.RLock()
	rootPath := s.rootPath
	vaultRoot := s.activePath
	s.mu.RUnlock()

	rootName := ""
	if rootPath != "" {
		rootName = filepath.Base(rootPath)
	}

	// Every non-hidden direct subfolder of the root directory is a workspace.
	workspacePaths := []string{}
	if rootPath != "" {
		workspacePaths = listWorkspacesUnderRoot(rootPath)
	}
	wsEntries := make([]WorkspaceEntry, 0, len(workspacePaths))
	for _, clean := range workspacePaths {
		count := 0
		if subDirs, e := os.ReadDir(clean); e == nil {
			for _, sub := range subDirs {
				if sub.IsDir() && !strings.HasPrefix(sub.Name(), ".") {
					count++
				}
			}
		}
		wsEntries = append(wsEntries, WorkspaceEntry{
			Path:      clean,
			Name:      filepath.Base(clean),
			BookCount: count,
		})
	}

	// Ensure the active workspace is still a valid workspace under root;
	// otherwise fall back to the first available workspace.
	s.mu.Lock()
	rootPath = s.rootPath
	if ws, ok := workspacePathUnderRoot(rootPath, s.activePath); ok {
		if info, err := os.Stat(ws); err == nil && info.IsDir() {
			if !samePath(s.activePath, ws) {
				s.activePath = ws
				s.persistRootConfig()
			}
			vaultRoot = ws
		} else {
			s.activePath = firstWorkspaceUnder(rootPath)
			vaultRoot = s.activePath
			s.persistRootConfig()
		}
	} else {
		s.activePath = firstWorkspaceUnder(rootPath)
		vaultRoot = s.activePath
		s.persistRootConfig()
	}
	s.mu.Unlock()

	if vaultRoot == "" {
		return &VaultScanResult{
			VaultPath:       "",
			RootPath:        rootPath,
			RootName:        rootName,
			Books:           []Book{},
			Tags:            []string{},
			Workspaces:      wsEntries,
			ActiveWorkspace: "",
		}, nil
	}

	dirEntries, err := os.ReadDir(vaultRoot)
	if err != nil {
		return &VaultScanResult{
			VaultPath:       vaultRoot,
			RootPath:        rootPath,
			RootName:        rootName,
			Books:           []Book{},
			Tags:            []string{},
			Workspaces:      wsEntries,
			ActiveWorkspace: vaultRoot,
		}, nil
	}

	books := []Book{}
	allTags := make(map[string]bool)

	for _, d := range dirEntries {
		if !d.IsDir() || strings.HasPrefix(d.Name(), ".") {
			continue
		}

		bookDir := filepath.Join(vaultRoot, d.Name())
		metaFile := filepath.Join(bookDir, "book.json")

		var meta BookMeta
		rawMeta, err := os.ReadFile(metaFile)
		if err == nil {
			_ = json.Unmarshal(rawMeta, &meta)
		}

		if meta.ID == "" {
			meta.ID = "book-" + randomHex(4)
		}
		if meta.Title == "" {
			meta.Title = d.Name()
		}
		if meta.CoverPreset == "" {
			meta.CoverPreset = "celestial"
		}
		if len(meta.Tags) == 0 {
			meta.Tags = []string{"General"}
		}
		for _, t := range meta.Tags {
			allTags[t] = true
		}

		if err != nil {
			meta.ShowTitleOnCover = true
			meta.CreatedAt = time.Now().UnixMilli()
			meta.UpdatedAt = time.Now().UnixMilli()
			updated, _ := json.MarshalIndent(meta, "", "  ")
			_ = os.WriteFile(metaFile, updated, 0644)
		}

		// Check for book.cover (or any legacy cover filename) and convert to a
		// Data URI using magic-byte sniffing, since book.cover is extensionless.
		coverFileCandidates := []string{"book.cover"}
		if meta.CoverImage != nil && *meta.CoverImage != "" && !strings.HasPrefix(*meta.CoverImage, "data:") {
			coverFileCandidates = append([]string{*meta.CoverImage}, coverFileCandidates...)
		}
		coverFound := false
		for _, cfn := range coverFileCandidates {
			coverFilePath := filepath.Join(bookDir, cfn)
			if bData, readErr := os.ReadFile(coverFilePath); readErr == nil {
				dataUri := fmt.Sprintf("data:%s;base64,%s", sniffImageMime(bData), base64.StdEncoding.EncodeToString(bData))
				meta.CoverImage = &dataUri
				coverFound = true
				break
			}
		}
		if !coverFound {
			meta.CoverImage = nil
		}

		chaptersDir := filepath.Join(bookDir, "chapters")
		subpagesDir := filepath.Join(bookDir, "subpages")
		visualsDir := filepath.Join(bookDir, "visuals")
		_ = os.MkdirAll(chaptersDir, 0755)
		_ = os.MkdirAll(subpagesDir, 0755)
		_ = os.MkdirAll(visualsDir, 0755)

		chEntries, _ := os.ReadDir(chaptersDir)
		chSourceDir := chaptersDir
		if len(chEntries) == 0 {
			rootMd, _ := os.ReadDir(bookDir)
			hasRootMd := false
			for _, r := range rootMd {
				if !r.IsDir() && strings.HasSuffix(strings.ToLower(r.Name()), ".md") {
					hasRootMd = true
					break
				}
			}
			if hasRootMd {
				chSourceDir = bookDir
				chEntries = rootMd
			}
		}

		mdNames := []string{}
		for _, f := range chEntries {
			if !f.IsDir() && strings.HasSuffix(strings.ToLower(f.Name()), ".md") {
				mdNames = append(mdNames, f.Name())
			}
		}
		sort.Slice(mdNames, func(i, j int) bool {
			return naturalLess(mdNames[i], mdNames[j])
		})

		chapters := []Chapter{}
		for idx, fn := range mdNames {
			content, _ := os.ReadFile(filepath.Join(chSourceDir, fn))
			strContent := string(content)
			idPart := strings.TrimSuffix(fn, ".md")
			chapters = append(chapters, Chapter{
				ID:       fmt.Sprintf("ch-%s-%s", meta.ID, idPart),
				BookID:   meta.ID,
				FileName: fn,
				Title:    extractTitle(strContent, fn, idx),
				Content:  strContent,
				Position: idx,
			})
		}

		subpages := []Subpage{}
		spEntries, _ := os.ReadDir(subpagesDir)
		for _, sf := range spEntries {
			if !sf.IsDir() && strings.HasSuffix(strings.ToLower(sf.Name()), ".md") {
				content, _ := os.ReadFile(filepath.Join(subpagesDir, sf.Name()))
				strContent := string(content)
				spID := strings.TrimSuffix(sf.Name(), ".md")
				subpages = append(subpages, Subpage{
					ID:       spID,
					BookID:   filepath.Base(bookDir),
					FileName: sf.Name(),
					Title:    extractTitle(strContent, sf.Name(), 0),
					Content:  strContent,
				})
			}
		}

		questions := []Question{}
		rawQ, err := os.ReadFile(filepath.Join(bookDir, "questions.json"))
		if err == nil {
			_ = json.Unmarshal(rawQ, &questions)
		}

		visuals := []Visual{}
		visEntries, _ := os.ReadDir(visualsDir)
		for _, vf := range visEntries {
			if vf.IsDir() {
				continue
			}
			lower := strings.ToLower(vf.Name())
			kind := "html"
			if strings.HasSuffix(lower, ".json") {
				kind = "json"
			}
			content, _ := os.ReadFile(filepath.Join(visualsDir, vf.Name()))
			assigned := 1
			matches := regexp.MustCompile(`^0*(\d+)`).FindStringSubmatch(vf.Name())
			if len(matches) > 1 {
				if parsed, e := strconv.Atoi(matches[1]); e == nil {
					assigned = parsed
				}
			}

			title := strings.TrimSuffix(vf.Name(), filepath.Ext(vf.Name()))
			title = regexp.MustCompile(`^[0-9._\-\s]+`).ReplaceAllString(title, "")
			if title == "" {
				title = "Simulation"
			}

			visuals = append(visuals, Visual{
				FileName:   vf.Name(),
				Title:      title,
				Kind:       kind,
				AssignedCh: assigned,
				Content:    string(content),
			})
		}

		books = append(books, Book{
			Meta:      meta,
			Path:      bookDir,
			Chapters:  chapters,
			Subpages:  subpages,
			Questions: questions,
			Visuals:   visuals,
		})
	}

	sort.SliceStable(books, func(i, j int) bool {
		return books[i].Meta.CreatedAt > books[j].Meta.CreatedAt
	})

	tagsList := make([]string, 0, len(allTags))
	for t := range allTags {
		tagsList = append(tagsList, t)
	}
	sort.Strings(tagsList)

	return &VaultScanResult{
		VaultPath:       vaultRoot,
		RootPath:        rootPath,
		RootName:        rootName,
		Books:           books,
		Tags:            tagsList,
		Workspaces:      wsEntries,
		ActiveWorkspace: vaultRoot,
	}, nil
}

// ListRootNotebooks returns a lightweight index of all notebooks across every
// workspace under the active root directory for the Ctrl+Shift+P palette.
func (s *VaultService) ListRootNotebooks() ([]RootBookEntry, error) {
	s.mu.RLock()
	rootPath := s.rootPath
	s.mu.RUnlock()
	if rootPath == "" {
		return []RootBookEntry{}, nil
	}

	wsPaths := listWorkspacesUnderRoot(rootPath)
	results := make([]RootBookEntry, 0)
	for _, wsPath := range wsPaths {
		wsName := filepath.Base(wsPath)
		entries, err := os.ReadDir(wsPath)
		if err != nil {
			continue
		}
		for _, d := range entries {
			if !d.IsDir() || strings.HasPrefix(d.Name(), ".") {
				continue
			}
			bookDir := filepath.Join(wsPath, d.Name())
			meta := BookMeta{Title: d.Name()}
			if raw, err := os.ReadFile(filepath.Join(bookDir, "book.json")); err == nil {
				_ = json.Unmarshal(raw, &meta)
			}
			if meta.ID == "" {
				meta.ID = "book-" + d.Name()
			}
			if meta.Title == "" {
				meta.Title = d.Name()
			}
			if meta.Tags == nil {
				meta.Tags = []string{}
			}
			chCount := 0
			if chEntries, err := os.ReadDir(filepath.Join(bookDir, "chapters")); err == nil {
				for _, ce := range chEntries {
					if !ce.IsDir() && strings.HasSuffix(strings.ToLower(ce.Name()), ".md") {
						chCount++
					}
				}
			}
			if chCount == 0 {
				if rootEntries, err := os.ReadDir(bookDir); err == nil {
					for _, re := range rootEntries {
						if !re.IsDir() && strings.HasSuffix(strings.ToLower(re.Name()), ".md") {
							chCount++
						}
					}
				}
			}
			results = append(results, RootBookEntry{
				ID:            meta.ID,
				Title:         meta.Title,
				Description:   meta.Description,
				Tags:          meta.Tags,
				WorkspaceName: wsName,
				WorkspacePath: wsPath,
				BookPath:      bookDir,
				ChapterCount:  chCount,
			})
		}
	}

	sort.SliceStable(results, func(i, j int) bool {
		if results[i].WorkspaceName != results[j].WorkspaceName {
			return naturalLess(strings.ToLower(results[i].WorkspaceName), strings.ToLower(results[j].WorkspaceName))
		}
		return naturalLess(strings.ToLower(results[i].Title), strings.ToLower(results[j].Title))
	})
	return results, nil
}

// TouchBookOpened records the last-opened timestamp in book.json.
func (s *VaultService) TouchBookOpened(bookPath string) error {
	metaFile := filepath.Join(bookPath, "book.json")
	raw, err := os.ReadFile(metaFile)
	if err != nil {
		return err
	}
	var meta BookMeta
	if err := json.Unmarshal(raw, &meta); err != nil {
		return err
	}
	meta.LastOpenedAt = time.Now().UnixMilli()
	data, err := json.MarshalIndent(meta, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(metaFile, data, 0644)
}

// SetChapterDefaultView persists the default view mode for a chapter in
// book.json (chapterDefaultViews[fileName]).
func (s *VaultService) SetChapterDefaultView(bookPath, fileName, view string) error {
	switch view {
	case "editor_full", "split", "companion_full":
	default:
		return fmt.Errorf("invalid chapter view: %s", view)
	}
	metaFile := filepath.Join(bookPath, "book.json")
	raw, err := os.ReadFile(metaFile)
	if err != nil {
		return err
	}
	var meta BookMeta
	if err := json.Unmarshal(raw, &meta); err != nil {
		return err
	}
	if meta.ChapterDefaultViews == nil {
		meta.ChapterDefaultViews = map[string]string{}
	}
	meta.ChapterDefaultViews[fileName] = view
	meta.UpdatedAt = time.Now().UnixMilli()
	data, err := json.MarshalIndent(meta, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(metaFile, data, 0644)
}

// ReloadAfterSync revalidates the root/active workspace after a LAN transfer
// has atomically replaced the root directory contents.
func (s *VaultService) ReloadAfterSync() *VaultScanResult {
	s.mu.Lock()
	if s.rootPath != "" {
		if info, err := os.Stat(s.rootPath); err != nil || !info.IsDir() {
			s.rootPath = ""
			s.activePath = ""
		} else if ws, ok := workspacePathUnderRoot(s.rootPath, s.activePath); !ok || ws == "" {
			s.activePath = firstWorkspaceUnder(s.rootPath)
		} else if info, err := os.Stat(ws); err != nil || !info.IsDir() {
			s.activePath = firstWorkspaceUnder(s.rootPath)
		} else {
			s.activePath = ws
		}
	}
	s.persistRootConfig()
	s.mu.Unlock()
	res, _ := s.ScanVault()
	if s.app != nil {
		s.app.Event.Emit("vault:refreshed", res)
	}
	return res
}

func (s *VaultService) UpdateBookMeta(bookPath string, meta BookMeta) error {
	metaFile := filepath.Join(bookPath, "book.json")
	meta.UpdatedAt = time.Now().UnixMilli()

	if meta.CoverImage != nil && *meta.CoverImage != "" {
		if rawDecoded, ok := decodeCoverData(*meta.CoverImage); ok {
			// Always store covers as the extensionless book.cover so the
			// Android gallery/MediaScanner never indexes notebook folders.
			coverFileName := "book.cover"
			_ = os.WriteFile(filepath.Join(bookPath, coverFileName), rawDecoded, 0644)
			meta.CoverImage = &coverFileName
		}
	}

	data, err := json.MarshalIndent(meta, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(metaFile, data, 0644)
}

func (s *VaultService) CreateBook(title, description, tags, preset string, showTitleOnCover bool, coverDataUri string) (string, error) {
	s.mu.RLock()
	root := s.activePath
	hasRoot := s.rootPath != ""
	s.mu.RUnlock()

	if !hasRoot {
		return "", fmt.Errorf("select a root directory before creating notebooks")
	}
	if root == "" {
		return "", fmt.Errorf("create or select a workspace under the root before creating notebooks")
	}

	safeTitle := regexp.MustCompile(`[\\/:*?"<>|]+`).ReplaceAllString(title, "_")
	bookDir := filepath.Join(root, safeTitle)
	chaptersDir := filepath.Join(bookDir, "chapters")
	subpagesDir := filepath.Join(bookDir, "subpages")
	visualsDir := filepath.Join(bookDir, "visuals")

	_ = os.MkdirAll(chaptersDir, 0755)
	_ = os.MkdirAll(subpagesDir, 0755)
	_ = os.MkdirAll(visualsDir, 0755)

	tagList := strings.Split(tags, ",")
	for i := range tagList {
		tagList[i] = strings.TrimSpace(tagList[i])
	}

	var coverImageFile *string
	if coverDataUri != "" {
		if rawDecoded, ok := decodeCoverData(coverDataUri); ok {
			fn := "book.cover"
			if writeErr := os.WriteFile(filepath.Join(bookDir, fn), rawDecoded, 0644); writeErr == nil {
				coverImageFile = &fn
			}
		}
	}

	meta := BookMeta{
		ID:               "book-" + randomHex(4),
		Title:            title,
		Description:      description,
		CoverPreset:      preset,
		CoverImage:       coverImageFile,
		ShowTitleOnCover: showTitleOnCover,
		Tags:             tagList,
		CreatedAt:        time.Now().UnixMilli(),
		UpdatedAt:        time.Now().UnixMilli(),
	}

	data, _ := json.MarshalIndent(meta, "", "  ")
	_ = os.WriteFile(filepath.Join(bookDir, "book.json"), data, 0644)

	chID := "ch-" + randomHex(3)
	safeIntro := regexp.MustCompile(`[\\/:*?"<>| ]+`).ReplaceAllString(title, "_")
	fileName := fmt.Sprintf("01_%s_%s.md", chID, safeIntro)
	ch1 := fmt.Sprintf("# %s\n\nWelcome to your new interactive notebook.", title)
	_ = os.WriteFile(filepath.Join(chaptersDir, fileName), []byte(ch1), 0644)

	s.appendActivityLog("ADD", filepath.Base(root)+"/"+title)
	return bookDir, nil
}

func (s *VaultService) getChapterPath(bookPath, fileName string) string {
	candidate := filepath.Join(bookPath, "chapters", fileName)
	if _, err := os.Stat(candidate); err == nil {
		return candidate
	}
	rootCandidate := filepath.Join(bookPath, fileName)
	if _, err := os.Stat(rootCandidate); err == nil {
		return rootCandidate
	}
	_ = os.MkdirAll(filepath.Join(bookPath, "chapters"), 0755)
	return candidate
}

func (s *VaultService) SaveChapter(bookPath, fileName, content string) error {
	dest := s.getChapterPath(bookPath, fileName)
	return os.WriteFile(dest, []byte(content), 0644)
}

func (s *VaultService) CreateChapter(bookPath, title string) (string, error) {
	chaptersDir := filepath.Join(bookPath, "chapters")
	_ = os.MkdirAll(chaptersDir, 0755)

	entries, _ := os.ReadDir(chaptersDir)
	maxNum := 0
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".md") {
			matches := regexp.MustCompile(`^0*(\d+)`).FindStringSubmatch(e.Name())
			if len(matches) > 1 {
				if n, err := strconv.Atoi(matches[1]); err == nil && n > maxNum {
					maxNum = n
				}
			}
		}
	}
	nextNum := maxNum + 1
	chID := "ch-" + randomHex(3)
	safeTitle := regexp.MustCompile(`[\\/:*?"<>| ]+`).ReplaceAllString(title, "_")
	fileName := fmt.Sprintf("%02d_%s_%s.md", nextNum, chID, safeTitle)
	body := fmt.Sprintf("# %s\n\nWrite your thoughts, formulas, or code snippets here...", title)

	err := os.WriteFile(filepath.Join(chaptersDir, fileName), []byte(body), 0644)
	if err == nil {
		s.appendActivityLog("ADD", s.bookLogPrefix(bookPath)+"/"+title)
	}
	return fileName, err
}

func (s *VaultService) DeleteChapter(bookPath, fileName string) error {
	chFile := filepath.Join(bookPath, "chapters", fileName)
	rootFile := filepath.Join(bookPath, fileName)
	chapterTitle := extractTitle("", fileName, 0)
	if data, readErr := os.ReadFile(chFile); readErr == nil {
		chapterTitle = extractTitle(string(data), fileName, 0)
	} else if data, readErr := os.ReadFile(rootFile); readErr == nil {
		chapterTitle = extractTitle(string(data), fileName, 0)
	}
	prefix := s.bookLogPrefix(bookPath)
	err1 := os.Remove(chFile)
	err2 := os.Remove(rootFile)
	if err1 == nil || err2 == nil {
		s.appendActivityLog("DELETE", prefix+"/"+chapterTitle)
		return nil
	}
	return err1
}

func (s *VaultService) ReorderChapters(bookPath string, fileNames []string) error {
	chaptersDir := filepath.Join(bookPath, "chapters")
	_ = os.MkdirAll(chaptersDir, 0755)

	type renamePlan struct {
		oldPath string
		newPath string
	}
	var plans []renamePlan

	for idx, oldName := range fileNames {
		oldPath := s.getChapterPath(bookPath, oldName)
		if _, err := os.Stat(oldPath); err != nil {
			continue
		}
		// Strip any existing index prefix: e.g. "05_ch-1234_Title.md" -> "ch-1234_Title.md"
		stripped := regexp.MustCompile(`^0*\d+_?`).ReplaceAllString(oldName, "")
		newName := fmt.Sprintf("%02d_%s", idx+1, stripped)
		newPath := filepath.Join(chaptersDir, newName)
		plans = append(plans, renamePlan{oldPath: oldPath, newPath: newPath})
	}

	// Phase 1: Rename all files to unique temporary names
	timestamp := time.Now().UnixNano()
	for i, plan := range plans {
		tempPath := plan.oldPath + fmt.Sprintf(".reorder_tmp_%d_%d", timestamp, i)
		if err := os.Rename(plan.oldPath, tempPath); err == nil {
			plans[i].oldPath = tempPath
		}
	}

	// Phase 2: Move from temporary names to the final new paths
	for _, plan := range plans {
		_ = os.Rename(plan.oldPath, plan.newPath)
	}

	return nil
}

func (s *VaultService) CreateSubpage(bookPath, initialTitle string) (Subpage, error) {
	subpagesDir := filepath.Join(bookPath, "subpages")
	_ = os.MkdirAll(subpagesDir, 0755)

	id := "page-" + randomHex(4)
	fileName := id + ".md"
	title := strings.TrimSpace(initialTitle)
	if title == "" {
		title = "Untitled Page"
	}
	content := fmt.Sprintf("# %s\n\n", title)
	dest := filepath.Join(subpagesDir, fileName)
	err := os.WriteFile(dest, []byte(content), 0644)
	if err != nil {
		return Subpage{}, err
	}
	s.appendActivityLog("ADD", s.bookLogPrefix(bookPath)+"/"+title)

	return Subpage{
		ID:       id,
		BookID:   filepath.Base(bookPath),
		FileName: fileName,
		Title:    title,
		Content:  content,
	}, nil
}

func (s *VaultService) SaveSubpage(bookPath, subpageID, content string) error {
	subpagesDir := filepath.Join(bookPath, "subpages")
	_ = os.MkdirAll(subpagesDir, 0755)
	dest := filepath.Join(subpagesDir, subpageID+".md")
	return os.WriteFile(dest, []byte(content), 0644)
}

func (s *VaultService) GetSubpage(bookPath, subpageID string) (Subpage, error) {
	dest := filepath.Join(bookPath, "subpages", subpageID+".md")
	data, err := os.ReadFile(dest)
	if err != nil {
		return Subpage{}, err
	}
	strContent := string(data)
	return Subpage{
		ID:       subpageID,
		BookID:   filepath.Base(bookPath),
		FileName: subpageID + ".md",
		Title:    extractTitle(strContent, subpageID, 0),
		Content:  strContent,
	}, nil
}

func (s *VaultService) DeleteSubpage(bookPath, subpageID string) error {
	dest := filepath.Join(bookPath, "subpages", subpageID+".md")
	subTitle := subpageID
	if data, readErr := os.ReadFile(dest); readErr == nil {
		subTitle = extractTitle(string(data), subpageID, 0)
	}
	prefix := s.bookLogPrefix(bookPath)
	if err := os.Remove(dest); err != nil {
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
	root := s.activePath
	s.mu.RUnlock()

	if root == "" {
		return []OrphanSubpageResult{}, nil
	}

	dirEntries, err := os.ReadDir(root)
	if err != nil {
		return []OrphanSubpageResult{}, err
	}

	var allOrphans []OrphanSubpageResult

	for _, d := range dirEntries {
		if !d.IsDir() || strings.HasPrefix(d.Name(), ".") {
			continue
		}
		bookPath := filepath.Join(root, d.Name())
		orphans, err := s.ScanOrphanSubpages(bookPath)
		if err == nil && len(orphans) > 0 {
			for _, o := range orphans {
				allOrphans = append(allOrphans, OrphanSubpageResult{
					BookTitle: d.Name(),
					BookPath:  bookPath,
					Subpage:   o,
				})
			}
		}
	}
	return allOrphans, nil
}

func (s *VaultService) ScanOrphanSubpages(bookPath string) ([]Subpage, error) {
	subpagesDir := filepath.Join(bookPath, "subpages")
	chaptersDir := filepath.Join(bookPath, "chapters")

	spEntries, err := os.ReadDir(subpagesDir)
	if err != nil {
		return []Subpage{}, nil
	}

	var combinedText strings.Builder
	chEntries, _ := os.ReadDir(chaptersDir)
	for _, ce := range chEntries {
		if !ce.IsDir() && strings.HasSuffix(ce.Name(), ".md") {
			bytes, _ := os.ReadFile(filepath.Join(chaptersDir, ce.Name()))
			combinedText.Write(bytes)
			combinedText.WriteString("\n")
		}
	}

	rootEntries, _ := os.ReadDir(bookPath)
	for _, re := range rootEntries {
		if !re.IsDir() && strings.HasSuffix(re.Name(), ".md") {
			bytes, _ := os.ReadFile(filepath.Join(bookPath, re.Name()))
			combinedText.Write(bytes)
			combinedText.WriteString("\n")
		}
	}

	for _, sf := range spEntries {
		if !sf.IsDir() && strings.HasSuffix(sf.Name(), ".md") {
			bytes, _ := os.ReadFile(filepath.Join(subpagesDir, sf.Name()))
			combinedText.Write(bytes)
			combinedText.WriteString("\n")
		}
	}

	allRef := combinedText.String()
	orphans := []Subpage{}
	for _, sf := range spEntries {
		if sf.IsDir() || !strings.HasSuffix(sf.Name(), ".md") {
			continue
		}
		id := strings.TrimSuffix(sf.Name(), ".md")
		targetRef := "kepler-page://" + id
		if !strings.Contains(allRef, targetRef) {
			content, _ := os.ReadFile(filepath.Join(subpagesDir, sf.Name()))
			strContent := string(content)
			orphans = append(orphans, Subpage{
				ID:       id,
				BookID:   filepath.Base(bookPath),
				FileName: sf.Name(),
				Title:    extractTitle(strContent, sf.Name(), 0),
				Content:  strContent,
			})
		}
	}
	return orphans, nil
}

func (s *VaultService) SaveQuestions(bookPath string, questionsJSON string) error {
	dest := filepath.Join(bookPath, "questions.json")

	var oldQs, newQs []Question
	if oldRaw, err := os.ReadFile(dest); err == nil {
		_ = json.Unmarshal(oldRaw, &oldQs)
	}
	_ = json.Unmarshal([]byte(questionsJSON), &newQs)

	if err := os.WriteFile(dest, []byte(questionsJSON), 0644); err != nil {
		return err
	}

	oldByID := make(map[string]Question, len(oldQs))
	for _, q := range oldQs {
		oldByID[q.ID] = q
	}
	newByID := make(map[string]Question, len(newQs))
	for _, q := range newQs {
		newByID[q.ID] = q
	}

	prefix := s.bookLogPrefix(bookPath)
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

func (s *VaultService) SaveVisual(bookPath, fileName, content string) error {
	visDir := filepath.Join(bookPath, "visuals")
	_ = os.MkdirAll(visDir, 0755)
	dest := filepath.Join(visDir, fileName)
	_, statErr := os.Stat(dest)
	isNew := os.IsNotExist(statErr)
	if err := os.WriteFile(dest, []byte(content), 0644); err != nil {
		return err
	}
	if isNew {
		s.appendActivityLog("ADD", s.bookLogPrefix(bookPath)+"/"+fileName)
	}
	return nil
}

func (s *VaultService) DeleteVisual(bookPath, fileName string) error {
	if err := os.Remove(filepath.Join(bookPath, "visuals", fileName)); err != nil {
		return err
	}
	s.appendActivityLog("DELETE", s.bookLogPrefix(bookPath)+"/"+fileName)
	return nil
}

func (s *VaultService) DeleteBook(bookPath string) error {
	prefix := s.bookLogPrefix(bookPath)
	if err := os.RemoveAll(bookPath); err != nil {
		return err
	}
	s.appendActivityLog("DELETE", prefix)
	return nil
}

func (s *VaultService) ExportVaultZip() (string, error) {
	s.mu.RLock()
	root := s.rootPath
	if root == "" {
		root = s.activePath
	}
	s.mu.RUnlock()
	if root == "" {
		return "", fmt.Errorf("no root directory configured")
	}

	home, _ := os.UserHomeDir()
	outPath := filepath.Join(home, "Downloads", fmt.Sprintf("kepler-workspace-%d.zip", time.Now().Unix()))
	_ = os.MkdirAll(filepath.Dir(outPath), 0755)

	zipFile, err := os.Create(outPath)
	if err != nil {
		return "", err
	}
	defer zipFile.Close()

	w := zip.NewWriter(zipFile)
	defer w.Close()

	walker := func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return nil
		}
		rel, _ := filepath.Rel(root, path)
		f, err := w.Create(rel)
		if err != nil {
			return err
		}
		in, err := os.Open(path)
		if err != nil {
			return err
		}
		defer in.Close()
		_, err = io.Copy(f, in)
		return err
	}

	_ = filepath.Walk(root, walker)
	return outPath, nil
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
