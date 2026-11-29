import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  INITIAL_CALIBRATIONS,
  INITIAL_HEALTH,
  INITIAL_SCALE_STATUS,
  INITIAL_SCANS,
  SPECIMENS,
  SPECIMENS_BY_ID,
} from './data/specimensData';
import type {
  HealthPayload,
  NavTab,
  ScaleCalibrationRecord,
  ScaleStatus,
  ScanRecord,
  Specimen,
  VerificationStatus,
} from './types';
import {
  evaluateScaleTare,
  normalizeHealthPayload,
  normalizeScanRecord,
  resolveActiveScan,
} from './utils/workstationLogic';

type BackendMode = 'checking' | 'live' | 'preview';

async function buildBlurTestBlob(): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#8b8f94';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not synthesize blur test image.'))),
      'image/jpeg',
      0.7
    );
  });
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
  const [panPreset, setPanPreset] = useState<'pyrite' | 'magnetite' | 'empty' | 'overload'>('pyrite');
  const [viewMode, setViewMode] = useState<'compare' | 'live_feed'>('compare');
  const [specimens, setSpecimens] = useState<Specimen[]>(SPECIMENS);
  const [health, setHealth] = useState<HealthPayload>(INITIAL_HEALTH);
  const [scale, setScale] = useState<ScaleStatus>(INITIAL_SCALE_STATUS);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [activeScanId, setActiveScanId] = useState<string | null>(null);
  const [calibrations, setCalibrations] = useState<ScaleCalibrationRecord[]>(INITIAL_CALIBRATIONS);
  const [isCapturing, setIsCapturing] = useState(false);
  const [tareMessage, setTareMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [testModalOpen, setTestModalOpen] = useState(false);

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

  // Probe live Pi FastAPI backend on mount; fall back cleanly to offline preview dataset when absent
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const rawHealth = await api.getHealth(2500);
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
        if (scaleRes) setScale(scaleRes);
        if (calRes) {
          const hist =
            calRes.history.length > 0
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
        setActiveScanId(loadedScans[0]?.scan_id ?? null);
        setViewMode(loadedScans.length > 0 ? 'compare' : 'live_feed');
        setBackendMode('live');
      } catch {
        if (cancelled) return;
        setSpecimens(SPECIMENS);
        setHealth(INITIAL_HEALTH);
        setScale(INITIAL_SCALE_STATUS);
        setCalibrations(INITIAL_CALIBRATIONS);
        setScans(INITIAL_SCANS);
        setActiveScanId(INITIAL_SCANS[0]?.scan_id ?? null);
        setViewMode('compare');
        setBackendMode('preview');
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  // Subscribe to live Pi SSE stream + resilient polling fallback when live backend is active
  useEffect(() => {
    if (backendMode !== 'live') return;

    let closed = false;
    const es = new EventSource('/api/events');

    const handleScaleEvent = (ev: MessageEvent) => {
      if (closed) return;
      try {
        const nextScale = JSON.parse(ev.data) as ScaleStatus;
        setScale(nextScale);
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
        setScale(scaleRes);
        setCalibrations(
          calRes.history.length > 0
            ? calRes.history
            : calRes.active
              ? [calRes.active]
              : []
        );
      } catch {
        // ignore
      }
    };

    es.addEventListener('scale:status', handleScaleEvent);
    es.addEventListener('scale:overload', handleScaleEvent);
    es.addEventListener('scan:created', (e) => void handleScanChanged(e as MessageEvent));
    es.addEventListener('scan:updated', (e) => void handleScanChanged(e as MessageEvent));
    es.addEventListener('scan:deleted', handleScanDeleted);
    es.addEventListener('scale:calibration_updated', () => void handleCalibrationUpdated());
    es.addEventListener('resync_required', () => void handleResync());

    const scalePoll = window.setInterval(() => {
      void api
        .getScaleStatus()
        .then((st) => {
          if (!closed) setScale(st);
        })
        .catch(() => {});
    }, 1000);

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
      window.clearInterval(scalePoll);
      window.clearInterval(healthPoll);
    };
  }, [backendMode, upsertScan]);

  const activeScan = resolveActiveScan(scans, activeScanId);

  const handleSelectPanPreset = (preset: 'pyrite' | 'magnetite' | 'empty' | 'overload') => {
    setPanPreset(preset);
    setTareMessage(null);
    if (preset === 'pyrite') {
      setScale((prev) => ({
        ...prev,
        connected: true,
        reading_g: 142.35,
        raw_counts: Math.round(prev.tare_offset_counts + 142.35 * 1017.229),
        stability_status: 'stable',
        overload_status: 'ok',
        last_error: null,
      }));
    } else if (preset === 'magnetite') {
      setScale((prev) => ({
        ...prev,
        connected: true,
        reading_g: 218.6,
        raw_counts: Math.round(prev.tare_offset_counts + 218.6 * 1017.229),
        stability_status: 'stable',
        overload_status: 'ok',
        last_error: null,
      }));
    } else if (preset === 'empty') {
      setScale((prev) => ({
        ...prev,
        connected: true,
        reading_g: 0.0,
        raw_counts: Math.round(prev.tare_offset_counts),
        stability_status: 'stable',
        overload_status: 'ok',
        last_error: null,
      }));
    } else {
      setScale((prev) => ({
        ...prev,
        connected: true,
        reading_g: null,
        raw_counts: -650222,
        stability_status: 'overload',
        overload_status: 'overload',
        last_error: 'Reading exceeds calibrated range.',
      }));
    }
  };

  const handleTare = async (confirm: boolean, allowPanShift = false) => {
    setActionError(null);
    if (backendMode === 'live') {
      try {
        const next = await api.tareScale(confirm, allowPanShift);
        setScale(next);
        setTareMessage('Scale pan tared cleanly to 0.00 g.');
      } catch (err) {
        setTareMessage(err instanceof ApiError ? err.detail : 'Scale tare failed.');
      }
      return;
    }

    const check = evaluateScaleTare(scale, confirm, allowPanShift);
    if (!check.allowed) {
      setTareMessage(check.reason ?? 'Tare rejected.');
      return;
    }
    setScale((prev) => ({
      ...prev,
      tare_valid: true,
      tare_offset_counts: prev.raw_counts ?? prev.tare_offset_counts,
      reading_g: 0.0,
      last_error: null,
    }));
    setPanPreset('empty');
    setTareMessage('Scale pan tared cleanly to 0.00 g.');
  };

  const handleNewScan = () => {
    setActiveScanId(null);
    setViewMode('live_feed');
    setTareMessage(null);
    setActionError(null);
  };

  const handleCapture = async () => {
    if (isCapturing) return;
    setIsCapturing(true);
    setTareMessage(null);
    setActionError(null);

    if (backendMode === 'live') {
      try {
        const created = await api.captureScan();
        upsertScan(created, true);
        setViewMode('compare');
        setActiveTab('live');
      } catch (err) {
        setActionError(err instanceof ApiError ? err.detail : 'Pi camera capture failed.');
      } finally {
        setIsCapturing(false);
      }
      return;
    }

    setTimeout(() => {
      const nowIso = new Date().toISOString();
      const id = `scan-${Date.now()}`;
      const isMagnetite = panPreset === 'magnetite';
      const isEmpty = panPreset === 'empty';
      const massAvailable = scale.stability_status === 'stable' && scale.reading_g !== null;

      const newScan: ScanRecord = isEmpty
        ? {
            ...INITIAL_SCANS[0],
            scan_id: id,
            idempotency_key: `key-${id}`,
            created_at: nowIso,
            source: 'pi-camera',
            decision_status: 'rejected_framing',
            rejection_reason: 'No specimen detected on capture plate — place specimen inside the center guide.',
            predicted_class_id: null,
            predicted_name: null,
            top1_score: null,
            runner_up_class_id: null,
            runner_up_name: null,
            runner_up_score: null,
            top_candidates: [],
            captured_image_url: null,
            thumbnail_url: null,
            reference_image_url: null,
            quality: { blur_score: 12.1, exposure_status: 'ok', framing_status: 'empty_frame' },
            user_verification: { status: 'unverified', corrected_specimen_id: null, verified_at: null, notes: null },
            mass: {
              value_g: scale.reading_g,
              status: 'stable',
              source: 'hx711',
              measured_at: nowIso,
              snapshot_age_ms: 9.8,
              raw_mean: scale.raw_counts,
              raw_stddev: 21.4,
              sample_count: 10,
              stability_metric: 0.021,
              tare_offset_counts: scale.tare_offset_counts,
              calibration_id: scale.calibration_id,
              calibration_version: scale.calibration_version,
              unit: 'g',
            },
          }
        : {
            ...(isMagnetite ? INITIAL_SCANS[1] : INITIAL_SCANS[0]),
            scan_id: id,
            idempotency_key: `key-${id}`,
            created_at: nowIso,
            source: 'pi-camera',
            user_verification: { status: 'unverified', corrected_specimen_id: null, verified_at: null, notes: null },
            mass: {
              value_g: massAvailable ? scale.reading_g : null,
              status: massAvailable ? 'stable' : scale.stability_status,
              source: 'hx711',
              measured_at: massAvailable ? nowIso : null,
              snapshot_age_ms: massAvailable ? 11.4 : null,
              raw_mean: scale.raw_counts,
              raw_stddev: 28.0,
              sample_count: scale.sample_count,
              stability_metric: scale.stddev_g,
              tare_offset_counts: scale.tare_offset_counts,
              calibration_id: scale.calibration_id,
              calibration_version: scale.calibration_version,
              unit: 'g',
            },
          };

      setScans((prev) => [newScan, ...prev]);
      setActiveScanId(id);
      setViewMode('compare');
      setActiveTab('live');
      setIsCapturing(false);
    }, 280);
  };

  const handleVerify = async (
    scanId: string,
    status: VerificationStatus,
    correctedId: string | null,
    notes: string | null
  ) => {
    setActionError(null);
    if (backendMode === 'live') {
      try {
        const updated = await api.verifyScan(scanId, status, correctedId, notes);
        upsertScan(updated, false);
      } catch (err) {
        setActionError(err instanceof ApiError ? err.detail : 'Failed to save verification.');
      }
      return;
    }

    setScans((prev) =>
      prev.map((s) =>
        s.scan_id === scanId
          ? {
              ...s,
              user_verification: {
                status,
                corrected_specimen_id: correctedId,
                verified_at: new Date().toISOString(),
                notes,
              },
            }
          : s
      )
    );
  };

  const handleUploadFile = async (file: File) => {
    setActionError(null);
    if (backendMode === 'live') {
      setIsCapturing(true);
      try {
        const created = await api.uploadTestImage(file);
        upsertScan(created, true);
        setViewMode('compare');
        setActiveTab('live');
      } catch (err) {
        setActionError(err instanceof ApiError ? err.detail : 'Failed to analyze uploaded image.');
      } finally {
        setIsCapturing(false);
      }
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const id = `upload-file-${Date.now()}`;
    const sp = SPECIMENS_BY_ID.quartz;
    const record: ScanRecord = {
      ...INITIAL_SCANS[0],
      scan_id: id,
      idempotency_key: id,
      created_at: new Date().toISOString(),
      source: 'browser-upload',
      decision_status: 'verification_required',
      predicted_class_id: sp.id,
      predicted_name: sp.name,
      top1_score: 0.584,
      runner_up_class_id: 'calcite',
      runner_up_name: 'Calcite',
      runner_up_score: 0.214,
      top_candidates: [
        { class_id: 'quartz', name: 'Quartz', score: 0.584 },
        { class_id: 'calcite', name: 'Calcite', score: 0.214 },
        { class_id: 'feldspar', name: 'Feldspar', score: 0.112 },
      ],
      captured_image_url: objectUrl,
      thumbnail_url: objectUrl,
      reference_image_url: sp.reference_image_url,
      user_verification: {
        status: 'unverified',
        corrected_specimen_id: null,
        verified_at: null,
        notes: `Uploaded file: ${file.name}`,
      },
      mass: {
        value_g: null,
        status: 'not_applicable',
        source: 'not_applicable',
        measured_at: null,
        snapshot_age_ms: null,
        raw_mean: null,
        raw_stddev: null,
        sample_count: null,
        stability_metric: null,
        tare_offset_counts: null,
        calibration_id: null,
        calibration_version: null,
        unit: 'g',
      },
    };
    setScans((prev) => [record, ...prev]);
    setActiveScanId(id);
    setViewMode('compare');
    setActiveTab('live');
  };

  const handleRunPresetTest = async (preset: 'pyrite' | 'magnetite' | 'calcite' | 'blur') => {
    if (backendMode === 'live') {
      try {
        if (preset === 'blur') {
          const blob = await buildBlurTestBlob();
          await handleUploadFile(new File([blob], 'blur-test.jpg', { type: 'image/jpeg' }));
          return;
        }
        const res = await fetch(`/api/specimens/${preset}/reference-image`);
        if (!res.ok) {
          throw new Error(`Could not load reference photo for ${preset}.`);
        }
        const blob = await res.blob();
        await handleUploadFile(new File([blob], `${preset}.jpg`, { type: 'image/jpeg' }));
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Preset test failed.');
      }
      return;
    }

    const id = `upload-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const baseNotApplicableMass = {
      value_g: null,
      status: 'not_applicable',
      source: 'not_applicable' as const,
      measured_at: null,
      snapshot_age_ms: null,
      raw_mean: null,
      raw_stddev: null,
      sample_count: null,
      stability_metric: null,
      tare_offset_counts: null,
      calibration_id: null,
      calibration_version: null,
      unit: 'g' as const,
    };

    let created: ScanRecord;
    if (preset === 'pyrite') {
      created = {
        ...INITIAL_SCANS[0],
        scan_id: id,
        idempotency_key: id,
        created_at: nowIso,
        source: 'browser-upload',
        mass: baseNotApplicableMass,
        user_verification: { status: 'unverified', corrected_specimen_id: null, verified_at: null, notes: null },
      };
    } else if (preset === 'magnetite') {
      created = {
        ...INITIAL_SCANS[1],
        scan_id: id,
        idempotency_key: id,
        created_at: nowIso,
        source: 'browser-upload',
        mass: baseNotApplicableMass,
        user_verification: { status: 'unverified', corrected_specimen_id: null, verified_at: null, notes: null },
      };
    } else if (preset === 'calcite') {
      created = {
        ...INITIAL_SCANS[2],
        scan_id: id,
        idempotency_key: id,
        created_at: nowIso,
        source: 'browser-upload',
        mass: baseNotApplicableMass,
        user_verification: { status: 'unverified', corrected_specimen_id: null, verified_at: null, notes: null },
      };
    } else {
      created = {
        ...INITIAL_SCANS[0],
        scan_id: id,
        idempotency_key: id,
        created_at: nowIso,
        source: 'browser-upload',
        decision_status: 'rejected_blur',
        rejection_reason: 'Image appears blurred (Laplacian variance 9.2 < threshold 18.0) — stabilize specimen and refocus.',
        predicted_class_id: null,
        predicted_name: null,
        top1_score: null,
        runner_up_class_id: null,
        runner_up_name: null,
        runner_up_score: null,
        top_candidates: [],
        reference_image_url: null,
        quality: { blur_score: 9.2, exposure_status: 'ok', framing_status: 'ok' },
        mass: baseNotApplicableMass,
        user_verification: { status: 'unverified', corrected_specimen_id: null, verified_at: null, notes: null },
      };
    }
    setScans((prev) => [created, ...prev]);
    setActiveScanId(id);
    setViewMode('compare');
    setActiveTab('live');
  };

  const handleCalibrate = async (knownMassG: number, note: string) => {
    if (backendMode === 'live') {
      try {
        const res = await api.calibrateScale(knownMassG, true, note.trim());
        const [calRes, scaleRes] = await Promise.all([
          api.getScaleCalibration(),
          api.getScaleStatus(),
        ]);
        setCalibrations(
          calRes.history.length > 0
            ? calRes.history
            : calRes.active
              ? [calRes.active]
              : [res.active]
        );
        setScale(scaleRes);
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
    }

    if (!scale.connected || scale.stability_status !== 'stable') {
      return { ok: false, message: 'Scale must be connected and stable before calibrating.' };
    }
    const nextVersion = (calibrations[0]?.version ?? 1) + 1;
    const newCal: ScaleCalibrationRecord = {
      id: `cal-v${nextVersion}-${Date.now()}`,
      version: nextVersion,
      created_at: new Date().toISOString(),
      active: true,
      operator_note: note.trim() || `Reference mass ${knownMassG.toFixed(1)} g`,
      load_cell_capacity_g: 1000,
      hx711_channel: 'A',
      hx711_gain: 128,
      hx711_rate_sps: 10,
      zero_offset_counts: scale.tare_offset_counts,
      scale_factor_counts_per_g: 1017.229,
      calibration_method: 'two_point_zero_plus_known_mass',
      repeatability_g: scale.stddev_g,
    };
    setCalibrations((prev) => [newCal, ...prev.map((c) => ({ ...c, active: false }))]);
    setScale((prev) => ({
      ...prev,
      calibration_id: newCal.id,
      calibration_version: nextVersion,
      calibration_valid: true,
    }));
    return { ok: true, message: `Saved calibration v${nextVersion} (previous calibrations preserved).` };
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

        {activeTab === 'live' && (
          <LiveScanViews
            scan={currentScan}
            recentScans={enrichedScans}
            scale={scale}
            specimens={specimens}
            specimensById={specimensById}
            isCapturing={isCapturing}
            tareMessage={tareMessage}
            panPreset={panPreset}
            viewMode={viewMode}
            onChangeViewMode={setViewMode}
            onSelectPanPreset={handleSelectPanPreset}
            onSelectScan={(scanId) => {
              setActiveScanId(scanId);
              setViewMode('compare');
            }}
            onDismissTareMessage={() => setTareMessage(null)}
            onCapture={() => void handleCapture()}
            onNewScan={handleNewScan}
            onTare={(confirm, allowPanShift) => void handleTare(confirm, allowPanShift)}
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
            health={setupHealth}
            scale={scale}
            calibrations={calibrations}
            isCapturing={isCapturing}
            onTestCapture={handleCapture}
            onTare={handleTare}
            onCalibrate={handleCalibrate}
            onRunBenchmark={isLiveBackend ? () => api.runBenchmark(20) : undefined}
            onCreateBackup={isLiveBackend ? () => api.createBackup() : undefined}
          />
        )}
      </main>

      <FooterBar />

      <TestSpecimenModal
        open={testModalOpen}
        onClose={() => setTestModalOpen(false)}
        onRunPreset={(preset) => void handleRunPresetTest(preset)}
        onUploadFile={(file) => void handleUploadFile(file)}
      />
    </div>
  );
}
