import React from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { IncomingTransferState } from '../../services/vaultBridge';

interface IncomingTransferModalProps {
  state: IncomingTransferState | null;
  onAccept: (id: string) => void;
  onRefuse: (id: string) => void;
  onDismiss: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 0) return 'Unknown size';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export const IncomingTransferModal: React.FC<IncomingTransferModalProps> = ({
  state,
  onAccept,
  onRefuse,
  onDismiss,
}) => {
  if (!state) return null;

  const isPending = state.phase === 'pending';
  const isReceiving = state.phase === 'receiving';
  const isInstalling = state.phase === 'installing';
  const isTerminal = state.phase === 'done' || state.phase === 'refused' || state.phase === 'error';

  const heading =
    state.phase === 'pending'
      ? 'Incoming LAN Transfer'
      : state.phase === 'receiving'
        ? 'Receiving State...'
        : state.phase === 'installing'
          ? 'Installing State...'
          : state.phase === 'done'
            ? 'Transfer Complete'
            : state.phase === 'refused'
              ? 'Transfer Refused'
              : 'Transfer Failed';

  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700/80 bg-[#070b14] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
          {state.phase === 'done' ? (
            <CheckCircle2 size={20} className="shrink-0 text-emerald-400" />
          ) : state.phase === 'refused' || state.phase === 'error' ? (
            <XCircle size={20} className="shrink-0 text-rose-400" />
          ) : (
            <Loader2 size={20} className="shrink-0 animate-spin text-indigo-400" />
          )}
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white">{heading}</h2>
            <p className="truncate font-mono text-[10px] text-slate-400">
              {state.senderName}
              {state.senderPlatform ? ` · ${state.senderPlatform}` : ''}
            </p>
          </div>
        </div>

        <div className="space-y-3 p-5">
          <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Root Directory</span>
              <span className="font-mono font-semibold text-emerald-400">{state.rootName}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">{isReceiving ? 'Received' : 'Size'}</span>
              <span className="font-mono text-slate-200">
                {isReceiving && state.totalBytes > 0
                  ? `${formatBytes(state.receivedBytes)} / ${formatBytes(state.totalBytes)}`
                  : isReceiving
                    ? formatBytes(state.receivedBytes)
                    : state.totalBytes > 0
                      ? formatBytes(state.totalBytes)
                      : 'Pending...'}
              </span>
            </div>
          </div>

          {(isReceiving || isInstalling) && (
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                {isReceiving && state.percent >= 0 ? (
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-400 transition-all duration-150"
                    style={{ width: `${Math.max(2, state.percent)}%` }}
                  />
                ) : (
                  <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-indigo-500 to-violet-400" />
                )}
              </div>
              {isReceiving && state.percent >= 0 && (
                <p className="text-right font-mono text-[10px] text-indigo-300">{state.percent}%</p>
              )}
            </div>
          )}

          {state.message && (
            <p
              className={`text-xs leading-relaxed ${
                state.phase === 'refused' || state.phase === 'error'
                  ? 'text-rose-300'
                  : state.phase === 'done'
                    ? 'text-emerald-300'
                    : state.phase === 'pending'
                      ? 'text-amber-300'
                      : 'text-slate-300'
              }`}
            >
              {state.message}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-slate-900/30 px-5 py-3">
          {isPending && (
            <>
              <button
                type="button"
                onClick={() => onRefuse(state.id)}
                className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-900/50 hover:text-white"
              >
                Refuse
              </button>
              <button
                type="button"
                onClick={() => onAccept(state.id)}
                className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-500"
              >
                Accept & Replace
              </button>
            </>
          )}
          {isReceiving && (
            <button
              type="button"
              onClick={() => onRefuse(state.id)}
              className="rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500"
            >
              Refuse & Cancel
            </button>
          )}
          {isInstalling && (
            <span className="text-xs text-slate-400">Please wait...</span>
          )}
          {isTerminal && (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
