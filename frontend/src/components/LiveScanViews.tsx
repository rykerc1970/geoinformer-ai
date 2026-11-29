import { useState } from 'react';
import { Camera, RotateCcw, Scale, X } from 'lucide-react';
import type {
  ScaleStatus,
  ScanRecord,
  Specimen,
  VerificationStatus,
} from '../types';
import {
  decisionLabel,
  formatMassReadout,
  resolveDisplayedSpecimen,
} from '../utils/workstationLogic';
import { SpecimenProfile } from './SpecimenProfile';
import { VerificationCard } from './VerificationCard';
import { VisualComparator } from './VisualComparator';

interface LiveScanViewsProps {
  scan: ScanRecord | null;
  recentScans: ScanRecord[];
  scale: ScaleStatus;
  specimens: Specimen[];
  specimensById: Record<string, Specimen>;
  isCapturing: boolean;
  tareMessage: string | null;
  panPreset: 'pyrite' | 'magnetite' | 'empty' | 'overload';
  viewMode: 'compare' | 'live_feed';
  onChangeViewMode: (mode: 'compare' | 'live_feed') => void;
  onSelectPanPreset: (preset: 'pyrite' | 'magnetite' | 'empty' | 'overload') => void;
  onSelectScan: (scanId: string) => void;
  onDismissTareMessage: () => void;
  onCapture: () => void;
  onNewScan: () => void;
  onTare: (confirm: boolean, allowPanShift?: boolean) => void;
  onVerify: (
    scanId: string,
    status: VerificationStatus,
    correctedId: string | null,
    notes: string | null
  ) => void;
  onOpenSetup: () => void;
  onOpenHistory: () => void;
  isLiveBackend?: boolean;
}

function decisionToneClass(status: ScanRecord['decision_status']): string {
  switch (status) {
    case 'accepted_prediction':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'verification_required':
      return 'text-[var(--ochre)]';
    default:
      return 'text-rose-700 dark:text-rose-400';
  }
}

