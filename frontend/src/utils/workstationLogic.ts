import type {
  ComponentDiagnostic,
  DecisionStatus,
  DeviceCameraFacing,
  HealthPayload,
  Hx711ConfigInput,
  ScaleCalibrationRecord,
  ScaleStatus,
  ScanRecord,
  Specimen,
} from '../types';

export interface TareEvaluationResult {
  allowed: boolean;
  reason?: string;
}

export function evaluateScaleTare(
  scale: Pick<ScaleStatus, 'connected' | 'stability_status' | 'overload_status' | 'reading_g'>,
  confirm: boolean,
  allowPanShift = false
): TareEvaluationResult {
  if (!confirm) {
    return { allowed: false, reason: 'Operator confirmation is required before taring.' };
  }
  if (!scale.connected || scale.stability_status === 'disconnected') {
    return { allowed: false, reason: 'Scale sensor is disconnected.' };
  }
  if (scale.overload_status === 'overload') {
    return { allowed: false, reason: 'Scale is overloaded or reading is out of valid range.' };
  }
  if (scale.stability_status !== 'stable') {
    return { allowed: false, reason: 'Scale reading is unstable. Wait for a stable empty pan.' };
  }
  if (!allowPanShift && scale.reading_g !== null && Math.abs(scale.reading_g) > 5.0) {
    return {
      allowed: false,
      reason: `Remove the ${scale.reading_g.toFixed(2)} g load from the pan before taring (threshold 5.0 g).`,
    };
  }
  return { allowed: true };
}

export function shouldShowReferenceImage(status: DecisionStatus): boolean {
  return status === 'accepted_prediction' || status === 'verification_required';
}

export interface DisplayedSpecimenResolution {
  specimen: Specimen | null;
  referenceUrl: string | null;
  source: 'operator_correction' | 'model_prediction' | 'withheld';
}

export function resolveDisplayedSpecimen(
  scan: ScanRecord | null,
  specimensById: Record<string, Specimen>
): DisplayedSpecimenResolution {
  if (!scan) {
    return { specimen: null, referenceUrl: null, source: 'withheld' };
  }
  if (
    scan.user_verification.status === 'corrected' &&
    scan.user_verification.corrected_specimen_id
  ) {
    const corrected = specimensById[scan.user_verification.corrected_specimen_id] ?? null;
    if (corrected) {
      return {
        specimen: corrected,
        referenceUrl: corrected.reference_image_url,
        source: 'operator_correction',
      };
    }
  }
  if (shouldShowReferenceImage(scan.decision_status) && scan.predicted_class_id) {
    const predicted = specimensById[scan.predicted_class_id] ?? scan.specimen ?? null;
    if (predicted) {
      return {
        specimen: predicted,
        referenceUrl: scan.reference_image_url ?? predicted.reference_image_url,
        source: 'model_prediction',
      };
    }
  }
  return { specimen: null, referenceUrl: null, source: 'withheld' };
}

export function resolveActiveScan<T extends { scan_id: string }>(
  scans: T[],
  activeScanId: string | null
): T | null {
  if (!activeScanId) return null;
  return scans.find((s) => s.scan_id === activeScanId) ?? null;
}

export function decisionLabel(status: DecisionStatus): string {
  switch (status) {
    case 'accepted_prediction':
      return 'Accepted Prediction';
    case 'verification_required':
      return 'Verification Required';
    case 'unknown_specimen':
      return 'Unknown Specimen';
    case 'rejected_blur':
      return 'Rejected: Blur';
    case 'rejected_exposure':
      return 'Rejected: Exposure';
    case 'rejected_framing':
      return 'Rejected: Framing';
    case 'capture_error':
      return 'Capture Error';
  }
}

export function formatMassReadout(
  valueG: number | null,
  status: string | null | undefined,
  connected = true,
  options?: { showUnsettledReading?: boolean }
): { primary: string; detail: string; available: boolean } {
  if (status === 'not_applicable') {
    return {
      primary: 'Not applicable',
      detail: 'Browser upload — no scale measurement',
      available: false,
    };
  }
  if (!connected || status === 'disconnected') {
    return {
      primary: 'No scale connected',
      detail: 'HX711 load cell not detected',
      available: false,
    };
  }
  if (status === 'overload') {
    return {
      primary: 'Scale overload',
      detail: 'Reading exceeds calibrated capacity',
      available: false,
    };
  }
  if (status === 'needs_tare') {
    return {
      primary: 'Needs tare',
      detail: 'Zero empty pan before weighing',
      available: false,
    };
  }
  if (status === 'needs_calibration' || status === 'uncalibrated') {
    return {
      primary: 'Needs calibration',
      detail: 'Record two-point calibration in Hardware Setup',
      available: false,
    };
  }

  const showLiveUnsettled =
    Boolean(options?.showUnsettledReading) &&
    (status === 'unstable' || status === 'warming_up');

  if (
    valueG === null ||
    valueG === undefined ||
    !Number.isFinite(valueG) ||
    (status !== 'stable' && !showLiveUnsettled)
  ) {
    return {
      primary: 'Mass unavailable',
      detail: status ? `Sensor state: ${status.replace(/_/g, ' ')}` : 'Sensor not ready',
      available: false,
    };
  }

  if (status === 'warming_up') {
    return {
      primary: `${valueG.toFixed(2)} g`,
      detail: 'Warming up HX711 live stream',
      available: true,
    };
  }
  if (status === 'unstable') {
    return {
      primary: `${valueG.toFixed(2)} g`,
      detail: 'Live reading — settling on pan',
      available: true,
    };
  }
  return {
    primary: `${valueG.toFixed(2)} g`,
    detail: 'Stable HX711 snapshot',
    available: true,
  };
}

