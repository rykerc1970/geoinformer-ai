import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Camera,
  CheckCircle2,
  ChevronDown,
  Cpu,
  HardDrive,
  RefreshCw,
  Scale,
  XCircle,
} from 'lucide-react';
import type {
  BackupResult,
  BenchmarkResult,
  ComponentDiagnostic,
  HealthPayload,
  Hx711ConfigInput,
  ScaleCalibrationRecord,
  ScaleStatus,
  ScanRecord,
} from '../types';
import {
  SAFE_PI_BCM_PINS,
  computeMassFromCounts,
  detectReversedWiring,
  formatMassReadout,
  runComponentDiagnostics,
  validateHx711Config,
} from '../utils/workstationLogic';

interface SetupDiagnosticsViewProps {
  backendMode: 'checking' | 'live' | 'offline';
  health: HealthPayload;
  scale: ScaleStatus;
  calibrations: ScaleCalibrationRecord[];
  isCapturing?: boolean;
  tareMessage?: string | null;
  lastTestCapture?: ScanRecord | null;
  onDismissTareMessage?: () => void;
  onTestCapture: () => Promise<ScanRecord | null> | void;
  onOpenScan?: (scanId: string) => void;
  onTare: (confirm: boolean, allowPanShift?: boolean) => Promise<void> | void;
  onCalibrate: (
    knownMassG: number,
    note: string
  ) => Promise<{ ok: boolean; message: string; reversedPolarityDetected?: boolean }> | {
    ok: boolean;
    message: string;
    reversedPolarityDetected?: boolean;
  };
  onSaveHx711Config: (config: Hx711ConfigInput) => Promise<{ ok: boolean; message: string }>;
  onTestHardware?: () => Promise<{ ok: boolean; message: string }>;
  onRunBenchmark?: () => Promise<BenchmarkResult>;
  onCreateBackup?: () => Promise<BackupResult>;
}

