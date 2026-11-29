export type DraftId = 'draft1' | 'draft2' | 'draft3';

export type NavTab = 'live' | 'history' | 'atlas' | 'setup';

export type CameraSource = 'pi_rig' | 'device_camera';

export type DeviceCameraFacing = 'environment' | 'user';

export type DecisionStatus =
  | 'accepted_prediction'
  | 'verification_required'
  | 'unknown_specimen'
  | 'rejected_blur'
  | 'rejected_exposure'
  | 'rejected_framing'
  | 'capture_error';

export type VerificationStatus = 'unverified' | 'confirmed' | 'corrected' | 'rejected';

export interface SpecimenLookalike {
  name: string;
  difference: string;
}

export interface Specimen {
  id: string;
  name: string;
  category: 'rock' | 'mineral_ore' | 'visual_triage';
  description: string;
  chemical_formula: string | null;
  composition_notes: string;
  mohs_hardness_min: number | null;
  mohs_hardness_max: number | null;
  specific_gravity_min: number | null;
  specific_gravity_max: number | null;
  luster: string;
  streak: string;
  cleavage: string;
  fracture: string;
  crystal_system: string;
  color_range: string;
  diagnostic_features: string[];
  lookalikes: SpecimenLookalike[];
  verification_notes: string;
  safety_note: string;
  reference_image_url: string;
  reference_image_source: string;
  reference_image_license: string;
  reference_image_attribution: string;
}

export type PanPreset =
  | 'disconnected'
  | 'empty'
  | 'pyrite'
  | 'magnetite'
  | 'reversed_wires'
  | 'overload';

export interface ScaleStatus {
  connected: boolean;
  reading_g: number | null;
  raw_counts: number | null;
  stability_status: 'stable' | 'unstable' | 'overload' | 'disconnected' | 'needs_tare' | 'needs_calibration';
  sample_count: number;
  spread_g: number | null;
  stddev_g: number | null;
  last_sample_at: string;
  tare_valid: boolean;
  tare_offset_counts: number;
  calibration_valid: boolean;
  calibration_version: number;
  calibration_id: string;
  overload_status: 'ok' | 'overload';
  configured_rate_sps: number;
  dt_bcm: number;
  sck_bcm: number;
  polarity_inverted?: boolean;
  hx711_channel?: 'A' | 'B';
  hx711_gain?: 128 | 64 | 32;
  last_error: string | null;
}

export interface Hx711ConfigInput {
  dt_bcm: number;
  sck_bcm: number;
  polarity_inverted: boolean;
  rate_sps: 10 | 80;
  channel: 'A' | 'B';
  gain: 128 | 64 | 32;
}

export interface ComponentDiagnostic {
  id: string;
  component: string;
  status: 'pass' | 'warn' | 'fail';
  summary: string;
  detail: string;
  actionLabel?: string;
  actionKey?: 'invert_polarity' | 'tare_pan' | 'fix_pins' | 'test_camera' | 'calibrate';
}

export interface ScanMass {
  value_g: number | null;
  status: string;
  source: 'hx711' | 'not_applicable';
  measured_at: string | null;
  snapshot_age_ms: number | null;
  raw_mean: number | null;
  raw_stddev: number | null;
  sample_count: number | null;
  stability_metric: number | null;
  tare_offset_counts: number | null;
  calibration_id: string | null;
  calibration_version: number | null;
  unit: 'g';
}

export interface ScanRecord {
  scan_id: string;
  idempotency_key: string;
  created_at: string;
  source: 'pi-camera' | 'browser-upload' | 'device-camera';
  decision_status: DecisionStatus;
  rejection_reason: string | null;
  predicted_class_id: string | null;
  predicted_name: string | null;
  top1_score: number | null;
  runner_up_class_id: string | null;
  runner_up_name: string | null;
  runner_up_score: number | null;
  all_scores?: Record<string, number> | null;
  top_candidates?: Array<{ class_id: string; name: string; score: number }>;
  specimen?: Specimen | null;
  captured_image_url: string | null;
  thumbnail_url: string | null;
  reference_image_url: string | null;
  media_status: string;
  quality: {
    blur_score: number | null;
    exposure_status: string | null;
    framing_status: string | null;
  };
  timings: {
    capture_ms: number;
    quality_check_ms: number;
    preprocess_ms: number;
    inference_ms: number;
    lookup_ms: number;
    persistence_ms: number;
    total_pipeline_ms: number;
  };
  model_version: string;
  preprocessing_version: string;
  calibration_version: string;
  user_verification: {
    status: VerificationStatus;
    corrected_specimen_id: string | null;
    verified_at: string | null;
    notes: string | null;
  };
  mass: ScanMass;
}

export interface ScanListResponse {
  items: ScanRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface SpecimenListResponse {
  specimens: Specimen[];
  count: number;
}

export interface ScaleCalibrationRecord {
  id: string;
  version: number;
  created_at: string;
  active: boolean;
  operator_note: string;
  load_cell_capacity_g: number;
  hx711_channel: string;
  hx711_gain: number;
  hx711_rate_sps: number;
  zero_offset_counts: number;
  scale_factor_counts_per_g: number;
  calibration_method: string;
  repeatability_g: number | null;
}

export interface ScaleCalibrationPayload {
  active: ScaleCalibrationRecord | null;
  history: ScaleCalibrationRecord[];
}

export interface BenchmarkResult {
  runs: number;
  num_threads: number;
  model_version: string;
  p50_ms: number;
  p95_ms: number;
  max_ms: number;
}

export interface BackupResult {
  backup_file: string;
  size_bytes: number;
  path?: string;
}

export interface HealthPayload {
  status: string;
  app_name: string;
  offline_only: boolean;
  host: {
    hostname: string;
    os: string;
    arch: string;
    python_version: string;
    uptime_seconds: number | null;
    cpu_temp_c: number | null;
    throttled_raw?: string;
    throttling?: {
      raw: string;
      undervoltage_now: boolean;
      throttled_now: boolean;
      undervoltage_occurred: boolean;
      throttled_occurred: boolean;
    };
    memory?: {
      process_rss_mb: number | null;
      system_total_mb: number | null;
      system_available_mb: number | null;
    };
    process_rss_mb: number | null;
    system_total_mb: number | null;
    system_available_mb: number | null;
  };
  camera: {
    detected: boolean;
    ready: boolean;
    model: string;
    resolution: [number, number];
    error: string | null;
  };
  model: {
    model_version: string;
    architecture: string;
    preprocessing_version: string;
    calibration_version: string;
    runtime_backend: string;
    runtime_version: string;
    num_threads: number;
    num_classes: number;
  };
  storage: {
    data_root: string;
    total_gb: number;
    free_gb: number;
    used_percent: number;
    low_space_warning: boolean;
  };
  database: {
    total_scans: number;
    recent_failure_count: number;
    p50_ms: number;
    p95_ms: number;
    max_ms: number;
    sqlite_wal_mode: string;
    sqlite_integrity: string;
  };
}