export function computeMassFromCounts(
  rawCounts: number | null,
  tareOffsetCounts: number,
  scaleFactorCountsPerG: number,
  polarityInverted = false
): number | null {
  if (
    rawCounts === null ||
    !Number.isFinite(rawCounts) ||
    !Number.isFinite(tareOffsetCounts) ||
    !Number.isFinite(scaleFactorCountsPerG) ||
    Math.abs(scaleFactorCountsPerG) < 1e-6
  ) {
    return null;
  }
  const delta = rawCounts - tareOffsetCounts;
  const signedDelta = polarityInverted ? -delta : delta;
  return Number((signedDelta / Math.abs(scaleFactorCountsPerG)).toFixed(2));
}

export interface CalibrationCalculationResult {
  ok: boolean;
  scaleFactorCountsPerG?: number;
  effectiveDelta?: number;
  reversedPolarityDetected?: boolean;
  message: string;
}

export function computeCalibrationFactor(params: {
  connected: boolean;
  stabilityStatus: ScaleStatus['stability_status'];
  rawCounts: number | null;
  tareOffsetCounts: number;
  knownMassG: number;
  polarityInverted: boolean;
}): CalibrationCalculationResult {
  if (!params.connected || params.stabilityStatus === 'disconnected') {
    return {
      ok: false,
      message: 'No scale connected. Connect HX711 and verify DT/SCK pins before calibrating.',
    };
  }
  if (params.stabilityStatus === 'overload') {
    return {
      ok: false,
      message: 'Scale is overloaded. Remove excess load or verify A+/A- wiring before calibrating.',
    };
  }
  if (params.stabilityStatus !== 'stable') {
    return {
      ok: false,
      message: 'Scale reading is unstable. Wait for a settled reading before calibrating.',
    };
  }
  if (!Number.isFinite(params.knownMassG) || params.knownMassG < 0.1 || params.knownMassG > 5000) {
    return {
      ok: false,
      message: 'Enter a valid reference mass between 0.1 g and 5000.0 g.',
    };
  }
  if (params.rawCounts === null || !Number.isFinite(params.rawCounts)) {
    return {
      ok: false,
      message: 'No valid HX711 raw ADC counts available.',
    };
  }
  const rawDelta = params.rawCounts - params.tareOffsetCounts;
  const effectiveDelta = params.polarityInverted ? -rawDelta : rawDelta;
  if (Math.abs(effectiveDelta) < 100) {
    return {
      ok: false,
      message: 'Pan load delta is near zero. Place the known reference weight on the pan first.',
    };
  }
  if (effectiveDelta < 0) {
    return {
      ok: false,
      reversedPolarityDetected: true,
      message: `Negative count delta (${effectiveDelta.toFixed(0)} counts) — A+ and A- wires appear reversed. Toggle "Invert A+ / A- Polarity" first.`,
    };
  }
  const factor = Number((effectiveDelta / params.knownMassG).toFixed(3));
  return {
    ok: true,
    scaleFactorCountsPerG: factor,
    effectiveDelta,
    message: `Calculated ${factor.toFixed(3)} counts/g from ${params.knownMassG.toFixed(1)} g reference load.`,
  };
}

export const SAFE_PI_BCM_PINS: Array<{ bcm: number; physical: number; note: string }> = [
  { bcm: 5, physical: 29, note: 'General GPIO' },
  { bcm: 6, physical: 31, note: 'General GPIO' },
  { bcm: 12, physical: 32, note: 'General GPIO' },
  { bcm: 13, physical: 33, note: 'General GPIO' },
  { bcm: 16, physical: 36, note: 'General GPIO' },
  { bcm: 17, physical: 11, note: 'General GPIO' },
  { bcm: 18, physical: 12, note: 'General GPIO' },
  { bcm: 19, physical: 35, note: 'General GPIO' },
  { bcm: 20, physical: 38, note: 'General GPIO' },
  { bcm: 21, physical: 40, note: 'General GPIO' },
  { bcm: 22, physical: 15, note: 'Default DT (DOUT)' },
  { bcm: 23, physical: 16, note: 'Default SCK (PD_SCK)' },
  { bcm: 24, physical: 18, note: 'General GPIO' },
  { bcm: 25, physical: 22, note: 'General GPIO' },
  { bcm: 26, physical: 37, note: 'General GPIO' },
  { bcm: 27, physical: 13, note: 'General GPIO' },
];

export interface Hx711ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  normalized: Hx711ConfigInput;
}

export function validateHx711Config(config: Hx711ConfigInput): Hx711ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const dt = Math.round(config.dt_bcm);
  const sck = Math.round(config.sck_bcm);
  if (!Number.isFinite(dt) || dt < 2 || dt > 27) {
    errors.push('DT (DOUT) must be a valid BCM GPIO pin between 2 and 27.');
  }
  if (!Number.isFinite(sck) || sck < 2 || sck > 27) {
    errors.push('SCK (PD_SCK) must be a valid BCM GPIO pin between 2 and 27.');
  }
  if (dt === sck) {
    errors.push('DT (DOUT) and SCK (PD_SCK) cannot share the same BCM GPIO pin.');
  }

  const reservedPins = new Set([2, 3, 14, 15]);
  if (reservedPins.has(dt) || reservedPins.has(sck)) {
    warnings.push('BCM 2–3 (I2C) or BCM 14–15 (UART) may conflict if hardware buses are enabled.');
  }

  let normalizedGain = config.gain;
  if (config.channel === 'B' && config.gain !== 32) {
    normalizedGain = 32;
    warnings.push('HX711 Channel B is fixed at Gain 32 by silicon hardware.');
  }
  if (config.channel === 'A' && config.gain === 32) {
    normalizedGain = 128;
    warnings.push('HX711 Channel A uses Gain 128 or 64; defaulted to Gain 128.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    normalized: {
      dt_bcm: dt,
      sck_bcm: sck,
      polarity_inverted: Boolean(config.polarity_inverted),
      rate_sps: config.rate_sps === 80 ? 80 : 10,
      channel: config.channel === 'B' ? 'B' : 'A',
      gain: normalizedGain,
    },
  };
}

