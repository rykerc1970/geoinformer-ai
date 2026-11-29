import type { DecisionStatus, HealthPayload, ScaleStatus, ScanRecord, Specimen } from '../types';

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
  status: string | null | undefined
): { primary: string; detail: string; available: boolean } {
  if (status === 'not_applicable') {
    return {
      primary: 'Not applicable',
      detail: 'Browser upload — no scale measurement',
      available: false,
    };
  }
  if (valueG === null || valueG === undefined || status !== 'stable') {
    return {
      primary: 'Mass unavailable',
      detail: status ? `Sensor state: ${status.replace(/_/g, ' ')}` : 'Sensor not ready',
      available: false,
    };
  }
  return {
    primary: `${valueG.toFixed(2)} g`,
    detail: 'Stable HX711 snapshot',
    available: true,
  };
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
    'overload',
    'disconnected',
    'needs_tare',
    'needs_calibration',
  ]);

  const rawReading =
    'reading_g' in obj
      ? obj.reading_g
      : 'value_g' in obj
        ? obj.value_g
        : 'mass_g' in obj
          ? obj.mass_g
          : undefined;
  const reading_g =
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
  if (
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
    } else if (!connected) {
      stability_status = 'disconnected';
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

  return {
    connected,
    reading_g,
    raw_counts,
    stability_status,
    sample_count: numOrFallback(obj.sample_count, fallback.sample_count),
    spread_g: nullableNumOrFallback(obj.spread_g, 'spread_g' in obj, fallback.spread_g),
    stddev_g: nullableNumOrFallback(obj.stddev_g, 'stddev_g' in obj, fallback.stddev_g),
    last_sample_at:
      typeof obj.last_sample_at === 'string' ? obj.last_sample_at : fallback.last_sample_at,
    tare_valid: typeof obj.tare_valid === 'boolean' ? obj.tare_valid : fallback.tare_valid,
    tare_offset_counts: numOrFallback(obj.tare_offset_counts, fallback.tare_offset_counts),
    calibration_valid:
      typeof obj.calibration_valid === 'boolean' ? obj.calibration_valid : fallback.calibration_valid,
    calibration_version: numOrFallback(obj.calibration_version, fallback.calibration_version),
    calibration_id:
      typeof obj.calibration_id === 'string' ? obj.calibration_id : fallback.calibration_id,
    overload_status,
    configured_rate_sps: numOrFallback(obj.configured_rate_sps, fallback.configured_rate_sps),
    dt_bcm: numOrFallback(obj.dt_bcm, fallback.dt_bcm),
    sck_bcm: numOrFallback(obj.sck_bcm, fallback.sck_bcm),
    last_error:
      'last_error' in obj
        ? typeof obj.last_error === 'string'
          ? obj.last_error
          : null
        : fallback.last_error,
  };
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
