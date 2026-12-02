import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { ApiError, api } from './api';
import { AtlasView } from './components/AtlasView';
import { FooterBar } from './components/FooterBar';
import { HeaderBar } from './components/HeaderBar';
import { HistoryView } from './components/HistoryView';
import { LiveScanViews } from './components/LiveScanViews';
import { SetupDiagnosticsView } from './components/SetupDiagnosticsView';
import { TestSpecimenModal } from './components/TestSpecimenModal';
import {
  OFFLINE_HEALTH,
  OFFLINE_SCALE_STATUS,
  SPECIMENS,
} from './data/specimensData';
import type {
  CameraSource,
  HealthPayload,
  Hx711ConfigInput,
  NavTab,
  ScaleCalibrationRecord,
  ScaleStatus,
  ScanRecord,
  Specimen,
  VerificationStatus,
} from './types';
import { prepareCameraImageFile } from './utils/cameraCapture';
import {
  computeMassFromCounts,
  computeScalePollIntervalMs,
  normalizeHealthPayload,
  normalizeScaleStatus,
  normalizeScanRecord,
  resolveActiveScan,
  validateHx711Config,
} from './utils/workstationLogic';

type BackendMode = 'checking' | 'live' | 'offline';

const HX711_STORAGE_KEY = 'geoinformer_hx711_config';