export function detectReversedWiring(
  scale: Pick<ScaleStatus, 'connected' | 'reading_g' | 'stability_status'>
): boolean {
  if (!scale.connected || scale.stability_status === 'disconnected') return false;
  return scale.reading_g !== null && Number.isFinite(scale.reading_g) && scale.reading_g < -5.0;
}

export function runComponentDiagnostics(input: {
  backendMode: 'checking' | 'live' | 'offline';
  health: HealthPayload;
  scale: ScaleStatus;
  activeCalibration?: ScaleCalibrationRecord | null;
  lastCameraCheckOk?: boolean | null;
}): ComponentDiagnostic[] {
  const results: ComponentDiagnostic[] = [];
  const { backendMode, health, scale, activeCalibration, lastCameraCheckOk } = input;

  // 1. Raspberry Pi Host & Daemon Link
  if (backendMode === 'live') {
    const temp = health.host.cpu_temp_c;
    const throttled = health.host.throttling?.undervoltage_now || health.host.throttling?.throttled_now;
    if (throttled) {
      results.push({
        id: 'host_link',
        component: 'Pi 3B Host',
        status: 'warn',
        summary: 'Connected with power/thermal throttling',
        detail: `Throttling=${health.host.throttled_raw ?? 'flagged'} · CPU ${temp ?? '—'} °C. Use a stable 5V/2.5A PSU.`,
      });
    } else {
      results.push({
        id: 'host_link',
        component: 'Pi 3B Host',
        status: 'pass',
        summary: `Connected (${health.host.hostname})`,
        detail: `CPU ${temp ?? '—'} °C · Throttling ${health.host.throttled_raw ?? '0x0'}`,
      });
    }
  } else {
    results.push({
      id: 'host_link',
      component: 'Pi 3B Host',
      status: 'fail',
      summary: 'Offline (No Pi daemon reachable)',
      detail: 'Connect to http://pi.local:8000 (or your HTTPS URL) to access Pi camera and scale hardware.',
    });
  }

  // 2. OV5647 Camera Module
  if (backendMode === 'live') {
    if (health.camera.detected && health.camera.ready && !health.camera.error) {
      results.push({
        id: 'camera',
        component: `Camera (${health.camera.model})`,
        status: 'pass',
        summary: lastCameraCheckOk ? 'Connected & frame capture verified' : 'Detected & ready',
        detail: `Resolution ${health.camera.resolution.join('×')} · CSI ribbon link nominal.`,
      });
    } else {
      results.push({
        id: 'camera',
        component: `Camera (${health.camera.model})`,
        status: 'fail',
        summary: 'Camera not detected or not ready',
        detail: health.camera.error || 'Check CSI ribbon cable seating and Picamera2 permissions.',
        actionLabel: 'Test Camera Capture',
        actionKey: 'test_camera',
      });
    }
  } else {
    results.push({
      id: 'camera',
      component: `Camera (${health.camera.model})`,
      status: 'warn',
      summary: 'Pi offline — camera unavailable',
      detail: 'Connect to the Raspberry Pi station to verify OV5647 capture.',
    });
  }

  // 3. HX711 ADC & Load Cell Wiring
  const pinCheck = validateHx711Config({
    dt_bcm: scale.dt_bcm,
    sck_bcm: scale.sck_bcm,
    polarity_inverted: Boolean(scale.polarity_inverted),
    rate_sps: scale.configured_rate_sps === 80 ? 80 : 10,
    channel: scale.hx711_channel ?? 'A',
    gain: scale.hx711_gain ?? 128,
  });
  const railFault =
    scale.raw_counts !== null &&
    (scale.raw_counts === 0 || scale.raw_counts === -1 || Math.abs(scale.raw_counts) >= 8388607);
  const invalidCalFactor =
    Boolean(activeCalibration) &&
    (!Number.isFinite(activeCalibration!.scale_factor_counts_per_g) ||
      activeCalibration!.scale_factor_counts_per_g <= 10);

  if (!pinCheck.valid) {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'fail',
      summary: 'Invalid GPIO pin assignment',
      detail: pinCheck.errors.join(' '),
      actionLabel: 'Fix GPIO Pins',
      actionKey: 'fix_pins',
    });
  } else if (!scale.connected || scale.stability_status === 'disconnected') {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'fail',
      summary: 'No scale connected',
      detail: `No HX711 response on DT=BCM ${scale.dt_bcm}, SCK=BCM ${scale.sck_bcm}. Check VCC, GND, DT, and SCK wiring.`,
      actionLabel: 'Check GPIO Pins',
      actionKey: 'fix_pins',
    });
  } else if (railFault) {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'fail',
      summary: 'Load cell rail saturation fault',
      detail: `Raw ADC=${scale.raw_counts ?? '—'}. Inspect E+/E-/A+/A- bridge wires and HX711 power.`,
      actionLabel: 'Check GPIO Pins',
      actionKey: 'fix_pins',
    });
  } else if (invalidCalFactor) {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'fail',
      summary: `Invalid calibration v${activeCalibration!.version} (${activeCalibration!.scale_factor_counts_per_g.toFixed(1)} counts/g)`,
      detail: `HX711 is reading raw=${scale.raw_counts?.toLocaleString() ?? '—'}, but saved calibration factor is invalid. Tare empty pan first, then recalibrate with a known weight.`,
      actionLabel: 'Tare Empty Pan',
      actionKey: 'tare_pan',
    });
  } else if (scale.overload_status === 'overload') {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'fail',
      summary: 'Scale overload (offset or weight exceeded)',
      detail: `Raw ADC=${scale.raw_counts?.toLocaleString() ?? '—'} vs Tare Offset=${scale.tare_offset_counts.toFixed(0)}. Remove any heavy load, tare empty pan, and check A+/A- polarity.`,
      actionLabel: 'Tare Empty Pan',
      actionKey: 'tare_pan',
    });
  } else if (detectReversedWiring(scale)) {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'warn',
      summary: `Negative reading (${scale.reading_g?.toFixed(2)} g) — A+ / A- reversed`,
      detail: 'Swap A+ and A- in software below or swap White/Green wires on the HX711.',
      actionLabel: 'Invert A+ / A- Polarity',
      actionKey: 'invert_polarity',
    });
  } else if (!scale.tare_valid) {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'warn',
      summary: 'Connected — needs empty-pan tare',
      detail: `DT=BCM ${scale.dt_bcm}, SCK=BCM ${scale.sck_bcm}. Clear pan and run Step 1 Tare.`,
      actionLabel: 'Tare Empty Pan',
      actionKey: 'tare_pan',
    });
  } else if (!scale.calibration_valid) {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'warn',
      summary: 'Connected — needs calibration',
      detail: 'Tare is valid, but counts/g calibration has not been saved yet.',
      actionLabel: 'Calibrate Scale',
      actionKey: 'calibrate',
    });
  } else if (scale.stability_status === 'unstable') {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'warn',
      summary: 'Connected — reading settling',
      detail: `Spread=${scale.spread_g?.toFixed(3) ?? '—'} g on DT=BCM ${scale.dt_bcm}, SCK=BCM ${scale.sck_bcm}.`,
    });
  } else {
    results.push({
      id: 'hx711_scale',
      component: 'HX711 ADC & Load Cell',
      status: 'pass',
      summary: `Connected & stable (${scale.reading_g?.toFixed(2) ?? '0.00'} g)`,
      detail: `DT=BCM ${scale.dt_bcm} · SCK=BCM ${scale.sck_bcm} · ${scale.polarity_inverted ? 'Polarity Inverted' : 'Polarity Normal'} · Cal v${scale.calibration_version}`,
    });
  }

  // 4. Local Storage & Database
  if (backendMode === 'live') {
    if (health.database.sqlite_integrity === 'ok' && !health.storage.low_space_warning) {
      results.push({
        id: 'sqlite_storage',
        component: 'Local Storage & SQLite',
        status: 'pass',
        summary: `${health.storage.free_gb} GB free · ${health.database.total_scans} scan(s)`,
        detail: `${health.model.model_version} · ${health.database.sqlite_wal_mode.toUpperCase()} healthy`,
      });
    } else {
      results.push({
        id: 'sqlite_storage',
        component: 'Local Storage & SQLite',
        status: 'warn',
        summary: health.storage.low_space_warning ? 'Low disk space warning' : 'Database check flagged',
        detail: `Integrity=${health.database.sqlite_integrity} · Free=${health.storage.free_gb} GB`,
      });
    }
  }

  return results;
}

