import { useEffect, useState } from 'react';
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
  NavTab,
  ScaleCalibrationRecord,
  ScaleStatus,
  ScanRecord,
  VerificationStatus,
} from './types';
import { evaluateScaleTare, resolveActiveScan } from './utils/workstationLogic';

export default function App() {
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
  const [scale, setScale] = useState<ScaleStatus>(INITIAL_SCALE_STATUS);
  // Preview seed scans only; final Pi production build will initialize empty and load live records from /api/scans.
  const [scans, setScans] = useState<ScanRecord[]>(INITIAL_SCANS);
  const [activeScanId, setActiveScanId] = useState<string | null>(INITIAL_SCANS[0].scan_id);
  const [calibrations, setCalibrations] = useState<ScaleCalibrationRecord[]>(INITIAL_CALIBRATIONS);
  const [isCapturing, setIsCapturing] = useState(false);
  const [tareMessage, setTareMessage] = useState<string | null>(null);
  const [testModalOpen, setTestModalOpen] = useState(false);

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

  const handleTare = (confirm: boolean, allowPanShift = false) => {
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
  };

  const handleCapture = () => {
    if (isCapturing) return;
    setIsCapturing(true);
    setTareMessage(null);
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

  const handleVerify = (
    scanId: string,
    status: VerificationStatus,
    correctedId: string | null,
    notes: string | null
  ) => {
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

  const handleRunPresetTest = (preset: 'pyrite' | 'magnetite' | 'calcite' | 'blur') => {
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

  const handleUploadFile = (file: File) => {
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

  const handleCalibrate = (knownMassG: number, note: string) => {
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

  const enrichedScans = scans.map((s) => ({
    ...s,
    specimen:
      s.predicted_class_id && (s.decision_status === 'accepted_prediction' || s.decision_status === 'verification_required')
        ? SPECIMENS_BY_ID[s.predicted_class_id] ?? null
        : null,
  }));
  const currentScan = activeScan
    ? (enrichedScans.find((s) => s.scan_id === activeScan.scan_id) ?? null)
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <HeaderBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenTestModal={() => setTestModalOpen(true)}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
      />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'live' && (
          <LiveScanViews
            scan={currentScan}
            recentScans={enrichedScans}
            scale={scale}
            specimens={SPECIMENS}
            specimensById={SPECIMENS_BY_ID}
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
            onCapture={handleCapture}
            onNewScan={handleNewScan}
            onTare={handleTare}
            onVerify={handleVerify}
            onOpenSetup={() => setActiveTab('setup')}
            onOpenHistory={() => setActiveTab('history')}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            scans={enrichedScans}
            specimens={SPECIMENS}
            specimensById={SPECIMENS_BY_ID}
            onOpenScan={(scanId) => {
              setActiveScanId(scanId);
              setViewMode('compare');
              setActiveTab('live');
            }}
            onVerify={handleVerify}
            onDeleteScan={(scanId) => {
              setScans((prev) => prev.filter((s) => s.scan_id !== scanId));
              setActiveScanId((curr) => (curr === scanId ? null : curr));
            }}
            onDeleteMany={(scanIds) => {
              const idSet = new Set(scanIds);
              setScans((prev) => prev.filter((s) => !idSet.has(s.scan_id)));
              setActiveScanId((curr) => (curr && idSet.has(curr) ? null : curr));
            }}
            onClearHistory={() => {
              setScans([]);
              setActiveScanId(null);
            }}
          />
        )}

        {activeTab === 'atlas' && <AtlasView specimens={SPECIMENS} />}

        {activeTab === 'setup' && (
          <SetupDiagnosticsView
            health={{ ...INITIAL_HEALTH, database: { ...INITIAL_HEALTH.database, total_scans: scans.length } }}
            scale={scale}
            calibrations={calibrations}
            onTestCapture={handleCapture}
            onTare={handleTare}
            onCalibrate={handleCalibrate}
          />
        )}
      </main>

      <FooterBar />

      <TestSpecimenModal
        open={testModalOpen}
        onClose={() => setTestModalOpen(false)}
        onRunPreset={handleRunPresetTest}
        onUploadFile={handleUploadFile}
      />
    </div>
  );
}
