import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSuspectedLabel,
  assessDeviceCameraSupport,
  buildDeviceCameraConstraints,
  buildFallbackSystemMonitor,
  buildRetrainManifestCsv,
  buildScanImageFilename,
  buildScansCsv,
  buildAdvisoryLookalikes,
  computeCalibrationFactor,
  computeMassFromCounts,
  computeScalePollIntervalMs,
  computeScaledCaptureDimensions,
  detectReversedWiring,
  evaluateScaleTare,
  filterAndSortScans,
  formatMassReadout,
  formatRockCategoryLabel,
  formatScanSourceLabel,
  formatUptimeDuration,
  isRetrainCandidate,
  normalizeHealthPayload,
  normalizeScaleStatus,
  normalizeScanRecord,
  resolveActiveScan,
  resolveDisplayedSpecimen,
  resolveRetrainTargetClass,
  runComponentDiagnostics,
  selectRetrainCandidates,
  selectScansForExport,
  shouldShowReferenceImage,
  sortSavedWifiProfiles,
  sortWifiNetworks,
  validateHx711Config,
} from './workstationLogic';
import type { HealthPayload, ScaleStatus, ScanRecord, Specimen } from '../types';

const makeScan = (overrides: Partial<ScanRecord> = {}): ScanRecord => ({
  scan_id: 'scan-1',
  idempotency_key: 'k-1',
  created_at: '2026-11-28T05:00:00Z',
  source: 'pi-camera',
  decision_status: 'accepted_prediction',
  rejection_reason: null,
  predicted_class_id: 'basalt',
  predicted_name: 'Basalt',
  top1_score: 0.918,
  runner_up_class_id: 'obsidian',
  runner_up_name: 'Obsidian',
  runner_up_score: 0.0469,
  captured_image_url: '/assets/specimens/basalt.jpg',
  thumbnail_url: '/assets/specimens/basalt.jpg',
  reference_image_url: '/assets/specimens/basalt.jpg',
  media_status: 'ok',
  quality: { blur_score: 1989.3, exposure_status: 'ok', framing_status: 'ok' },
  timings: {
    capture_ms: 140,
    quality_check_ms: 62,
    preprocess_ms: 50,
    inference_ms: 100,
    lookup_ms: 1,
    persistence_ms: 18,
    total_pipeline_ms: 371,
  },
  model_version: 'v1.0.0-mv2-1.4-distilled',
  preprocessing_version: 'pp-v1.0.0',
  calibration_version: 'cal-v1.0.0',
  user_verification: {
    status: 'unverified',
    corrected_specimen_id: null,
    verified_at: null,
    notes: null,
  },
  mass: {
    value_g: 142.35,
    status: 'stable',
    source: 'hx711',
    measured_at: '2026-11-28T05:00:00Z',
    snapshot_age_ms: 12.4,
    raw_mean: 798350,
    raw_stddev: 32,
    sample_count: 10,
    stability_metric: 0.04,
    tare_offset_counts: 653548.9,
    calibration_id: 'cal-1',
    calibration_version: 1,
    unit: 'g',
  },
  ...overrides,
});

test('evaluateScaleTare enforces empty stable pan unless allowPanShift is true', () => {
  const loaded = {
    connected: true,
    stability_status: 'stable' as const,
    overload_status: 'ok' as const,
    reading_g: 142.35,
  };
  assert.equal(evaluateScaleTare(loaded, true, false).allowed, false);
  assert.equal(evaluateScaleTare(loaded, true, true).allowed, true);
  assert.equal(
    evaluateScaleTare({ ...loaded, reading_g: 0.12 }, true, false).allowed,
    true
  );
  assert.equal(
    evaluateScaleTare({ ...loaded, stability_status: 'unstable', reading_g: 0.12 }, true, false).allowed,
    false
  );
});

test('shouldShowReferenceImage hides reference for unknown or rejected scans', () => {
  assert.equal(shouldShowReferenceImage('accepted_prediction'), true);
  assert.equal(shouldShowReferenceImage('verification_required'), true);
  assert.equal(shouldShowReferenceImage('unknown_specimen'), false);
  assert.equal(shouldShowReferenceImage('rejected_blur'), false);
  assert.equal(shouldShowReferenceImage('rejected_exposure'), false);
});