export interface ScanQueryOptions {
  search?: string;
  category?: string;
  status?: string;
  source?: string;
  verificationState?: string;
  sortBy?: 'created_at' | 'top1_score' | 'total_pipeline_ms' | 'sample_mass_g';
  sortDir?: 'asc' | 'desc';
}

export function filterAndSortScans(
  scans: ScanRecord[],
  specimensById: Record<string, Specimen>,
  opts: ScanQueryOptions
): ScanRecord[] {
  const q = (opts.search || '').trim().toLowerCase();
  const filtered = scans.filter((scan) => {
    if (q) {
      const hay = [
        scan.predicted_name,
        scan.predicted_class_id,
        scan.user_verification.notes,
        scan.scan_id,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (opts.category && opts.category !== 'all') {
      const sp = scan.predicted_class_id ? specimensById[scan.predicted_class_id] : undefined;
      if (!sp || sp.category !== opts.category) return false;
    }
    if (opts.status && opts.status !== 'all' && scan.decision_status !== opts.status) {
      return false;
    }
    if (opts.source && opts.source !== 'all' && scan.source !== opts.source) {
      return false;
    }
    if (opts.verificationState && opts.verificationState !== 'all') {
      if (opts.verificationState === 'retrain_candidates') {
        if (!isRetrainCandidate(scan)) return false;
      } else if (scan.user_verification.status !== opts.verificationState) {
        return false;
      }
    }
    return true;
  });

  const sortBy = opts.sortBy || 'created_at';
  const dir = opts.sortDir === 'asc' ? 1 : -1;

  return [...filtered].sort((a, b) => {
    if (sortBy === 'created_at') {
      return a.created_at.localeCompare(b.created_at) * dir;
    }
    if (sortBy === 'top1_score') {
      return ((a.top1_score ?? -1) - (b.top1_score ?? -1)) * dir;
    }
    if (sortBy === 'total_pipeline_ms') {
      return (a.timings.total_pipeline_ms - b.timings.total_pipeline_ms) * dir;
    }
    // sample_mass_g: nulls always sort last regardless of direction
    const am = a.mass.value_g;
    const bm = b.mass.value_g;
    if (am === null && bm === null) return 0;
    if (am === null) return 1;
    if (bm === null) return -1;
    return (am - bm) * dir;
  });
}

export function isRetrainCandidate(scan: ScanRecord): boolean {
  if (scan.user_verification.status === 'corrected' || scan.user_verification.status === 'rejected') {
    return true;
  }
  return scan.decision_status === 'unknown_specimen';
}

export function resolveRetrainTargetClass(scan: ScanRecord): string | null {
  if (scan.user_verification.status === 'corrected' && scan.user_verification.corrected_specimen_id) {
    return scan.user_verification.corrected_specimen_id;
  }
  return null;
}

export function sanitizeFilenamePart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'sample';
}

export function buildScanImageFilename(scan: ScanRecord): string {
  const label =
    resolveRetrainTargetClass(scan) ??
    scan.predicted_class_id ??
    (scan.decision_status === 'unknown_specimen' ? 'unknown' : 'unclassified');
  return `${sanitizeFilenamePart(scan.scan_id)}_${sanitizeFilenamePart(label)}.jpg`;
}

export function selectScansForExport(filtered: ScanRecord[], selectedIds: Set<string>): ScanRecord[] {
  if (selectedIds.size === 0) return filtered;
  return filtered.filter((s) => selectedIds.has(s.scan_id));
}

export function selectRetrainCandidates(scans: ScanRecord[]): ScanRecord[] {
  return scans.filter((s) => isRetrainCandidate(s) && Boolean(s.captured_image_url));
}

function csvEscape(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildScansCsv(scans: ScanRecord[]): string {
  const headers = [
    'scan_id',
    'created_at',
    'source',
    'decision_status',
    'predicted_class_id',
    'predicted_name',
    'top1_score',
    'sample_mass_g',
    'mass_status',
    'mass_source',
    'mass_measured_at',
    'mass_snapshot_age_ms',
    'mass_calibration_id',
    'user_verification_status',
    'corrected_specimen_id',
    'notes',
    'total_pipeline_ms',
    'image_file',
  ];

  const rows = scans.map((s) => [
    s.scan_id,
    s.created_at,
    s.source,
    s.decision_status,
    s.predicted_class_id ?? '',
    s.predicted_name ?? '',
    s.top1_score !== null ? s.top1_score.toFixed(4) : '',
    s.mass.value_g !== null ? s.mass.value_g.toFixed(2) : '',
    s.mass.status ?? '',
    s.mass.source ?? '',
    s.mass.measured_at ?? '',
    s.mass.snapshot_age_ms !== null ? s.mass.snapshot_age_ms.toFixed(1) : '',
    s.mass.calibration_id ?? '',
    s.user_verification.status,
    s.user_verification.corrected_specimen_id ?? '',
    s.user_verification.notes ?? '',
    s.timings.total_pipeline_ms.toFixed(1),
    s.captured_image_url ? `images/${buildScanImageFilename(s)}` : '',
  ]);

  return [headers.join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

export function buildRetrainManifestCsv(scans: ScanRecord[]): string {
  const headers = [
    'scan_id',
    'bucket',
    'target_class_id',
    'dataset_image_path',
    'predicted_class_id',
    'top1_score',
    'decision_status',
    'verification_status',
    'sample_mass_g',
    'blur_score',
    'notes',
  ];

  const rows = scans.map((s) => {
    const target = resolveRetrainTargetClass(s);
    const filename = buildScanImageFilename(s);
    const bucket = target
      ? 'corrected_labeled'
      : s.user_verification.status === 'rejected'
        ? 'rejected_needs_review'
        : 'unknown_needs_review';
    const relPath = target ? `dataset/${target}/${filename}` : `needs_labeling/${filename}`;
    return [
      s.scan_id,
      bucket,
      target ?? '',
      s.captured_image_url ? relPath : '',
      s.predicted_class_id ?? '',
      s.top1_score !== null ? s.top1_score.toFixed(4) : '',
      s.decision_status,
      s.user_verification.status,
      s.mass.value_g !== null ? s.mass.value_g.toFixed(2) : '',
      s.quality.blur_score !== null && s.quality.blur_score !== undefined
        ? s.quality.blur_score.toFixed(1)
        : '',
      s.user_verification.notes ?? '',
    ];
  });

  return [headers.join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

export function normalizeScanRecord(
  raw: ScanRecord,
  specimensById: Record<string, Specimen>
): ScanRecord {
  const topCandidates =
    raw.top_candidates && raw.top_candidates.length > 0
      ? raw.top_candidates
      : raw.all_scores && typeof raw.all_scores === 'object'
        ? Object.entries(raw.all_scores)
            .filter(([, score]) => typeof score === 'number' && Number.isFinite(score))
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([class_id, score]) => ({
              class_id,
              name: specimensById[class_id]?.name ?? class_id,
              score,
            }))
        : [];

  const matchedSpecimen =
    raw.specimen ??
    (raw.predicted_class_id &&
    (raw.decision_status === 'accepted_prediction' || raw.decision_status === 'verification_required')
      ? specimensById[raw.predicted_class_id] ?? null
      : null);

  return {
    ...raw,
    top_candidates: topCandidates,
    specimen: matchedSpecimen,
    quality: {
      blur_score: raw.quality?.blur_score ?? null,
      exposure_status: raw.quality?.exposure_status ?? 'unknown',
      framing_status: raw.quality?.framing_status ?? 'unknown',
    },
    timings: {
      capture_ms: raw.timings?.capture_ms ?? 0,
      quality_check_ms: raw.timings?.quality_check_ms ?? 0,
      preprocess_ms: raw.timings?.preprocess_ms ?? 0,
      inference_ms: raw.timings?.inference_ms ?? 0,
      lookup_ms: raw.timings?.lookup_ms ?? 0,
      persistence_ms: raw.timings?.persistence_ms ?? 0,
      total_pipeline_ms: raw.timings?.total_pipeline_ms ?? 0,
    },
  };
}

export function normalizeScaleStatus(raw: unknown, fallback: ScaleStatus): ScaleStatus {
  if (!raw || typeof raw !== 'object') return fallback;
  let obj = raw as Record<string, unknown>;
  if (obj.scale && typeof obj.scale === 'object') {
    obj = obj.scale as Record<string, unknown>;
  } else if (obj.data && typeof obj.data === 'object') {
    obj = obj.data as Record<string, unknown>;
  } else if (obj.payload && typeof obj.payload === 'object') {
    obj = obj.payload as Record<string, unknown>;
  }

  const validStability = new Set<ScaleStatus['stability_status']>([
    'stable',
    'unstable',
    'warming_up',
    'overload',
    'disconnected',
    'needs_tare',
    'needs_calibration',
    'uncalibrated',
  ]);

  const rawReading =
    'reading_g' in obj
      ? obj.reading_g
      : 'value_g' in obj
        ? obj.value_g
        : 'mass_g' in obj
          ? obj.mass_g
          : undefined;
  let reading_g =
    rawReading === null
      ? null
      : typeof rawReading === 'number' && Number.isFinite(rawReading)
        ? rawReading
        : fallback.reading_g;

  const rawCounts = 'raw_counts' in obj ? obj.raw_counts : 'raw_mean' in obj ? obj.raw_mean : undefined;
  const raw_counts =
    rawCounts === null
      ? null
      : typeof rawCounts === 'number' && Number.isFinite(rawCounts)
        ? rawCounts
        : fallback.raw_counts;

  const connected = typeof obj.connected === 'boolean' ? obj.connected : fallback.connected;
  const overload_status: ScaleStatus['overload_status'] =
    obj.overload_status === 'overload' || obj.overload_status === 'ok'
      ? obj.overload_status
      : obj.stability_status === 'overload'
        ? 'overload'
        : fallback.overload_status;

  let stability_status = fallback.stability_status;
  if (!connected) {
    stability_status = 'disconnected';
  } else if (
    typeof obj.stability_status === 'string' &&
    validStability.has(obj.stability_status as ScaleStatus['stability_status'])
  ) {
    stability_status = obj.stability_status as ScaleStatus['stability_status'];
  } else if (
    typeof obj.status === 'string' &&
    validStability.has(obj.status as ScaleStatus['stability_status'])
  ) {
    stability_status = obj.status as ScaleStatus['stability_status'];
  } else if (typeof obj.stable === 'boolean') {
    if (overload_status === 'overload') {
      stability_status = 'overload';
    } else {
      stability_status = obj.stable ? 'stable' : 'unstable';
    }
  }

  const numOrFallback = (val: unknown, prev: number): number =>
    typeof val === 'number' && Number.isFinite(val) ? val : prev;

  const nullableNumOrFallback = (val: unknown, present: boolean, prev: number | null): number | null => {
    if (!present) return prev;
    if (val === null) return null;
    return typeof val === 'number' && Number.isFinite(val) ? val : prev;
  };

  const backendProvidedPolarity =
    typeof obj.polarity_inverted === 'boolean' || typeof obj.invert_polarity === 'boolean';
  const polarity_inverted =
    typeof obj.polarity_inverted === 'boolean'
      ? obj.polarity_inverted
      : typeof obj.invert_polarity === 'boolean'
        ? obj.invert_polarity
        : fallback.polarity_inverted ?? false;

  // Preserve software A+/A- inversion across live SSE/poll packets if the Pi daemon does not handle polarity natively
  if (
    !backendProvidedPolarity &&
    polarity_inverted &&
    rawReading !== undefined &&
    reading_g !== null &&
    Number.isFinite(reading_g)
  ) {
    reading_g = Number((-reading_g).toFixed(2));
  }

  const hx711_channel: 'A' | 'B' =
    obj.hx711_channel === 'B' || obj.channel === 'B'
      ? 'B'
      : obj.hx711_channel === 'A' || obj.channel === 'A'
        ? 'A'
        : fallback.hx711_channel ?? 'A';

  const rawGain = obj.hx711_gain ?? obj.gain;
  const hx711_gain: 128 | 64 | 32 =
    rawGain === 128 || rawGain === 64 || rawGain === 32
      ? rawGain
      : fallback.hx711_gain ?? (hx711_channel === 'B' ? 32 : 128);

  return {
    connected,
    reading_g: connected ? reading_g : null,
    raw_counts: connected ? raw_counts : null,
    stability_status,
    sample_count: numOrFallback(obj.sample_count, fallback.sample_count),
    spread_g: connected ? nullableNumOrFallback(obj.spread_g, 'spread_g' in obj, fallback.spread_g) : null,
    stddev_g: connected ? nullableNumOrFallback(obj.stddev_g, 'stddev_g' in obj, fallback.stddev_g) : null,
    last_sample_at:
      typeof obj.last_sample_at === 'string' ? obj.last_sample_at : fallback.last_sample_at,
    tare_valid: typeof obj.tare_valid === 'boolean' ? obj.tare_valid : fallback.tare_valid,
    tare_offset_counts: numOrFallback(obj.tare_offset_counts, fallback.tare_offset_counts),
    calibration_valid:
      typeof obj.calibration_valid === 'boolean' ? obj.calibration_valid : fallback.calibration_valid,
    calibration_version: numOrFallback(obj.calibration_version, fallback.calibration_version),
    calibration_id:
      typeof obj.calibration_id === 'string' ? obj.calibration_id : fallback.calibration_id,
    overload_status: connected ? overload_status : 'ok',
    configured_rate_sps: numOrFallback(obj.configured_rate_sps, fallback.configured_rate_sps),
    dt_bcm: numOrFallback(obj.dt_bcm, fallback.dt_bcm),
    sck_bcm: numOrFallback(obj.sck_bcm, fallback.sck_bcm),
    polarity_inverted,
    hx711_channel,
    hx711_gain,
    last_error:
      'last_error' in obj
        ? typeof obj.last_error === 'string'
          ? obj.last_error
          : null
        : fallback.last_error,
  };
}

export function computeScalePollIntervalMs(
  lastSseScaleAtMs: number | null,
  nowMs: number,
  hidden: boolean
): number {
  if (hidden) return 1500;
  if (lastSseScaleAtMs !== null && nowMs - lastSseScaleAtMs < 1200) {
    return 1500;
  }
  return 200;
}

export function normalizeHealthPayload(raw: HealthPayload): HealthPayload {
  const rawDb = (raw.database ?? {}) as HealthPayload['database'] & {
    recent_latency_ms?: { p50?: number; p95?: number; max?: number };
  };
  return {
    ...raw,
    host: {
      ...raw.host,
      throttled_raw: raw.host?.throttled_raw ?? raw.host?.throttling?.raw ?? 'unknown',
      process_rss_mb: raw.host?.process_rss_mb ?? raw.host?.memory?.process_rss_mb ?? null,
      system_total_mb: raw.host?.system_total_mb ?? raw.host?.memory?.system_total_mb ?? null,
      system_available_mb: raw.host?.system_available_mb ?? raw.host?.memory?.system_available_mb ?? null,
    },
    database: {
      ...rawDb,
      total_scans: rawDb.total_scans ?? 0,
      recent_failure_count: rawDb.recent_failure_count ?? 0,
      p50_ms: rawDb.p50_ms ?? rawDb.recent_latency_ms?.p50 ?? 0,
      p95_ms: rawDb.p95_ms ?? rawDb.recent_latency_ms?.p95 ?? 0,
      max_ms: rawDb.max_ms ?? rawDb.recent_latency_ms?.max ?? 0,
      sqlite_wal_mode: rawDb.sqlite_wal_mode ?? 'wal',
      sqlite_integrity: rawDb.sqlite_integrity ?? 'ok',
    },
  };
}

export interface DeviceCameraSupportStatus {
  liveStreamSupported: boolean;
  nativeCaptureAvailable: boolean;
  reason: string;
}

export function assessDeviceCameraSupport(env?: {
  hasMediaDevices?: boolean;
  isSecureContext?: boolean;
}): DeviceCameraSupportStatus {
  const isSecureContext =
    env?.isSecureContext ??
    (typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false);
  const hasMediaDevices =
    env?.hasMediaDevices ??
    (typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'));

  if (!isSecureContext) {
    return {
      liveStreamSupported: false,
      nativeCaptureAvailable: true,
      reason:
        'Live in-page camera streaming requires HTTPS or localhost. Use Open Phone / Tablet Camera below to snap directly over LAN HTTP.',
    };
  }
  if (!hasMediaDevices) {
    return {
      liveStreamSupported: false,
      nativeCaptureAvailable: true,
      reason:
        'This browser does not expose getUserMedia live video. Use Open Phone / Tablet Camera below to capture a photo directly.',
    };
  }
  return {
    liveStreamSupported: true,
    nativeCaptureAvailable: true,
    reason: 'Direct phone / tablet camera ready.',
  };
}

export function buildDeviceCameraConstraints(
  facingMode: DeviceCameraFacing,
  deviceId?: string | null
): MediaStreamConstraints {
  if (deviceId) {
    return {
      audio: false,
      video: {
        deviceId: { exact: deviceId },
        width: { ideal: 1296 },
        height: { ideal: 972 },
      },
    };
  }
  return {
    audio: false,
    video: {
      facingMode: { ideal: facingMode },
      width: { ideal: 1296 },
      height: { ideal: 972 },
    },
  };
}

export function computeScaledCaptureDimensions(
  width: number,
  height: number,
  maxLongEdge = 1296
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 1296, height: 972 };
  }
  const longEdge = Math.max(width, height);
  if (longEdge <= maxLongEdge) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const ratio = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

export function formatScanSourceLabel(
  source: ScanRecord['source'],
  compact = false
): string {
  if (source === 'pi-camera') return compact ? 'Pi Cam' : 'Pi Camera';
  if (source === 'device-camera') return compact ? 'Phone/Tablet Cam' : 'Phone / Tablet Camera';
  return compact ? 'Upload' : 'Browser Upload';
}

export function formatUptimeDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const total = Math.floor(seconds);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function buildFallbackSystemMonitor(health: HealthPayload): {
  collected_at: string;
  hostname: string;
  uptime_seconds: number | null;
  cpu_percent: number | null;
  cpu_per_core: number[];
  cpu_temp_c: number | null;
  cpu_freq_mhz: number | null;
  load_avg: [number, number, number] | null;
  throttled_raw: string | null;
  undervoltage_now: boolean;
  throttled_now: boolean;
  mem_total_mb: number | null;
  mem_used_mb: number | null;
  mem_available_mb: number | null;
  mem_percent: number | null;
  swap_total_mb: number | null;
  swap_used_mb: number | null;
  disk_total_gb: number | null;
  disk_used_gb: number | null;
  disk_free_gb: number | null;
  disk_percent: number | null;
  net_interfaces: Array<{ name: string; ip: string | null; rx_kb: number | null; tx_kb: number | null }>;
  processes: Array<{ pid: number; name: string; cpu_percent: number; mem_percent: number; mem_mb: number }>;
} {
  const totalMb = health.host.system_total_mb ?? health.host.memory?.system_total_mb ?? null;
  const availMb = health.host.system_available_mb ?? health.host.memory?.system_available_mb ?? null;
  const usedMb =
    totalMb !== null && availMb !== null ? Number(Math.max(0, totalMb - availMb).toFixed(1)) : null;
  const memPct =
    totalMb && usedMb !== null && totalMb > 0 ? Number(((usedMb / totalMb) * 100).toFixed(1)) : null;

  const diskTotal = health.storage.total_gb > 0 ? health.storage.total_gb : null;
  const diskFree = health.storage.total_gb > 0 ? health.storage.free_gb : null;
  const diskUsed =
    diskTotal !== null && diskFree !== null
      ? Number(Math.max(0, diskTotal - diskFree).toFixed(2))
      : null;

  return {
    collected_at: new Date().toISOString(),
    hostname: health.host.hostname,
    uptime_seconds: health.host.uptime_seconds,
    cpu_percent: null,
    cpu_per_core: [],
    cpu_temp_c: health.host.cpu_temp_c,
    cpu_freq_mhz: null,
    load_avg: null,
    throttled_raw: health.host.throttled_raw ?? health.host.throttling?.raw ?? null,
    undervoltage_now: Boolean(health.host.throttling?.undervoltage_now),
    throttled_now: Boolean(health.host.throttling?.throttled_now),
    mem_total_mb: totalMb,
    mem_used_mb: usedMb,
    mem_available_mb: availMb,
    mem_percent: memPct,
    swap_total_mb: null,
    swap_used_mb: null,
    disk_total_gb: diskTotal,
    disk_used_gb: diskUsed,
    disk_free_gb: diskFree,
    disk_percent: diskTotal ? health.storage.used_percent : null,
    net_interfaces: [],
    processes: [],
  };
}

export function sortWifiNetworks<
  T extends { ssid: string; signal: number; security: string; in_use: boolean },
>(networks: T[]): T[] {
  const bySsid = new Map<string, T>();
  for (const net of networks) {
    const ssid = (net.ssid || '').trim();
    if (!ssid) continue;
    const prev = bySsid.get(ssid);
    if (!prev || (net.in_use && !prev.in_use) || (!prev.in_use && net.signal > prev.signal)) {
      bySsid.set(ssid, { ...net, ssid });
    }
  }
  return Array.from(bySsid.values()).sort((a, b) => {
    if (a.in_use !== b.in_use) return a.in_use ? -1 : 1;
    if (b.signal !== a.signal) return b.signal - a.signal;
    return a.ssid.localeCompare(b.ssid);
  });
}

export function sortSavedWifiProfiles<
  T extends { name: string; ssid: string; autoconnect: boolean; priority: number; in_use: boolean },
>(profiles: T[]): T[] {
  return [...profiles]
    .filter((p) => (p.name || p.ssid || '').trim().length > 0)
    .sort((a, b) => {
      if (a.in_use !== b.in_use) return a.in_use ? -1 : 1;
      if (a.autoconnect !== b.autoconnect) return a.autoconnect ? -1 : 1;
      if (b.priority !== a.priority) return b.priority - a.priority;
      return (a.ssid || a.name).localeCompare(b.ssid || b.name);
    });
}

export interface AdvisoryLookalikeItem {
  name: string;
  source: 'model_runner_up' | 'geological_lookalike';
  scorePct?: number;
  specimenNumber?: string;
  category?: string;
  difference: string;
}

export function formatRockCategoryLabel(category: string | null | undefined): string {
  switch (category) {
    case 'igneous':
      return 'Igneous Rock';
    case 'sedimentary':
      return 'Sedimentary Rock';
    case 'metamorphic':
      return 'Metamorphic Rock';
    case 'rock':
      return 'Rock';
    default:
      return category ? String(category).replace(/_/g, ' ') : 'Rock Specimen';
  }
}

export function buildAdvisoryLookalikes(
  scan: ScanRecord | null | undefined,
  specimen: Specimen | null | undefined,
  specimensById: Record<string, Specimen>
): AdvisoryLookalikeItem[] {
  if (!specimen) return [];

  const items: AdvisoryLookalikeItem[] = [];
  const seen = new Set<string>([specimen.name.trim().toLowerCase()]);

  for (const lk of specimen.lookalikes ?? []) {
    const key = lk.name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push({
      name: lk.name,
      source: 'geological_lookalike',
      specimenNumber: lk.specimen_number,
      category: lk.category,
      difference: lk.difference,
    });
  }

  const candidates = scan?.top_candidates ?? [];
  for (const cand of candidates) {
    const nameKey = cand.name.trim().toLowerCase();
    if (
      !nameKey ||
      cand.class_id === specimen.id ||
      seen.has(nameKey) ||
      cand.score < 0.05
    ) {
      continue;
    }
    seen.add(nameKey);
    const runnerSpec = specimensById[cand.class_id];
    items.push({
      name: runnerSpec?.name ?? cand.name,
      source: 'model_runner_up',
      scorePct: Number((cand.score * 100).toFixed(1)),
      category: runnerSpec ? formatRockCategoryLabel(runnerSpec.category) : undefined,
      difference:
        runnerSpec?.diagnostic_features?.[0] ??
        `Visual runner-up (${(cand.score * 100).toFixed(1)}% score) — confirm texture, hardness, and acid check physically.`,
    });
  }

  return items;
}

/**
 * Near-decision suspects: when the station is not sure, name the top two candidates.
 * Shown only for verification_required scans, or unknown scans whose best score is at
 * least SUSPECT_MIN_TOP1 (close to the 0.35 unknown floor). Clearly out-of-scope objects
 * (e.g. tape, best score about 0.26 to 0.29 in the 10-scan test) keep a clean unknown.
 * Candidates below SUSPECT_MIN_SCORE are never named.
 */
export const SUSPECT_MIN_TOP1 = 0.3;
export const SUSPECT_MIN_SCORE = 0.1;

export function suspectedCandidates(
  scan: ScanRecord | null
): Array<{ class_id: string; name: string; score: number }> {
  if (!scan) return [];
  const status = scan.decision_status;
  if (status !== 'verification_required' && status !== 'unknown_specimen') return [];
  const cands = [...(scan.top_candidates ?? [])].sort((a, b) => b.score - a.score);
  if (cands.length === 0) return [];
  if (status === 'unknown_specimen' && cands[0].score < SUSPECT_MIN_TOP1) return [];
  return cands.filter((c) => c.score >= SUSPECT_MIN_SCORE).slice(0, 2);
}

export function formatSuspectedLabel(
  scan: ScanRecord | null
): string | null {
  const s = suspectedCandidates(scan);
  if (s.length === 0) return null;
  const part = (c: { name: string; score: number }) => `${c.name} (${(c.score * 100).toFixed(0)}%)`;
  return s.length === 1 ? `Suspected: ${part(s[0])}` : `Suspected: ${part(s[0])} or ${part(s[1])}`;
}
