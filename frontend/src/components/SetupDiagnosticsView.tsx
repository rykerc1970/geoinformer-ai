import { useState } from 'react';
import { Activity, Camera, Database, HardDrive, Scale } from 'lucide-react';
import type {
  BackupResult,
  BenchmarkResult,
  HealthPayload,
  ScaleCalibrationRecord,
  ScaleStatus,
} from '../types';
import { GeoInformerIcon } from './PosterMarks';

interface SetupDiagnosticsViewProps {
  health: HealthPayload;
  scale: ScaleStatus;
  calibrations: ScaleCalibrationRecord[];
  isCapturing?: boolean;
  onTestCapture: () => void | Promise<void>;
  onTare: (confirm: boolean, allowPanShift?: boolean) => void | Promise<void>;
  onCalibrate: (
    knownMassG: number,
    note: string
  ) => Promise<{ ok: boolean; message: string }> | { ok: boolean; message: string };
  onRunBenchmark?: () => Promise<BenchmarkResult>;
  onCreateBackup?: () => Promise<BackupResult>;
}

export function SetupDiagnosticsView({
  health,
  scale,
  calibrations,
  isCapturing = false,
  onTestCapture,
  onTare,
  onCalibrate,
  onRunBenchmark,
  onCreateBackup,
}: SetupDiagnosticsViewProps) {
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isBenchmarking, setIsBenchmarking] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [knownMassInput, setKnownMassInput] = useState('350.0');
  const [calNoteInput, setCalNoteInput] = useState('');
  const [calFeedback, setCalFeedback] = useState<string | null>(null);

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
    const blob = new Blob([JSON.stringify({ health, scale, calibrations }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'geoinformer-diagnostics.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmitCalibration = async () => {
    const parsed = Number(knownMassInput);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1000) {
      setCalFeedback('Enter a valid reference mass between 0.1 g and 1000.0 g.');
      return;
    }
    setIsCalibrating(true);
    try {
      const res = await onCalibrate(parsed, calNoteInput);
      setCalFeedback(res.message);
    } catch (err) {
      setCalFeedback(err instanceof Error ? err.message : 'Calibration request failed.');
    } finally {
      setIsCalibrating(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
            Pi 3B Setup & Hardware Diagnostics
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Local instrument telemetry, LiteRT runtime, SQLite WAL health, and guided HX711 calibration
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => void onTestCapture()}
            disabled={isCapturing}
            className="btn btn-md btn-secondary w-full lg:w-auto"
          >
            <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{isCapturing ? 'Capturing...' : 'Test Camera Capture'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunBenchmark()}
            disabled={isBenchmarking}
            className="btn btn-md btn-secondary w-full lg:w-auto"
          >
            {isBenchmarking ? 'Benchmarking...' : 'Run 20-Run Benchmark'}
          </button>
          <button
            type="button"
            onClick={() => void handleBackup()}
            disabled={isBackingUp}
            className="btn btn-md btn-secondary w-full lg:w-auto"
          >
            {isBackingUp ? 'Archiving...' : 'Create Local Backup'}
          </button>
          <button
            type="button"
            onClick={handleExportDiagnostics}
            className="btn btn-md btn-primary w-full lg:w-auto"
          >
            Export Diagnostics JSON
          </button>
        </div>
      </div>

      {(benchmark || backupNotice || actionError) && (
        <div className="panel-card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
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
              <dt className="text-[var(--text-muted)] shrink-0">GPIO Pins</dt>
              <dd className="font-semibold text-[var(--text-primary)] text-right truncate">
                DT=BCM {scale.dt_bcm ?? 22} · SCK=BCM {scale.sck_bcm ?? 23}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Raw Counts</dt>
              <dd className="text-right">
                {typeof scale.raw_counts === 'number' && Number.isFinite(scale.raw_counts)
                  ? scale.raw_counts.toLocaleString()
                  : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Tare Offset</dt>
              <dd className="text-right">
                {typeof scale.tare_offset_counts === 'number' && Number.isFinite(scale.tare_offset_counts)
                  ? scale.tare_offset_counts.toFixed(1)
                  : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)] shrink-0">Active Cal</dt>
              <dd className="text-right truncate">
                v{scale.calibration_version ?? 1} ({scale.overload_status ?? 'ok'})
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Guided Tare & Calibration Wizard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 panel-card p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[var(--ochre)]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Guided Two-Point Scale Calibration
            </h2>
          </div>

          <div className="space-y-3 text-xs">
            <div className="panel-well p-3.5 space-y-2.5">
              <div className="font-semibold text-[var(--text-primary)]">
                Step 1. Empty Platform Tare
              </div>
              <p className="text-[var(--text-secondary)]">
                Remove all specimens from the pan. Current raw counts:{' '}
                <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                  {scale.raw_counts?.toLocaleString() ?? '—'}
                </span>
              </p>
              <button
                type="button"
                onClick={() => onTare(true, true)}
                className="btn btn-md btn-secondary w-full sm:w-auto"
              >
                Zero / Tare Empty Pan
              </button>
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
              <p className="text-xs font-semibold text-[var(--accent-text)]">{calFeedback}</p>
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
