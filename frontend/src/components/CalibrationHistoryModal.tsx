import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { ScaleCalibrationRecord } from '../types';

interface CalibrationHistoryModalProps {
  open: boolean;
  calibrations: ScaleCalibrationRecord[];
  backendMode: 'checking' | 'live' | 'offline';
  onClose: () => void;
  onClearHistory: (keepActive: boolean) => Promise<{ ok: boolean; message: string }>;
}

export function CalibrationHistoryModal({
  open,
  calibrations,
  backendMode,
  onClose,
  onClearHistory,
}: CalibrationHistoryModalProps) {
  const [confirmMode, setConfirmMode] = useState<'archived' | 'all' | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmMode(null);
      setFeedback(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const archivedCount = calibrations.filter((c) => !c.active).length;

  const handleConfirmClear = async () => {
    if (!confirmMode || isClearing) return;
    setIsClearing(true);
    setFeedback(null);
    try {
      const res = await onClearHistory(confirmMode === 'archived');
      setFeedback(res);
      setConfirmMode(null);
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to clear calibration history.',
      });
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scale calibration history"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 p-3 sm:p-6 flex items-center justify-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88dvh] flex flex-col panel-card overflow-hidden"
      >
        <div className="panel-ribbon px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
            <span>Scale Calibration History</span>
            <span className="font-mono text-xs text-[#CBD3DF]">({calibrations.length})</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calibration history"
            className="btn btn-icon btn-compact btn-header shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--text-secondary)]">
              Saved two-point HX711 calibration versions stored in SQLite.
            </p>
            {calibrations.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {archivedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmMode('archived')}
                    disabled={isClearing || backendMode !== 'live'}
                    className="btn btn-sm btn-secondary"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Clear Archived ({archivedCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmMode('all')}
                  disabled={isClearing || backendMode !== 'live'}
                  className="btn btn-sm btn-danger"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear All</span>
                </button>
              </div>
            )}
          </div>

          {confirmMode && (
            <div className="panel-well p-3 space-y-2 text-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                {confirmMode === 'archived'
                  ? `Delete ${archivedCount} archived calibration version(s) and keep only the active calibration?`
                  : 'Delete ALL calibration records? You will need to run Step 2 Known Reference Mass again.'}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleConfirmClear()}
                  disabled={isClearing}
                  className="btn btn-sm btn-danger-solid"
                >
                  {isClearing ? 'Clearing...' : 'Confirm Clear'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmMode(null)}
                  disabled={isClearing}
                  className="btn btn-sm btn-secondary"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <p
              className={`text-xs font-semibold ${
                feedback.ok
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {feedback.message}
            </p>
          )}

          {calibrations.length === 0 ? (
            <div className="panel-well p-6 text-center text-xs text-[var(--text-muted)]">
              No calibration records stored.
            </div>
          ) : (
            <>
              <div className="sm:hidden divide-y divide-[var(--border-hairline)]">
                {calibrations.map((c) => (
                  <div key={c.id} className="py-3 first:pt-1 last:pb-1 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[var(--text-primary)]">v{c.version}</span>
                      <span
                        className={
                          c.active
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : 'text-[var(--text-muted)]'
                        }
                      >
                        {c.active ? 'Active' : 'Archived'}
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-[var(--text-secondary)]">
                      Zero {typeof c.zero_offset_counts === 'number' ? c.zero_offset_counts.toFixed(1) : '—'} ·{' '}
                      {typeof c.scale_factor_counts_per_g === 'number'
                        ? c.scale_factor_counts_per_g.toFixed(3)
                        : '—'}{' '}
                      counts/g
                    </div>
                    {c.operator_note && (
                      <div className="text-[var(--text-muted)]">{c.operator_note}</div>
                    )}
                  </div>
                ))}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                      <th className="py-2 pr-3 font-semibold">Version</th>
                      <th className="py-2 pr-3 font-semibold">Zero Offset</th>
                      <th className="py-2 pr-3 font-semibold">Counts / g</th>
                      <th className="py-2 pr-3 font-semibold">Status</th>
                      <th className="py-2 font-semibold">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] font-mono tabular-nums">
                    {calibrations.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-3 font-bold text-[var(--text-primary)]">v{c.version}</td>
                        <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                          {typeof c.zero_offset_counts === 'number' ? c.zero_offset_counts.toFixed(1) : '—'}
                        </td>
                        <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                          {typeof c.scale_factor_counts_per_g === 'number'
                            ? c.scale_factor_counts_per_g.toFixed(3)
                            : '—'}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={
                              c.active
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : 'text-[var(--text-muted)]'
                            }
                          >
                            {c.active ? 'Active' : 'Archived'}
                          </span>
                        </td>
                        <td className="py-2.5 font-sans text-[var(--text-secondary)]">{c.operator_note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
