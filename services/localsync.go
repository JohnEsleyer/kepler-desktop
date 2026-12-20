package services

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	LocalSyncDiscoveryPort = 53318
	LocalSyncHTTPPort      = 53319
	localSyncVersion       = "1.0"
)

// DeviceInfo describes a Kepler device visible on the local network.
type DeviceInfo struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Platform string `json:"platform"`
	RootName string `json:"rootName"`
	Address  string `json:"address"`
	Port     int    `json:"port"`
	Version  string `json:"version"`
}

// TransferResult reports the outcome of a LAN state transfer.
type TransferResult struct {
	Success        bool   `json:"success"`
	Message        string `json:"message"`
	TargetName     string `json:"targetName"`
	TargetRootName string `json:"targetRootName"`
	Files          int    `json:"files"`
	Bytes          int64  `json:"bytes"`
}

// TransferProgress is emitted on the "sync:progress" Wails event.
type TransferProgress struct {
	Phase   string `json:"phase"` // preparing | compressing | verifying | sending | extracting | done | error
	Percent int    `json:"percent"`
	Message string `json:"message"`
}

type LocalSyncService struct {
	vault     *VaultService
	deviceID  string
	startOnce sync.Once
	httpSrv   *http.Server
}

func NewLocalSyncService(vault *VaultService) *LocalSyncService {
	host, _ := os.Hostname()
	if host == "" {
		host = "Kepler Device"
	}
	ls := &LocalSyncService{
		vault:    vault,
		deviceID: fmt.Sprintf("%s-%d", host, time.Now().UnixNano()),
	}
	ls.start()
	return ls
}

func (l *LocalSyncService) emitProgress(phase string, percent int, message string) {
	if l.vault == nil || l.vault.app == nil {
		return
	}
	l.vault.app.Event.Emit("sync:progress", TransferProgress{
		Phase:   phase,
		Percent: percent,
		Message: message,
	})
}

func localDeviceName() string {
	host, err := os.Hostname()
	if err != nil || strings.TrimSpace(host) == "" {
		return "Kepler Device"
	}
	return host
}

func (l *LocalSyncService) localInfo() DeviceInfo {
	rootName := ""
	if l.vault != nil {
		rootName = l.vault.GetRootName()
	}
	return DeviceInfo{
		ID:       l.deviceID,
		Name:     localDeviceName(),
		Platform: runtime.GOOS + "/" + runtime.GOARCH,
		RootName: rootName,
		Port:     LocalSyncHTTPPort,
		Version:  localSyncVersion,
	}
}

// GetLocalInfo returns this device's identity and root name for LAN transfer.
func (l *LocalSyncService) GetLocalInfo() DeviceInfo {
	return l.localInfo()
}

func (l *LocalSyncService) start() {
	l.startOnce.Do(func() {
		go l.startDiscoveryResponder()
		go l.startHTTPServer()
	})
}

func (l *LocalSyncService) startDiscoveryResponder() {
	addr, err := net.ResolveUDPAddr("udp4", fmt.Sprintf(":%d", LocalSyncDiscoveryPort))
	if err != nil {
		return
	}
	conn, err := net.ListenUDP("udp4", addr)
	if err != nil {
		return
	}
	buf := make([]byte, 512)
	for {
		n, remote, err := conn.ReadFromUDP(buf)
		if err != nil {
			continue
		}
		if strings.TrimSpace(string(buf[:n])) != "KEPLER_DISCOVER_V1" {
			continue
		}
		info := l.localInfo()
		if ip := localIPForRemote(remote); ip != "" {
			info.Address = ip
		}
		payload, _ := json.Marshal(info)
		_, _ = conn.WriteToUDP(payload, remote)
	}
}