export function SetupDiagnosticsView({
  backendMode,
  health,
  scale,
  calibrations,
  isCapturing = false,
  tareMessage = null,
  lastTestCapture = null,
  onDismissTareMessage,
  onTestCapture,
  onOpenScan,
  onTare,
  onCalibrate,
  onSaveHx711Config,
  onTestHardware,
  onRunBenchmark,
  onCreateBackup,
}: SetupDiagnosticsViewProps) {
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isBenchmarking, setIsBenchmarking] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [isTestingHardware, setIsTestingHardware] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [knownMassInput, setKnownMassInput] = useState('350.0');
  const [calNoteInput, setCalNoteInput] = useState('');
  const [calFeedback, setCalFeedback] = useState<{
    ok: boolean;
    message: string;
    reversed?: boolean;
  } | null>(null);
  const [configFeedback, setConfigFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [testRunSummary, setTestRunSummary] = useState<string | null>(null);
  const [cameraCheckOk, setCameraCheckOk] = useState<boolean | null>(null);

  const [dtBcm, setDtBcm] = useState<number>(scale.dt_bcm ?? 22);
  const [sckBcm, setSckBcm] = useState<number>(scale.sck_bcm ?? 23);
  const [polarityInverted, setPolarityInverted] = useState<boolean>(Boolean(scale.polarity_inverted));
  const [rateSps, setRateSps] = useState<10 | 80>(scale.configured_rate_sps === 80 ? 80 : 10);
  const [channelGain, setChannelGain] = useState<'A-128' | 'A-64' | 'B-32'>(() => {
    if (scale.hx711_channel === 'B') return 'B-32';
    return scale.hx711_gain === 64 ? 'A-64' : 'A-128';
  });

  const gpioSectionRef = useRef<HTMLElement>(null);
  const calibrationSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setDtBcm(scale.dt_bcm ?? 22);
    setSckBcm(scale.sck_bcm ?? 23);
    setPolarityInverted(Boolean(scale.polarity_inverted));
    setRateSps(scale.configured_rate_sps === 80 ? 80 : 10);
    if (scale.hx711_channel === 'B') {
      setChannelGain('B-32');
    } else {
      setChannelGain(scale.hx711_gain === 64 ? 'A-64' : 'A-128');
    }
  }, [
    scale.dt_bcm,
    scale.sck_bcm,
    scale.polarity_inverted,
    scale.configured_rate_sps,
    scale.hx711_channel,
    scale.hx711_gain,
  ]);

  const parsedChannel: 'A' | 'B' = channelGain === 'B-32' ? 'B' : 'A';
  const parsedGain: 128 | 64 | 32 =
    channelGain === 'B-32' ? 32 : channelGain === 'A-64' ? 64 : 128;

  const configValidation = useMemo(
    () =>
      validateHx711Config({
        dt_bcm: dtBcm,
        sck_bcm: sckBcm,
        polarity_inverted: polarityInverted,
        rate_sps: rateSps,
        channel: parsedChannel,
        gain: parsedGain,
      }),
    [dtBcm, sckBcm, polarityInverted, rateSps, parsedChannel, parsedGain]
  );

  const activeCalibration = useMemo(
    () => calibrations.find((c) => c.active) ?? null,
    [calibrations]
  );

  const diagnostics = useMemo(
    () =>
      runComponentDiagnostics({
        backendMode,
        health,
        scale,
        lastCameraCheckOk: cameraCheckOk,
        activeCalibration,
      }),
    [backendMode, health, scale, cameraCheckOk, activeCalibration]
  );

  const activeCalFactor =
    activeCalibration && activeCalibration.scale_factor_counts_per_g > 10
      ? activeCalibration.scale_factor_counts_per_g
      : 1017.229;

  const previewMassIfSaved = useMemo(() => {
    if (!scale.connected || scale.raw_counts === null) return null;
    return computeMassFromCounts(
      scale.raw_counts,
      scale.tare_offset_counts,
      activeCalFactor,
      polarityInverted
    );
  }, [scale.connected, scale.raw_counts, scale.tare_offset_counts, activeCalFactor, polarityInverted]);

  const liveMass = formatMassReadout(scale.reading_g, scale.stability_status, scale.connected, {
    showUnsettledReading: true,
  });
  const reversedWiring = detectReversedWiring(scale);
  const scaleHasFault =
    !scale.connected ||
    scale.stability_status === 'disconnected' ||
    scale.overload_status === 'overload' ||
    (activeCalibration !== null && activeCalibration.scale_factor_counts_per_g <= 10);

  const handleRunConnectionTests = async () => {
    if (isTestingHardware) return;
    setActionError(null);
    setIsTestingHardware(true);
    try {
      if (onTestHardware) {
        const res = await onTestHardware();
        setTestRunSummary(res.message);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Component connection test failed.');
    } finally {
      setIsTestingHardware(false);
    }
  };

  const handleTestCaptureClick = async () => {
    setActionError(null);
    const result = await onTestCapture();
    if (result) {
      setCameraCheckOk(result.decision_status !== 'capture_error');
    }
  };

  const handleRunBenchmark = async () => {
    if (isBenchmarking) return;
    setActionError(null);
    if (!onRunBenchmark || backendMode !== 'live') {
      setActionError('Connect to the Raspberry Pi station to run an on-device LiteRT benchmark.');
      return;
    }
    setIsBenchmarking(true);
    try {
      const res = await onRunBenchmark();
      setBenchmark(res);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to run benchmark.');
    } finally {
      setIsBenchmarking(false);
    }
  };

  const handleBackup = async () => {
    if (isBackingUp) return;
    setActionError(null);
    if (!onCreateBackup || backendMode !== 'live') {
      setActionError('Connect to the Raspberry Pi station to create a local database backup.');
      return;
    }
    setIsBackingUp(true);
    try {
      const res = await onCreateBackup();
      const mb = (res.size_bytes / (1024 * 1024)).toFixed(2);
      setBackupNotice(`Snapshot archived locally: ${res.backup_file} (${mb} MiB · SQLite WAL + media)`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create local backup.');
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleExportDiagnostics = () => {
    const blob = new Blob(
      [JSON.stringify({ health, scale, calibrations, diagnostics }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'geoinformer-diagnostics.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyHx711Config = async () => {
    if (!configValidation.valid || isSavingConfig) return;
    setConfigFeedback(null);
    setIsSavingConfig(true);
    try {
      const res = await onSaveHx711Config(configValidation.normalized);
      setConfigFeedback(res);
    } catch (err) {
      setConfigFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to update HX711 configuration.',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleQuickInvertPolarity = async () => {
    const nextInv = !Boolean(scale.polarity_inverted);
    setPolarityInverted(nextInv);
    setConfigFeedback(null);
    const res = await onSaveHx711Config({
      dt_bcm: dtBcm,
      sck_bcm: sckBcm,
      polarity_inverted: nextInv,
      rate_sps: rateSps,
      channel: parsedChannel,
      gain: parsedGain,
    });
    setConfigFeedback(res);
  };

  const handleSubmitCalibration = async () => {
    const parsed = Number(knownMassInput);
    if (!Number.isFinite(parsed) || parsed < 0.1 || parsed > 5000) {
      setCalFeedback({
        ok: false,
        message: 'Enter a valid reference mass between 0.1 g and 5000.0 g.',
      });
      return;
    }
    setIsCalibrating(true);
    try {
      const res = await onCalibrate(parsed, calNoteInput);
      setCalFeedback({
        ok: res.ok,
        message: res.message,
        reversed: res.reversedPolarityDetected,
      });
    } catch (err) {
      setCalFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Calibration request failed.',
      });
    } finally {
      setIsCalibrating(false);
    }
  };

  const handleDiagnosticAction = (key: ComponentDiagnostic['actionKey']) => {
    if (!key) return;
    if (key === 'invert_polarity') {
      void handleQuickInvertPolarity();
    } else if (key === 'tare_pan') {
      void onTare(true, true);
      calibrationSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (key === 'fix_pins') {
      gpioSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (key === 'test_camera') {
      void handleTestCaptureClick();
    } else if (key === 'calibrate') {
      calibrationSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <div className="space-y-5">
      {/* Clean Header with 2 focused actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
            Hardware Setup
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Verify sensor wiring, configure HX711 pins &amp; A+/A- polarity, and calibrate the scale
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRunConnectionTests()}
            disabled={isTestingHardware}
            className="btn btn-md btn-primary"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${isTestingHardware ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isTestingHardware ? 'Testing...' : 'Run Connection Tests'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleTestCaptureClick()}
            disabled={isCapturing || backendMode !== 'live'}
            className="btn btn-md btn-secondary"
          >
            <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{isCapturing ? 'Capturing...' : 'Test Camera Capture'}</span>
          </button>
        </div>
      </div>

      {(actionError || lastTestCapture) && (
        <div className="panel-card p-4 space-y-3 text-xs">
          {actionError && (
            <div className="text-rose-700 dark:text-rose-400 font-semibold">{actionError}</div>
          )}

          {lastTestCapture && (
            <div className="panel-well p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {lastTestCapture.thumbnail_url ? (
                  <img
                    src={lastTestCapture.thumbnail_url}
                    alt="Diagnostic test capture"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded bg-white p-0.5 object-contain border border-[var(--border-hairline)] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded bg-[var(--bg-well)] shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Camera Test Result: {lastTestCapture.predicted_name ?? lastTestCapture.decision_status.replace(/_/g, ' ')}
                  </div>
                  <div className="font-mono tabular-nums text-[var(--text-muted)] truncate">
                    Blur {lastTestCapture.quality.blur_score?.toFixed(1) ?? '—'} · Exposure{' '}
                    {lastTestCapture.quality.exposure_status} · {lastTestCapture.timings.total_pipeline_ms.toFixed(1)} ms
                  </div>
                </div>
              </div>
              {onOpenScan && (
                <button
                  type="button"
                  onClick={() => onOpenScan(lastTestCapture.scan_id)}
                  className="btn btn-sm btn-secondary shrink-0"
                >
                  Open in Live Scan →
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Compact 3-Card Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="panel-card overflow-hidden">
          <div className="panel-ribbon px-4 py-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
            <Camera className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
            <span>Camera ({health.camera?.model ?? 'OV5647'})</span>
          </div>
          <dl className="p-4 space-y-1.5 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)]">Status</dt>
              <dd
                className={`font-semibold ${
                  backendMode !== 'live'
                    ? 'text-[var(--text-muted)]'
                    : health.camera.ready
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {backendMode !== 'live'
                  ? 'Pi offline'
                  : health.camera.ready
                    ? 'Detected & ready'
                    : 'Not detected'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)]">Resolution</dt>
              <dd>
                {Array.isArray(health.camera?.resolution) ? health.camera.resolution.join('×') : '1296×972'}
              </dd>
            </div>
            {health.camera.error && backendMode === 'live' && (
              <div className="text-[11px] font-sans text-rose-700 dark:text-rose-400 pt-1">
                {health.camera.error}
              </div>
            )}
          </dl>
        </div>

        <div className="panel-card overflow-hidden">
          <div className="panel-ribbon px-4 py-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
            <HardDrive className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
            <span>HX711 Scale</span>
          </div>
          <dl className="p-4 space-y-1.5 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)]">Reading</dt>
              <dd
                className={`font-semibold ${
                  scaleHasFault
                    ? 'text-rose-700 dark:text-rose-400'
                    : reversedWiring
                      ? 'text-[var(--ochre)]'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {scale.connected ? liveMass.primary : 'No scale connected'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)]">GPIO &amp; Raw</dt>
              <dd>
                BCM {scale.dt_bcm}/{scale.sck_bcm} ·{' '}
                {scale.connected && typeof scale.raw_counts === 'number'
                  ? scale.raw_counts.toLocaleString()
                  : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)]">Polarity / Cal</dt>
              <dd>
                {scale.polarity_inverted ? 'Inverted' : 'Normal'} ·{' '}
                {scale.calibration_version > 0 ? `v${scale.calibration_version}` : 'Uncalibrated'}
              </dd>
            </div>
          </dl>
        </div>

        <div className="panel-card overflow-hidden">
          <div className="panel-ribbon px-4 py-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
            <Cpu className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
            <span>Pi Host</span>
          </div>
          <dl className="p-4 space-y-1.5 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)]">Station</dt>
              <dd
                className={`font-semibold ${
                  backendMode === 'live'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {backendMode === 'live' ? `Online (${health.host.hostname})` : 'Offline'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)]">CPU Temp</dt>
              <dd>{health.host.cpu_temp_c !== null ? `${health.host.cpu_temp_c} °C` : '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)]">Storage</dt>
              <dd>
                {backendMode === 'live'
                  ? `${health.storage.free_gb} / ${health.storage.total_gb} GB`
                  : '—'}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Component Checks + HX711 GPIO & Polarity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section
          aria-label="Component connection diagnostics"
          className="lg:col-span-6 panel-card p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[var(--ochre)]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Component Checks</h2>
            </div>
            <button
              type="button"
              onClick={() => void handleRunConnectionTests()}
              disabled={isTestingHardware}
              className="btn btn-sm btn-secondary"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isTestingHardware ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Re-test</span>
            </button>
          </div>

          {testRunSummary && (
            <p className="text-xs font-medium text-[var(--accent-text)] bg-[var(--accent-soft)] border border-[var(--border-hairline)] rounded-md px-3 py-2">
              {testRunSummary}
            </p>
          )}

          <div className="divide-y divide-[var(--border-hairline)]">
            {diagnostics.map((item) => (
              <div key={item.id} className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  {item.status === 'pass' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : item.status === 'warn' ? (
                    <AlertTriangle className="w-4 h-4 text-[var(--ochre)] shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-[var(--text-primary)]">{item.component}</span>
                      <span
                        className={`font-mono font-semibold ${
                          item.status === 'pass'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : item.status === 'warn'
                              ? 'text-[var(--ochre)]'
                              : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {item.summary}
                      </span>
                    </div>
                    <p className="text-[var(--text-secondary)] leading-relaxed">{item.detail}</p>
                  </div>
                </div>
                {item.actionLabel && item.actionKey && (
                  <button
                    type="button"
                    onClick={() => handleDiagnosticAction(item.actionKey)}
                    className="btn btn-sm btn-secondary shrink-0"
                  >
                    {item.actionLabel}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section
          ref={gpioSectionRef}
          aria-label="HX711 GPIO and load-cell wiring configuration"
          className="lg:col-span-6 panel-card p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cable className="w-4 h-4 text-[var(--ochre)]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                HX711 GPIO Pins &amp; Polarity (A+ / A-)
              </h2>
            </div>
            <span className="text-xs font-mono text-[var(--text-muted)]">
              BCM {scale.dt_bcm}/{scale.sck_bcm}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor="hx711-dt-pin" className="block text-[11px] text-[var(--text-muted)] mb-1">
                DT (DOUT) GPIO Pin
              </label>
              <select
                id="hx711-dt-pin"
                value={dtBcm}
                onChange={(e) => setDtBcm(Number(e.target.value))}
                className="input-control w-full font-mono"
              >
                {SAFE_PI_BCM_PINS.map((pin) => (
                  <option key={`dt-${pin.bcm}`} value={pin.bcm}>
                    BCM {pin.bcm} (Header Pin {pin.physical})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hx711-sck-pin" className="block text-[11px] text-[var(--text-muted)] mb-1">
                SCK (PD_SCK) GPIO Pin
              </label>
              <select
                id="hx711-sck-pin"
                value={sckBcm}
                onChange={(e) => setSckBcm(Number(e.target.value))}
                className="input-control w-full font-mono"
              >
                {SAFE_PI_BCM_PINS.map((pin) => (
                  <option key={`sck-${pin.bcm}`} value={pin.bcm}>
                    BCM {pin.bcm} (Header Pin {pin.physical})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="panel-well p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">
                  Load-Cell Polarity (Swap A+ / A- in Software)
                </div>
                <p className="text-[var(--text-secondary)] mt-0.5">
                  Invert polarity here if weights read negative (1- / A- and A+ swapped).
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={polarityInverted}
                onClick={() => setPolarityInverted((v) => !v)}
                className={`btn btn-md shrink-0 ${
                  polarityInverted ? 'btn-accent-outline' : 'btn-secondary'
                }`}
              >
                {polarityInverted ? 'Polarity: Inverted (-1)' : 'Polarity: Normal (+1)'}
              </button>
            </div>

            {previewMassIfSaved !== null && (
              <div className="font-mono tabular-nums text-[11px] text-[var(--text-muted)] pt-1.5 border-t border-[var(--border-hairline)]">
                Raw={scale.raw_counts?.toLocaleString()} · Preview with saved cal factor:{' '}
                <span className="font-semibold text-[var(--text-primary)]">
                  {previewMassIfSaved.toFixed(2)} g
                </span>
              </div>
            )}
          </div>

          <details className="text-xs">
            <summary className="cursor-pointer select-none inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Advanced ADC Settings (Rate, Channel &amp; Gain)</span>
            </summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
              <div>
                <label htmlFor="hx711-rate" className="block text-[11px] text-[var(--text-muted)] mb-1">
                  Sample Rate (RATE Pin)
                </label>
                <select
                  id="hx711-rate"
                  value={rateSps}
                  onChange={(e) => setRateSps(Number(e.target.value) === 80 ? 80 : 10)}
                  className="input-control w-full font-mono"
                >
                  <option value={10}>10 SPS (Low noise)</option>
                  <option value={80}>80 SPS (Fast settle)</option>
                </select>
              </div>

              <div>
                <label htmlFor="hx711-channel" className="block text-[11px] text-[var(--text-muted)] mb-1">
                  Input Channel &amp; Gain
                </label>
                <select
                  id="hx711-channel"
                  value={channelGain}
                  onChange={(e) => setChannelGain(e.target.value as 'A-128' | 'A-64' | 'B-32')}
                  className="input-control w-full font-mono"
                >
                  <option value="A-128">Channel A · Gain 128</option>
                  <option value="A-64">Channel A · Gain 64</option>
                  <option value="B-32">Channel B · Gain 32</option>
                </select>
              </div>
            </div>
          </details>

          {!configValidation.valid && (
            <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">
              {configValidation.errors.join(' ')}
            </p>
          )}

          {configValidation.warnings.length > 0 && (
            <p className="text-xs text-[var(--ochre)]">
              {configValidation.warnings.join(' ')}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleApplyHx711Config()}
              disabled={!configValidation.valid || isSavingConfig}
              className="btn btn-md btn-primary"
            >
              {isSavingConfig ? 'Applying...' : 'Apply HX711 Config'}
            </button>
            {reversedWiring && !polarityInverted && (
              <button
                type="button"
                onClick={() => void handleQuickInvertPolarity()}
                className="btn btn-md btn-secondary"
              >
                Auto-Fix Reversed A+ / A-
              </button>
            )}
          </div>

          {configFeedback && (
            <p
              className={`text-xs font-semibold ${
                configFeedback.ok
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {configFeedback.message}
            </p>
          )}
        </section>
      </div>

      {/* Tare & Calibration + Calibration History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section ref={calibrationSectionRef} className="lg:col-span-5 panel-card p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[var(--ochre)]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Tare &amp; Two-Point Calibration
            </h2>
          </div>

          <div className="space-y-3 text-xs">
            <div className="panel-well p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)]">
                  Step 1. Empty Platform Tare
                </span>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    !scale.connected
                      ? 'text-rose-700 dark:text-rose-400'
                      : scale.overload_status === 'overload'
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {!scale.connected
                    ? 'No scale connected'
                    : scale.overload_status === 'overload'
                      ? 'Overload'
                      : 'Scale Connected'}
                </span>
              </div>
              <p className="text-[var(--text-secondary)]">
                Remove all specimens from the pan. Current raw counts:{' '}
                <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                  {scale.connected && scale.raw_counts !== null ? scale.raw_counts.toLocaleString() : '—'}
                </span>
              </p>
              <button
                type="button"
                onClick={() => void onTare(true, true)}
                disabled={backendMode !== 'live' || !scale.connected}
                className="btn btn-md btn-secondary w-full sm:w-auto"
              >
                Zero / Tare Empty Pan
              </button>
              {tareMessage && (
                <div className="flex items-start justify-between gap-2 text-xs font-medium text-[var(--ochre)] bg-[var(--ochre-soft)] border border-[var(--ochre-border)] rounded-md px-3 py-2">
                  <span>{tareMessage}</span>
                  {onDismissTareMessage && (
                    <button
                      type="button"
                      onClick={onDismissTareMessage}
                      aria-label="Dismiss tare notice"
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)] font-bold px-1"
                    >
                      ×
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="panel-well p-3.5 space-y-2.5">
              <div className="font-semibold text-[var(--text-primary)]">
                Step 2. Known Reference Mass
              </div>
              <p className="text-[var(--text-secondary)]">
                Place a known weight (e.g., 100.0 g or 350.0 g) on the pan, wait until stable, then save:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="cal-mass" className="block text-[11px] text-[var(--text-muted)] mb-1">
                    Known mass (g)
                  </label>
                  <input
                    id="cal-mass"
                    type="number"
                    step="0.1"
                    value={knownMassInput}
                    onChange={(e) => setKnownMassInput(e.target.value)}
                    className="input-control w-full font-mono tabular-nums !bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label htmlFor="cal-note" className="block text-[11px] text-[var(--text-muted)] mb-1">
                    Operator note
                  </label>
                  <input
                    id="cal-note"
                    type="text"
                    value={calNoteInput}
                    onChange={(e) => setCalNoteInput(e.target.value)}
                    placeholder="350g brass weight"
                    className="input-control w-full !bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSubmitCalibration()}
                disabled={isCalibrating || backendMode !== 'live' || !scale.connected}
                className="btn btn-md btn-primary w-full sm:w-auto"
              >
                {isCalibrating ? 'Saving Calibration...' : 'Save New Calibration Version'}
              </button>
            </div>

            {calFeedback && (
              <div className="space-y-2">
                <p
                  className={`text-xs font-semibold ${
                    calFeedback.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {calFeedback.message}
                </p>
                {calFeedback.reversed && (
                  <button
                    type="button"
                    onClick={() => void handleQuickInvertPolarity()}
                    className="btn btn-sm btn-secondary"
                  >
                    Invert A+ / A- Polarity Now
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        <section className="lg:col-span-7 panel-card p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Calibration History
          </h2>

          {calibrations.length === 0 ? (
            <div className="panel-well p-6 text-center text-xs text-[var(--text-muted)]">
              No calibration records loaded. Connect to the Raspberry Pi station to view or save scale calibrations.
            </div>
          ) : (
            <>
              {/* Mobile Card Stack (< 640px) */}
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

              {/* Tablet & Desktop Table (>= 640px) */}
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
        </section>
      </div>

      {/* Collapsed Maintenance & System Tools */}
      <details className="panel-card p-4 sm:p-5 text-xs">
        <summary className="cursor-pointer select-none flex items-center justify-between gap-2 font-bold text-sm text-[var(--text-primary)]">
          <span>Maintenance &amp; System Tools</span>
          <span className="text-xs font-mono font-normal text-[var(--text-muted)]">
            {health.model.model_version} · SQLite {(health.database?.sqlite_wal_mode ?? 'wal').toUpperCase()}
          </span>
        </summary>

        <div className="mt-4 space-y-4">
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono tabular-nums panel-well p-3.5">
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">Inference Runtime</dt>
              <dd className="text-[var(--text-primary)] font-semibold mt-0.5">
                {health.model.runtime_backend} {health.model.runtime_version} ({health.model.num_threads} threads)
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">SQLite &amp; Latency p95</dt>
              <dd className="text-[var(--text-primary)] font-semibold mt-0.5">
                {health.database.total_scans} scans · {health.database.p95_ms} ms p95
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">Data Root</dt>
              <dd className="text-[var(--text-primary)] font-semibold mt-0.5 truncate" title={health.storage.data_root}>
                {health.storage.data_root}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunBenchmark()}
              disabled={isBenchmarking || backendMode !== 'live'}
              className="btn btn-md btn-secondary"
            >
              {isBenchmarking ? 'Benchmarking...' : 'Run 20-Run Benchmark'}
            </button>
            <button
              type="button"
              onClick={() => void handleBackup()}
              disabled={isBackingUp || backendMode !== 'live'}
              className="btn btn-md btn-secondary"
            >
              {isBackingUp ? 'Archiving...' : 'Create Local Backup'}
            </button>
            <button
              type="button"
              onClick={handleExportDiagnostics}
              className="btn btn-md btn-secondary"
            >
              Export Diagnostics JSON
            </button>
          </div>

          {benchmark && (
            <div className="font-mono tabular-nums text-[var(--text-primary)]">
              Benchmark ({benchmark.runs} runs · threads={benchmark.num_threads}): p50={benchmark.p50_ms} ms · p95=
              {benchmark.p95_ms} ms · max={benchmark.max_ms} ms
            </div>
          )}

          {backupNotice && (
            <div className="text-emerald-700 dark:text-emerald-400 font-semibold">{backupNotice}</div>
          )}
        </div>
      </details>
    </div>
  );
}
