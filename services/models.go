package services

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
)

// flexibleInt64 decodes JSON integer fields that may have been written as
// floating-point numbers or in scientific notation (e.g. 1.794569634072E12,
// as Gson on Android can produce), as well as quoted integers.
type flexibleInt64 int64

func (f *flexibleInt64) UnmarshalJSON(data []byte) error {
	s := strings.TrimSpace(string(data))
	if s == "" || s == "null" {
		*f = 0
		return nil
	}
	if len(s) >= 2 && s[0] == '"' && s[len(s)-1] == '"' {
		if unquoted, err := strconv.Unquote(s); err == nil {
			s = strings.TrimSpace(unquoted)
		}
	}
	if s == "" {
		*f = 0
		return nil
	}
	if i, err := strconv.ParseInt(s, 10, 64); err == nil {
		*f = flexibleInt64(i)
		return nil
	}
	if fl, err := strconv.ParseFloat(s, 64); err == nil && !math.IsNaN(fl) && !math.IsInf(fl, 0) {
		*f = flexibleInt64(math.Round(fl))
		return nil
	}
	return fmt.Errorf("invalid integer value %q", string(data))
}

type BookVolume struct {
	Number int    `json:"number"`
	Title  string `json:"title"`
}

func (m *BookMeta) UnmarshalJSON(data []byte) error {
	type bookVolumeAlias struct {
		Number flexibleInt64 `json:"number"`
		Title  string        `json:"title"`
	}
	type bookMetaAlias struct {
		ID                  string                   `json:"id"`
		Title               string                   `json:"title"`
		Description         string                   `json:"description"`
		CoverPreset         string                   `json:"coverPreset"`
		CoverImage          *string                  `json:"coverImage"`
		ShowTitleOnCover    bool                     `json:"showTitleOnCover"`
		Tags                []string                 `json:"tags"`
		IsPinned            bool                     `json:"isPinned"`
		CreatedAt           flexibleInt64            `json:"createdAt"`
		UpdatedAt           flexibleInt64            `json:"updatedAt"`
		LastOpenedAt        flexibleInt64            `json:"lastOpenedAt"`
		ChapterDefaultViews map[string]string        `json:"chapterDefaultViews"`
		Volumes             []bookVolumeAlias        `json:"volumes"`
		ChapterVolumes      map[string]flexibleInt64 `json:"chapterVolumes"`
	}
	var alias bookMetaAlias
	if err := json.Unmarshal(data, &alias); err != nil {
		return err
	}
	var vols []BookVolume
	if len(alias.Volumes) > 0 {
		vols = make([]BookVolume, 0, len(alias.Volumes))
		for _, v := range alias.Volumes {
			vols = append(vols, BookVolume{
				Number: int(v.Number),
				Title:  v.Title,
			})
		}
	}
	var chVols map[string]int
	if len(alias.ChapterVolumes) > 0 {
		chVols = make(map[string]int, len(alias.ChapterVolumes))
		for k, v := range alias.ChapterVolumes {
			if int(v) >= 1 {
				chVols[k] = int(v)
			}
		}
	}
	*m = BookMeta{
		ID:                  alias.ID,
		Title:               alias.Title,
		Description:         alias.Description,
		CoverPreset:         alias.CoverPreset,
		CoverImage:          alias.CoverImage,
		ShowTitleOnCover:    alias.ShowTitleOnCover,
		Tags:                alias.Tags,
		IsPinned:            alias.IsPinned,
		CreatedAt:           int64(alias.CreatedAt),
		UpdatedAt:           int64(alias.UpdatedAt),
		LastOpenedAt:        int64(alias.LastOpenedAt),
		ChapterDefaultViews: alias.ChapterDefaultViews,
		Volumes:             vols,
		ChapterVolumes:      chVols,
	}
	return nil
}

