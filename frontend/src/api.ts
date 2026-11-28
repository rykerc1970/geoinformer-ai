import type {
  BenchmarkResult,
  HealthPayload,
  ScaleCalibrationRecord,
  ScaleStatus,
  ScanListResponse,
  ScanRecord,
  Specimen,
  VerificationStatus,
} from './types';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `geo-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    let code: string | undefined;
    try {
      const body = await res.json();
      msg = body.detail || body.message || msg;
      code = body.code;
    } catch {
      // ignore non-json error bodies
    }
    throw new ApiError(res.status, msg, code);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getHealth: () => requestJson<HealthPayload>('/api/health'),
  listSpecimens: () => requestJson<{ specimens: Specimen[]; count: number }>('/api/specimens'),
  getSpecimen: (id: string) => requestJson<Specimen>(`/api/specimens/${encodeURIComponent(id)}`),

  listScans: (params: {
    search?: string;
    category?: string;
    status?: string;
    source?: string;
    verification_state?: string;
    sort_by?: string;
    sort_dir?: 'asc' | 'desc';
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        qs.set(k, String(v));
      }
    });
    return requestJson<ScanListResponse>(`/api/scans?${qs.toString()}`);
  },

  getScan: (id: string) => requestJson<ScanRecord>(`/api/scans/${encodeURIComponent(id)}`),

  captureScan: (idempotencyKey: string) =>
    requestJson<ScanRecord>('/api/scans/capture', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
    }),

  uploadTestImage: (file: File, idempotencyKey: string) => {
    const fd = new FormData();
    fd.append('file', file);
    return requestJson<ScanRecord>('/api/scans/test-image', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: fd,
    });
  },

  verifyScan: (
    scanId: string,
    payload: {
      user_verification_status: VerificationStatus;
      corrected_specimen_id?: string | null;
      notes?: string | null;
    }
  ) =>
    requestJson<ScanRecord>(`/api/scans/${encodeURIComponent(scanId)}/verification`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteScan: (scanId: string) =>
    requestJson<{ deleted: boolean; scan_id: string }>(`/api/scans/${encodeURIComponent(scanId)}`, {
      method: 'DELETE',
    }),

  clearHistory: (confirm: string) =>
    requestJson<{ cleared: boolean; deleted_count: number }>('/api/scans', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm }),
    }),

  getScaleStatus: () => requestJson<ScaleStatus>('/api/scale/status'),

  tareScale: (confirm: boolean, allowPanShift = false) =>
    requestJson<ScaleStatus>('/api/scale/tare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm, allow_pan_shift: allowPanShift }),
    }),

  getScaleCalibration: () =>
    requestJson<{ active: ScaleCalibrationRecord | null; history: ScaleCalibrationRecord[] }>('/api/scale/calibration'),

  calibrateScale: (payload: {
    known_mass_g: number;
    confirm: boolean;
    operator_note?: string;
    zero_offset_counts_override?: number | null;
  }) =>
    requestJson<{ active: ScaleCalibrationRecord; event_id: number }>('/api/scale/calibration', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  createBackup: () =>
    requestJson<{ backup_file: string; size_bytes: number; path: string }>('/api/admin/backup', {
      method: 'POST',
    }),

  runBenchmark: (runs = 20) =>
    requestJson<BenchmarkResult>(`/api/admin/benchmark?runs=${runs}`, {
      method: 'POST',
    }),
};