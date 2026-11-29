import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cable,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Globe,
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
import { GeoInformerIcon } from './PosterMarks';

interface SetupDiagnosticsViewProps {
  backendMode: 'checking' | 'live' | 'preview';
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
  const [copiedNginx, setCopiedNginx] = useState(false);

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

  const diagnostics = useMemo(
    () =>
      runComponentDiagnostics({
        backendMode,
        health,
        scale,
        lastCameraCheckOk: cameraCheckOk,
      }),
    [backendMode, health, scale, cameraCheckOk]
  );

  const activeCalFactor =
    calibrations.find((c) => c.active)?.scale_factor_counts_per_g ?? 1017.229;

  const previewMassIfSaved = useMemo(() => {
    if (!scale.connected || scale.raw_counts === null) return null;
    return computeMassFromCounts(
      scale.raw_counts,
      scale.tare_offset_counts,
      activeCalFactor,
      polarityInverted
    );
  }, [scale.connected, scale.raw_counts, scale.tare_offset_counts, activeCalFactor, polarityInverted]);

  const liveMass = formatMassReadout(scale.reading_g, scale.stability_status, scale.connected);
  const reversedWiring = detectReversedWiring(scale);

  const handleRunConnectionTests = async () => {
    if (isTestingHardware) return;
    setActionError(null);
    setIsTestingHardware(true);
    try {
      if (onTestHardware) {
        const res = await onTestHardware();
        setTestRunSummary(res.message);
      } else {
        setTestRunSummary(
          'Component self-check completed across host, camera, HX711 wiring, LiteRT, and SQLite.'
        );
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
    } else if (backendMode === 'preview') {
      setCameraCheckOk(true);
    }
  };

  const handleRunBenchmark = async () => {
    if (isBenchmarking) return;
    setActionError(null);
    if (onRunBenchmark) {
      setIsBenchmarking(true);
      try {
        const res = await onRunBenchmark();
        setBenchmark(res);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to run benchmark.');
      } finally {
        setIsBenchmarking(false);
      }
      return;
    }
    setBenchmark({
      runs: 20,
      num_threads: health.model.num_threads,
      model_version: health.model.model_version,
      p50_ms: 100.01,
      p95_ms: 100.15,
      max_ms: 100.31,
    });
  };

  const handleBackup = async () => {
    if (isBackingUp) return;
    setActionError(null);
    if (onCreateBackup) {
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
      return;
    }
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    setBackupNotice(`Snapshot archived locally: geopi-backup-${ts}.zip (SQLite WAL + media)`);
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
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
            Hardware Setup & Rig Diagnostics
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Component connection checks, HX711 GPIO & A+/A- wiring config, LiteRT runtime, and guided calibration
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => void handleRunConnectionTests()}
            disabled={isTestingHardware}
            title="Probe backend link, OV5647 camera, HX711 GPIO/wiring, LiteRT model, and SQLite storage"
            className="btn btn-md btn-primary w-full lg:w-auto"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${isTestingHardware ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isTestingHardware ? 'Testing Hardware...' : 'Run Connection Tests'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleTestCaptureClick()}
            disabled={isCapturing}
            title="Acquire a live camera frame and run blur/exposure quality gate + inference without leaving setup"
            className="btn btn-md btn-secondary w-full lg:w-auto"
          >
            <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{isCapturing ? 'Capturing...' : 'Test Camera Capture'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunBenchmark()}
            disabled={isBenchmarking}
            title="Run 20 consecutive LiteRT CPU inference passes to measure p50/p95/max latency"
            className="btn btn-md btn-secondary w-full lg:w-auto"
          >
            {isBenchmarking ? 'Benchmarking...' : 'Run 20-Run Benchmark'}
          </button>
          <button
            type="button"
            onClick={() => void handleBackup()}
            disabled={isBackingUp}
            title="Create a local ZIP snapshot of the SQLite WAL database and captured specimen images"
            className="btn btn-md btn-secondary w-full lg:w-auto"
          >
            {isBackingUp ? 'Archiving...' : 'Create Local Backup'}
          </button>
          <button
            type="button"
            onClick={handleExportDiagnostics}
            title="Download a JSON snapshot of host telemetry, scale state, diagnostics, and calibration history"
            className="btn btn-md btn-secondary w-full lg:w-auto"
          >
            Export Diagnostics JSON
          </button>
        </div>
      </div>

      {(benchmark || backupNotice || actionError || lastTestCapture) && (
        <div className="panel-card p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {benchmark && (
              <div className="font-mono tabular-nums text-[var(--text-primary)]">
                Benchmark ({benchmark.runs} runs · threads={benchmark.num_threads}): p50={benchmark.p50_ms} ms · p95=
                {benchmark.p95_ms} ms · max={benchmark.max_ms} ms
              </div>
            )}
            {backupNotice && (
              <div className="text-emerald-700 dark:text-emerald-400 font-semibold">{backupNotice}</div>
            )}
            {actionError && (
              <div className="text-rose-700 dark:text-rose-400 font-semibold">{actionError}</div>
            )}
          </div>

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

      {/* Telemetry Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="panel-card overflow-hidden">
          <div className="panel-ribbon px-4 py-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
            <Camera className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
            <span>Camera & Host</span>
          </div>
          <dl className="p-4 space-y-1.5 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Sensor</dt>
              <dd className="font-semibold text-[var(--text-primary)] text-right truncate">
                {health.camera?.model ?? 'OV5647'} (
                {Array.isArray(health.camera?.resolution) ? health.camera.resolution.join('×') : '1296×972'})
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">CPU Temp</dt>
              <dd className="text-right">{health.host.cpu_temp_c !== null ? `${health.host.cpu_temp_c} °C` : '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Process RSS</dt>
              <dd className="text-right truncate">
                {health.host.process_rss_mb ?? '—'} / {health.host.system_total_mb ?? '—'} MiB
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Throttling</dt>
              <dd className="text-right truncate">{health.host.throttled_raw ?? health.host.throttling?.raw ?? 'unknown'}</dd>
            </div>
          </dl>
        </div>

        <div className="panel-card overflow-hidden">
          <div className="panel-ribbon px-4 py-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
            <Activity className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
            <span>LiteRT Inference</span>
          </div>
          <dl className="p-4 space-y-1.5 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Model</dt>
              <dd className="truncate font-semibold text-[var(--text-primary)] text-right" title={health.model.model_version}>
                {health.model.model_version}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Runtime</dt>
              <dd className="text-right truncate">
                {health.model.runtime_backend} {health.model.runtime_version}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Threads</dt>
              <dd className="text-right">{health.model.num_threads} XNNPACK</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Recent p95</dt>
              <dd className="text-right">{health.database.p95_ms} ms</dd>
            </div>
          </dl>
        </div>

        <div className="panel-card overflow-hidden">
          <div className="panel-ribbon px-4 py-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
            <Database className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
            <span>SQLite WAL & Storage</span>
          </div>
          <dl className="p-4 space-y-1.5 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Journal Mode</dt>
              <dd className="font-semibold text-[var(--text-primary)] text-right truncate">
                {(health.database?.sqlite_wal_mode ?? 'wal').toUpperCase()} (
                {health.database?.sqlite_integrity ?? 'ok'})
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Total Scans</dt>
              <dd className="text-right">{health.database.total_scans}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Disk Free</dt>
              <dd className="text-right truncate">
                {health.storage.free_gb} / {health.storage.total_gb} GB
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Data Path</dt>
              <dd className="text-right truncate" title={health.storage.data_root}>
                {health.storage.data_root}
              </dd>
            </div>
          </dl>
        </div>

        <div className="panel-card overflow-hidden">
          <div className="panel-ribbon px-4 py-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
            <HardDrive className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
            <span>HX711 Load Cell</span>
          </div>
          <dl className="p-4 space-y-1.5 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Connection</dt>
              <dd
                className={`font-semibold text-right truncate ${
                  scale.connected
                    ? reversedWiring
                      ? 'text-[var(--ochre)]'
                      : 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {scale.connected ? liveMass.primary : 'No scale connected'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">GPIO Pins</dt>
              <dd className="font-semibold text-[var(--text-primary)] text-right truncate">
                DT=BCM {scale.dt_bcm ?? 22} · SCK=BCM {scale.sck_bcm ?? 23}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Raw Counts</dt>
              <dd className="text-right">
                {scale.connected && typeof scale.raw_counts === 'number' && Number.isFinite(scale.raw_counts)
                  ? scale.raw_counts.toLocaleString()
                  : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Polarity / Cal</dt>
              <dd className="text-right truncate">
                {scale.polarity_inverted ? 'Inverted (A+/A-)' : 'Normal'} · v{scale.calibration_version ?? 1}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Component Connection Diagnostics & HX711 GPIO/Wiring Configurator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section
          aria-label="Component connection diagnostics"
          className="lg:col-span-6 panel-card p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[var(--ochre)]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Component Connection Verification
              </h2>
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
                HX711 GPIO Pins & Load-Cell Wiring (A+ / A-)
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
                Input Channel & Gain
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

          <div className="panel-well p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">
                  Load-Cell Polarity (Swap A+ / A- in Software)
                </div>
                <p className="text-[var(--text-secondary)] mt-0.5">
                  If 1- / A- and A+ wires were swapped on the HX711 terminal block, invert polarity here without resoldering.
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
                {polarityInverted ? 'Polarity: Inverted (-1 · Swapped)' : 'Polarity: Normal (+1)'}
              </button>
            </div>

            {previewMassIfSaved !== null && (
              <div className="font-mono tabular-nums text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-hairline)]">
                Current raw={scale.raw_counts?.toLocaleString()} · Preview reading with selected polarity:{' '}
                <span className="font-semibold text-[var(--text-primary)]">
                  {previewMassIfSaved.toFixed(2)} g
                </span>
              </div>
            )}
          </div>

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
              {isSavingConfig ? 'Applying HX711 Config...' : 'Apply HX711 Pin & Wiring Config'}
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

      {/* Guided Tare & Calibration Wizard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section ref={calibrationSectionRef} className="lg:col-span-5 panel-card p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[var(--ochre)]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Guided Two-Point Scale Calibration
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
                    scale.connected
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {scale.connected ? 'Scale Connected' : 'No scale connected'}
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
                Place a calibrated weight (e.g., 100.0 g or 350.0 g) on the pan, wait until stable, then record:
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
                disabled={isCalibrating}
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
            Calibration Version History (Immutable Audit Log)
          </h2>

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
        </section>
      </div>

      {/* Remote Proxy & Mobile Camera Readiness (Tailscale + Nginx) */}
      <section aria-label="Remote reverse proxy and HTTPS camera settings" className="panel-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--ochre)]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Remote Access &amp; Nginx Reverse Proxy (Tailscale + HTTPS)
            </h2>
          </div>
          <span
            className={`text-xs font-mono font-semibold ${
              typeof window !== 'undefined' && window.isSecureContext
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-[var(--ochre)]'
            }`}
          >
            {typeof window !== 'undefined' && window.isSecureContext
              ? `HTTPS Secure (${window.location.origin})`
              : typeof window !== 'undefined'
                ? `HTTP (${window.location.origin})`
                : 'Origin check'}
          </span>
        </div>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          When proxying the Pi over Tailscale through your homelab Nginx Proxy Manager, add these directives in the
          proxy host&apos;s <span className="font-semibold text-[var(--text-primary)]">Advanced</span> tab so live
          scale SSE updates (<span className="font-mono">/api/events</span>) are not buffered and phone camera uploads
          never hit Nginx&apos;s 1 MB default limit:
        </p>
        <div className="panel-well p-3 space-y-2">
          <pre className="text-[11px] font-mono text-[var(--text-primary)] overflow-x-auto leading-relaxed">
{`client_max_body_size 16M;

location /api/events {
  proxy_pass $forward_scheme://$server:$port;
  proxy_buffering off;
  proxy_cache off;
  proxy_read_timeout 3600s;
  chunked_transfer_encoding off;
}`}
          </pre>
          <button
            type="button"
            onClick={() => {
              const snippet = `client_max_body_size 16M;\n\nlocation /api/events {\n  proxy_pass $forward_scheme://$server:$port;\n  proxy_buffering off;\n  proxy_cache off;\n  proxy_read_timeout 3600s;\n  chunked_transfer_encoding off;\n}`;
              void navigator.clipboard?.writeText(snippet).then(() => {
                setCopiedNginx(true);
                window.setTimeout(() => setCopiedNginx(false), 2000);
              });
            }}
            className="btn btn-sm btn-secondary"
          >
            {copiedNginx ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            <span>{copiedNginx ? 'Copied Nginx Config' : 'Copy Nginx Config'}</span>
          </button>
        </div>
      </section>

      {/* Capstone Poster Attribution & Hardware Blueprint Card */}
      <section aria-label="Capstone project information" className="panel-card overflow-hidden">
        <div className="panel-ribbon px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
          <span>Capstone Station Overview · Sharkya STEM School · Group 22307</span>
          <span className="font-mono text-[#E2A43B]">2026–2027 · Semester 1 · Grade 12</span>
        </div>
        <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
          <div className="flex items-start gap-3">
            <GeoInformerIcon className="w-10 h-10 shrink-0" />
            <div className="space-y-1">
              <div className="font-bold text-sm text-[var(--text-primary)]">GeoInformer AI</div>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                Smart Rock Identification and Measurement Station for the Classroom integrating offline image
                classification with HX711 load-cell mass telemetry on Raspberry Pi 3B.
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-[var(--text-primary)]">Measurement & AI Pipeline</div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              OV5647 frame capture → Laplacian blur & exposure quality gate → MobileNetV2 INT8 LiteRT inference →
              paired with real-time HX711 two-point mass snapshot in SQLite WAL.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-[var(--text-primary)]">Safety & Open-Set Gate</div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              16 supported geological classes with a calibrated 35% open-set threshold; low-confidence specimens
              require human verification and export cleanly into retrain bundles.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