function readStoredHx711Config(): Partial<Hx711ConfigInput> | null {
  try {
    const raw = localStorage.getItem(HX711_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Hx711ConfigInput>;
    if (typeof parsed !== 'object' || !parsed) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredHx711Config(config: Hx711ConfigInput): void {
  try {
    localStorage.setItem(HX711_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

class TabErrorBoundary extends Component<
  { activeTab: NavTab; onReset: () => void; children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Unexpected view error.' };
  }

  componentDidUpdate(prevProps: { activeTab: NavTab }) {
    if (prevProps.activeTab !== this.props.activeTab && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="panel-card p-6 space-y-3 text-sm">
          <h2 className="font-bold text-[var(--text-primary)]">View Telemetry Error</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {this.state.message || 'This panel encountered an unexpected payload format.'}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              this.props.onReset();
            }}
            className="btn btn-md btn-primary"
          >
            Return to Live Scan
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [backendMode, setBackendMode] = useState<BackendMode>('checking');
  const [activeTab, setActiveTab] = useState<NavTab>('live');
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('geoinformer_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [viewMode, setViewMode] = useState<'compare' | 'live_feed'>('live_feed');
  const [cameraSource, setCameraSource] = useState<CameraSource>(() => {
    try {
      return localStorage.getItem('geoinformer_camera_source') === 'device_camera'
        ? 'device_camera'
        : 'pi_rig';
    } catch {
      return 'pi_rig';
    }
  });
  const deviceCaptureHandlerRef = useRef<(() => void) | null>(null);
  const [specimens, setSpecimens] = useState<Specimen[]>(SPECIMENS);
  const [health, setHealth] = useState<HealthPayload>(OFFLINE_HEALTH);
  const [scale, setScale] = useState<ScaleStatus>(OFFLINE_SCALE_STATUS);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [activeScanId, setActiveScanId] = useState<string | null>(null);
  const [calibrations, setCalibrations] = useState<ScaleCalibrationRecord[]>([]);
  const [isCapturing, setIsCapturing] = useState(false);
  const [tareMessage, setTareMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [lastTestCapture, setLastTestCapture] = useState<ScanRecord | null>(null);

  const specimensById = useMemo(
    () =>
      Object.fromEntries(specimens.map((sp) => [sp.id, sp])) as Record<string, Specimen>,
    [specimens]
  );

  const specimensByIdRef = useRef(specimensById);
  specimensByIdRef.current = specimensById;

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('geoinformer_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [isDark]);

  const upsertScan = useCallback((rawScan: ScanRecord, selectIt = false) => {
    const normalized = normalizeScanRecord(rawScan, specimensByIdRef.current);
    setScans((prev) => {
      const idx = prev.findIndex((s) => s.scan_id === normalized.scan_id);
      if (idx === -1) {
        return [normalized, ...prev];
      }
      const next = [...prev];
      next[idx] = normalized;
      return next;
    });
    if (selectIt) {
      setActiveScanId(normalized.scan_id);
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('geoinformer_camera_source', cameraSource);
    } catch {
      // ignore storage errors
    }
  }, [cameraSource]);

  // Probe live Pi FastAPI backend on mount; fall back cleanly to offline preview dataset when absent
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const rawHealth = await api.getHealth(4000);
        if (!rawHealth || rawHealth.status !== 'ok' || !rawHealth.model || !rawHealth.host) {
          throw new Error('Backend health payload unavailable');
        }
        if (cancelled) return;

        const [specRes, scaleRes, calRes, scanRes] = await Promise.all([
          api.listSpecimens().catch(() => null),
          api.getScaleStatus().catch(() => null),
          api.getScaleCalibration().catch(() => null),
          api.listScans({ limit: 100 }).catch(() => null),
        ]);
        if (cancelled) return;

        const loadedSpecimens =
          specRes && specRes.specimens.length > 0 ? specRes.specimens : SPECIMENS;
        const map = Object.fromEntries(loadedSpecimens.map((s) => [s.id, s])) as Record<
          string,
          Specimen
        >;

        setSpecimens(loadedSpecimens);
        setHealth(normalizeHealthPayload(rawHealth));
        const storedHx = readStoredHx711Config();
        if (scaleRes) {
          setScale((prev) => {
            const norm = normalizeScaleStatus(scaleRes, prev);
            if (!storedHx) return norm;
            const merged = validateHx711Config({
              dt_bcm: storedHx.dt_bcm ?? norm.dt_bcm,
              sck_bcm: storedHx.sck_bcm ?? norm.sck_bcm,
              polarity_inverted: storedHx.polarity_inverted ?? Boolean(norm.polarity_inverted),
              rate_sps: (storedHx.rate_sps ?? norm.configured_rate_sps) === 80 ? 80 : 10,
              channel: storedHx.channel ?? norm.hx711_channel ?? 'A',
              gain: storedHx.gain ?? norm.hx711_gain ?? 128,
            });
            return {
              ...norm,
              dt_bcm: merged.normalized.dt_bcm,
              sck_bcm: merged.normalized.sck_bcm,
              polarity_inverted: merged.normalized.polarity_inverted,
              configured_rate_sps: merged.normalized.rate_sps,
              hx711_channel: merged.normalized.channel,
              hx711_gain: merged.normalized.gain,
            };
          });
        }
        if (calRes) {
          const hist =
            Array.isArray(calRes.history) && calRes.history.length > 0
              ? calRes.history
              : calRes.active
                ? [calRes.active]
                : [];
          setCalibrations(hist);
        }

        const loadedScans = (scanRes?.items ?? []).map((item) =>
          normalizeScanRecord(item, map)
        );
        setScans(loadedScans);
        // Always start landing page in Ready-for-Scan standby mode
        setActiveScanId(null);
        setViewMode('live_feed');
        setBackendMode('live');
      } catch {
        if (cancelled) return;
        setSpecimens(SPECIMENS);
        setHealth(OFFLINE_HEALTH);
        const storedHx = readStoredHx711Config();
        if (storedHx) {
          const merged = validateHx711Config({
            dt_bcm: storedHx.dt_bcm ?? OFFLINE_SCALE_STATUS.dt_bcm,
            sck_bcm: storedHx.sck_bcm ?? OFFLINE_SCALE_STATUS.sck_bcm,
            polarity_inverted:
              storedHx.polarity_inverted ?? Boolean(OFFLINE_SCALE_STATUS.polarity_inverted),
            rate_sps:
              (storedHx.rate_sps ?? OFFLINE_SCALE_STATUS.configured_rate_sps) === 80 ? 80 : 10,
            channel: storedHx.channel ?? OFFLINE_SCALE_STATUS.hx711_channel ?? 'A',
            gain: storedHx.gain ?? OFFLINE_SCALE_STATUS.hx711_gain ?? 128,
          });
          setScale({
            ...OFFLINE_SCALE_STATUS,
            dt_bcm: merged.normalized.dt_bcm,
            sck_bcm: merged.normalized.sck_bcm,
            polarity_inverted: merged.normalized.polarity_inverted,
            configured_rate_sps: merged.normalized.rate_sps,
            hx711_channel: merged.normalized.channel,
            hx711_gain: merged.normalized.gain,
          });
        } else {
          setScale(OFFLINE_SCALE_STATUS);
        }
        setCalibrations([]);
        setScans([]);
        setActiveScanId(null);
        setViewMode('live_feed');
        setBackendMode('offline');
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  // Subscribe to live Pi SSE stream + adaptive low-latency polling fallback when live backend is active
  useEffect(() => {
    if (backendMode !== 'live') return;

    let closed = false;
    let pollTimer: number | null = null;
    let pollInFlight = false;
    let lastSseScaleAt: number | null = null;
    const es = new EventSource('/api/events');

    const handleScaleEvent = (ev: MessageEvent) => {
      if (closed) return;
      try {
        const nextScale = JSON.parse(ev.data) as unknown;
        lastSseScaleAt = Date.now();
        setScale((prev) => normalizeScaleStatus(nextScale, prev));
      } catch {
        // ignore malformed event payload
      }
    };

    const handleScanChanged = async (ev: MessageEvent) => {
      if (closed) return;
      try {
        const data = JSON.parse(ev.data) as { scan_id?: string };
        if (!data.scan_id) return;
        const fresh = await api.getScan(data.scan_id);
        if (!closed) {
          upsertScan(fresh, false);
        }
      } catch {
        // ignore transient fetch errors
      }
    };

    const handleScanDeleted = (ev: MessageEvent) => {
      if (closed) return;
      try {
        const data = JSON.parse(ev.data) as { scan_id?: string; cleared_all?: boolean };
        if (data.cleared_all) {
          setScans([]);
          setActiveScanId(null);
          return;
        }
        if (data.scan_id) {
          const targetId = data.scan_id;
          setScans((prev) => prev.filter((s) => s.scan_id !== targetId));
          setActiveScanId((curr) => (curr === targetId ? null : curr));
        }
      } catch {
        // ignore
      }
    };

    const handleCalibrationUpdated = async () => {
      if (closed) return;
      try {
        const calRes = await api.getScaleCalibration();
        if (!closed) {
          setCalibrations(
            calRes.history.length > 0
              ? calRes.history
              : calRes.active
                ? [calRes.active]
                : []
          );
        }
      } catch {
        // ignore
      }
    };

    const handleResync = async () => {
      if (closed) return;
      try {
        const [scanRes, scaleRes, calRes] = await Promise.all([
          api.listScans({ limit: 100 }),
          api.getScaleStatus(),
          api.getScaleCalibration(),
        ]);
        if (closed) return;
        setScans(
          scanRes.items.map((item) => normalizeScanRecord(item, specimensByIdRef.current))
        );
        setScale((prev) => normalizeScaleStatus(scaleRes, prev));
        setCalibrations(
          Array.isArray(calRes.history) && calRes.history.length > 0
            ? calRes.history
            : calRes.active
              ? [calRes.active]
              : []
        );
      } catch {
        // ignore
      }
    };

    const scheduleScalePoll = (delayMs?: number) => {
      if (closed) return;
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
      }
      const nextDelay =
        delayMs ??
        computeScalePollIntervalMs(
          lastSseScaleAt,
          Date.now(),
          typeof document !== 'undefined' && document.hidden
        );
      pollTimer = window.setTimeout(() => {
        void runScalePoll();
      }, nextDelay);
    };

    const runScalePoll = async () => {
      if (closed) return;
      if (!pollInFlight) {
        pollInFlight = true;
        try {
          const st = await api.getScaleStatus();
          if (!closed) {
            setScale((prev) => normalizeScaleStatus(st, prev));
          }
        } catch {
          // ignore transient poll failures
        } finally {
          pollInFlight = false;
        }
      }
      scheduleScalePoll();
    };

    const handleVisibilityChange = () => {
      if (!closed && typeof document !== 'undefined' && !document.hidden) {
        scheduleScalePoll(0);
      }
    };

    es.addEventListener('scale:status', handleScaleEvent);
    es.addEventListener('scale:overload', handleScaleEvent);
    es.addEventListener('scan:created', (e) => void handleScanChanged(e as MessageEvent));
    es.addEventListener('scan:updated', (e) => void handleScanChanged(e as MessageEvent));
    es.addEventListener('scan:deleted', handleScanDeleted);
    es.addEventListener('scale:calibration_updated', () => void handleCalibrationUpdated());
    es.addEventListener('resync_required', () => void handleResync());
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Begin fast adaptive scale sync immediately (backs off automatically to 1500ms while SSE streams)
    scheduleScalePoll(200);

    const healthPoll = window.setInterval(() => {
      void api
        .getHealth()
        .then((h) => {
          if (!closed) setHealth(normalizeHealthPayload(h));
        })
        .catch(() => {});
    }, 10000);

    return () => {
      closed = true;
      es.close();
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(healthPoll);
    };
  }, [backendMode, upsertScan]);

  const activeScan = resolveActiveScan(scans, activeScanId);

  const activeCalFactor =
    calibrations.find((c) => c.active)?.scale_factor_counts_per_g ?? 1017.229;

  const handleSaveHx711Config = async (
    config: Hx711ConfigInput
  ): Promise<{ ok: boolean; message: string }> => {
    const check = validateHx711Config(config);
    if (!check.valid) {
      return { ok: false, message: check.errors.join(' ') };
    }
    const norm = check.normalized;

    if (backendMode === 'live') {
      try {
        const updated = await api.configureScale(norm);
        setScale((prev) => normalizeScaleStatus(updated, prev));
        writeStoredHx711Config(norm);
        return {
          ok: true,
          message: `Applied HX711 config on Pi (DT=BCM ${norm.dt_bcm}, SCK=BCM ${norm.sck_bcm}, ${norm.polarity_inverted ? 'Polarity Inverted' : 'Polarity Normal'}).`,
        };
      } catch (err) {
        // If Pi backend doesn't yet expose /api/scale/config, apply software polarity locally and inform operator
        if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
          writeStoredHx711Config(norm);
          setScale((prev) => {
            const nextReading =
              prev.connected && prev.raw_counts !== null
                ? computeMassFromCounts(
                    prev.raw_counts,
                    prev.tare_offset_counts,
                    activeCalFactor,
                    norm.polarity_inverted
                  )
                : prev.reading_g;
            return {
              ...prev,
              dt_bcm: norm.dt_bcm,
              sck_bcm: norm.sck_bcm,
              polarity_inverted: norm.polarity_inverted,
              configured_rate_sps: norm.rate_sps,
              hx711_channel: norm.channel,
              hx711_gain: norm.gain,
              reading_g: nextReading,
            };
          });
          return {
            ok: true,
            message: `Saved software polarity (${norm.polarity_inverted ? 'Inverted A+/A-' : 'Normal'}) locally. Update Pi daemon /api/scale/config to rebind physical BCM pins ${norm.dt_bcm}/${norm.sck_bcm} at runtime.`,
          };
        }
        return {
          ok: false,
          message: err instanceof ApiError ? err.detail : 'Failed to apply HX711 configuration.',
        };
      }
    }

    writeStoredHx711Config(norm);
    setScale((prev) => ({
      ...prev,
      dt_bcm: norm.dt_bcm,
      sck_bcm: norm.sck_bcm,
      polarity_inverted: norm.polarity_inverted,
      configured_rate_sps: norm.rate_sps,
      hx711_channel: norm.channel,
      hx711_gain: norm.gain,
    }));

    return {
      ok: true,
      message: `Saved HX711 preference locally (DT=BCM ${norm.dt_bcm}, SCK=BCM ${norm.sck_bcm}). Connect to the Raspberry Pi station to apply on hardware.`,
    };
  };

  const handleTogglePolarity = () => {
    void handleSaveHx711Config({
      dt_bcm: scale.dt_bcm,
      sck_bcm: scale.sck_bcm,
      polarity_inverted: !Boolean(scale.polarity_inverted),
      rate_sps: scale.configured_rate_sps === 80 ? 80 : 10,
      channel: scale.hx711_channel ?? 'A',
      gain: scale.hx711_gain ?? 128,
    });
  };

  const handleTestHardware = async (): Promise<{ ok: boolean; message: string }> => {
    if (backendMode !== 'live') {
      return {
        ok: false,
        message: 'Raspberry Pi station is offline — connect to the Pi to probe hardware endpoints.',
      };
    }

    try {
      const [freshHealth, freshScale] = await Promise.all([
        api.getHealth(3000),
        api.getScaleStatus(),
      ]);
      const normHealth = normalizeHealthPayload(freshHealth);
      const normScale = normalizeScaleStatus(freshScale, scale);
      setHealth(normHealth);
      setScale(normScale);
      return {
        ok: normScale.connected && normHealth.camera.ready,
        message: `Live probe complete: Camera ${normHealth.camera.ready ? 'Ready' : 'Fault'} · Scale ${normScale.connected ? 'Connected' : 'No scale connected'}.`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof ApiError ? err.detail : 'Failed to probe Pi hardware endpoints.',
      };
    }
  };

  const handleTare = async (confirm: boolean, allowPanShift = false) => {
    setActionError(null);
    if (backendMode !== 'live') {
      setTareMessage('Raspberry Pi station is offline — connect to tare the HX711 scale.');
      return;
    }

    try {
      const next = await api.tareScale(confirm, allowPanShift);
      setScale((prev) => normalizeScaleStatus(next, prev));
      setTareMessage('Scale pan tared cleanly to 0.00 g.');
    } catch (err) {
      setTareMessage(err instanceof ApiError ? err.detail : 'Scale tare failed.');
    }
  };

  const handleNewScan = () => {
    setActiveScanId(null);
    setViewMode('live_feed');
    setTareMessage(null);
    setActionError(null);
  };

  const runCapturePipeline = async (navigateToLive: boolean): Promise<ScanRecord | null> => {
    if (isCapturing) return null;
    setTareMessage(null);
    setActionError(null);

    if (backendMode !== 'live') {
      setActionError('Raspberry Pi station is offline — connect to http://pi.local:8000 first.');
      return null;
    }

    setIsCapturing(true);
    try {
      const created = await api.captureScan();
      upsertScan(created, true);
      setViewMode('compare');
      if (navigateToLive) setActiveTab('live');
      else setLastTestCapture(normalizeScanRecord(created, specimensByIdRef.current));
      return created;
    } catch (err) {
      setActionError(err instanceof ApiError ? err.detail : 'Pi camera capture failed.');
      return null;
    } finally {
      setIsCapturing(false);
    }
  };

  const handleCapture = () => {
    if (cameraSource === 'device_camera') {
      if (viewMode !== 'live_feed') {
        setViewMode('live_feed');
        return;
      }
      if (deviceCaptureHandlerRef.current) {
        deviceCaptureHandlerRef.current();
        return;
      }
    }
    return runCapturePipeline(true);
  };
  const handleDiagnosticCapture = () => runCapturePipeline(false);

  const handleVerify = async (
    scanId: string,
    status: VerificationStatus,
    correctedId: string | null,
    notes: string | null
  ) => {
    setActionError(null);
    if (backendMode !== 'live') {
      setActionError('Raspberry Pi station is offline — connect to save specimen verification.');
      return;
    }
    try {
      const updated = await api.verifyScan(scanId, status, correctedId, notes);
      upsertScan(updated, false);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.detail : 'Failed to save verification.');
    }
  };

  const handleUploadFile = async (
    file: File,
    captureSource: 'browser-upload' | 'device-camera' = 'browser-upload'
  ) => {
    setActionError(null);
    if (backendMode !== 'live') {
      setActionError('Raspberry Pi station is offline — connect to the Pi to classify uploaded images.');
      return;
    }
    const preparedFile = await prepareCameraImageFile(file, 1296, 0.9);
    setIsCapturing(true);
    try {
      const created = await api.uploadTestImage(preparedFile);
      const tagged: ScanRecord =
        captureSource === 'device-camera' ? { ...created, source: 'device-camera' } : created;
      upsertScan(tagged, true);
      setViewMode('compare');
      setActiveTab('live');
    } catch (err) {
      setActionError(err instanceof ApiError ? err.detail : 'Failed to analyze uploaded image.');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleCalibrate = async (knownMassG: number, note: string) => {
    if (backendMode !== 'live') {
      return {
        ok: false,
        message: 'Raspberry Pi station is offline — connect to calibrate the scale.',
      };
    }

    try {
      const res = await api.calibrateScale(knownMassG, true, note.trim());
      const [calRes, scaleRes] = await Promise.all([
        api.getScaleCalibration(),
        api.getScaleStatus(),
      ]);
      setCalibrations(
        Array.isArray(calRes.history) && calRes.history.length > 0
          ? calRes.history
          : calRes.active
            ? [calRes.active]
            : [res.active]
      );
      setScale((prev) => normalizeScaleStatus(scaleRes, prev));
      return {
        ok: true,
        message: `Saved calibration v${res.active.version} (${res.active.scale_factor_counts_per_g.toFixed(3)} counts/g).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof ApiError ? err.detail : 'Calibration failed.',
      };
    }
  };

  const handleClearCalibrations = async (
    keepActive: boolean
  ): Promise<{ ok: boolean; message: string }> => {
    if (backendMode !== 'live') {
      setCalibrations((prev) => (keepActive ? prev.filter((c) => c.active) : []));
      return { ok: true, message: 'Cleared local calibration records.' };
    }
    try {
      const res = await api.clearScaleCalibrationHistory(keepActive);
      const nextHist =
        Array.isArray(res.history) && res.history.length > 0
          ? res.history
          : res.active
            ? [res.active]
            : [];
      setCalibrations(nextHist);
      const scaleRes = await api.getScaleStatus().catch(() => null);
      if (scaleRes) {
        setScale((prev) => normalizeScaleStatus(scaleRes, prev));
      }
      return {
        ok: true,
        message: `Removed ${res.deleted_count} calibration record(s).`,
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof ApiError
            ? err.detail
            : 'Failed to clear calibration history on Raspberry Pi.',
      };
    }
  };

  const handleDeleteScan = async (scanId: string) => {
    setActionError(null);
    if (backendMode === 'live') {
      try {
        await api.deleteScan(scanId);
      } catch (err) {
        setActionError(err instanceof ApiError ? err.detail : 'Failed to delete scan.');
        return;
      }
    }
    setScans((prev) => prev.filter((s) => s.scan_id !== scanId));
    setActiveScanId((curr) => (curr === scanId ? null : curr));
  };

  const handleDeleteMany = async (scanIds: string[]) => {
    setActionError(null);
    if (backendMode === 'live') {
      try {
        await Promise.all(scanIds.map((id) => api.deleteScan(id)));
      } catch (err) {
        setActionError(err instanceof ApiError ? err.detail : 'Failed to delete selected scans.');
        return;
      }
    }
    const idSet = new Set(scanIds);
    setScans((prev) => prev.filter((s) => !idSet.has(s.scan_id)));
    setActiveScanId((curr) => (curr && idSet.has(curr) ? null : curr));
  };

  const handleClearHistory = async () => {
    setActionError(null);
    if (backendMode === 'live') {
      try {
        await api.clearHistory('CLEAR_HISTORY');
      } catch (err) {
        setActionError(err instanceof ApiError ? err.detail : 'Failed to clear scan history.');
        return;
      }
    }
    setScans([]);
    setActiveScanId(null);
  };

  const isLiveBackend = backendMode === 'live';

  const enrichedScans = useMemo(
    () =>
      scans.map((s) => ({
        ...s,
        specimen:
          s.specimen ??
          (s.predicted_class_id &&
          (s.decision_status === 'accepted_prediction' ||
            s.decision_status === 'verification_required')
            ? specimensById[s.predicted_class_id] ?? null
            : null),
      })),
    [scans, specimensById]
  );

  const currentScan = activeScan
    ? (enrichedScans.find((s) => s.scan_id === activeScan.scan_id) ?? null)
    : null;

  const setupHealth: HealthPayload = useMemo(
    () => ({
      ...health,
      database: {
        ...health.database,
        total_scans: isLiveBackend ? health.database.total_scans : scans.length,
      },
    }),
    [health, isLiveBackend, scans.length]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <HeaderBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenTestModal={() => setTestModalOpen(true)}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
      />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4">
        {actionError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error banner"
              className="btn btn-icon btn-compact !h-6 !w-6 btn-secondary shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <TabErrorBoundary activeTab={activeTab} onReset={() => setActiveTab('live')}>
          {activeTab === 'live' && (
            <LiveScanViews
              scan={currentScan}
              recentScans={enrichedScans}
              scale={scale}
              cameraStatus={health.camera}
              specimens={specimens}
              specimensById={specimensById}
              isCapturing={isCapturing}
              tareMessage={tareMessage}
              viewMode={viewMode}
              cameraSource={cameraSource}
              onChangeViewMode={setViewMode}
              onChangeCameraSource={setCameraSource}
              onSelectScan={(scanId) => {
                setActiveScanId(scanId);
                setViewMode('compare');
              }}
              onDismissTareMessage={() => setTareMessage(null)}
              onCapture={() => void handleCapture()}
              onCaptureDeviceFile={(file) => void handleUploadFile(file, 'device-camera')}
              onRegisterCaptureHandler={(fn) => {
                deviceCaptureHandlerRef.current = fn;
              }}
              onNewScan={handleNewScan}
              onTare={(confirm, allowPanShift) => void handleTare(confirm, allowPanShift)}
              onTogglePolarity={handleTogglePolarity}
              onVerify={(scanId, status, correctedId, notes) =>
                void handleVerify(scanId, status, correctedId, notes)
              }
              onOpenSetup={() => setActiveTab('setup')}
              onOpenHistory={() => setActiveTab('history')}
              isLiveBackend={isLiveBackend}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              scans={enrichedScans}
              specimens={specimens}
              specimensById={specimensById}
              onOpenScan={(scanId) => {
                setActiveScanId(scanId);
                setViewMode('compare');
                setActiveTab('live');
              }}
              onVerify={(scanId, status, correctedId, notes) =>
                void handleVerify(scanId, status, correctedId, notes)
              }
              onDeleteScan={(scanId) => void handleDeleteScan(scanId)}
              onDeleteMany={(scanIds) => void handleDeleteMany(scanIds)}
              onClearHistory={() => void handleClearHistory()}
            />
          )}

          {activeTab === 'atlas' && <AtlasView specimens={specimens} />}

          {activeTab === 'setup' && (
            <SetupDiagnosticsView
              backendMode={backendMode}
              health={setupHealth}
              scale={scale}
              calibrations={calibrations}
              isCapturing={isCapturing}
              tareMessage={tareMessage}
              lastTestCapture={lastTestCapture}
              onDismissTareMessage={() => setTareMessage(null)}
              onTestCapture={handleDiagnosticCapture}
              onOpenScan={(scanId) => {
                setActiveScanId(scanId);
                setViewMode('compare');
                setActiveTab('live');
              }}
              onTare={handleTare}
              onCalibrate={handleCalibrate}
              onSaveHx711Config={handleSaveHx711Config}
              onTestHardware={handleTestHardware}
              onRunBenchmark={isLiveBackend ? () => api.runBenchmark(20) : undefined}
              onCreateBackup={isLiveBackend ? () => api.createBackup() : undefined}
              onClearCalibrations={handleClearCalibrations}
              onFetchSystemMonitor={isLiveBackend ? () => api.getSystemMonitor() : undefined}
              onFetchWifi={isLiveBackend ? (scan) => api.getWifiStatus(scan) : undefined}
              onConnectWifi={
                isLiveBackend ? (payload) => api.connectWifi(payload) : undefined
              }
              onUpdateSavedWifi={
                isLiveBackend ? (payload) => api.updateSavedWifi(payload) : undefined
              }
              onDeleteSavedWifi={
                isLiveBackend ? (profileName) => api.deleteSavedWifi(profileName) : undefined
              }
              onPowerAction={
                isLiveBackend
                  ? (action) => api.runPowerAction(action, 'CONFIRM_POWER_ACTION')
                  : undefined
              }
            />
          )}
        </TabErrorBoundary>
      </main>

      {activeTab === 'live' && <FooterBar />}

      <TestSpecimenModal
        open={testModalOpen}
        onClose={() => setTestModalOpen(false)}
        onUploadFile={(file) => void handleUploadFile(file, 'browser-upload')}
      />
    </div>
  );
}
