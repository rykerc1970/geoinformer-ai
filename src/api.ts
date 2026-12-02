import type {
  BackupResult,
  BenchmarkResult,
  ClearCalibrationHistoryResult,
  HealthPayload,
  Hx711ConfigInput,
  PowerActionResult,
  ScaleCalibrationPayload,
  ScaleCalibrationRecord,
  ScaleStatus,
  ScanListResponse,
  ScanRecord,
  SpecimenListResponse,
  SystemMonitorPayload,
  VerificationStatus,
  WifiConnectInput,
  WifiStatusPayload,
  WifiUpdateInput,
} from './types';

export class ApiError extends Error {
  status: number;
  code?: string;
  detail: string;

  constructor(status: number, detail: string, code?: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
    this.code = code;
  }
}

export function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `geopi-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (res.ok) {
        throw new ApiError(res.status, 'Expected JSON response from API server.');
      }
      parsed = { detail: text };
    }
  }
  if (!res.ok) {
    const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
    const detail =
      typeof obj.detail === 'string'
        ? obj.detail
        : typeof obj.message === 'string'
          ? obj.message
          : `Request failed with HTTP ${res.status}`;
    const code = typeof obj.code === 'string' ? obj.code : undefined;
    throw new ApiError(res.status, detail, code);
  }
  return parsed as T;
}

export const api = {
  async getHealth(timeoutMs = 2500): Promise<HealthPayload> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await requestJson<HealthPayload>('/api/health', { signal: controller.signal });
    } finally {
      window.clearTimeout(timer);
    }
  },

  async listSpecimens(): Promise<SpecimenListResponse> {
    return requestJson<SpecimenListResponse>('/api/specimens');
  },

  async getScaleStatus(): Promise<ScaleStatus> {
    return requestJson<ScaleStatus>('/api/scale/status');
  },

  async tareScale(confirm: boolean, allowPanShift = false): Promise<ScaleStatus> {
    return requestJson<ScaleStatus>('/api/scale/tare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm, allow_pan_shift: allowPanShift }),
    });
  },

  async getScaleCalibration(): Promise<ScaleCalibrationPayload> {
    return requestJson<ScaleCalibrationPayload>('/api/scale/calibration');
  },

  async calibrateScale(
    knownMassG: number,
    confirm: boolean,
    operatorNote = ''
  ): Promise<{ active: ScaleCalibrationRecord; event_id: number }> {
    return requestJson<{ active: ScaleCalibrationRecord; event_id: number }>('/api/scale/calibration', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        known_mass_g: knownMassG,
        confirm,
        operator_note: operatorNote,
      }),
    });
  },

  async configureScale(config: Hx711ConfigInput): Promise<ScaleStatus> {
    return requestJson<ScaleStatus>('/api/scale/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
  },

  async listScans(params: {
    limit?: number;
    offset?: number;
    search?: string;
    category?: string;
    status?: string;
    source?: string;
    verification_state?: string;
  } = {}): Promise<ScanListResponse> {
    const qs = new URLSearchParams();
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    if (params.search) qs.set('search', params.search);
    if (params.category) qs.set('category', params.category);
    if (params.status) qs.set('status', params.status);
    if (params.source) qs.set('source', params.source);
    if (params.verification_state) qs.set('verification_state', params.verification_state);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<ScanListResponse>(`/api/scans${suffix}`);
  },

  async getScan(scanId: string): Promise<ScanRecord> {
    return requestJson<ScanRecord>(`/api/scans/${encodeURIComponent(scanId)}`);
  },

  async captureScan(idempotencyKey = makeIdempotencyKey()): Promise<ScanRecord> {
    return requestJson<ScanRecord>('/api/scans/capture', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  },

  async uploadTestImage(file: File, idempotencyKey = makeIdempotencyKey()): Promise<ScanRecord> {
    const form = new FormData();
    form.append('file', file);
    return requestJson<ScanRecord>('/api/scans/test-image', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: form,
    });
  },

  async verifyScan(
    scanId: string,
    status: VerificationStatus,
    correctedId: string | null,
    notes: string | null
  ): Promise<ScanRecord> {
    return requestJson<ScanRecord>(`/api/scans/${encodeURIComponent(scanId)}/verification`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_verification_status: status,
        corrected_specimen_id: correctedId,
        notes,
      }),
    });
  },

  async deleteScan(scanId: string): Promise<{ deleted: boolean; scan_id: string }> {
    return requestJson<{ deleted: boolean; scan_id: string }>(`/api/scans/${encodeURIComponent(scanId)}`, {
      method: 'DELETE',
    });
  },

  async clearHistory(confirm: string): Promise<{ cleared: boolean; deleted_count: number }> {
    return requestJson<{ cleared: boolean; deleted_count: number }>('/api/scans', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm }),
    });
  },

  async runBenchmark(runs = 20): Promise<BenchmarkResult> {
    return requestJson<BenchmarkResult>(`/api/admin/benchmark?runs=${encodeURIComponent(String(runs))}`, {
      method: 'POST',
    });
  },

  async createBackup(): Promise<BackupResult> {
    return requestJson<BackupResult>('/api/admin/backup', {
      method: 'POST',
    });
  },

  async clearScaleCalibrationHistory(keepActive = true): Promise<ClearCalibrationHistoryResult> {
    return requestJson<ClearCalibrationHistoryResult>(
      `/api/scale/calibration?keep_active=${keepActive ? 'true' : 'false'}`,
      { method: 'DELETE' }
    );
  },

  async getSystemMonitor(): Promise<SystemMonitorPayload> {
    return requestJson<SystemMonitorPayload>('/api/admin/system');
  },

  async getWifiStatus(scan = false): Promise<WifiStatusPayload> {
    return requestJson<WifiStatusPayload>(`/api/admin/wifi?scan=${scan ? 'true' : 'false'}`);
  },

  async connectWifi(payload: WifiConnectInput): Promise<WifiStatusPayload> {
    return requestJson<WifiStatusPayload>('/api/admin/wifi/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async updateSavedWifi(payload: WifiUpdateInput): Promise<WifiStatusPayload> {
    return requestJson<WifiStatusPayload>('/api/admin/wifi/saved', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async deleteSavedWifi(profileName: string): Promise<WifiStatusPayload> {
    return requestJson<WifiStatusPayload>(
      `/api/admin/wifi/saved?name=${encodeURIComponent(profileName)}`,
      { method: 'DELETE' }
    );
  },

  async runPowerAction(
    action: 'reboot' | 'poweroff',
    confirm: 'CONFIRM_POWER_ACTION'
  ): Promise<PowerActionResult> {
    return requestJson<PowerActionResult>('/api/admin/power', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, confirm }),
    });
  },
};