test('formatMassReadout reports No scale connected when disconnected and supports live unsettled readings', () => {
  assert.equal(formatMassReadout(null, 'not_applicable').primary, 'Not applicable');
  assert.equal(formatMassReadout(142.35, 'stable', false).primary, 'No scale connected');
  assert.equal(formatMassReadout(null, 'disconnected', false).primary, 'No scale connected');
  assert.equal(formatMassReadout(null, 'overload', true).primary, 'Scale overload');
  assert.equal(formatMassReadout(null, 'needs_tare', true).primary, 'Needs tare');
  assert.equal(formatMassReadout(0, 'stable', true).primary, '0.00 g');

  // Saved scan snapshots hide unsettled readings; live panel displays them cleanly
  assert.equal(formatMassReadout(142.18, 'unstable', true).available, false);
  assert.equal(formatMassReadout(142.18, 'unstable', true).primary, 'Mass unavailable');

  const liveUnstable = formatMassReadout(142.18, 'unstable', true, { showUnsettledReading: true });
  assert.equal(liveUnstable.available, true);
  assert.equal(liveUnstable.primary, '142.18 g');

  const liveWarmup = formatMassReadout(3.45, 'warming_up', true, { showUnsettledReading: true });
  assert.equal(liveWarmup.available, true);
  assert.equal(liveWarmup.primary, '3.45 g');

  assert.equal(
    formatMassReadout(12.0, 'uncalibrated', true, { showUnsettledReading: true }).available,
    false
  );
});

test('buildScansCsv preserves empty sample_mass_g when null and references bundled image', () => {
  const uploadScan = makeScan({
    scan_id: 'scan-upload',
    source: 'browser-upload',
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
  });
  const csv = buildScansCsv([uploadScan]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes(',,not_applicable,not_applicable,'));
  assert.ok(lines[1].endsWith('images/scan-upload_basalt.jpg'));
});

test('filterAndSortScans filters by search/status and keeps null masses last', () => {
  const s1 = makeScan({ scan_id: 's1', created_at: '2026-11-28T05:00:00Z' });
  const s2 = makeScan({
    scan_id: 's2',
    created_at: '2026-11-28T05:02:00Z',
    predicted_class_id: 'obsidian',
    predicted_name: 'Obsidian',
    decision_status: 'unknown_specimen',
    mass: { ...s1.mass, value_g: null, status: 'not_applicable', source: 'not_applicable' },
  });
  const specs = {
    basalt: { id: 'basalt', category: 'igneous' } as Specimen,
    obsidian: { id: 'obsidian', category: 'igneous' } as Specimen,
  };
  const searched = filterAndSortScans([s1, s2], specs, { search: 'obsidian' });
  assert.equal(searched.length, 1);
  assert.equal(searched[0].scan_id, 's2');

  const sortedByMass = filterAndSortScans([s2, s1], specs, { sortBy: 'sample_mass_g', sortDir: 'asc' });
  assert.equal(sortedByMass[0].scan_id, 's1');
  assert.equal(sortedByMass[1].scan_id, 's2');
});

test('resolveDisplayedSpecimen withholds unknown scans until operator corrects class', () => {
  const specs = {
    basalt: { id: 'basalt', name: 'Basalt', reference_image_url: '/ref/basalt.jpg' } as Specimen,
    obsidian: { id: 'obsidian', name: 'Obsidian', reference_image_url: '/ref/obsidian.jpg' } as Specimen,
  };
  const unknown = makeScan({
    decision_status: 'unknown_specimen',
    predicted_class_id: 'obsidian',
    reference_image_url: null,
  });
  assert.equal(resolveDisplayedSpecimen(unknown, specs).source, 'withheld');
  assert.equal(resolveDisplayedSpecimen(unknown, specs).specimen, null);

  const corrected = {
    ...unknown,
    user_verification: {
      status: 'corrected' as const,
      corrected_specimen_id: 'obsidian',
      verified_at: '2026-11-28T05:01:00Z',
      notes: 'Conchoidal fracture glassy black',
    },
  };
  const res = resolveDisplayedSpecimen(corrected, specs);
  assert.equal(res.source, 'operator_correction');
  assert.equal(res.specimen?.id, 'obsidian');
  assert.equal(res.referenceUrl, '/ref/obsidian.jpg');
});

