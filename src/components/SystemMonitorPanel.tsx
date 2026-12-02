import { useEffect, useState } from 'react';
import { Activity, Pause, Play, RefreshCw, Thermometer } from 'lucide-react';
import type { HealthPayload, SystemMonitorPayload } from '../types';
import { buildFallbackSystemMonitor, formatUptimeDuration } from '../utils/workstationLogic';

interface SystemMonitorPanelProps {
  backendMode: 'checking' | 'live' | 'offline';
  health: HealthPayload;
  onFetchSystemMonitor?: () => Promise<SystemMonitorPayload>;
}

function barToneClass(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return 'bg-[var(--border-strong)]';
  if (pct >= 85) return 'bg-rose-500';
  if (pct >= 65) return 'bg-[#D4942A]';
  return 'bg-emerald-500';
}

function MeterBar({
  label,
  percent,
  rightText,
}: {
  label: string;
  percent: number | null | undefined;
  rightText: string;
}) {
  const clamped =
    percent !== null && percent !== undefined && Number.isFinite(percent)
      ? Math.min(100, Math.max(0, percent))
      : 0;
  return (
    <div className="space-y-1 text-xs">
      <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-semibold text-[var(--text-primary)]">{rightText}</span>
      </div>
      <div className="h-2 w-full rounded-sm bg-[var(--bg-well)] overflow-hidden border border-[var(--border-hairline)]">
        <div
          className={`h-full transition-all duration-200 ${barToneClass(percent)}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function SystemMonitorPanel({
  backendMode,
  health,
  onFetchSystemMonitor,
}: SystemMonitorPanelProps) {
  const [liveData, setLiveData] = useState<SystemMonitorPayload | null>(null);
  const [pollMs, setPollMs] = useState<number>(2000);
  const [paused, setPaused] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [endpointUnavailable, setEndpointUnavailable] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const fetchOnce = async () => {
    if (!onFetchSystemMonitor || backendMode !== 'live') return;
    setIsRefreshing(true);
    try {
      const payload = await onFetchSystemMonitor();
      setLiveData(payload);
      setEndpointUnavailable(false);
      setFetchError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch system telemetry.';
      if (msg.includes('404') || msg.toLowerCase().includes('not found')) {
        setEndpointUnavailable(true);
      } else {
        setFetchError(msg);
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (backendMode !== 'live' || !onFetchSystemMonitor) {
      setLiveData(null);
      setEndpointUnavailable(false);
      setFetchError(null);
      return;
    }

    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      await fetchOnce();
    };
    void run();

    if (paused) {
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setInterval(() => {
      if (!cancelled && !document.hidden) {
        void run();
      }
    }, pollMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendMode, pollMs, paused]);

  const data: SystemMonitorPayload = liveData ?? buildFallbackSystemMonitor(health);
  const hasFullBtop = liveData !== null && !endpointUnavailable;

  return (
    <section aria-label="Raspberry Pi system monitor" className="panel-card overflow-hidden">
      <div className="panel-ribbon px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
          <Activity className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
          <span>System Monitor (btop)</span>
          <span className="font-mono text-[11px] font-normal text-[#CBD3DF] normal-case">
            {data.hostname} · up {formatUptimeDuration(data.uptime_seconds)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <label htmlFor="btop-interval" className="sr-only">
            System monitor refresh rate
          </label>
          <select
            id="btop-interval"
            value={pollMs}
            onChange={(e) => setPollMs(Number(e.target.value))}
            disabled={backendMode !== 'live'}
            className="h-7 rounded bg-white/10 border border-white/20 text-[#F4F6F9] text-[11px] font-mono px-2"
          >
            <option value={1000} className="text-black">1s</option>
            <option value={2000} className="text-black">2s</option>
            <option value={5000} className="text-black">5s</option>
          </select>

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            disabled={backendMode !== 'live'}
            aria-label={paused ? 'Resume live system monitor' : 'Pause live system monitor'}
            className="btn btn-sm btn-compact !h-7 btn-header"
          >
            {paused ? <Play className="w-3 h-3" aria-hidden="true" /> : <Pause className="w-3 h-3" aria-hidden="true" />}
            <span>{paused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={() => void fetchOnce()}
            disabled={backendMode !== 'live' || isRefreshing}
            aria-label="Refresh system telemetry"
            className="btn btn-icon btn-compact !h-7 !w-7 btn-header"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {backendMode !== 'live' && (
          <p className="text-xs text-[var(--text-muted)] panel-well px-3 py-2">
            Pi station offline — connect to http://pi.local:8000 for live CPU cores, RAM, network, and process telemetry.
          </p>
        )}

        {backendMode === 'live' && endpointUnavailable && (
          <p className="text-xs text-[var(--ochre)] bg-[var(--ochre-soft)] border border-[var(--ochre-border)] rounded-md px-3 py-2">
            Showing basic host metrics from <span className="font-mono">/api/health</span>. Apply the Pi backend update (<span className="font-mono">/api/admin/system</span>) for live per-core CPU, network, and process table.
          </p>
        )}

        {fetchError && (
          <p className="text-xs text-rose-700 dark:text-rose-400 font-medium">{fetchError}</p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* CPU Box */}
          <div className="panel-well p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[var(--text-primary)] uppercase tracking-wide">CPU</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[var(--text-secondary)]">
                <Thermometer className="w-3.5 h-3.5 text-[var(--ochre)]" aria-hidden="true" />
                {data.cpu_temp_c !== null ? `${data.cpu_temp_c.toFixed(1)} °C` : '—'}
                {data.cpu_freq_mhz !== null ? ` · ${Math.round(data.cpu_freq_mhz)} MHz` : ''}
              </span>
            </div>

            <MeterBar
              label="Total Load"
              percent={data.cpu_percent}
              rightText={data.cpu_percent !== null ? `${data.cpu_percent.toFixed(1)}%` : '—'}
            />

            {data.cpu_per_core.length > 0 && (
              <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-1">
                {data.cpu_per_core.map((pct, idx) => (
                  <div key={`core-${idx}`} className="space-y-0.5 text-[11px] font-mono tabular-nums">
                    <div className="flex items-center justify-between text-[var(--text-muted)]">
                      <span>C{idx}</span>
                      <span className="text-[var(--text-primary)] font-semibold">{pct.toFixed(0)}%</span>
                    </div>
                    <div className="h-1.5 rounded-sm bg-[var(--bg-surface)] overflow-hidden border border-[var(--border-hairline)]">
                      <div
                        className={`h-full transition-all duration-200 ${barToneClass(pct)}`}
                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[var(--text-muted)] border-t border-[var(--border-hairline)] pt-2">
              <span>
                Load: {data.load_avg ? data.load_avg.map((v) => v.toFixed(2)).join(' ') : '—'}
              </span>
              <span
                className={
                  data.undervoltage_now || data.throttled_now
                    ? 'text-rose-700 dark:text-rose-400 font-semibold'
                    : 'text-emerald-700 dark:text-emerald-400'
                }
              >
                {data.undervoltage_now
                  ? 'Undervoltage!'
                  : data.throttled_now
                    ? 'Throttled!'
                    : `OK (${data.throttled_raw ?? '0x0'})`}
              </span>
            </div>
          </div>

          {/* Memory & Storage Box */}
          <div className="panel-well p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[var(--text-primary)] uppercase tracking-wide">
                Memory &amp; Disk
              </span>
              <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                RSS {health.host.process_rss_mb !== null ? `${health.host.process_rss_mb} MiB` : '—'}
              </span>
            </div>

            <MeterBar
              label="RAM"
              percent={data.mem_percent}
              rightText={
                data.mem_used_mb !== null && data.mem_total_mb !== null
                  ? `${Math.round(data.mem_used_mb)} / ${Math.round(data.mem_total_mb)} MiB (${data.mem_percent?.toFixed(0) ?? '—'}%)`
                  : '—'
              }
            />

            <MeterBar
              label="Swap"
              percent={
                data.swap_total_mb && data.swap_used_mb !== null && data.swap_total_mb > 0
                  ? (data.swap_used_mb / data.swap_total_mb) * 100
                  : 0
              }
              rightText={
                data.swap_used_mb !== null && data.swap_total_mb !== null
                  ? `${Math.round(data.swap_used_mb)} / ${Math.round(data.swap_total_mb)} MiB`
                  : '—'
              }
            />

            <MeterBar
              label="SD Card"
              percent={data.disk_percent}
              rightText={
                data.disk_free_gb !== null && data.disk_total_gb !== null
                  ? `${data.disk_free_gb.toFixed(1)} GB free / ${data.disk_total_gb.toFixed(1)} GB`
                  : '—'
              }
            />
          </div>

          {/* Network & Interfaces Box */}
          <div className="panel-well p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[var(--text-primary)] uppercase tracking-wide">
                Network &amp; Processes
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {hasFullBtop ? `${data.processes.length} top` : 'Standby'}
              </span>
            </div>

            {data.net_interfaces.length > 0 ? (
              <div className="space-y-1.5 text-xs font-mono tabular-nums">
                {data.net_interfaces.map((iface) => (
                  <div
                    key={iface.name}
                    className="flex items-center justify-between gap-2 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-[var(--text-primary)]">{iface.name}</span>{' '}
                      <span className="text-[var(--text-muted)]">{iface.ip ?? 'no ip'}</span>
                    </div>
                    {iface.rx_kb !== null && iface.tx_kb !== null && (
                      <span className="text-[11px] text-[var(--text-secondary)] shrink-0">
                        ↓
                        {iface.rx_kb >= 1024 * 1024
                          ? `${(iface.rx_kb / (1024 * 1024)).toFixed(2)}G`
                          : iface.rx_kb >= 1024
                            ? `${(iface.rx_kb / 1024).toFixed(1)}M`
                            : `${Math.round(iface.rx_kb)}K`}{' '}
                        ↑
                        {iface.tx_kb >= 1024 * 1024
                          ? `${(iface.tx_kb / (1024 * 1024)).toFixed(2)}G`
                          : iface.tx_kb >= 1024
                            ? `${(iface.tx_kb / 1024).toFixed(1)}M`
                            : `${Math.round(iface.tx_kb)}K`}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                No active network interface metrics loaded.
              </p>
            )}

            <div className="text-[11px] font-mono text-[var(--text-muted)] border-t border-[var(--border-hairline)] pt-2">
              {health.model.runtime_backend} · {health.database.total_scans} scans · p95 {health.database.p95_ms} ms
            </div>
          </div>
        </div>

        {/* Top Processes Table */}
        {data.processes.length > 0 && (
          <div className="panel-well overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[var(--border-hairline)] flex items-center justify-between text-xs">
              <span className="font-bold text-[var(--text-primary)] uppercase tracking-wide">
                Top Processes
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">Sorted by CPU %</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-1.5 px-3 font-semibold">PID</th>
                    <th className="py-1.5 px-3 font-semibold">Command</th>
                    <th className="py-1.5 px-3 font-semibold text-right">CPU %</th>
                    <th className="py-1.5 px-3 font-semibold text-right">MEM %</th>
                    <th className="py-1.5 px-3 font-semibold text-right">RSS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {data.processes.map((proc) => (
                    <tr key={`${proc.pid}-${proc.name}`}>
                      <td className="py-1.5 px-3 text-[var(--text-muted)]">{proc.pid}</td>
                      <td className="py-1.5 px-3 text-[var(--text-primary)] font-semibold max-w-[220px] truncate">
                        {proc.name}
                      </td>
                      <td
                        className={`py-1.5 px-3 text-right font-semibold ${
                          proc.cpu_percent >= 50
                            ? 'text-[var(--ochre)]'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {proc.cpu_percent.toFixed(1)}%
                      </td>
                      <td className="py-1.5 px-3 text-right text-[var(--text-secondary)]">
                        {proc.mem_percent.toFixed(1)}%
                      </td>
                      <td className="py-1.5 px-3 text-right text-[var(--text-secondary)]">
                        {proc.mem_mb.toFixed(1)} MiB
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