type BookMeta struct {
	ID                  string            `json:"id"`
	Title               string            `json:"title"`
	Description         string            `json:"description"`
	CoverPreset         string            `json:"coverPreset"`
	CoverImage          *string           `json:"coverImage"` // base64 data URL or relative path
	ShowTitleOnCover    bool              `json:"showTitleOnCover"`
	Tags                []string          `json:"tags"`
	IsPinned            bool              `json:"isPinned"`
	CreatedAt           int64             `json:"createdAt"`
	UpdatedAt           int64             `json:"updatedAt"`
	LastOpenedAt        int64             `json:"lastOpenedAt,omitempty"`
	ChapterDefaultViews map[string]string `json:"chapterDefaultViews,omitempty"`
	Volumes             []BookVolume      `json:"volumes,omitempty"`
	ChapterVolumes      map[string]int    `json:"chapterVolumes,omitempty"`
}

type Chapter struct {
	ID       string `json:"id"`
	BookID   string `json:"bookId"`
	FileName string `json:"fileName"`
	Title    string `json:"title"`
	Content  string `json:"content"`
	Position int    `json:"position"`
	Volume   int    `json:"volume"` // resolved at load time (>= 1)
}

type Subpage struct {
	ID       string `json:"id"`
	BookID   string `json:"bookId"`
	FileName string `json:"fileName"`
	Title    string `json:"title"`
	Content  string `json:"content"`
}

type Question struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Answer   string `json:"answer"`
	Position int    `json:"position"`
}

type Visual struct {
	FileName   string `json:"fileName"`
	Title      string `json:"title"`
	Kind       string `json:"kind"` // "html" | "json"
	AssignedCh int    `json:"assignedChapter"`
	Content    string `json:"content"`
}

type Book struct {
	Meta      BookMeta   `json:"meta"`
	Path      string     `json:"path"`
	Chapters  []Chapter  `json:"chapters"`
	Subpages  []Subpage  `json:"subpages"`
	Questions []Question `json:"questions"`
	Visuals   []Visual   `json:"visuals"`
}

type WorkspaceEntry struct {
	Path      string `json:"path"`
	Name      string `json:"name"`
	BookCount int    `json:"bookCount"`
}

type RootBookEntry struct {
	ID            string   `json:"id"`
	Title         string   `json:"title"`
	Description   string   `json:"description"`
	Tags          []string `json:"tags"`
	WorkspaceName string   `json:"workspaceName"`
	WorkspacePath string   `json:"workspacePath"`
	BookPath      string   `json:"bookPath"`
	ChapterCount  int      `json:"chapterCount"`
}

type PageTag struct {
	ID        string   `json:"id"`
	BookID    string   `json:"bookId"`
	ItemID    string   `json:"itemId"`
	ItemKind  string   `json:"itemKind"` // "chapter" | "subpage"
	Emoji     string   `json:"emoji"`
	Color     string   `json:"color"`
	Keywords  []string `json:"keywords"`
	Sentences []string `json:"sentences"`
	UpdatedAt int64    `json:"updatedAt"`
}

type RootSearchEntry struct {
	ID            string    `json:"id"`
	ShortID       string    `json:"shortId"`
	ItemKind      string    `json:"itemKind"` // "chapter" | "subpage"
	Title         string    `json:"title"`
	FileName      string    `json:"fileName"`
	ChapterIndex  int       `json:"chapterIndex"` // 0-based global index for chapters, -1 for subpages
	WorkspaceName string    `json:"workspaceName"`
	WorkspacePath string    `json:"workspacePath"`
	BookID        string    `json:"bookId"`
	BookPath      string    `json:"bookPath"`
	BookTitle     string    `json:"bookTitle"`
	VolumeNumber  int       `json:"volumeNumber"`
	VolumeTitle   string    `json:"volumeTitle"`
	Tags          []PageTag `json:"tags"`
}

type VaultScanResult struct {
	VaultPath       string           `json:"vaultPath"`
	RootPath        string           `json:"rootPath"`
	RootName        string           `json:"rootName"`
	Books           []Book           `json:"books"`
	Tags            []string         `json:"tags"`
	Workspaces      []WorkspaceEntry `json:"workspaces"`
	ActiveWorkspace string           `json:"activeWorkspace"`
}
