package services

import (
	"archive/zip"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
)

const backupFormatVersion = 2

type backupManifest struct {
	Format    string   `json:"format"`
	Version   int      `json:"version"`
	CreatedAt int64    `json:"createdAt"`
	Database  string   `json:"database"`
	Covers    []string `json:"covers,omitempty"`
}

func coverExtForMime(mime string) string {
	clean := strings.ToLower(strings.TrimSpace(strings.Split(mime, ";")[0]))
	switch clean {
	case "image/png":
		return ".png"
	case "image/jpeg", "image/jpg":
		return ".jpg"
	case "image/webp":
		return ".webp"
	case "image/gif":
		return ".gif"
	case "image/svg+xml":
		return ".svg"
	}
	return ".bin"
}

func coverMimeForExt(ext string) string {
	switch strings.ToLower(ext) {
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	case ".svg":
		return "image/svg+xml"
	}
	return ""
}

func writeZipBytes(zw *zip.Writer, name string, data []byte) error {
	w, err := zw.Create(name)
	if err != nil {
		return err
	}
	_, err = w.Write(data)
	return err
}

func writeZipFile(zw *zip.Writer, name, srcPath string) error {
	in, err := os.Open(srcPath)
	if err != nil {
		return err
	}
	defer in.Close()
	w, err := zw.Create(name)
	if err != nil {
		return err
	}
	_, err = io.Copy(w, in)
	return err
}

// createBackupZip writes a portable backup archive containing the complete
// SQLite database plus every cover image as a standalone file under covers/.
func createBackupZip(db *sql.DB, outPath string) error {
	if db == nil {
		return fmt.Errorf("database is not initialized")
	}
	if err := os.MkdirAll(filepath.Dir(outPath), 0755); err != nil {
		return err
	}
	tmpDir, err := os.MkdirTemp("", "kepler-backup-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmpDir)

	snapPath := filepath.Join(tmpDir, "kepler.db")
	if err := snapshotSQLiteDB(db, snapPath); err != nil {
		return err
	}

	snap, err := sql.Open("sqlite", snapPath)
	if err != nil {
		return fmt.Errorf("open snapshot for backup: %w", err)
	}
	defer snap.Close()

	type backupCover struct {
		name string
		data []byte
	}
	var covers []backupCover
	rows, err := snap.Query("SELECT id, cover_blob, cover_mime FROM books WHERE cover_blob IS NOT NULL AND length(cover_blob) > 0 ORDER BY id")
	if err != nil {
		return fmt.Errorf("read covers for backup: %w", err)
	}
	for rows.Next() {
		var id string
		var blob []byte
		var mime sql.NullString
		if err := rows.Scan(&id, &blob, &mime); err != nil {
			continue
		}
		if len(blob) == 0 {
			continue
		}
		m := strings.TrimSpace(mime.String)
		if m == "" {
			m = sniffImageMime(blob)
		}
		covers = append(covers, backupCover{
			name: "covers/" + id + coverExtForMime(m),
			data: blob,
		})
	}
	_ = rows.Close()

	outFile, err := os.Create(outPath)
	if err != nil {
		return err
	}
	zw := zip.NewWriter(outFile)
	manifest := backupManifest{
		Format:    "kepler-backup",
		Version:   backupFormatVersion,
		CreatedAt: time.Now().UnixMilli(),
		Database:  "kepler.db",
	}
	for _, c := range covers {
		manifest.Covers = append(manifest.Covers, c.name)
	}
	manifestBytes, _ := json.MarshalIndent(manifest, "", "  ")
	if err := writeZipBytes(zw, "manifest.json", manifestBytes); err != nil {
		_ = zw.Close()
		_ = outFile.Close()
		return err
	}
	if err := writeZipFile(zw, "kepler.db", snapPath); err != nil {
		_ = zw.Close()
		_ = outFile.Close()
		return err
	}
	for _, c := range covers {
		if err := writeZipBytes(zw, c.name, c.data); err != nil {
			_ = zw.Close()
			_ = outFile.Close()
			return err
		}
	}
	if err := zw.Close(); err != nil {
		_ = outFile.Close()
		return err
	}
	return outFile.Close()
}

func isZipFile(path string) (bool, error) {
	f, err := os.Open(path)
	if err != nil {
		return false, err
	}
	defer f.Close()
	buf := make([]byte, 4)
	n, err := io.ReadFull(f, buf)
	if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
		return false, err
	}
	return n >= 2 && buf[0] == 'P' && buf[1] == 'K', nil
}

