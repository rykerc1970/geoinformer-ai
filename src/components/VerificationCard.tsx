import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { ScanRecord, Specimen, VerificationStatus } from '../types';

interface VerificationCardProps {
  scan: ScanRecord;
  specimens: Specimen[];
  onVerify: (
    scanId: string,
    status: VerificationStatus,
    correctedId: string | null,
    notes: string | null
  ) => void;
}

export function VerificationCard({ scan, specimens, onVerify }: VerificationCardProps) {
  const [selectedCorrection, setSelectedCorrection] = useState<string>(
    scan.user_verification.corrected_specimen_id || scan.predicted_class_id || specimens[0]?.id || 'granite'
  );
  const [notes, setNotes] = useState<string>(scan.user_verification.notes ?? '');
  const [showCorrectionPicker, setShowCorrectionPicker] = useState(
    scan.user_verification.status === 'corrected'
  );

  useEffect(() => {
    setSelectedCorrection(
      scan.user_verification.corrected_specimen_id || scan.predicted_class_id || specimens[0]?.id || 'granite'
    );
    setNotes(scan.user_verification.notes ?? '');
    setShowCorrectionPicker(scan.user_verification.status === 'corrected');
  }, [
    scan.scan_id,
    scan.user_verification.status,
    scan.user_verification.corrected_specimen_id,
    scan.user_verification.notes,
    scan.predicted_class_id,
    specimens,
  ]);

  const savedNotes = scan.user_verification.notes ?? '';
  const notesDirty = notes.trim() !== savedNotes.trim();

  const statusBadgeText: Record<VerificationStatus, string> = {
    unverified: 'Unverified',
    confirmed: 'Confirmed by Operator',
    corrected: `Corrected to ${
      specimens.find((s) => s.id === scan.user_verification.corrected_specimen_id)?.name ??
      scan.user_verification.corrected_specimen_id ??
      'manual'
    }`,
    rejected: 'Marked Incorrect',
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">Human Verification</h3>
        <span
          className={`text-xs font-semibold ${
            scan.user_verification.status === 'confirmed'
              ? 'text-emerald-700 dark:text-emerald-400'
              : scan.user_verification.status === 'corrected'
                ? 'text-[var(--ochre)]'
                : scan.user_verification.status === 'rejected'
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-[var(--text-muted)]'
          }`}
        >
          {statusBadgeText[scan.user_verification.status]}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => {
            setShowCorrectionPicker(false);
            onVerify(scan.scan_id, 'confirmed', null, notes.trim() || null);
          }}
          className={`btn btn-md !px-2 sm:!px-3 w-full ${
            scan.user_verification.status === 'confirmed' ? 'btn-success' : 'btn-secondary'
          }`}
        >
          Confirm
        </button>

        <button
          type="button"
          onClick={() => setShowCorrectionPicker((v) => !v)}
          className={`btn btn-md !px-2 sm:!px-3 w-full ${
            scan.user_verification.status === 'corrected' || showCorrectionPicker
              ? 'btn-accent-outline'
              : 'btn-secondary'
          }`}
        >
          Correct
        </button>

        <button
          type="button"
          onClick={() => {
            setShowCorrectionPicker(false);
            onVerify(scan.scan_id, 'rejected', null, notes.trim() || null);
          }}
          className={`btn btn-md !px-2 sm:!px-3 w-full ${
            scan.user_verification.status === 'rejected' ? 'btn-danger' : 'btn-secondary'
          }`}
        >
          Reject
        </button>
      </div>

      {showCorrectionPicker && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <label htmlFor={`correct-select-${scan.scan_id}`} className="sr-only">
            Correct specimen class
          </label>
          <select
            id={`correct-select-${scan.scan_id}`}
            value={selectedCorrection}
            onChange={(e) => setSelectedCorrection(e.target.value)}
            className="input-control w-full sm:flex-1"
          >
            {specimens.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onVerify(scan.scan_id, 'corrected', selectedCorrection, notes.trim() || null)}
            className="btn btn-md btn-primary w-full sm:w-auto shrink-0"
          >
            Save Correction
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <label htmlFor={`notes-${scan.scan_id}`} className="sr-only">
          Verification notes
        </label>
        <input
          id={`notes-${scan.scan_id}`}
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Add grain texture, fizz test, hardness, or kit number notes..."
          className="input-control w-full sm:flex-1"
        />
        {notesDirty && (
          <button
            type="button"
            onClick={() =>
              onVerify(
                scan.scan_id,
                scan.user_verification.status,
                scan.user_verification.corrected_specimen_id,
                notes.trim() || null
              )
            }
            className="btn btn-md btn-secondary w-full sm:w-auto shrink-0"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Save Note</span>
          </button>
        )}
      </div>

      {scan.user_verification.verified_at && (
        <p className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
          Logged{' '}
          {new Date(scan.user_verification.verified_at).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })}
        </p>
      )}
    </div>
  );
}