func localIPForRemote(remote *net.UDPAddr) string {
	if remote == nil {
		return ""
	}
	conn, err := net.DialTimeout("udp4", remote.IP.String()+":"+strconv.Itoa(LocalSyncDiscoveryPort), 300*time.Millisecond)
	if err != nil {
		return ""
	}
	defer conn.Close()
	if local, ok := conn.LocalAddr().(*net.UDPAddr); ok {
		return local.IP.String()
	}
	return ""
}

func (l *LocalSyncService) startHTTPServer() {
	mux := http.NewServeMux()
	mux.HandleFunc("/kepler/info", l.handleInfo)
	mux.HandleFunc("/kepler/transfer", l.handleTransfer)

	srv := &http.Server{
		Addr:              fmt.Sprintf(":%d", LocalSyncHTTPPort),
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}
	l.httpSrv = srv
	_ = srv.ListenAndServe()
}

func (l *LocalSyncService) handleInfo(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	info := l.localInfo()
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		info.Address = host
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(info)
}

func writeJSONError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "message": message})
}

func (l *LocalSyncService) handleTransfer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if l.vault == nil || l.vault.GetRootDirectory() == "" {
		writeJSONError(w, http.StatusConflict, "Receiver has no root directory configured. Select the same root directory name on both devices first.")
		return
	}
	rootPath := l.vault.GetRootDirectory()
	localRootName := filepath.Base(rootPath)
	senderRootName, err := url.QueryUnescape(r.Header.Get("X-Kepler-Root-Name"))
	if err != nil {
		senderRootName = r.Header.Get("X-Kepler-Root-Name")
	}
	senderRootName = strings.TrimSpace(senderRootName)
	if senderRootName == "" || senderRootName != strings.TrimSpace(localRootName) {
		msg := fmt.Sprintf("Root directory names do not match. Sender: \"%s\", Receiver: \"%s\". Both devices must use the same root directory name.", senderRootName, localRootName)
		writeJSONError(w, http.StatusConflict, msg)
		return
	}

	parentDir := filepath.Dir(rootPath)
	if err := os.MkdirAll(parentDir, 0755); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "cannot prepare receiver directory: "+err.Error())
		return
	}

	tempZip, err := os.CreateTemp(parentDir, ".kepler-transfer-*.zip")
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "cannot create temporary archive: "+err.Error())
		return
	}
	tempZipPath := tempZip.Name()
	defer os.Remove(tempZipPath)

	written, err := io.Copy(tempZip, r.Body)
	closeErr := tempZip.Close()
	if err != nil || closeErr != nil {
		writeJSONError(w, http.StatusBadRequest, "failed to receive archive")
		return
	}

	files, err := extractZipAtomically(tempZipPath, rootPath)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "failed to install received state: "+err.Error())
		return
	}

	l.vault.ReloadAfterSync()
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(TransferResult{
		Success:        true,
		Message:        "State received and replaced atomically.",
		Files:          files,
		Bytes:          written,
		TargetRootName: localRootName,
	})
}

