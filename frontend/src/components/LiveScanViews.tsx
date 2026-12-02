import { useState } from 'react';
import { AlertTriangle, Camera, RotateCcw, Scale, Smartphone, X } from 'lucide-react';
import type {
  CameraSource,
  HealthPayload,
  ScaleStatus,
  ScanRecord,
  Specimen,
  VerificationStatus,
} from '../types';
import {
  decisionLabel,
  detectReversedWiring,
  formatMassReadout,
  formatScanSourceLabel,
  formatSuspectedLabel,
  resolveDisplayedSpecimen,
} from '../utils/workstationLogic';
import { SpecimenProfile } from './SpecimenProfile';
import { VerificationCard } from './VerificationCard';
import { VisualComparator } from './VisualComparator';

interface LiveScanViewsProps {
  scan: ScanRecord | null;
  recentScans: ScanRecord[];
  scale: ScaleStatus;
  cameraStatus: HealthPayload['camera'];
  specimens: Specimen[];
  specimensById: Record<string, Specimen>;
  isCapturing: boolean;
  tareMessage: string | null;
  viewMode: 'compare' | 'live_feed';
  cameraSource: CameraSource;
  onChangeViewMode: (mode: 'compare' | 'live_feed') => void;
  onChangeCameraSource: (source: CameraSource) => void;
  onSelectScan: (scanId: string) => void;
  onDismissTareMessage: () => void;
  onCapture: () => void;
  onCaptureDeviceFile: (file: File) => void;
  onRegisterCaptureHandler: (handler: (() => void) | null) => void;
  onNewScan: () => void;
  onTare: (confirm: boolean, allowPanShift?: boolean) => void;
  onTogglePolarity: () => void;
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
  cameraStatus,
  specimens,
  specimensById,
  isCapturing,
  tareMessage,
  viewMode,
  cameraSource,
  onChangeViewMode,
  onChangeCameraSource,
  onSelectScan,
  onDismissTareMessage,
  onCapture,
  onCaptureDeviceFile,
  onRegisterCaptureHandler,
  onNewScan,
  onTare,
  onTogglePolarity,
  onVerify,
  onOpenSetup,
  onOpenHistory,
  isLiveBackend = false,
}: LiveScanViewsProps) {
  const [confirmTareOpen, setConfirmTareOpen] = useState(false);

  const liveMass = formatMassReadout(scale.reading_g, scale.stability_status, scale.connected, {
    showUnsettledReading: true,
  });
  const reversedWiring = detectReversedWiring(scale);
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

  const suspectedLabel = formatSuspectedLabel(scan ?? null);

  const margin =
    scan && scan.top1_score !== null && scan.runner_up_score !== null
      ? scan.top1_score - scan.runner_up_score
      : null;

  const isDisconnected = !scale.connected || scale.stability_status === 'disconnected';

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
                isDisconnected
                  ? 'text-rose-300'
                  : scale.stability_status === 'stable'
                    ? reversedWiring
                      ? 'text-[#E2A43B]'
                      : 'text-emerald-300'
                    : scale.overload_status === 'overload'
                      ? 'text-rose-300'
                      : 'text-[#E2A43B]'
              }`}
            >
              {isDisconnected
                ? '○ Disconnected'
                : scale.stability_status === 'stable'
                  ? reversedWiring
                    ? '▲ Polarity Reversed'
                    : '● Stable'
                  : scale.overload_status === 'overload'
                    ? '✖ Overload'
                    : scale.stability_status === 'unstable'
                      ? '≈ Settling'
                      : scale.stability_status === 'warming_up'
                        ? '◌ Warming up'
                        : (scale.stability_status ?? 'connecting').replace(/_/g, ' ')}
            </span>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            <div>
              <div
                data-testid="live-scale-mass"
                className="font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text-primary)]"
              >
                {liveMass.available && typeof scale.reading_g === 'number' ? (
                  <span
                    className={
                      scale.stability_status !== 'stable' && !reversedWiring
                        ? 'text-[var(--ochre)]'
                        : undefined
                    }
                  >
                    {scale.reading_g.toFixed(2)}
                    <span className="text-base font-normal text-[var(--text-muted)] ml-1.5">g</span>
                  </span>
                ) : (
                  <span className="text-xl text-rose-700 dark:text-rose-400">{liveMass.primary}</span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-1 font-mono tabular-nums">
                {liveMass.available
                  ? `${scale.stability_status === 'unstable' ? 'Live settling · ' : scale.stability_status === 'warming_up' ? 'Warming up · ' : ''}Spread ${typeof scale.spread_g === 'number' ? scale.spread_g.toFixed(3) : '0.000'} g · ${scale.configured_rate_sps ?? 10} SPS · BCM ${scale.dt_bcm}/${scale.sck_bcm}${scale.polarity_inverted ? ' · Inv' : ''}`
                  : isDisconnected
                    ? `${liveMass.detail} · DT=BCM ${scale.dt_bcm} / SCK=BCM ${scale.sck_bcm}`
                    : liveMass.detail}
              </p>
            </div>

            {reversedWiring && (
              <div className="rounded-md border border-[var(--ochre-border)] bg-[var(--ochre-soft)] p-3 text-xs space-y-2">
                <div className="flex items-start gap-2 text-[var(--ochre)] font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Negative mass detected — A+ and A- load-cell wires may be reversed.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onTogglePolarity}
                  className="btn btn-sm btn-primary w-full"
                >
                  Invert A+ / A- Polarity in Software
                </button>
              </div>
            )}

            <div className="text-xs text-[var(--text-secondary)] border-t border-[var(--border-hairline)] pt-3 flex items-center justify-between gap-2">
              <span>
                {liveMass.available && typeof scale.reading_g === 'number'
                  ? scale.stability_status === 'stable'
                    ? `Next Pi scan will snapshot ${scale.reading_g.toFixed(2)} g.`
                    : `Live stream (${scale.reading_g.toFixed(2)} g) — hold pan steady before capture.`
                  : isDisconnected
                    ? 'No scale connected — scan proceeds as image-only.'
                    : 'Scale unavailable — scan proceeds as image-only.'}
              </span>
              {(!liveMass.available || isDisconnected) && (
                <button
                  type="button"
                  onClick={onOpenSetup}
                  className="btn btn-sm btn-secondary shrink-0"
                >
                  {isDisconnected ? 'Test & Setup →' : 'Calibrate →'}
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-muted)]">Camera input</span>
                <div
                  role="group"
                  aria-label="Capture camera input"
                  className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 gap-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={cameraSource === 'pi_rig'}
                    onClick={() => onChangeCameraSource('pi_rig')}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded transition-colors ${
                      cameraSource === 'pi_rig'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Camera className="w-3 h-3" aria-hidden="true" />
                    <span>Pi OV5647</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={cameraSource === 'device_camera'}
                    onClick={() => {
                      onChangeCameraSource('device_camera');
                      onChangeViewMode('live_feed');
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded transition-colors ${
                      cameraSource === 'device_camera'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Smartphone className="w-3 h-3" aria-hidden="true" />
                    <span>Phone / Tablet</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={onCapture}
                disabled={isCapturing}
                className="btn btn-lg btn-primary w-full"
              >
                {cameraSource === 'device_camera' ? (
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Camera className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {isCapturing
                    ? 'Capturing Specimen...'
                    : cameraSource === 'device_camera'
                      ? 'Capture (Phone / Tablet Cam)'
                      : 'Capture Specimen'}
                </span>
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
                  {isDisconnected
                    ? 'No scale connected. Check HX711 DT/SCK wiring in Hardware Setup before taring.'
                    : 'Confirm the scale platform is empty and settled before zeroing tare offset.'}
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
          </div>
        </section>

        {/* Classification & Human Verification Card (or Ready-for-Scan Standby Card) */}
        {!scan ? (
          <section
            aria-label="Ready for specimen scan"
            className="order-4 md:order-2 md:col-span-7 lg:order-none panel-card p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                ● Ready for Scan
              </p>
              <span className="text-xs font-mono text-[var(--text-muted)]">Standby</span>
            </div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Ready for New Specimen
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {cameraSource === 'device_camera' ? (
                <>
                  Center the rock specimen inside your phone/tablet viewfinder, check the scale status above, then press{' '}
                  <span className="font-semibold text-[var(--text-primary)]">Capture (Phone / Tablet Cam)</span>.
                </>
              ) : (
                <>
                  Center the rock specimen right of the pan bolts inside the framing guide, check the scale status above, then press{' '}
                  <span className="font-semibold text-[var(--text-primary)]">Capture Specimen</span>.
                </>
              )}
            </p>
            <dl className="grid grid-cols-2 gap-2.5 text-xs border-t border-[var(--border-hairline)] pt-3 font-mono tabular-nums">
              <div>
                <dt className="text-[var(--text-muted)] font-sans">Camera Stage</dt>
                <dd className="font-semibold text-[var(--text-primary)] mt-0.5">
                  {cameraSource === 'device_camera'
                    ? 'Phone / Tablet Cam'
                    : !isLiveBackend
                      ? 'Pi Offline'
                      : cameraStatus.ready
                        ? 'OV5647 Ready'
                        : 'OV5647 Fault'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)] font-sans">Scale Link</dt>
                <dd
                  className={`font-semibold mt-0.5 ${
                    isDisconnected
                      ? 'text-rose-700 dark:text-rose-400'
                      : reversedWiring
                        ? 'text-[var(--ochre)]'
                        : 'text-[var(--text-primary)]'
                  }`}
                >
                  {isDisconnected ? 'No scale connected' : liveMass.primary}
                </dd>
              </div>
            </dl>
            {recentScans.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectScan(recentScans[0].scan_id)}
                className="btn btn-sm btn-secondary w-full"
              >
                Inspect Latest Scan ({recentScans[0].predicted_name ?? 'Last Capture'})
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
                {suspectedLabel && (
                  <p data-testid="suspected-candidates" className="text-sm text-[var(--text-secondary)] mt-1">
                    {suspectedLabel}
                    <span className="text-xs text-[var(--text-muted)]"> (low confidence, verify physically)</span>
                  </p>
                )}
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
                  {formatScanSourceLabel(scan.source, true)} · {scan.preprocessing_version}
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
          cameraStatus={cameraStatus}
          viewMode={viewMode}
          onChangeViewMode={onChangeViewMode}
          cameraSource={cameraSource}
          onChangeCameraSource={onChangeCameraSource}
          onCaptureDeviceFile={onCaptureDeviceFile}
          onRegisterCaptureHandler={onRegisterCaptureHandler}
          isCapturing={isCapturing}
          heightClass="h-48 sm:h-56 md:h-64 lg:h-56"
          isLiveBackend={isLiveBackend}
          className="order-3 md:order-4 md:col-span-12 lg:order-none"
        />

        <SpecimenProfile
          specimen={resolved.specimen}
          scan={scan}
          specimensById={specimensById}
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