test('retrain candidate selection and manifest classify corrected, rejected, and unknown scans', () => {
  const confirmed = makeScan({
    scan_id: 'ok-1',
    user_verification: { status: 'confirmed', corrected_specimen_id: null, verified_at: '2026-11-28T05:00:00Z', notes: null },
  });
  const emptyGate = makeScan({
    scan_id: 'gate-1',
    decision_status: 'rejected_framing',
    captured_image_url: null,
    thumbnail_url: null,
  });
  const corrected = makeScan({
    scan_id: 'fix-1',
    predicted_class_id: 'basalt',
    decision_status: 'verification_required',
    user_verification: { status: 'corrected', corrected_specimen_id: 'obsidian', verified_at: '2026-11-28T05:01:00Z', notes: 'Glassy luster' },
  });
  const rejected = makeScan({
    scan_id: 'rej-1',
    predicted_class_id: 'granite',
    user_verification: { status: 'rejected', corrected_specimen_id: null, verified_at: '2026-11-28T05:02:00Z', notes: 'Pegmatite #1' },
  });
  const unknown = makeScan({
    scan_id: 'unk-1',
    decision_status: 'unknown_specimen',
    predicted_class_id: 'limestone',
  });

  assert.equal(isRetrainCandidate(confirmed), false);
  assert.equal(isRetrainCandidate(emptyGate), false);
  assert.equal(isRetrainCandidate(corrected), true);
  assert.equal(isRetrainCandidate(rejected), true);
  assert.equal(isRetrainCandidate(unknown), true);

  assert.equal(resolveRetrainTargetClass(corrected), 'obsidian');
  assert.equal(resolveRetrainTargetClass(rejected), null);
  assert.equal(buildScanImageFilename(corrected), 'fix-1_obsidian.jpg');

  const retrainSet = selectRetrainCandidates([confirmed, emptyGate, corrected, rejected, unknown]);
  assert.deepEqual(retrainSet.map((s) => s.scan_id), ['fix-1', 'rej-1', 'unk-1']);

  const manifest = buildRetrainManifestCsv(retrainSet);
  assert.ok(manifest.includes('fix-1,corrected_labeled,obsidian,dataset/obsidian/fix-1_obsidian.jpg'));
  assert.ok(manifest.includes('rej-1,rejected_needs_review,,needs_labeling/rej-1_granite.jpg'));
  assert.ok(manifest.includes('unk-1,unknown_needs_review,,needs_labeling/unk-1_limestone.jpg'));

  const selectedOnly = selectScansForExport([confirmed, corrected], new Set(['fix-1']));
  assert.deepEqual(selectedOnly.map((s) => s.scan_id), ['fix-1']);
});

test('resolveActiveScan returns null when cleared even if history has scans', () => {
  const s1 = makeScan({ scan_id: 'scan-a' });
  const s2 = makeScan({ scan_id: 'scan-b' });
  assert.equal(resolveActiveScan([s1, s2], null), null);
  assert.equal(resolveActiveScan([s1, s2], 'scan-b')?.scan_id, 'scan-b');
  assert.equal(resolveActiveScan([s1, s2], 'deleted-id'), null);
});

test('normalizeScanRecord builds top_candidates from all_scores and handles null blur_score', () => {
  const specs = {
    basalt: { id: 'basalt', name: 'Basalt', reference_image_url: '/ref/basalt.jpg' } as Specimen,
    limestone: { id: 'limestone', name: 'Limestone', reference_image_url: '/ref/limestone.jpg' } as Specimen,
    granite: { id: 'granite', name: 'Granite', reference_image_url: '/ref/granite.jpg' } as Specimen,
  };
  const raw = makeScan({
    decision_status: 'unknown_specimen',
    predicted_class_id: null,
    predicted_name: null,
    top_candidates: undefined,
    all_scores: {
      granite: 0.035,
      limestone: 0.109,
      basalt: 0.184,
      sandstone: 0.031,
    },
    quality: { blur_score: null, exposure_status: null, framing_status: null },
  });

  const normalized = normalizeScanRecord(raw, specs);
  assert.equal(normalized.top_candidates?.length, 3);
  assert.deepEqual(normalized.top_candidates?.[0], {
    class_id: 'basalt',
    name: 'Basalt',
    score: 0.184,
  });
  assert.equal(normalized.top_candidates?.[1]?.class_id, 'limestone');
  assert.equal(normalized.quality.blur_score, null);
  assert.equal(normalized.quality.exposure_status, 'unknown');

  const manifest = buildRetrainManifestCsv([normalized]);
  assert.ok(manifest.includes('unknown_needs_review'));
});

