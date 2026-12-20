import React, { useCallback, useEffect, useState } from 'react';
import { Events } from '@wailsio/runtime';
import { DiscoveredDevice, LocalSyncAPI, TransferProgress } from '../../services/vaultBridge';
import { ArrowRightLeft, CheckCircle2, Loader2, RefreshCw, Smartphone, Monitor, Wifi, X, AlertTriangle } from 'lucide-react';
import { useDialog } from '../ui/CustomUI';

interface DeviceTransferModalProps {
  isOpen: boolean;
  rootName: string;
  onClose: () => void;
  onTransferComplete?: () => void;
}

export const DeviceTransferModal: React.FC<DeviceTransferModalProps> = ({
  isOpen,
  rootName,
  onClose,
  onTransferComplete,
}) => {
  const { showConfirm } = useDialog();
  const [localInfo, setLocalInfo] = useState<DiscoveredDevice | null>(null);
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [selected, setSelected] = useState<DiscoveredDevice | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const scan = useCallback(async () => {
    setScanning(true);
    setError(null);
    try {
      const [info, found] = await Promise.all([
        LocalSyncAPI.getLocalInfo(),
        LocalSyncAPI.discoverDevices(),
      ]);
      setLocalInfo(info);
      setDevices(found || []);
    } catch (e) {
      setError(`${e}`);
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setSelected(null);
    setError(null);
    setSuccess(null);
    setProgress(null);
    setTransferring(false);
    scan();
    let off: (() => void) | undefined;
    try {
      off = Events.On('sync:progress', (event: any) => {
        const data = event?.data as TransferProgress | undefined;
        if (data) setProgress(data);
      });
    } catch {}
    return () => {
      try {
        off?.();
      } catch {}
    };
  }, [isOpen, scan]);

  if (!isOpen) return null;

  const handleTransfer = async () => {
    if (!selected || transferring) return;
    const mismatch = (selected.rootName || '') !== (rootName || '');
    const ok = await showConfirm({
      title: mismatch ? 'Root Name Mismatch' : 'Replace Remote State',
      message: mismatch
        ? `Root directory names must match exactly before transferring.\n\nThis device: "${rootName || '(none)'}"\nTarget device: "${selected.rootName || '(none)'}"\n\nThe transfer will be rejected until both devices use the same root directory name.`
        : `Send this device's entire state to "${selected.name}"?\n\nAll data on the target device will be ERASED and replaced with this device's data. This cannot be undone.`,
      confirmText: mismatch ? 'Try Anyway' : 'Erase & Transfer',
      isDanger: !mismatch,
    });
    if (!ok) return;

    setTransferring(true);
    setError(null);
    setSuccess(null);
    setProgress({ phase: 'verifying', percent: 2, message: 'Starting transfer...' });
    try {
      const result = await LocalSyncAPI.transferToDevice(selected.address, selected.port || 53319);
      setProgress({ phase: 'done', percent: 100, message: result.message });
      setSuccess(result.message || 'Transfer complete.');
      onTransferComplete?.();
    } catch (e) {
      const msg = `${e}`.replace(/^Error:\s*/, '');
      setError(msg);
      setProgress({ phase: 'error', percent: 0, message: msg });
    } finally {
      setTransferring(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#070b14] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
              <ArrowRightLeft size={16} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Transfer State Over LAN</h2>
              <p className="text-[11px] text-slate-500">LocalSend-style direct transfer. Receiver data is replaced atomically.</p>
            </div>
          </div>
          <button
            onClick={() => !transferring && onClose()}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-40"
            disabled={transferring}
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* This device */}
          <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Monitor size={16} className="text-indigo-300" />
                <div>
                  <p className="text-xs font-semibold text-slate-200">{localInfo?.name || 'This Device'}</p>
                  <p className="font-mono text-[10px] text-slate-500">{localInfo?.platform || ''}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[10px] uppercase tracking-wider text-slate-500">Root directory</p>
                <p className="font-mono text-xs font-semibold text-indigo-300">{rootName || localInfo?.rootName || '(not selected)'}</p>
              </div>
            </div>
            {!rootName && (
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-300">
                <AlertTriangle size={12} /> Select a root directory before transferring.
              </p>
            )}
          </div>

          {/* Device list */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Nearby Devices</span>
              <button
                onClick={scan}
                disabled={scanning || transferring}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-slate-700 disabled:opacity-50"
              >
                {scanning ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                {scanning ? 'Scanning...' : 'Rescan'}
              </button>
            </div>

            <div className="space-y-2">
              {devices.map((d) => {
                const isSelected = selected?.id === d.id || (selected?.address === d.address && selected?.port === d.port);
                const mismatch = (d.rootName || '') !== (rootName || '');
                const isPhone = /android|ios/i.test(d.platform || '');
                return (
                  <button
                    key={d.id || `${d.address}:${d.port}`}
                    type="button"
                    disabled={transferring}
                    onClick={() => setSelected(d)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-3 text-left transition ${
                      isSelected
                        ? 'border-indigo-500/60 bg-indigo-600/15'
                        : 'border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${isSelected ? 'bg-indigo-500/20 text-indigo-300' : 'bg-slate-800 text-slate-400'}`}>
                        {isPhone ? <Smartphone size={17} /> : <Monitor size={17} />}
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-slate-100">{d.name}</p>
                        <p className="font-mono text-[10px] text-slate-500">{d.address}:{d.port} · {d.platform}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-right">
                        <p className="text-[10px] text-slate-500">Root</p>
                        <p className={`font-mono text-[11px] font-semibold ${mismatch ? 'text-rose-400' : 'text-emerald-400'}`}>
                          {d.rootName || '(none)'}
                        </p>
                      </div>
                      {isSelected && <CheckCircle2 size={16} className="text-indigo-400" />}
                    </div>
                  </button>
                );
              })}
              {!scanning && devices.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center">
                  <Wifi size={22} className="mx-auto mb-2 text-slate-600" />
                  <p className="text-xs font-semibold text-slate-400">No nearby Kepler devices found</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Make sure the other device is on the same Wi-Fi network and has Kepler open with a root directory selected.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Progress */}
          {(transferring || progress) && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5">
              <div className="mb-2 flex items-center justify-between text-[11px]">
                <span className={`font-semibold capitalize ${progress?.phase === 'error' ? 'text-rose-400' : progress?.phase === 'done' ? 'text-emerald-400' : 'text-indigo-300'}`}>
                  {progress?.phase || 'Preparing'}
                </span>
                <span className="font-mono text-slate-400">{progress?.percent ?? 0}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    progress?.phase === 'error'
                      ? 'bg-rose-500'
                      : progress?.phase === 'done'
                        ? 'bg-emerald-500'
                        : 'bg-gradient-to-r from-indigo-500 to-violet-400'
                  }`}
                  style={{ width: `${Math.max(2, progress?.percent ?? 0)}%` }}
                />
              </div>
              {progress?.message && (
                <p className={`mt-2 text-[11px] ${progress.phase === 'error' ? 'text-rose-300' : 'text-slate-400'}`}>
                  {progress.message}
                </p>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
          {success && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-200">
              <CheckCircle2 size={14} /> {success}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/30 px-5 py-3.5">
          <p className="max-w-xs text-[10px] leading-relaxed text-slate-500">
            Both devices must use the same root directory name. The receiver's current data is erased and replaced.
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              disabled={transferring}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-slate-700 disabled:opacity-40"
            >
              Close
            </button>
            <button
              onClick={handleTransfer}
              disabled={!selected || transferring || !rootName}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/30 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {transferring ? <Loader2 size={13} className="animate-spin" /> : <ArrowRightLeft size={13} />}
              {transferring ? 'Transferring...' : 'Transfer State'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
