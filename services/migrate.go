package services

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type MigrateOptions struct {
	SourceRoot string
	OutputDB   string
	LogsFile   string
	RootName   string
	DryRun     bool
	Force      bool
}

type MigrateReport struct {
	SourceRoot   string
	OutputDB     string
	RootName     string
	Workspaces   int
	Books        int
	Covers       int
	Volumes      int
	Chapters     int
	Subpages     int
	Questions    int
	Visuals      int
	ActivityLogs int
	Warnings     []string
}

type legacyRootConfig struct {
	RootPath        string `json:"rootPath"`
	ActiveWorkspace string `json:"activeWorkspace"`
}

// DefaultConfigDir returns the desktop Kepler config directory (<UserConfigDir>/Kepler).
func DefaultConfigDir() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	return filepath.Join(dir, "Kepler")
}

// ReadLegacyRootConfig reads root.json from the Obsidian-based desktop setup.
func ReadLegacyRootConfig(configDir string) (rootPath, activeWorkspace string) {
	data, err := os.ReadFile(filepath.Join(configDir, "root.json"))
	if err != nil {
		return "", ""
	}
	var cfg legacyRootConfig
	if json.Unmarshal(data, &cfg) != nil {
		return "", ""
	}
	return strings.TrimSpace(cfg.RootPath), strings.TrimSpace(cfg.ActiveWorkspace)
}

func listDirectSubdirsSorted(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() && !strings.HasPrefix(e.Name(), ".") {
			names = append(names, e.Name())
		}
	}
	sort.Slice(names, func(i, j int) bool {
		return naturalLess(strings.ToLower(names[i]), strings.ToLower(names[j]))
	})
	out := make([]string, 0, len(names))
	for _, n := range names {
		out = append(out, filepath.Join(dir, n))
	}
	return out
}