test('formatRockCategoryLabel and buildAdvisoryLookalikes merge curated + runner-up rock suggestions without mutating scan prediction', () => {
  assert.equal(formatRockCategoryLabel('igneous'), 'Igneous Rock');
  assert.equal(formatRockCategoryLabel('sedimentary'), 'Sedimentary Rock');
  assert.equal(formatRockCategoryLabel('metamorphic'), 'Metamorphic Rock');

  const primary = {
    id: 'granite',
    name: 'Granite',
    category: 'igneous',
    lookalikes: [
      {
        name: 'Pegmatite',
        specimen_number: 'Igneous #1',
        category: 'Igneous',
        difference: 'Giant crystals (>1–2 cm).',
      },
      {
        name: 'Gneiss',
        specimen_number: 'Metamorphic #1',
        category: 'Metamorphic',
        difference: 'Aligned light and dark metamorphic bands.',
      },
    ],
  } as Specimen;

  const specs: Record<string, Specimen> = {
    granite: primary,
    rhyolite: {
      id: 'rhyolite',
      name: 'Rhyolite',
      category: 'igneous',
      diagnostic_features: ['Fine-grained felsic equivalent of granite'],
    } as Specimen,
    gneiss: {
      id: 'gneiss',
      name: 'Gneiss',
      category: 'metamorphic',
      diagnostic_features: ['Should deduplicate against curated Gneiss lookalike'],
    } as Specimen,
    sandstone: {
      id: 'sandstone',
      name: 'Sandstone',
      category: 'sedimentary',
      diagnostic_features: ['Below 5% threshold should be omitted'],
    } as Specimen,
  };

  const scan = makeScan({
    predicted_class_id: 'granite',
    predicted_name: 'Granite',
    top1_score: 0.72,
    top_candidates: [
      { class_id: 'granite', name: 'Granite', score: 0.72 },
      { class_id: 'rhyolite', name: 'Rhyolite', score: 0.145 },
      { class_id: 'gneiss', name: 'Gneiss', score: 0.082 },
      { class_id: 'sandstone', name: 'Sandstone', score: 0.031 },
    ],
  });

  const advisory = buildAdvisoryLookalikes(scan, primary, specs);
  assert.equal(advisory.length, 3);
  assert.equal(advisory[0].name, 'Pegmatite');
  assert.equal(advisory[0].source, 'geological_lookalike');
  assert.equal(advisory[1].name, 'Gneiss');
  assert.equal(advisory[2].name, 'Rhyolite');
  assert.equal(advisory[2].source, 'model_runner_up');
  assert.equal(advisory[2].scorePct, 14.5);
  assert.equal(scan.predicted_class_id, 'granite');
  assert.equal(scan.top1_score, 0.72);
  assert.deepEqual(buildAdvisoryLookalikes(null, null, specs), []);
});

test('normalizeHealthPayload flattens Pi host.throttling and host.memory fields', () => {
  const raw = {
    status: 'ok',
    app_name: 'GeoInformer AI',
    offline_only: true,
    host: {
      hostname: 'pi',
      os: 'Linux',
      arch: 'aarch64',
      python_version: '3.13.5',
      uptime_seconds: 1200,
      cpu_temp_c: 45.6,
      throttling: {
        raw: 'throttled=0x0',
        undervoltage_now: false,
        throttled_now: false,
        undervoltage_occurred: false,
        throttled_occurred: false,
      },
      memory: {
        process_rss_mb: 107.2,
        system_total_mb: 904.9,
        system_available_mb: 612.3,
      },
      process_rss_mb: null,
      system_total_mb: null,
      system_available_mb: null,
    },
  } as unknown as HealthPayload;

  const normalized = normalizeHealthPayload({
    ...raw,
    database: {
      total_scans: 3,
      recent_failure_count: 0,
      recent_latency_ms: { p50: 99.1, p95: 102.4, max: 110.2, sample_size: 3 },
      sqlite_wal_mode: 'wal',
      sqlite_integrity: 'ok',
    },
  } as unknown as HealthPayload);
  assert.equal(normalized.host.throttled_raw, 'throttled=0x0');
  assert.equal(normalized.host.process_rss_mb, 107.2);
  assert.equal(normalized.host.system_total_mb, 904.9);
  assert.equal(normalized.host.system_available_mb, 612.3);
  assert.equal(normalized.database.p95_ms, 102.4);
});