// extractZipAtomically extracts zipPath into a sibling temp directory and then
// atomically swaps it into place at rootPath. Existing receiver data is erased
// and replaced by the sender's state. Guards against Zip Slip path traversal.
func extractZipAtomically(zipPath, rootPath string) (int, error) {
	parent := filepath.Dir(rootPath)
	stageDir, err := os.MkdirTemp(parent, ".kepler-sync-stage-*")
	if err != nil {
		return 0, err
	}
	cleanupStage := true
	defer func() {
		if cleanupStage {
			_ = os.RemoveAll(stageDir)
		}
	}()

	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return 0, fmt.Errorf("invalid zip archive: %w", err)
	}
	defer zr.Close()

	count := 0
	for _, f := range zr.File {
		name := filepath.FromSlash(f.Name)
		clean := filepath.Clean(name)
		if clean == "." || filepath.IsAbs(clean) || strings.HasPrefix(clean, ".."+string(os.PathSeparator)) || clean == ".." {
			return 0, fmt.Errorf("unsafe path in archive: %s", f.Name)
		}
		dest := filepath.Join(stageDir, clean)
		rel, err := filepath.Rel(stageDir, dest)
		if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
			return 0, fmt.Errorf("unsafe path in archive: %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(dest, 0755); err != nil {
				return 0, err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(dest), 0755); err != nil {
			return 0, err
		}
		rc, err := f.Open()
		if err != nil {
			return 0, err
		}
		mode := f.Mode().Perm()
		if mode == 0 {
			mode = 0644
		}
		out, err := os.OpenFile(dest, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
		if err != nil {
			rc.Close()
			return 0, err
		}
		_, copyErr := io.Copy(out, rc)
		closeErr := out.Close()
		rc.Close()
		if copyErr != nil {
			return 0, copyErr
		}
		if closeErr != nil {
			return 0, closeErr
		}
		count++
	}

	// Ensure receiver root exists as a directory before swapping.
	if info, err := os.Stat(rootPath); err == nil && !info.IsDir() {
		return 0, fmt.Errorf("receiver root path is not a directory")
	}

	backupDir := rootPath + fmt.Sprintf(".kepler-backup-%d", time.Now().UnixNano())
	hadRoot := false
	if _, err := os.Stat(rootPath); err == nil {
		if err := os.Rename(rootPath, backupDir); err != nil {
			return 0, fmt.Errorf("failed to move old state aside: %w", err)
		}
		hadRoot = true
	}
	if err := os.Rename(stageDir, rootPath); err != nil {
		if hadRoot {
			_ = os.Rename(backupDir, rootPath)
		}
		return 0, fmt.Errorf("failed to activate received state: %w", err)
	}
	cleanupStage = false
	if hadRoot {
		_ = os.RemoveAll(backupDir)
	}
	return count, nil
}

// DiscoverDevices broadcasts a discovery probe on the LAN and collects replies.
func (l *LocalSyncService) DiscoverDevices() []DeviceInfo {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
	if err != nil {
		return []DeviceInfo{}
	}
	defer conn.Close()

	_ = conn.SetWriteDeadline(time.Now().Add(time.Second))
	payload := []byte("KEPLER_DISCOVER_V1")
	targets := []string{
		fmt.Sprintf("255.255.255.255:%d", LocalSyncDiscoveryPort),
		fmt.Sprintf("127.0.0.1:%d", LocalSyncDiscoveryPort),
	}
	for _, ifaceAddr := range localBroadcastAddresses() {
		targets = append(targets, fmt.Sprintf("%s:%d", ifaceAddr, LocalSyncDiscoveryPort))
	}
	for _, t := range targets {
		addr, err := net.ResolveUDPAddr("udp4", t)
		if err != nil {
			continue
		}
		_, _ = conn.WriteToUDP(payload, addr)
	}

	seen := map[string]bool{}
	results := []DeviceInfo{}
	localID := l.deviceID
	deadline := time.Now().Add(1600 * time.Millisecond)
	buf := make([]byte, 4096)
	for {
		remaining := time.Until(deadline)
		if remaining <= 0 {
			break
		}
		_ = conn.SetReadDeadline(time.Now().Add(remaining))
		n, remote, err := conn.ReadFromUDP(buf)
		if err != nil {
			if ne, ok := err.(net.Error); ok && ne.Timeout() {
				break
			}
			continue
		}
		var info DeviceInfo
		if json.Unmarshal(buf[:n], &info) != nil || info.RootName == "" && info.Name == "" {
			continue
		}
		if info.ID == localID {
			continue
		}
		if info.Address == "" && remote != nil {
			info.Address = remote.IP.String()
		}
		if info.Port == 0 {
			info.Port = LocalSyncHTTPPort
		}
		key := info.ID
		if key == "" {
			key = info.Address + ":" + strconv.Itoa(info.Port)
		}
		if seen[key] {
			continue
		}
		seen[key] = true
		results = append(results, info)
	}
	return results
}