// MigrateFolderToSQLite migrates an Obsidian-style Kepler root folder into a single SQLite DB file.
// The source folder is never modified or deleted.
func MigrateFolderToSQLite(opts MigrateOptions) (*MigrateReport, error) {
	srcRoot := filepath.Clean(strings.TrimSpace(opts.SourceRoot))
	if srcRoot == "" {
		return nil, fmt.Errorf("source root directory is required")
	}
	info, err := os.Stat(srcRoot)
	if err != nil || !info.IsDir() {
		return nil, fmt.Errorf("source root directory does not exist or is not a folder: %s", srcRoot)
	}

	rootName := strings.TrimSpace(opts.RootName)
	if rootName == "" {
		rootName = filepath.Base(srcRoot)
	}
	outDB := filepath.Clean(strings.TrimSpace(opts.OutputDB))
	if outDB == "" {
		return nil, fmt.Errorf("output database path is required")
	}

	report := &MigrateReport{
		SourceRoot: srcRoot,
		OutputDB:   outDB,
		RootName:   rootName,
	}

	_, legacyActiveWS := ReadLegacyRootConfig(DefaultConfigDir())

	type migVisual struct {
		fileName, title, kind, content string
		assigned                       int
	}
	type migSubpage struct {
		id, fileName, title, content string
	}
	type migChapter struct {
		id, fileName, title, content string
		position, volume             int
	}
	type migBook struct {
		meta      BookMeta
		coverBlob []byte
		coverMime string
		viewsJSON string
		volumes   []BookVolume
		chapters  []migChapter
		subpages  []migSubpage
		questions []Question
		visuals   []migVisual
	}
	type migWorkspace struct {
		id, name string
		position int
		books    []migBook
	}

	wsPaths := listDirectSubdirsSorted(srcRoot)
	workspaces := make([]migWorkspace, 0, len(wsPaths))
	usedBookIDs := make(map[string]bool)
	activeWSID := ""

	tsNow := nowMillis()

	for wsIdx, wsPath := range wsPaths {
		wsName := filepath.Base(wsPath)
		wsID := "ws-" + randomHex(4)
		if legacyActiveWS != "" && strings.EqualFold(filepath.Clean(legacyActiveWS), filepath.Clean(wsPath)) {
			activeWSID = wsID
		}

		mw := migWorkspace{
			id:       wsID,
			name:     wsName,
			position: wsIdx,
		}

		bookEntries, err := os.ReadDir(wsPath)
		if err != nil {
			report.Warnings = append(report.Warnings, fmt.Sprintf("could not read workspace %q: %v", wsName, err))
			continue
		}

		for _, d := range bookEntries {
			if !d.IsDir() || strings.HasPrefix(d.Name(), ".") {
				continue
			}
			bookDir := filepath.Join(wsPath, d.Name())
			metaFile := filepath.Join(bookDir, "book.json")

			var meta BookMeta
			rawMeta, readErr := os.ReadFile(metaFile)
			if readErr == nil {
				if err := json.Unmarshal(rawMeta, &meta); err != nil {
					report.Warnings = append(report.Warnings, fmt.Sprintf("malformed book.json in %s/%s: %v (using defaults)", wsName, d.Name(), err))
				}
			}

			if strings.TrimSpace(meta.ID) == "" {
				meta.ID = "book-" + randomHex(4)
			}
			if usedBookIDs[meta.ID] {
				newID := fmt.Sprintf("%s-%s", meta.ID, randomHex(2))
				report.Warnings = append(report.Warnings, fmt.Sprintf("duplicate book id %q in %s/%s; reassigned to %q", meta.ID, wsName, d.Name(), newID))
				meta.ID = newID
			}
			usedBookIDs[meta.ID] = true

			if strings.TrimSpace(meta.Title) == "" {
				meta.Title = d.Name()
			}
			if strings.TrimSpace(meta.CoverPreset) == "" {
				meta.CoverPreset = "celestial"
			}
			if len(meta.Tags) == 0 {
				meta.Tags = []string{"General"}
			}
			if readErr != nil {
				meta.ShowTitleOnCover = true
				meta.CreatedAt = tsNow
				meta.UpdatedAt = tsNow
			}
			if meta.CreatedAt == 0 {
				meta.CreatedAt = tsNow
			}
			if meta.UpdatedAt == 0 {
				meta.UpdatedAt = meta.CreatedAt
			}

			viewsJSON := "{}"
			if len(meta.ChapterDefaultViews) > 0 {
				if enc, err := json.Marshal(meta.ChapterDefaultViews); err == nil {
					viewsJSON = string(enc)
				}
			}

			// Cover: prefer book.cover, then referenced filename, then legacy cover.*, then inline data/svg.
			var coverBlob []byte
			var coverMime string
			candidates := []string{"book.cover"}
			if meta.CoverImage != nil && *meta.CoverImage != "" && !strings.HasPrefix(*meta.CoverImage, "data:") {
				candidates = append([]string{*meta.CoverImage}, candidates...)
			}
			candidates = append(candidates, "cover.png", "cover.jpg", "cover.jpeg", "cover.webp", "cover.gif")
			for _, fn := range candidates {
				if data, err := os.ReadFile(filepath.Join(bookDir, fn)); err == nil && len(data) > 0 {
					coverBlob = data
					coverMime = sniffImageMime(data)
					break
				}
			}
			if len(coverBlob) == 0 && meta.CoverImage != nil && *meta.CoverImage != "" {
				if raw, ok := decodeCoverData(*meta.CoverImage); ok && len(raw) > 0 {
					coverBlob = raw
					coverMime = sniffImageMime(raw)
				}
			}

			resolvedVols := NormalizeVolumes(meta.Volumes, meta.ChapterVolumes)

			// Chapters: chapters/*.md or fallback to book root *.md
			chaptersDir := filepath.Join(bookDir, "chapters")
			chSourceDir := chaptersDir
			chEntries, _ := os.ReadDir(chaptersDir)
			mdNames := make([]string, 0)
			for _, f := range chEntries {
				if !f.IsDir() && strings.HasSuffix(strings.ToLower(f.Name()), ".md") {
					mdNames = append(mdNames, f.Name())
				}
			}
			if len(mdNames) == 0 {
				rootEntries, _ := os.ReadDir(bookDir)
				for _, r := range rootEntries {
					if !r.IsDir() && strings.HasSuffix(strings.ToLower(r.Name()), ".md") {
						mdNames = append(mdNames, r.Name())
					}
				}
				if len(mdNames) > 0 {
					chSourceDir = bookDir
					report.Warnings = append(report.Warnings, fmt.Sprintf("migrating %d legacy root chapter(s) from %s/%s", len(mdNames), wsName, d.Name()))
				}
			}
			sort.Slice(mdNames, func(i, j int) bool {
				return naturalLess(mdNames[i], mdNames[j])
			})

			chapters := make([]migChapter, 0, len(mdNames))
			for idx, fn := range mdNames {
				contentBytes, _ := os.ReadFile(filepath.Join(chSourceDir, fn))
				content := string(contentBytes)
				idPart := strings.TrimSuffix(fn, ".md")
				chapters = append(chapters, migChapter{
					id:       fmt.Sprintf("ch-%s-%s", meta.ID, idPart),
					fileName: fn,
					title:    extractTitle(content, fn, idx),
					content:  content,
					position: idx,
					volume:   resolveChapterVolume(meta.ID, fn, resolvedVols, meta.ChapterVolumes),
				})
			}

			// Subpages
			subpagesDir := filepath.Join(bookDir, "subpages")
			spEntries, _ := os.ReadDir(subpagesDir)
			subpages := make([]migSubpage, 0)
			for _, sf := range spEntries {
				if sf.IsDir() || !strings.HasSuffix(strings.ToLower(sf.Name()), ".md") {
					continue
				}
				contentBytes, _ := os.ReadFile(filepath.Join(subpagesDir, sf.Name()))
				content := string(contentBytes)
				spID := strings.TrimSuffix(sf.Name(), ".md")
				subpages = append(subpages, migSubpage{
					id:       spID,
					fileName: sf.Name(),
					title:    extractTitle(content, sf.Name(), 0),
					content:  content,
				})
			}

			// Questions
			var questions []Question
			if rawQ, err := os.ReadFile(filepath.Join(bookDir, "questions.json")); err == nil {
				if err := json.Unmarshal(rawQ, &questions); err != nil {
					report.Warnings = append(report.Warnings, fmt.Sprintf("malformed questions.json in %s/%s: %v", wsName, d.Name(), err))
				}
			}

			// Visuals
			visualsDir := filepath.Join(bookDir, "visuals")
			visEntries, _ := os.ReadDir(visualsDir)
			visuals := make([]migVisual, 0)
			for _, vf := range visEntries {
				if vf.IsDir() {
					continue
				}
				contentBytes, _ := os.ReadFile(filepath.Join(visualsDir, vf.Name()))
				title, kind, assigned := parseVisualMeta(vf.Name())
				visuals = append(visuals, migVisual{
					fileName: vf.Name(),
					title:    title,
					kind:     kind,
					assigned: assigned,
					content:  string(contentBytes),
				})
			}

			mb := migBook{
				meta:      meta,
				coverBlob: coverBlob,
				coverMime: coverMime,
				viewsJSON: viewsJSON,
				volumes:   resolvedVols,
				chapters:  chapters,
				subpages:  subpages,
				questions: questions,
				visuals:   visuals,
			}
			mw.books = append(mw.books, mb)

			report.Books++
			if len(coverBlob) > 0 {
				report.Covers++
			}
			report.Volumes += len(resolvedVols)
			report.Chapters += len(chapters)
			report.Subpages += len(subpages)
			report.Questions += len(questions)
			report.Visuals += len(visuals)
		}

		workspaces = append(workspaces, mw)
		report.Workspaces++
	}

	if activeWSID == "" && len(workspaces) > 0 {
		activeWSID = workspaces[0].id
	}

	// Activity logs
	type migLog struct{ action, target string }
	var logs []migLog
	if strings.TrimSpace(opts.LogsFile) != "" {
		if raw, err := os.ReadFile(opts.LogsFile); err == nil {
			for _, line := range strings.Split(strings.ReplaceAll(string(raw), "\r\n", "\n"), "\n") {
				trimmed := strings.TrimSpace(line)
				if strings.HasPrefix(trimmed, "- ADD - ") {
					logs = append(logs, migLog{"ADD", strings.TrimSpace(strings.TrimPrefix(trimmed, "- ADD - "))})
				} else if strings.HasPrefix(trimmed, "- DELETE - ") {
					logs = append(logs, migLog{"DELETE", strings.TrimSpace(strings.TrimPrefix(trimmed, "- DELETE - "))})
				}
			}
		}
	}
	report.ActivityLogs = len(logs)

	if opts.DryRun {
		return report, nil
	}

	// Prepare output DB file safely.
	if _, err := os.Stat(outDB); err == nil {
		if !opts.Force {
			return nil, fmt.Errorf("output database already exists: %s (use -force to back it up and replace it)", outDB)
		}
		backup := fmt.Sprintf("%s.bak-%d", outDB, tsNow)
		if err := os.Rename(outDB, backup); err != nil {
			return nil, fmt.Errorf("backup existing db: %w", err)
		}
		removeSQLiteSidecars(outDB)
	}

	db, err := openSQLiteDB(outDB)
	if err != nil {
		return nil, err
	}
	defer db.Close()

	tx, err := db.Begin()
	if err != nil {
		return nil, err
	}

	putSetting := func(k, v string) error {
		_, e := tx.Exec(
			`INSERT INTO settings(key, value) VALUES(?, ?)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
			k, v,
		)
		return e
	}
	if err := putSetting("root_name", rootName); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := putSetting("active_workspace_id", activeWSID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := putSetting("migrated_from_dir", srcRoot); err != nil {
		_ = tx.Rollback()
		return nil, err
	}

	for _, ws := range workspaces {
		if _, err := tx.Exec(
			"INSERT INTO workspaces(id, name, position, created_at, updated_at) VALUES(?, ?, ?, ?, ?)",
			ws.id, ws.name, ws.position, tsNow, tsNow,
		); err != nil {
			_ = tx.Rollback()
			return nil, fmt.Errorf("insert workspace %q: %w", ws.name, err)
		}

		for _, b := range ws.books {
			tagsJSON, _ := json.Marshal(b.meta.Tags)
			showTitle := 0
			if b.meta.ShowTitleOnCover {
				showTitle = 1
			}
			isPinned := 0
			if b.meta.IsPinned {
				isPinned = 1
			}
			var mimePtr *string
			if b.coverMime != "" {
				m := b.coverMime
				mimePtr = &m
			}

			if _, err := tx.Exec(
				`INSERT INTO books(id, workspace_id, title, description, cover_preset, cover_blob, cover_mime,
				                   show_title_on_cover, tags_json, is_pinned, created_at, updated_at, last_opened_at, chapter_default_views_json)
				 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				b.meta.ID, ws.id, b.meta.Title, b.meta.Description, b.meta.CoverPreset,
				b.coverBlob, mimePtr, showTitle, string(tagsJSON), isPinned,
				b.meta.CreatedAt, b.meta.UpdatedAt, b.meta.LastOpenedAt, b.viewsJSON,
			); err != nil {
				_ = tx.Rollback()
				return nil, fmt.Errorf("insert book %q: %w", b.meta.Title, err)
			}

			for _, v := range b.volumes {
				if _, err := tx.Exec(
					"INSERT OR IGNORE INTO volumes(book_id, number, title) VALUES(?, ?, ?)",
					b.meta.ID, v.Number, v.Title,
				); err != nil {
					_ = tx.Rollback()
					return nil, err
				}
			}

			for _, ch := range b.chapters {
				if _, err := tx.Exec(
					`INSERT INTO chapters(book_id, file_name, id, title, content, position, volume, updated_at)
					 VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
					b.meta.ID, ch.fileName, ch.id, ch.title, ch.content, ch.position, ch.volume, b.meta.UpdatedAt,
				); err != nil {
					_ = tx.Rollback()
					return nil, fmt.Errorf("insert chapter %q: %w", ch.fileName, err)
				}
			}

			for _, sp := range b.subpages {
				if _, err := tx.Exec(
					`INSERT INTO subpages(book_id, id, file_name, title, content, updated_at)
					 VALUES(?, ?, ?, ?, ?, ?)`,
					b.meta.ID, sp.id, sp.fileName, sp.title, sp.content, b.meta.UpdatedAt,
				); err != nil {
					_ = tx.Rollback()
					return nil, fmt.Errorf("insert subpage %q: %w", sp.id, err)
				}
			}

			seenQ := make(map[string]bool)
			for idx, q := range b.questions {
				qID := strings.TrimSpace(q.ID)
				if qID == "" || seenQ[qID] {
					qID = fmt.Sprintf("q-%s-%d", randomHex(3), idx)
				}
				seenQ[qID] = true
				if _, err := tx.Exec(
					"INSERT INTO questions(book_id, id, title, answer, position) VALUES(?, ?, ?, ?, ?)",
					b.meta.ID, qID, q.Title, q.Answer, q.Position,
				); err != nil {
					_ = tx.Rollback()
					return nil, fmt.Errorf("insert question %q: %w", qID, err)
				}
			}

			for _, vis := range b.visuals {
				if _, err := tx.Exec(
					`INSERT INTO visuals(book_id, file_name, title, kind, assigned_chapter, content, updated_at)
					 VALUES(?, ?, ?, ?, ?, ?, ?)`,
					b.meta.ID, vis.fileName, vis.title, vis.kind, vis.assigned, vis.content, b.meta.UpdatedAt,
				); err != nil {
					_ = tx.Rollback()
					return nil, fmt.Errorf("insert visual %q: %w", vis.fileName, err)
				}
			}
		}
	}

	for _, l := range logs {
		if _, err := tx.Exec(
			"INSERT INTO activity_logs(action, target_path, created_at) VALUES(?, ?, ?)",
			l.action, l.target, tsNow,
		); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("commit migration transaction: %w", err)
	}

	var check string
	if err := db.QueryRow("PRAGMA integrity_check;").Scan(&check); err != nil || !strings.EqualFold(strings.TrimSpace(check), "ok") {
		return nil, fmt.Errorf("post-migration integrity check failed: %v (%s)", err, check)
	}

	return report, nil
}