test('normalizeScaleStatus preserves missing fields during partial SSE updates', () => {
  const base: ScaleStatus = {
    connected: true,
    reading_g: 142.35,
    raw_counts: 798350,
    stability_status: 'stable',
    sample_count: 10,
    spread_g: 0.04,
    stddev_g: 0.01,
    last_sample_at: '2026-11-29T06:00:00Z',
    tare_valid: true,
    tare_offset_counts: 653548.9,
    calibration_valid: true,
    calibration_version: 1,
    calibration_id: 'cal-1',
    overload_status: 'ok',
    configured_rate_sps: 10,
    dt_bcm: 22,
    sck_bcm: 23,
    last_error: null,
  };

  // Partial SSE packet without stability_status or tare_offset_counts should not erase them
  const partial = normalizeScaleStatus({ reading_g: 142.4, raw_counts: 798400 }, base);
  assert.equal(partial.reading_g, 142.4);
  assert.equal(partial.stability_status, 'stable');
  assert.equal(partial.tare_offset_counts, 653548.9);

  // Boolean stable alias + nested payload should also normalize cleanly
  const nested = normalizeScaleStatus({ scale: { reading_g: 0, stable: false, connected: true } }, base);
  assert.equal(nested.reading_g, 0);
  assert.equal(nested.stability_status, 'unstable');
  assert.equal(nested.tare_offset_counts, 653548.9);

  // Disconnected payload must force stability_status=disconnected and null out stale reading
  const disconnected = normalizeScaleStatus({ connected: false, reading_g: 142.35, stability_status: 'stable' }, base);
  assert.equal(disconnected.connected, false);
  assert.equal(disconnected.stability_status, 'disconnected');
  assert.equal(disconnected.reading_g, null);
  assert.equal(disconnected.raw_counts, null);

  // warming_up status and software polarity inversion should survive Pi SSE pushes lacking polarity_inverted
  const invertedBase: ScaleStatus = { ...base, polarity_inverted: true };
  const warmupInverted = normalizeScaleStatus(
    { connected: true, reading_g: -88.42, stability_status: 'warming_up', raw_counts: 563600 },
    invertedBase
  );
  assert.equal(warmupInverted.stability_status, 'warming_up');
  assert.equal(warmupInverted.polarity_inverted, true);
  assert.equal(warmupInverted.reading_g, 88.42);
});

test('computeScalePollIntervalMs adapts between fast 200ms polling and SSE safety sync', () => {
  const now = 10_000;
  // No SSE received yet -> 200ms fast real-time poll
  assert.equal(computeScalePollIntervalMs(null, now, false), 200);
  // Stale SSE (>1200ms old) -> fall back to 200ms fast poll
  assert.equal(computeScalePollIntervalMs(now - 2000, now, false), 200);
  // Active SSE (<1200ms old) -> back off to 1500ms safety poll
  assert.equal(computeScalePollIntervalMs(now - 300, now, false), 1500);
  // Background tab -> 1500ms even without SSE
  assert.equal(computeScalePollIntervalMs(null, now, true), 1500);
});

test('computeMassFromCounts and detectReversedWiring handle A+/A- polarity inversion', () => {
  const tare = 653548.9;
  const factor = 1017.229;
  // Reversed A+ / A- causes raw counts to drop under weight
  const reversedRaw = tare - 142.35 * factor;
  const unfixedMass = computeMassFromCounts(reversedRaw, tare, factor, false);
  assert.equal(unfixedMass, -142.35);
  assert.equal(
    detectReversedWiring({ connected: true, reading_g: unfixedMass, stability_status: 'stable' }),
    true
  );

  // Enabling software polarity inversion restores positive mass
  const fixedMass = computeMassFromCounts(reversedRaw, tare, factor, true);
  assert.equal(fixedMass, 142.35);
  assert.equal(
    detectReversedWiring({ connected: true, reading_g: fixedMass, stability_status: 'stable' }),
    false
  );
});