func copyFileTo(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}

func applyBackupCovers(dbPath, coversDir string) error {
	entries, err := os.ReadDir(coversDir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return err
	}
	defer db.Close()
	_ = os.Chmod(dbPath, 0600)
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		bookID := strings.TrimSuffix(name, filepath.Ext(name))
		if strings.TrimSpace(bookID) == "" {
			continue
		}
		data, err := os.ReadFile(filepath.Join(coversDir, name))
		if err != nil || len(data) == 0 {
			continue
		}
		mime := coverMimeForExt(filepath.Ext(name))
		if mime == "" {
			mime = sniffImageMime(data)
		}
		_, _ = db.Exec(
			`UPDATE books SET cover_blob = ?, cover_mime = ?
			 WHERE id = ? AND (cover_blob IS NULL OR length(cover_blob) = 0)`,
			data, mime, bookID,
		)
	}
	return nil
}

// prepareBackupForRestore accepts either a .zip backup archive or a legacy raw
// .db snapshot. For zip archives it extracts the database and cover images to a
// temp directory, applies missing covers, and returns the extracted database path.
func prepareBackupForRestore(srcPath, tempParent string) (string, func(), error) {
	if err := os.MkdirAll(tempParent, 0755); err != nil {
		return "", nil, err
	}
	tempDir, err := os.MkdirTemp(tempParent, ".kepler-restore-*")
	if err != nil {
		return "", nil, err
	}
	cleanup := func() { _ = os.RemoveAll(tempDir) }

	zipped, err := isZipFile(srcPath)
	if err != nil {
		cleanup()
		return "", nil, err
	}
	if !zipped {
		dst := filepath.Join(tempDir, "kepler.db")
		if err := copyFileTo(srcPath, dst); err != nil {
			cleanup()
			return "", nil, err
		}
		return dst, cleanup, nil
	}

	zr, err := zip.OpenReader(srcPath)
	if err != nil {
		cleanup()
		return "", nil, fmt.Errorf("invalid backup archive: %w", err)
	}
	defer zr.Close()

	dbPath := ""
	coversDir := filepath.Join(tempDir, "covers")
	for _, f := range zr.File {
		rawName := strings.ReplaceAll(f.Name, "\\", "/")
		clean := path.Clean(rawName)
		if clean == "." || clean == ".." || strings.HasPrefix(clean, "../") || strings.HasPrefix(clean, "/") {
			cleanup()
			return "", nil, fmt.Errorf("unsafe path in backup archive: %s", f.Name)
		}
		dest := filepath.Join(tempDir, filepath.FromSlash(clean))
		rel, err := filepath.Rel(tempDir, dest)
		if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
			cleanup()
			return "", nil, fmt.Errorf("unsafe path in backup archive: %s", f.Name)
		}
		if f.FileInfo().IsDir() || strings.HasSuffix(rawName, "/") {
			if err := os.MkdirAll(dest, 0755); err != nil {
				cleanup()
				return "", nil, err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(dest), 0755); err != nil {
			cleanup()
			return "", nil, err
		}
		rc, err := f.Open()
		if err != nil {
			cleanup()
			return "", nil, err
		}
		out, err := os.Create(dest)
		if err != nil {
			rc.Close()
			cleanup()
			return "", nil, err
		}
		_, copyErr := io.Copy(out, rc)
		closeErr := out.Close()
		rc.Close()
		if copyErr != nil || closeErr != nil {
			cleanup()
			if copyErr != nil {
				return "", nil, copyErr
			}
			return "", nil, closeErr
		}
		base := filepath.Base(dest)
		if dbPath == "" && (base == "kepler.db" || strings.HasSuffix(strings.ToLower(base), ".db")) {
			dbPath = dest
		}
	}
	if dbPath == "" {
		cleanup()
		return "", nil, fmt.Errorf("backup archive does not contain a Kepler database file")
	}
	if err := applyBackupCovers(dbPath, coversDir); err != nil {
		cleanup()
		return "", nil, fmt.Errorf("process backup images: %w", err)
	}
	return dbPath, cleanup, nil
}