export function LiveScanViews({
  scan,
  recentScans,
  scale,
  specimens,
  specimensById,
  isCapturing,
  tareMessage,
  panPreset,
  viewMode,
  onChangeViewMode,
  onSelectPanPreset,
  onSelectScan,
  onDismissTareMessage,
  onCapture,
  onNewScan,
  onTare,
  onVerify,
  onOpenSetup,
  onOpenHistory,
  isLiveBackend = false,
}: LiveScanViewsProps) {
  const [confirmTareOpen, setConfirmTareOpen] = useState(false);

  const liveMass = formatMassReadout(scale.reading_g, scale.stability_status);
  const scanMass = scan ? formatMassReadout(scan.mass.value_g, scan.mass.status) : null;
  const resolved = resolveDisplayedSpecimen(scan, specimensById);

  const candidates =
    scan?.top_candidates && scan.top_candidates.length > 0
      ? scan.top_candidates.slice(0, 3)
      : scan?.predicted_name && scan.top1_score !== null
        ? [
            { class_id: scan.predicted_class_id ?? 'top1', name: scan.predicted_name, score: scan.top1_score },
            ...(scan.runner_up_name && scan.runner_up_score !== null
              ? [{ class_id: scan.runner_up_class_id ?? 'top2', name: scan.runner_up_name, score: scan.runner_up_score }]
              : []),
          ]
        : [];

  const margin =
    scan && scan.top1_score !== null && scan.runner_up_score !== null
      ? scan.top1_score - scan.runner_up_score
      : null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 lg:gap-5 items-start">
      {/* Left Control & Telemetry Rail (flattened via contents below lg for mobile/tablet ordering) */}
      <div className="contents lg:block lg:col-span-4 lg:sticky lg:top-20 lg:space-y-5">
        {/* Precision Scale Card with Poster Header Ribbon */}
        <section
          aria-label="Precision scale controls"
          className="order-1 md:order-1 md:col-span-5 lg:order-none panel-card overflow-hidden"
        >
          <div className="panel-ribbon px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
              <Scale className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
              <span>Precision Scale (HX711)</span>
            </div>
            <span
              className={`text-xs font-semibold ${
                scale.stability_status === 'stable'
                  ? 'text-emerald-300'
                  : scale.overload_status === 'overload'
                    ? 'text-rose-300'
                    : 'text-[#E2A43B]'
              }`}
            >
              {scale.stability_status === 'stable'
                ? '● Stable'
                : scale.overload_status === 'overload'
                  ? '✖ Overload'
                  : (scale.stability_status ?? 'connecting').replace(/_/g, ' ')}
            </span>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            <div>
              <div className="font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text-primary)]">
                {liveMass.available && typeof scale.reading_g === 'number' ? (
                  <>
                    {scale.reading_g.toFixed(2)}
                    <span className="text-base font-normal text-[var(--text-muted)] ml-1.5">g</span>
                  </>
                ) : (
                  <span className="text-xl text-rose-700 dark:text-rose-400">{liveMass.primary}</span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-1 font-mono tabular-nums">
                {liveMass.available
                  ? `Spread ${typeof scale.spread_g === 'number' ? scale.spread_g.toFixed(3) : '0.000'} g · ${scale.configured_rate_sps ?? 10} SPS · Cal v${scale.calibration_version ?? 1}`
                  : liveMass.detail}
              </p>
            </div>

            <div className="text-xs text-[var(--text-secondary)] border-t border-[var(--border-hairline)] pt-3 flex items-center justify-between gap-2">
              <span>
                {liveMass.available && typeof scale.reading_g === 'number'
                  ? `Next Pi scan will snapshot ${scale.reading_g.toFixed(2)} g.`
                  : 'Scale unavailable — scan proceeds as image-only.'}
              </span>
              {!liveMass.available && (
                <button
                  type="button"
                  onClick={onOpenSetup}
                  className="btn btn-sm btn-secondary shrink-0"
                >
                  Calibrate →
                </button>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={onCapture}
                disabled={isCapturing}
                className="btn btn-lg btn-primary w-full"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>{isCapturing ? 'Capturing Specimen...' : 'Capture Specimen'}</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmTareOpen((v) => !v)}
                  className="btn btn-md btn-secondary w-full"
                >
                  Tare Pan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmTareOpen(false);
                    onNewScan();
                  }}
                  disabled={!scan && viewMode === 'live_feed'}
                  className="btn btn-md !px-2.5 sm:!px-3 btn-secondary w-full"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline lg:hidden">Clear</span>
                  <span className="md:hidden lg:inline truncate">New Scan / Clear</span>
                </button>
              </div>
            </div>

            {confirmTareOpen && (
              <div className="panel-well p-3 space-y-2.5 text-xs">
                <p className="text-[var(--text-secondary)]">
                  Confirm the scale platform is empty and settled before zeroing tare offset.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onTare(true, false);
                      setConfirmTareOpen(false);
                    }}
                    className="btn btn-sm btn-primary"
                  >
                    Confirm Empty Pan Tare
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmTareOpen(false)}
                    className="btn btn-sm btn-secondary"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {tareMessage && (
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-[var(--ochre)] bg-[var(--ochre-soft)] border border-[var(--ochre-border)] rounded-md px-3 py-2">
                <span>{tareMessage}</span>
                <button
                  type="button"
                  onClick={onDismissTareMessage}
                  aria-label="Dismiss tare notice"
                  className="btn btn-icon btn-compact !h-6 !w-6 btn-secondary shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Browser Preview Simulator (omitted on physical Pi runtime) */}
            {!isLiveBackend && (
              <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
                <label htmlFor="pan-sim-select" className="text-[var(--text-muted)] whitespace-nowrap">
                  Preview pan sample
                </label>
                <select
                  id="pan-sim-select"
                  value={panPreset}
                  onChange={(e) =>
                    onSelectPanPreset(e.target.value as 'pyrite' | 'magnetite' | 'empty' | 'overload')
                  }
                  className="input-control w-full lg:w-auto lg:!h-8 text-xs min-w-0"
                >
                  <option value="pyrite">Pyrite on pan (142.35 g)</option>
                  <option value="magnetite">Magnetite on pan (218.60 g)</option>
                  <option value="empty">Empty pan (0.00 g)</option>
                  <option value="overload">Scale overload / drift</option>
                </select>
              </div>
            )}
          </div>
        </section>

        {/* Classification & Human Verification Card (or Cleared Ready Card) */}
        {!scan ? (
          <section
            aria-label="Cleared scan stage"
            className="order-4 md:order-2 md:col-span-7 lg:order-none panel-card p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                ● Bench Stage Cleared
              </p>
              <span className="text-xs font-mono text-[var(--text-muted)]">Standby</span>
            </div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Ready for New Specimen
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Center the next rock or mineral inside the camera framing guide, verify a stable pan mass above, then press{' '}
              <span className="font-semibold text-[var(--text-primary)]">Capture Specimen</span>.
            </p>
            {recentScans.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectScan(recentScans[0].scan_id)}
                className="btn btn-sm btn-secondary w-full"
              >
                Reload Latest Scan ({recentScans[0].predicted_name ?? 'Last Capture'})
              </button>
            )}
          </section>
        ) : (
          <section
            aria-label="Classification and verification"
            className="order-4 md:order-2 md:col-span-7 lg:order-none panel-card p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className={`text-xs font-semibold ${decisionToneClass(scan.decision_status)}`}>
                  {decisionLabel(scan.decision_status)}
                </p>
                <h2 className="text-xl font-bold text-[var(--text-primary)] mt-0.5">
                  {scan.predicted_name ?? 'No Class Accepted'}
                </h2>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-lg font-bold text-[var(--text-primary)]">
                  {scan.top1_score !== null ? `${(scan.top1_score * 100).toFixed(1)}%` : '—'}
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {margin !== null ? `Margin +${(margin * 100).toFixed(1)}%` : 'Top-1 score'}
                </div>
              </div>
            </div>

            {/* Top-3 Candidate Probabilities */}
            {candidates.length > 0 && (
              <div className="space-y-2.5">
                {candidates.map((cand, idx) => {
                  const pct = Math.min(100, Math.max(0, cand.score * 100));
                  return (
                    <div key={`${cand.class_id}-${idx}`} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span
                          className={
                            idx === 0
                              ? 'font-semibold text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)]'
                          }
                        >
                          {idx + 1}. {cand.name}
                        </span>
                        <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                          {pct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-sm bg-[var(--bg-well)] overflow-hidden">
                        <div
                          className={`h-full ${
                            idx === 0 ? 'bg-[var(--ochre-bright)]' : 'bg-[var(--border-strong)]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {scan.rejection_reason && (
              <p className="text-xs text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/60 rounded-md p-2.5">
                {scan.rejection_reason}
              </p>
            )}

            <dl className="grid grid-cols-2 gap-3 text-xs border-t border-[var(--border-hairline)] pt-3">
              <div className="min-w-0">
                <dt className="text-[var(--text-muted)]">Recorded Mass</dt>
                <dd className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-0.5 truncate">
                  {scanMass?.primary ?? '—'}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[var(--text-muted)]">Pipeline Latency</dt>
                <dd className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-0.5 truncate">
                  {(scan.timings.total_pipeline_ms ?? 0).toFixed(1)} ms{' '}
                  <span className="text-[var(--text-muted)] font-normal">
                    ({(scan.timings.inference_ms ?? 0).toFixed(0)} ms AI)
                  </span>
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[var(--text-muted)]">Quality Gate</dt>
                <dd className="font-mono tabular-nums text-[var(--text-secondary)] mt-0.5 truncate">
                  Blur{' '}
                  {scan.quality.blur_score !== null && scan.quality.blur_score !== undefined
                    ? scan.quality.blur_score.toFixed(0)
                    : '—'}{' '}
                  · {scan.quality.exposure_status ?? 'unknown'}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[var(--text-muted)]">Source & Versions</dt>
                <dd className="font-mono text-[var(--text-secondary)] mt-0.5 truncate" title={scan.model_version}>
                  {scan.source === 'pi-camera' ? 'Pi Cam' : 'Upload'} · {scan.preprocessing_version}
                </dd>
              </div>
            </dl>

            <div className="border-t border-[var(--border-hairline)] pt-3">
              <VerificationCard scan={scan} specimens={specimens} onVerify={onVerify} />
            </div>
          </section>
        )}
      </div>

      {/* Right Stage: Recent Captures Bar + Compact Visual Comparator + Specimen Profile */}
      <div className="contents lg:block lg:col-span-8 lg:space-y-4">
        {recentScans.length > 0 && (
          <section
            aria-label="Recent bench captures"
            className="order-2 md:order-3 md:col-span-12 lg:order-none panel-card px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2 overflow-x-auto min-w-0 w-full pb-0.5 sm:pb-0">
              {recentScans.slice(0, 5).map((item) => {
                const active = item.scan_id === scan?.scan_id;
                const massFmt = formatMassReadout(item.mass.value_g, item.mass.status);
                return (
                  <button
                    key={item.scan_id}
                    type="button"
                    onClick={() => onSelectScan(item.scan_id)}
                    className={`flex items-center gap-2.5 px-2.5 py-2 sm:py-1.5 rounded-md border text-left transition-colors shrink-0 ${
                      active
                        ? 'bg-[var(--bg-subtle)] border-[var(--ochre-bright)] ring-1 ring-[#D4942A]/30'
                        : 'bg-transparent border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {item.thumbnail_url ? (
                      <img
                        src={item.thumbnail_url}
                        alt={item.predicted_name ?? 'Scan thumbnail'}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded bg-white p-0.5 object-contain border border-[var(--border-hairline)] shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded bg-[var(--bg-well)] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {item.predicted_name ?? 'Rejected Frame'}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                        {item.top1_score !== null ? `${(item.top1_score * 100).toFixed(0)}%` : 'Gate'} ·{' '}
                        {massFmt.available ? massFmt.primary : 'No mass'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onOpenHistory}
              className="btn btn-sm btn-secondary w-full sm:w-auto shrink-0"
            >
              Ledger ({recentScans.length}) →
            </button>
          </section>
        )}

        <VisualComparator
          scan={scan}
          resolved={resolved}
          panPreset={panPreset}
          viewMode={viewMode}
          onChangeViewMode={onChangeViewMode}
          heightClass="h-48 sm:h-56 md:h-64 lg:h-56"
          isLiveBackend={isLiveBackend}
          className="order-3 md:order-4 md:col-span-12 lg:order-none"
        />

        <SpecimenProfile
          specimen={resolved.specimen}
          scanKey={scan?.scan_id}
          source={resolved.source}
          mode="full"
          stageCleared={!scan}
          className="order-5 md:order-5 md:col-span-12 lg:order-none"
        />
      </div>
    </div>
  );
}