test('computeCalibrationFactor computes real counts/g and flags reversed A+/A- wiring', () => {
  const tare = 653548.9;
  const expectedFactor = 1017.229;
  const rawNormal = tare + 350 * expectedFactor;
  const okRes = computeCalibrationFactor({
    connected: true,
    stabilityStatus: 'stable',
    rawCounts: rawNormal,
    tareOffsetCounts: tare,
    knownMassG: 350,
    polarityInverted: false,
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.scaleFactorCountsPerG, 1017.229);

  // Reversed wires without polarity_inverted -> rejected with actionable message
  const rawReversed = tare - 350 * expectedFactor;
  const revFail = computeCalibrationFactor({
    connected: true,
    stabilityStatus: 'stable',
    rawCounts: rawReversed,
    tareOffsetCounts: tare,
    knownMassG: 350,
    polarityInverted: false,
  });
  assert.equal(revFail.ok, false);
  assert.equal(revFail.reversedPolarityDetected, true);

  // With polarityInverted=true -> succeeds cleanly
  const revFixed = computeCalibrationFactor({
    connected: true,
    stabilityStatus: 'stable',
    rawCounts: rawReversed,
    tareOffsetCounts: tare,
    knownMassG: 350,
    polarityInverted: true,
  });
  assert.equal(revFixed.ok, true);
  assert.equal(revFixed.scaleFactorCountsPerG, 1017.229);
});

test('validateHx711Config rejects duplicate DT/SCK pins and enforces channel B gain 32', () => {
  const dup = validateHx711Config({
    dt_bcm: 22,
    sck_bcm: 22,
    polarity_inverted: false,
    rate_sps: 10,
    channel: 'A',
    gain: 128,
  });
  assert.equal(dup.valid, false);
  assert.ok(dup.errors[0].includes('cannot share'));

  const chB = validateHx711Config({
    dt_bcm: 5,
    sck_bcm: 6,
    polarity_inverted: true,
    rate_sps: 80,
    channel: 'B',
    gain: 128,
  });
  assert.equal(chB.valid, true);
  assert.equal(chB.normalized.gain, 32);
  assert.equal(chB.normalized.dt_bcm, 5);
  assert.equal(chB.normalized.sck_bcm, 6);
  assert.equal(chB.normalized.polarity_inverted, true);
});

test('runComponentDiagnostics detects disconnected scale, reversed wiring, and camera errors', () => {
  const baseHealth: HealthPayload = {
    status: 'ok',
    app_name: 'GeoInformer AI',
    offline_only: true,
    host: {
      hostname: 'pi',
      os: 'Linux',
      arch: 'aarch64',
      python_version: '3.13.5',
      uptime_seconds: 100,
      cpu_temp_c: 45,
      throttled_raw: 'throttled=0x0',
      process_rss_mb: 110,
      system_total_mb: 904,
      system_available_mb: 600,
    },
    camera: { detected: true, ready: true, model: 'OV5647', resolution: [1296, 972], error: null },
    model: {
      model_version: 'v1.0.0',
      architecture: 'MobileNetV2',
      preprocessing_version: 'pp-v1',
      calibration_version: 'cal-v1',
      runtime_backend: 'ai_edge_litert',
      runtime_version: '2.4.0',
      num_threads: 2,
      num_classes: 16,
    },
    storage: { data_root: '/var/lib/geopi', total_gb: 28, free_gb: 22, used_percent: 20, low_space_warning: false },
    database: {
      total_scans: 2,
      recent_failure_count: 0,
      p50_ms: 100,
      p95_ms: 110,
      max_ms: 120,
      sqlite_wal_mode: 'wal',
      sqlite_integrity: 'ok',
    },
  };

  const baseScale: ScaleStatus = {
    connected: false,
    reading_g: null,
    raw_counts: null,
    stability_status: 'disconnected',
    sample_count: 10,
    spread_g: null,
    stddev_g: null,
    last_sample_at: '2026-11-29T06:00:00Z',
    tare_valid: false,
    tare_offset_counts: 653548.9,
    calibration_valid: true,
    calibration_version: 1,
    calibration_id: 'cal-1',
    overload_status: 'ok',
    configured_rate_sps: 10,
    dt_bcm: 22,
    sck_bcm: 23,
    polarity_inverted: false,
    hx711_channel: 'A',
    hx711_gain: 128,
    last_error: 'No scale connected',
  };

  const diagDisconnected = runComponentDiagnostics({
    backendMode: 'live',
    health: baseHealth,
    scale: baseScale,
  });
  assert.equal(diagDisconnected.length, 4);
  assert.equal(
    diagDisconnected.some((d) => (d.id as string) === 'https_proxy'),
    false
  );
  const scaleRow = diagDisconnected.find((d) => d.id === 'hx711_scale');
  assert.equal(scaleRow?.status, 'fail');
  assert.equal(scaleRow?.summary, 'No scale connected');

  const diagReversed = runComponentDiagnostics({
    backendMode: 'live',
    health: baseHealth,
    scale: {
      ...baseScale,
      connected: true,
      stability_status: 'stable',
      reading_g: -142.35,
      raw_counts: 508747,
      tare_valid: true,
    },
  });
  const revRow = diagReversed.find((d) => d.id === 'hx711_scale');
  assert.equal(revRow?.status, 'warn');
  assert.equal(revRow?.actionKey, 'invert_polarity');

  const diagInvalidCal = runComponentDiagnostics({
    backendMode: 'live',
    health: baseHealth,
    scale: {
      ...baseScale,
      connected: true,
      stability_status: 'overload',
      overload_status: 'overload',
      raw_counts: -644891,
      tare_offset_counts: 653548.9,
      calibration_version: 2,
    },
    activeCalibration: {
      id: 'cal-2',
      version: 2,
      created_at: '2026-11-29T06:00:00Z',
      active: true,
      operator_note: 'Bad calibration',
      load_cell_capacity_g: 1000,
      hx711_channel: 'A',
      hx711_gain: 128,
      hx711_rate_sps: 10,
      zero_offset_counts: 653548.9,
      scale_factor_counts_per_g: -55.44,
      calibration_method: 'two_point_zero_plus_known_mass',
      repeatability_g: 0.02,
    },
  });
  const badCalRow = diagInvalidCal.find((d) => d.id === 'hx711_scale');
  assert.equal(badCalRow?.status, 'fail');
  assert.ok(badCalRow?.summary.includes('Invalid calibration v2'));
  assert.equal(badCalRow?.actionKey, 'tare_pan');

  const diagOffline = runComponentDiagnostics({
    backendMode: 'offline',
    health: baseHealth,
    scale: baseScale,
  });
  assert.equal(diagOffline.length, 3);
  assert.equal(diagOffline[0]?.status, 'fail');
});

test('assessDeviceCameraSupport handles secure/insecure contexts and builds constraints cleanly', () => {
  const lanHttp = assessDeviceCameraSupport({ isSecureContext: false, hasMediaDevices: true });
  assert.equal(lanHttp.liveStreamSupported, false);
  assert.equal(lanHttp.nativeCaptureAvailable, true);
  assert.ok(lanHttp.reason.includes('HTTPS or localhost'));

  const secureBrowser = assessDeviceCameraSupport({ isSecureContext: true, hasMediaDevices: true });
  assert.equal(secureBrowser.liveStreamSupported, true);
  assert.equal(secureBrowser.nativeCaptureAvailable, true);

  const rearConstraints = buildDeviceCameraConstraints('environment');
  assert.equal(rearConstraints.audio, false);
  assert.deepEqual((rearConstraints.video as MediaTrackConstraints).facingMode, {
    ideal: 'environment',
  });

  const explicitLens = buildDeviceCameraConstraints('environment', 'cam-rear-ultra');
  assert.deepEqual((explicitLens.video as MediaTrackConstraints).deviceId, {
    exact: 'cam-rear-ultra',
  });

  assert.deepEqual(computeScaledCaptureDimensions(4032, 3024, 1296), {
    width: 1296,
    height: 972,
  });
  assert.deepEqual(computeScaledCaptureDimensions(800, 600, 1296), {
    width: 800,
    height: 600,
  });

  assert.equal(formatScanSourceLabel('device-camera', false), 'Phone / Tablet Camera');
  assert.equal(formatScanSourceLabel('device-camera', true), 'Phone/Tablet Cam');
  assert.equal(formatScanSourceLabel('pi-camera', true), 'Pi Cam');
});

test('formatUptimeDuration, sortWifiNetworks, and sortSavedWifiProfiles format and order cleanly', () => {
  assert.equal(formatUptimeDuration(null), '—');
  assert.equal(formatUptimeDuration(42), '42s');
  assert.equal(formatUptimeDuration(3725), '1h 2m');
  assert.equal(formatUptimeDuration(90061), '1d 1h 1m');

  const sorted = sortWifiNetworks([
    { ssid: 'Lab-2.4G', signal: 54, security: 'WPA2', in_use: false },
    { ssid: 'STEM-Bench', signal: 72, security: 'WPA2', in_use: true },
    { ssid: 'Lab-2.4G', signal: 68, security: 'WPA2', in_use: false },
    { ssid: '', signal: 99, security: 'Open', in_use: false },
  ]);
  assert.equal(sorted.length, 2);
  assert.equal(sorted[0].ssid, 'STEM-Bench');
  assert.equal(sorted[1].ssid, 'Lab-2.4G');
  assert.equal(sorted[1].signal, 68);

  const saved = sortSavedWifiProfiles([
    { name: 'Guest', ssid: 'Guest', autoconnect: false, priority: 0, in_use: false },
    { name: 'Home', ssid: 'Home_5G', autoconnect: true, priority: 10, in_use: false },
    { name: 'School', ssid: 'STEM_Lab', autoconnect: true, priority: 1, in_use: true },
  ]);
  assert.deepEqual(saved.map((s) => s.name), ['School', 'Home', 'Guest']);
});

test('buildFallbackSystemMonitor derives memory and disk usage from health payload without synthetic cpu', () => {
  const sampleHealth: HealthPayload = {
    status: 'ok',
    app_name: 'GeoInformer AI',
    offline_only: true,
    host: {
      hostname: 'pi',
      os: 'Linux',
      arch: 'aarch64',
      python_version: '3.13',
      uptime_seconds: 1200,
      cpu_temp_c: 52.4,
      throttled_raw: '0x0',
      process_rss_mb: 110,
      system_total_mb: 1000,
      system_available_mb: 600,
    },
    camera: { detected: true, ready: true, model: 'OV5647', resolution: [1296, 972], error: null },
    model: {
      model_version: 'v1',
      architecture: 'mv2',
      preprocessing_version: 'pp',
      calibration_version: 'cal',
      runtime_backend: 'litert',
      runtime_version: '2',
      num_threads: 2,
      num_classes: 16,
    },
    storage: { data_root: '/var/lib/geopi', total_gb: 30, free_gb: 20, used_percent: 33.3, low_space_warning: false },
    database: {
      total_scans: 5,
      recent_failure_count: 0,
      p50_ms: 90,
      p95_ms: 110,
      max_ms: 140,
      sqlite_wal_mode: 'wal',
      sqlite_integrity: 'ok',
    },
  };
  const mon = buildFallbackSystemMonitor(sampleHealth);
  assert.equal(mon.cpu_percent, null);
  assert.equal(mon.mem_used_mb, 400);
  assert.equal(mon.mem_percent, 40);
  assert.equal(mon.disk_used_gb, 10);
});


function suspectScan(status: string, cands: Array<[string, number]>): ScanRecord {
  return {
    decision_status: status,
    top_candidates: cands.map(([id, score]) => ({ class_id: id, name: id[0].toUpperCase() + id.slice(1), score })),
  } as unknown as ScanRecord;
}

test('suspected candidates: shown near a decision, hidden for clearly out-of-scope objects', () => {
  assert.equal(
    formatSuspectedLabel(suspectScan('verification_required', [['obsidian', 0.52], ['basalt', 0.22], ['coal', 0.05]])),
    'Suspected: Obsidian (52%) or Basalt (22%)'
  );
  // tape-like scan: unknown with best score about 0.27, no guesses
  assert.equal(formatSuspectedLabel(suspectScan('unknown_specimen', [['obsidian', 0.27], ['basalt', 0.2]])), null);
  // unknown but close to the floor
  assert.equal(
    formatSuspectedLabel(suspectScan('unknown_specimen', [['sandstone', 0.319], ['shale', 0.15]])),
    'Suspected: Sandstone (32%) or Shale (15%)'
  );
  assert.equal(formatSuspectedLabel(suspectScan('accepted_prediction', [['obsidian', 0.9]])), null);
  assert.equal(formatSuspectedLabel(null), null);
});
