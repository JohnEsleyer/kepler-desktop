import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { Events } from '@wailsio/runtime';
import { VaultAPI } from '../services/vaultBridge';
import { useDialog } from './ui/CustomUI';

interface ActivityLogsPageProps {
  onBack: () => void;
}

export const ActivityLogsPage: React.FC<ActivityLogsPageProps> = ({ onBack }) => {
  const { showConfirm } = useDialog();
  const [logs, setLogs] = useState<string[]>([]);
  const [clearing, setClearing] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    VaultAPI.getActivityLogs()
      .then((entries) => {
        if (active) setLogs(entries || []);
      })
      .catch(() => {});

    let unsub: (() => void) | undefined;
    try {
      unsub = Events.On('activity:logged', (event: any) => {
        const line = typeof event?.data === 'string' ? event.data : event?.data?.[0];
        if (typeof line === 'string' && line.trim()) {
          setLogs((prev) => [...prev, line]);
        }
      });
    } catch {}

    return () => {
      active = false;
      try {
        unsub?.();
      } catch {}
    };
  }, []);

  // Always auto-scroll to the bottom (most recent activity).
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  const handleClearLogs = async () => {
    if (logs.length === 0 || clearing) return;
    const ok = await showConfirm({
      title: 'Clear Activity Logs',
      message: 'Permanently remove all recorded activity log entries? This cannot be undone.',
      confirmText: 'Clear Logs',
      isDanger: true,
    });
    if (!ok) return;
    setClearing(true);
    try {
      await VaultAPI.clearActivityLogs();
      setLogs([]);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#020617] text-slate-200">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-slate-800 bg-[#070b14] px-4">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
        >
          <ArrowLeft size={16} />
          <span className="text-xs font-semibold">Back</span>
        </button>
        <div className="h-4 w-[1px] bg-slate-800" />
        <h1 className="text-sm font-bold text-white">Activity Logs</h1>
        <div className="ml-auto">
          <button
            type="button"
            onClick={handleClearLogs}
            disabled={logs.length === 0 || clearing}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-rose-500/40 hover:bg-rose-950/30 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
            title="Clear all activity logs"
          >
            <Trash2 size={12} />
            <span>{clearing ? 'Clearing...' : 'Clear Logs'}</span>
          </button>
        </div>
      </header>

      <div
        ref={scrollContainerRef}
        className="flex-1 select-text overflow-y-auto p-5 font-mono text-xs leading-relaxed text-slate-200"
      >
        <pre className="whitespace-pre-wrap break-words font-mono">
          {logs.length === 0 ? 'No activity logs yet.' : logs.join('\n')}
        </pre>
      </div>
    </div>
  );
};
