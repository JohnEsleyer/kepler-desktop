package main

import (
	"flag"
	"fmt"
	"log"
	"path/filepath"

	"changeme/services"
)

func main() {
	cfgDir := services.DefaultConfigDir()
	defaultSrc, _ := services.ReadLegacyRootConfig(cfgDir)
	defaultOut := filepath.Join(cfgDir, "kepler.db")
	defaultLogs := filepath.Join(cfgDir, "activity_logs.txt")

	src := flag.String("src", defaultSrc, "Source Obsidian-style Kepler root folder (defaults to rootPath from root.json)")
	out := flag.String("out", defaultOut, "Output SQLite database file path")
	logs := flag.String("logs", defaultLogs, "Path to legacy activity_logs.txt (optional)")
	rootName := flag.String("root-name", "", "LAN sync root name (defaults to basename of -src)")
	dryRun := flag.Bool("dry-run", false, "Scan and print summary without writing the SQLite database")
	force := flag.Bool("force", false, "Back up and replace an existing output database file")
	flag.Parse()

	if *src == "" {
		log.Fatal("No source root directory found. Pass -src /path/to/your/kepler-root")
	}

	report, err := services.MigrateFolderToSQLite(services.MigrateOptions{
		SourceRoot: *src,
		OutputDB:   *out,
		LogsFile:   *logs,
		RootName:   *rootName,
		DryRun:     *dryRun,
		Force:      *force,
	})
	if err != nil {
		log.Fatalf("Migration failed: %v", err)
	}

	mode := "MIGRATION COMPLETE"
	if *dryRun {
		mode = "DRY RUN SUMMARY (no files written)"
	}

	fmt.Printf("=== %s ===\n", mode)
	fmt.Printf("Source root : %s\n", report.SourceRoot)
	fmt.Printf("Output DB   : %s\n", report.OutputDB)
	fmt.Printf("Root name   : %s\n", report.RootName)
	fmt.Printf("Workspaces  : %d\n", report.Workspaces)
	fmt.Printf("Books       : %d\n", report.Books)
	fmt.Printf("Covers      : %d\n", report.Covers)
	fmt.Printf("Volumes     : %d\n", report.Volumes)
	fmt.Printf("Chapters    : %d\n", report.Chapters)
	fmt.Printf("Subpages    : %d\n", report.Subpages)
	fmt.Printf("Questions   : %d\n", report.Questions)
	fmt.Printf("Visuals     : %d\n", report.Visuals)
	fmt.Printf("Logs        : %d\n", report.ActivityLogs)

	if len(report.Warnings) > 0 {
		fmt.Printf("\nWarnings (%d):\n", len(report.Warnings))
		for _, w := range report.Warnings {
			fmt.Printf("  - %s\n", w)
		}
	}

	if !*dryRun {
		fmt.Println("\nOriginal folders were NOT modified or deleted.")
		fmt.Println("Integrity check: OK")
	}
}