// localBroadcastAddresses computes per-interface broadcast addresses so
// discovery also works on networks that drop 255.255.255.255.
func localBroadcastAddresses() []string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	out := []string{}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagBroadcast == 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			ipNet, ok := a.(*net.IPNet)
			if !ok || ipNet.IP.To4() == nil {
				continue
			}
			ip := ipNet.IP.To4()
			mask := ipNet.Mask
			if len(mask) != 4 {
				continue
			}
			bcast := make(net.IP, 4)
			for i := 0; i < 4; i++ {
				bcast[i] = ip[i] | ^mask[i]
			}
			out = append(out, bcast.String())
		}
	}
	return out
}

// TransferToDevice sends this device's entire root directory state to a remote
// Kepler device. Both devices must share the same root directory name, and
// the receiver's data is erased and replaced with this device's state.
func (l *LocalSyncService) TransferToDevice(host string, port int) (TransferResult, error) {
	host = strings.TrimSpace(host)
	host = strings.TrimPrefix(host, "http://")
	host = strings.TrimSuffix(host, "/")
	if host == "" {
		return TransferResult{}, fmt.Errorf("target device address is required")
	}
	if port <= 0 {
		port = LocalSyncHTTPPort
	}
	baseURL := "http://" + net.JoinHostPort(host, strconv.Itoa(port))

	if l.vault == nil {
		return TransferResult{}, fmt.Errorf("vault service unavailable")
	}
	rootPath := l.vault.GetRootDirectory()
	if rootPath == "" {
		return TransferResult{}, fmt.Errorf("select a root directory on this device before transferring")
	}
	localRootName := filepath.Base(rootPath)

	l.emitProgress("verifying", 5, "Checking target device...")
	client := &http.Client{Timeout: 20 * time.Second}
	infoResp, err := client.Get(baseURL + "/kepler/info")
	if err != nil {
		return TransferResult{}, fmt.Errorf("could not reach target device: %w", err)
	}
	defer infoResp.Body.Close()
	var targetInfo DeviceInfo
	if err := json.NewDecoder(infoResp.Body).Decode(&targetInfo); err != nil {
		return TransferResult{}, fmt.Errorf("invalid response from target device")
	}
	if strings.TrimSpace(targetInfo.RootName) == "" {
		errMsg := "Target device has no root directory configured. Both devices must select a root directory with the same name."
		l.emitProgress("error", 0, errMsg)
		return TransferResult{}, fmt.Errorf("%s", errMsg)
	}
	if strings.TrimSpace(targetInfo.RootName) != strings.TrimSpace(localRootName) {
		errMsg := fmt.Sprintf("Root directory names do not match. This device: \"%s\", Target device: \"%s\". Both devices must use the same root directory name.", localRootName, targetInfo.RootName)
		l.emitProgress("error", 0, errMsg)
		return TransferResult{}, fmt.Errorf("%s", errMsg)
	}

	l.emitProgress("compressing", 15, "Packaging state...")
	zipPath, files, totalBytes, err := zipDirectoryToTemp(rootPath, func(pct int) {
		l.emitProgress("compressing", 15+pct*35/100, "Packaging state...")
	})
	if err != nil {
		l.emitProgress("error", 0, err.Error())
		return TransferResult{}, err
	}
	defer os.Remove(zipPath)

	zipFile, err := os.Open(zipPath)
	if err != nil {
		return TransferResult{}, err
	}
	defer zipFile.Close()

	var uploadErr error
	progressReader := &uploadProgressReader{
		reader: zipFile,
		total:  totalBytes,
		onProgress: func(pct int) {
			l.emitProgress("sending", 50+pct*45/100, "Sending state to target device...")
		},
	}

	req, err := http.NewRequest(http.MethodPost, baseURL+"/kepler/transfer", progressReader)
	if err != nil {
		return TransferResult{}, err
	}
	req.Header.Set("Content-Type", "application/zip")
	req.Header.Set("X-Kepler-Root-Name", url.QueryEscape(localRootName))
	req.ContentLength = totalBytes

	l.emitProgress("sending", 50, "Sending state to target device...")
	uploadClient := &http.Client{Timeout: 30 * time.Minute}
	resp, err := uploadClient.Do(req)
	if err != nil {
		uploadErr = fmt.Errorf("transfer failed: %w", err)
		l.emitProgress("error", 0, uploadErr.Error())
		return TransferResult{}, uploadErr
	}
	defer resp.Body.Close()

	var result TransferResult
	_ = json.NewDecoder(resp.Body).Decode(&result)
	if resp.StatusCode != http.StatusOK || !result.Success {
		msg := result.Message
		if msg == "" {
			msg = fmt.Sprintf("Target rejected transfer (HTTP %d)", resp.StatusCode)
		}
		l.emitProgress("error", 0, msg)
		return TransferResult{}, fmt.Errorf("%s", msg)
	}
	result.TargetName = targetInfo.Name
	result.TargetRootName = targetInfo.RootName
	result.Files = files
	result.Bytes = totalBytes
	result.Message = fmt.Sprintf("State transferred to %s. Receiver data was replaced with this device's data.", targetInfo.Name)
	l.emitProgress("done", 100, result.Message)
	return result, nil
}

