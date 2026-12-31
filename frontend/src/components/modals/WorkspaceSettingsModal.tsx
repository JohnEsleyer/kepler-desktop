import React, { useEffect, useState } from 'react';
import { X, Search, Trash2, Settings, HardDrive, CheckCircle, ArrowRightLeft, Terminal, Download, Upload, Save, Check } from 'lucide-react';
import { VaultAPI } from '../../services/vaultBridge';
import { useDialog } from '../ui/CustomUI';

interface WorkspaceSettingsModalProps {
  isOpen: boolean;
  workspacePath: string;
  rootName?: string;
  onClose: () => void;
  onRefreshWorkspace: () => void;
  onOpenTransfer?: () => void;
  onOpenActivityLogs?: () => void;
}

export const WorkspaceSettingsModal: React.FC<WorkspaceSettingsModalProps> = ({
  isOpen,
  workspacePath,
  rootName = '',
  onClose,
  onRefreshWorkspace,
  onOpenTransfer,
  onOpenActivityLogs,
}) => {
  const { showConfirm, showAlert } = useDialog();
  const [isScanning, setIsScanning] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isReplacing, setIsReplacing] = useState(false);
  const [isSavingRootName, setIsSavingRootName] = useState(false);
  const [rootNameInput, setRootNameInput] = useState(rootName);
  const [rootNameSavedFlash, setRootNameSavedFlash] = useState(false);
  const [dbSizeBytes, setDbSizeBytes] = useState<number | null>(null);
  const [orphans, setOrphans] = useState<any[]>([]);
  const [scannedOnce, setScannedOnce] = useState(false);

  const loadDBSize = async () => {
    try {
      const size = await VaultAPI.getDBSize();
      setDbSizeBytes(size);
    } catch {
      setDbSizeBytes(null);
    }
  };

  const formatMB = (bytes: number | null) => {
    if (bytes === null) return '—';
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleDownloadDB = async () => {
    setIsExporting(true);
    try {
      const target = await VaultAPI.exportVaultZip();
      showAlert('Backup Created', `Kepler backup archive (.zip) saved to:\n${target}`);
    } catch (e) {
      showAlert('Backup Failed', `${e}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleReplaceDB = async () => {
    const ok = await showConfirm({
      title: 'Replace Active Database',
      message:
        'Select a Kepler .zip backup archive to replace your current data. The archive is extracted and validated first, and a safety backup of your current database is kept during the swap.',
      confirmText: 'Choose .zip File',
      isDanger: true,
    });
    if (!ok) return;

    setIsReplacing(true);
    try {
      const result = await VaultAPI.chooseAndReplaceDB();
      if (result) {
        await loadDBSize();
        onRefreshWorkspace();
        showAlert('Backup Restored', 'Your Kepler backup has been restored and reloaded successfully.');
      }
    } catch (e) {
      showAlert('Restore Failed', `${e}`);
    } finally {
      setIsReplacing(false);
    }
  };

  const handleSaveRootName = async () => {
    const trimmed = rootNameInput.trim();
    if (!trimmed) {
      showAlert('Invalid Root Name', 'Root name cannot be empty.');
      return;
    }
    setIsSavingRootName(true);
    try {
      const saved = await VaultAPI.setRootName(trimmed);
      setRootNameInput(saved);
      setRootNameSavedFlash(true);
      await Promise.resolve(onRefreshWorkspace());
      window.setTimeout(() => setRootNameSavedFlash(false), 2000);
    } catch (e) {
      showAlert('Save Failed', `${e}`);
    } finally {
      setIsSavingRootName(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setOrphans([]);
      setScannedOnce(false);
      setIsScanning(false);
      setDbSizeBytes(null);
      setRootNameSavedFlash(false);
    } else {
      setRootNameInput(rootName || '');
      loadDBSize();
    }
  }, [isOpen, rootName]);

  if (!isOpen) return null;

  const handleScanOrphans = async () => {
    setIsScanning(true);
    try {
      const results = await VaultAPI.scanWorkspaceOrphans();
      setOrphans(results || []);
      setScannedOnce(true);
    } catch (e) {
      showAlert('Scan Failed', `${e}`);
    } finally {
      setIsScanning(false);
    }
  };

  const handleDeleteOrphan = async (bookPath: string, subpageId: string) => {
    const ok = await showConfirm({
      title: 'Delete Unreferenced Subpage',
      message: `Permanently remove orphan subpage "${subpageId}" from disk?`,
      confirmText: 'Delete',
      isDanger: true,
    });
    if (!ok) return;

    try {
      await VaultAPI.deleteSubpage(bookPath, subpageId);
      setOrphans((prev) => prev.filter((o) => !(o.bookPath === bookPath && o.subpage.id === subpageId)));
      onRefreshWorkspace();
    } catch (e) {
      showAlert('Delete Error', `${e}`);
    }
  };

  const handleDeleteAllOrphans = async () => {
    if (orphans.length === 0) return;

    const ok = await showConfirm({
      title: 'Delete All Orphan Subpages',
      message: `Are you sure you want to permanently delete all ${orphans.length} unreferenced subpages across this entire workspace? This cannot be undone.`,
      confirmText: `Delete All (${orphans.length})`,
      isDanger: true,
    });
    if (!ok) return;

    try {
      for (const item of orphans) {
        await VaultAPI.deleteSubpage(item.bookPath, item.subpage.id);
      }
      setOrphans([]);
      onRefreshWorkspace();
      showAlert('Success', 'All orphan subpages have been permanently deleted.');
    } catch (e) {
      showAlert('Delete Failed', `${e}`);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700/80 bg-[#070b14] shadow-2xl shadow-indigo-950/40">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600/20 text-indigo-400">
              <Settings size={15} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Universal Workspace Settings</h2>
              <p className="font-mono text-[10px] text-slate-500 truncate max-w-sm">{workspacePath}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[75vh] space-y-5 overflow-y-auto p-6">
          {/* Workspace Path Info Card */}
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <div className="flex items-center gap-3">
              <HardDrive size={18} className="text-slate-400" />
              <div>
                <p className="text-xs font-semibold text-slate-200">Active Workspace Root</p>
                <p className="font-mono text-[11px] text-slate-500 break-all">{workspacePath}</p>
              </div>
            </div>
          </div>

          {/* Root Name (LAN Sync) Section */}
          <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <div>
              <p className="text-xs font-semibold text-slate-200">Root Name (LAN Sync)</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                Must match your other device&apos;s root name exactly to transfer state over LAN.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={rootNameInput}
                onChange={(e) => setRootNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && rootNameInput.trim() && rootNameInput.trim() !== rootName && !isSavingRootName) {
                    void handleSaveRootName();
                  }
                }}
                placeholder="e.g. Kepler-Main"
                className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 outline-none transition focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => { void handleSaveRootName(); }}
                disabled={isSavingRootName || !rootNameInput.trim() || rootNameInput.trim() === rootName}
                className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                  rootNameSavedFlash
                    ? 'border border-emerald-500/40 bg-emerald-600/20 text-emerald-300'
                    : 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-500'
                }`}
              >
                {rootNameSavedFlash ? <Check size={13} /> : <Save size={13} />}
                <span>{isSavingRootName ? 'Saving...' : rootNameSavedFlash ? 'Saved' : 'Save'}</span>
              </button>
            </div>
          </div>

          {/* Data Backup (.zip) Section */}
          <div className="space-y-3 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300">
                  <Download size={16} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-slate-200">Data Backup & Restore (.zip)</p>
                    <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                      {formatMB(dbSizeBytes)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    Download a .zip archive containing all workspaces, chapters, and images, or restore from a Kepler .zip backup.
                  </p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleReplaceDB}
                disabled={isReplacing}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-600/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-600/30 hover:text-white disabled:opacity-50"
              >
                <Upload size={13} />
                <span>{isReplacing ? 'Replacing...' : 'Import .zip Backup'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadDB}
                disabled={isExporting}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-600/35 hover:text-white disabled:opacity-50"
              >
                <Download size={13} />
                <span>{isExporting ? 'Saving...' : 'Download .zip'}</span>
              </button>
            </div>
          </div>

          {/* Transfer State Section */}
          {onOpenTransfer && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
                  <ArrowRightLeft size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-200">Transfer State Over LAN</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    Send the entire workspace state directly to another Kepler device on your local network. The receiver's data is erased and replaced atomically.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenTransfer}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-3 py-1.5 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-600/35 hover:text-white"
              >
                <ArrowRightLeft size={13} />
                <span>Transfer State</span>
              </button>
            </div>
          )}

          {/* Activity Logs Section */}
          {onOpenActivityLogs && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-300">
                  <Terminal size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-300">Activity Logs</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    View terminal-style ADD and DELETE logs across workspaces, notebooks, and chapters.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenActivityLogs();
                }}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 hover:text-white"
              >
                <Terminal size={13} />
                <span>View Logs</span>
              </button>
            </div>
          )}

          {/* Orphan Subpage Scanner Section */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Orphaned Subpages Integrity
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Scan all books across this workspace to detect subpages that are no longer referenced in any chapter.
                </p>
              </div>
              <button
                type="button"
                onClick={handleScanOrphans}
                disabled={isScanning}
                className="flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/30 hover:bg-indigo-500 transition disabled:opacity-50"
              >
                <Search size={13} />
                <span>{isScanning ? 'Scanning...' : 'Scan Workspace'}</span>
              </button>
            </div>

            {/* Results */}
            {scannedOnce && (
              <div className="mt-4 border-t border-slate-800/80 pt-3">
                {orphans.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-6 text-center text-xs text-slate-400">
                    <CheckCircle size={22} className="text-emerald-400 mb-2" />
                    <p className="font-semibold text-slate-300">Clean Workspace!</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      No orphaned subpages found across any books.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-semibold text-amber-400">
                        Found {orphans.length} unreferenced subpage{orphans.length > 1 ? 's' : ''}:
                      </p>
                      <button
                        type="button"
                        onClick={handleDeleteAllOrphans}
                        className="flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-950/40 px-2.5 py-1 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-900/60 hover:text-white"
                        title="Delete all unreferenced subpages at once"
                      >
                        <Trash2 size={12} />
                        <span>Delete All ({orphans.length})</span>
                      </button>
                    </div>
                    <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {orphans.map((item, idx) => (
                        <div
                          key={`${item.bookPath}-${item.subpage.id}-${idx}`}
                          className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs"
                        >
                          <div className="min-w-0 pr-2">
                            <span className="rounded bg-indigo-950/50 px-1.5 py-0.5 font-semibold text-[10px] text-indigo-300 mr-2">
                              {item.bookTitle}
                            </span>
                            <span className="font-semibold text-slate-200">{item.subpage.title}</span>
                            <p className="font-mono text-[10px] text-slate-500 mt-0.5">{item.subpage.fileName}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteOrphan(item.bookPath, item.subpage.id)}
                            className="p-1.5 text-slate-500 hover:text-rose-400 transition"
                            title="Delete orphan subpage"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-800 bg-slate-900/40 px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-1.5 text-xs font-semibold text-slate-300 hover:text-white transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