type uploadProgressReader struct {
	reader     io.Reader
	total      int64
	read       int64
	lastPct    int
	onProgress func(int)
}

func (u *uploadProgressReader) Read(p []byte) (int, error) {
	n, err := u.reader.Read(p)
	u.read += int64(n)
	if u.total > 0 {
		pct := int(u.read * 100 / u.total)
		if pct != u.lastPct {
			u.lastPct = pct
			if u.onProgress != nil {
				u.onProgress(pct)
			}
		}
	}
	return n, err
}

// zipDirectoryToTemp creates a zip archive of the directory contents (not the
// directory itself), returning the temp zip path, file count and byte size.
func zipDirectoryToTemp(root string, onProgress func(int)) (string, int, int64, error) {
	if info, err := os.Stat(root); err != nil || !info.IsDir() {
		return "", 0, 0, fmt.Errorf("root directory not found")
	}
	files := []string{}
	var totalRaw int64
	err := filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() {
			return nil
		}
		files = append(files, path)
		totalRaw += info.Size()
		return nil
	})
	if err != nil {
		return "", 0, 0, err
	}
	tmp, err := os.CreateTemp("", "kepler-transfer-*.zip")
	if err != nil {
		return "", 0, 0, err
	}
	tmpPath := tmp.Name()
	zw := zip.NewWriter(tmp)
	var seenBytes int64
	for idx, path := range files {
		info, err := os.Stat(path)
		if err != nil {
			continue
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			continue
		}
		header, err := zip.FileInfoHeader(info)
		if err != nil {
			continue
		}
		header.Name = filepath.ToSlash(rel)
		header.Method = zip.Deflate
		w, err := zw.CreateHeader(header)
		if err != nil {
			continue
		}
		in, err := os.Open(path)
		if err != nil {
			continue
		}
		_, _ = io.Copy(w, in)
		in.Close()
		seenBytes += info.Size()
		if onProgress != nil && totalRaw > 0 && len(files) > 0 {
			pct := int(seenBytes * 100 / totalRaw)
			if pct > 100 {
				pct = 100
			}
			onProgress(pct)
		} else if onProgress != nil {
			onProgress((idx + 1) * 100 / len(files))
		}
	}
	if err := zw.Close(); err != nil {
		tmp.Close()
		os.Remove(tmpPath)
		return "", 0, 0, err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmpPath)
		return "", 0, 0, err
	}
	zi, err := os.Stat(tmpPath)
	if err != nil {
		os.Remove(tmpPath)
		return "", 0, 0, err
	}
	return tmpPath, len(files), zi.Size(), nil
}
