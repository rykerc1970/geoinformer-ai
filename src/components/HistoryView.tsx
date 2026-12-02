import { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderUp,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { ScanRecord, Specimen, VerificationStatus } from '../types';
import { exportRetrainDatasetZip, exportScansZipBundle } from '../utils/exportBundles';
import {
  buildScansCsv,
  decisionLabel,
  filterAndSortScans,
  formatMassReadout,
  formatScanSourceLabel,
  isRetrainCandidate,
  selectRetrainCandidates,
  selectScansForExport,
} from '../utils/workstationLogic';

interface HistoryViewProps {
  scans: ScanRecord[];
  specimens: Specimen[];
  specimensById: Record<string, Specimen>;
  onOpenScan: (scanId: string) => void;
  onVerify: (
    scanId: string,
    status: VerificationStatus,
    correctedId: string | null,
    notes: string | null
  ) => void;
  onDeleteScan: (scanId: string) => void;
  onDeleteMany: (scanIds: string[]) => void;
  onClearHistory: () => void;
}

export function HistoryView({
  scans,
  specimens,
  specimensById,
  onOpenScan,
  onVerify,
  onDeleteScan,
  onDeleteMany,
  onClearHistory,
}: HistoryViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [source, setSource] = useState('all');
  const [verificationState, setVerificationState] = useState('all');
  const [sortBy, setSortBy] = useState<'created_at' | 'top1_score' | 'total_pipeline_ms' | 'sample_mass_g'>('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearPhrase, setClearPhrase] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [exportBanner, setExportBanner] = useState<string | null>(null);

  const [triageScanId, setTriageScanId] = useState<string | null>(null);
  const [triageCorrection, setTriageCorrection] = useState<string>(specimens[0]?.id || 'granite');
  const [triageNotes, setTriageNotes] = useState<string>('');

  const filtered = useMemo(
    () =>
      filterAndSortScans(scans, specimensById, {
        search,
        category,
        status,
        source,
        verificationState,
        sortBy,
        sortDir,
      }),
    [scans, specimensById, search, category, status, source, verificationState, sortBy, sortDir]
  );

  const summary = useMemo(() => {
    const confirmedOrAccepted = scans.filter(
      (s) => s.user_verification.status === 'confirmed' || s.decision_status === 'accepted_prediction'
    ).length;
    const unverifiedCount = scans.filter((s) => s.user_verification.status === 'unverified').length;
    const retrainPool = selectRetrainCandidates(scans);
    return {
      total: scans.length,
      confirmedOrAccepted,
      unverifiedCount,
      retrainCount: retrainPool.length,
      retrainPool,
    };
  }, [scans]);

  const activeFilters =
    search.trim() !== '' ||
    category !== 'all' ||
    status !== 'all' ||
    source !== 'all' ||
    verificationState !== 'all';

  const exportTargets = useMemo(
    () => selectScansForExport(filtered, selectedIds),
    [filtered, selectedIds]
  );

  const retrainTargets = useMemo(() => {
    const pool = selectedIds.size > 0 ? exportTargets : scans;
    return selectRetrainCandidates(pool);
  }, [exportTargets, scans, selectedIds]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((s) => selectedIds.has(s.scan_id));

  const triageScan = triageScanId ? scans.find((s) => s.scan_id === triageScanId) ?? null : null;

  const openTriageModal = (scan: ScanRecord) => {
    setTriageScanId(scan.scan_id);
    setTriageCorrection(
      scan.user_verification.corrected_specimen_id ||
        scan.predicted_class_id ||
        specimens[0]?.id ||
        'granite'
    );
    setTriageNotes(scan.user_verification.notes ?? '');
  };

  const toggleRow = (scanId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(scanId)) next.delete(scanId);
      else next.add(scanId);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((s) => s.scan_id)));
    }
  };

  const selectAllRetrain = () => {
    setVerificationState('retrain_candidates');
    setSelectedIds(new Set(summary.retrainPool.map((s) => s.scan_id)));
  };

  const resetFilters = () => {
    setSearch('');
    setCategory('all');
    setStatus('all');
    setSource('all');
    setVerificationState('all');
  };

  const handleDownloadCsv = () => {
    const csv = buildScansCsv(exportTargets);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'geoinformer-scans.csv';
    a.click();
    URL.revokeObjectURL(url);
    setExportBanner(
      `Exported ${exportTargets.length} scan row(s) to geoinformer-scans.csv (use Export Bundle .zip to embed image files).`
    );
  };

  const handleExportZipBundle = async () => {
    if (exportTargets.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      const res = await exportScansZipBundle(exportTargets);
      setExportBanner(
        `Exported ${res.scanCount} scan(s) with ${res.imageCount} analyzed specimen image(s) into ${res.filename} (scans.csv + scans.json + images/).`
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportRetrainZip = async () => {
    if (retrainTargets.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      const res = await exportRetrainDatasetZip(retrainTargets, specimensById);
      setExportBanner(
        `Exported ${res.scanCount} retrain sample(s) (${res.labeledCount} pre-sorted into dataset/<class>/, ${res.needsReviewCount} in needs_labeling/) to ${res.filename}.`
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Exports */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">Scan Ledger & History</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 font-mono tabular-nums">
            Showing {filtered.length} of {scans.length} recorded scans
            {selectedIds.size > 0 ? ` · ${selectedIds.size} selected` : ''}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
          <button
            type="button"
            onClick={handleExportRetrainZip}
            disabled={retrainTargets.length === 0 || isExporting}
            title="Package failed, unknown, and operator-corrected scans into an ImageFolder ZIP for workstation fine-tuning"
            className="btn btn-md btn-primary"
          >
            <FolderUp className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Retrain ({retrainTargets.length})</span>
            <span className="hidden sm:inline">Export Retrain Set ({retrainTargets.length})</span>
          </button>

          <button
            type="button"
            onClick={handleExportZipBundle}
            disabled={exportTargets.length === 0 || isExporting}
            className="btn btn-md btn-secondary"
          >
            <Archive className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Bundle (.zip)</span>
            <span className="hidden sm:inline">
              Export Bundle (.zip + Images{selectedIds.size > 0 ? ` · ${selectedIds.size}` : ''})
            </span>
          </button>

          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={exportTargets.length === 0}
            className="btn btn-md btn-secondary"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">CSV</span>
            <span className="hidden sm:inline">Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setClearModalOpen(true)}
            disabled={scans.length === 0}
            className="btn btn-md btn-danger"
          >
            <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Summary Quick-Triage Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={resetFilters}
          className={`panel-card text-left p-4 transition-colors ${
            !activeFilters ? 'border-[var(--ochre-bright)] ring-1 ring-[#D4942A]/30' : 'hover:border-[var(--border-strong)]'
          }`}
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">All Logged Scans</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1">
            {summary.total}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetFilters();
            setVerificationState('confirmed');
          }}
          className={`panel-card text-left p-4 transition-colors ${
            verificationState === 'confirmed'
              ? 'border-emerald-600 dark:border-emerald-400'
              : 'hover:border-[var(--border-strong)]'
          }`}
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">Accepted / Confirmed</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {summary.confirmedOrAccepted}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetFilters();
            setVerificationState('unverified');
          }}
          className={`panel-card text-left p-4 transition-colors ${
            verificationState === 'unverified'
              ? 'border-[var(--ochre-bright)]'
              : 'hover:border-[var(--border-strong)]'
          }`}
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">Awaiting Verification</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ochre)] mt-1">
            {summary.unverifiedCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            resetFilters();
            setVerificationState('retrain_candidates');
          }}
          className={`panel-card text-left p-4 transition-colors ${
            verificationState === 'retrain_candidates'
              ? 'border-[var(--ochre-bright)] ring-1 ring-[#D4942A]/30'
              : 'hover:border-[var(--border-strong)]'
          }`}
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">Failed & Corrected (Retrain Queue)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[var(--accent-text)] mt-1">
            {summary.retrainCount}
          </div>
        </button>
      </div>

      {exportBanner && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-[var(--ochre-border)] bg-[var(--ochre-soft)] px-4 py-2.5 text-xs text-[var(--text-primary)]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[var(--ochre)] shrink-0" aria-hidden="true" />
            <span>{exportBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportBanner(null)}
            aria-label="Dismiss export notice"
            className="btn btn-icon btn-compact !h-7 !w-7 btn-secondary shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filters Bar */}
      <div className="panel-card p-3.5 sm:p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-7 gap-2.5">
          <div className="sm:col-span-2 md:col-span-3 xl:col-span-2 relative">
            <Search
              className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="history-search" className="sr-only">
              Search scans by specimen name or notes
            </label>
            <input
              id="history-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search specimen, scan ID, or bench notes..."
              className="input-control w-full !pl-9"
            />
          </div>

          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="input-control"
          >
            <option value="all">All Categories</option>
            <option value="igneous">Igneous Rocks</option>
            <option value="sedimentary">Sedimentary Rocks</option>
            <option value="metamorphic">Metamorphic Rocks</option>
          </select>

          <select
            aria-label="Filter by decision status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="input-control"
          >
            <option value="all">All Decisions</option>
            <option value="accepted_prediction">Accepted</option>
            <option value="verification_required">Verification Required</option>
            <option value="unknown_specimen">Unknown</option>
            <option value="rejected_blur">Rejected: Blur</option>
            <option value="rejected_framing">Rejected: Framing</option>
          </select>

          <select
            aria-label="Filter by verification state"
            value={verificationState}
            onChange={(e) => setVerificationState(e.target.value)}
            className="input-control"
          >
            <option value="all">All Verification</option>
            <option value="retrain_candidates">Failed & Corrected (Retrain)</option>
            <option value="unverified">Unverified</option>
            <option value="confirmed">Confirmed</option>
            <option value="corrected">Corrected</option>
            <option value="rejected">Rejected</option>
          </select>

          <select
            aria-label="Filter by source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="input-control"
          >
            <option value="all">All Sources</option>
            <option value="pi-camera">Pi Camera</option>
            <option value="device-camera">Phone / Tablet Cam</option>
            <option value="browser-upload">Browser Upload</option>
          </select>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Sort field"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="input-control flex-1"
            >
              <option value="created_at">Time</option>
              <option value="top1_score">Score</option>
              <option value="sample_mass_g">Mass (g)</option>
              <option value="total_pipeline_ms">Latency</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              className="btn btn-md btn-secondary font-mono !px-2.5"
              aria-label="Toggle sort order"
            >
              {sortDir === 'desc' ? 'DESC' : 'ASC'}
            </button>
          </div>
        </div>

        {/* Batch Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-hairline)] text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              disabled={filtered.length === 0}
              className="btn btn-sm btn-secondary"
            >
              {allFilteredSelected ? 'Deselect All Visible' : 'Select All Visible'}
            </button>
            <button
              type="button"
              onClick={selectAllRetrain}
              disabled={summary.retrainCount === 0}
              className="btn btn-sm btn-accent-outline"
            >
              Select Failed & Corrected ({summary.retrainCount})
            </button>
            {activeFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="btn btn-sm btn-secondary"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset filters</span>
              </button>
            )}
          </div>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="btn btn-sm btn-secondary"
              >
                Clear selection ({selectedIds.size})
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteMany(Array.from(selectedIds));
                  setSelectedIds(new Set());
                }}
                className="btn btn-sm btn-danger"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Delete Selected</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Clear Confirmation Banner */}
      {clearModalOpen && (
        <div className="panel-card border-rose-300 dark:border-rose-800 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
            Type CLEAR_HISTORY to delete all scan records and local media files:
          </p>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              value={clearPhrase}
              onChange={(e) => setClearPhrase(e.target.value)}
              placeholder="CLEAR_HISTORY"
              aria-label="Confirmation phrase CLEAR_HISTORY"
              className="input-control font-mono flex-1 sm:w-44"
            />
            <button
              type="button"
              disabled={clearPhrase !== 'CLEAR_HISTORY'}
              onClick={() => {
                onClearHistory();
                setSelectedIds(new Set());
                setClearModalOpen(false);
                setClearPhrase('');
              }}
              className="btn btn-md btn-danger-solid"
            >
              Confirm Clear
            </button>
            <button
              type="button"
              onClick={() => {
                setClearModalOpen(false);
                setClearPhrase('');
              }}
              className="btn btn-md btn-secondary"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Mobile Card List (< 768px) + Tablet/Desktop Table (>= 768px) */}
      <div className="panel-card overflow-hidden">
        <div className="md:hidden divide-y divide-[var(--border-hairline)]">
          {filtered.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-[var(--text-muted)]">
              No scans match the active filters.
            </div>
          ) : (
            filtered.map((scan) => {
              const massFmt = formatMassReadout(scan.mass.value_g, scan.mass.status);
              const retrainFlag = isRetrainCandidate(scan);
              const correctedName = scan.user_verification.corrected_specimen_id
                ? specimensById[scan.user_verification.corrected_specimen_id]?.name ??
                  scan.user_verification.corrected_specimen_id
                : null;
              return (
                <article key={scan.scan_id} className="p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(scan.scan_id)}
                        onChange={() => toggleRow(scan.scan_id)}
                        aria-label={`Select scan ${scan.scan_id}`}
                        className="w-4 h-4 rounded border-[var(--border-strong)] shrink-0"
                      />
                      {scan.thumbnail_url ? (
                        <button
                          type="button"
                          onClick={() => openTriageModal(scan)}
                          aria-label={`Preview and relabel ${scan.predicted_name ?? scan.scan_id}`}
                          className="w-12 h-12 rounded bg-white p-0.5 border border-[var(--border-hairline)] shrink-0 overflow-hidden"
                        >
                          <img
                            src={scan.thumbnail_url}
                            alt={scan.predicted_name ?? 'Scan thumbnail'}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        </button>
                      ) : (
                        <div className="w-12 h-12 rounded bg-[var(--bg-well)] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-[var(--text-primary)] truncate">
                          {scan.predicted_name ?? 'Unclassified'}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          {decisionLabel(scan.decision_status)} ·{' '}
                          <span className="font-mono tabular-nums">
                            {scan.top1_score !== null ? `${(scan.top1_score * 100).toFixed(1)}%` : '—'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div
                        className={
                          massFmt.available ? 'font-bold text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                        }
                      >
                        {massFmt.available ? massFmt.primary : 'No mass'}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {new Date(scan.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`capitalize font-semibold ${
                          scan.user_verification.status === 'confirmed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : scan.user_verification.status === 'corrected'
                              ? 'text-[var(--ochre)]'
                              : scan.user_verification.status === 'rejected'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {scan.user_verification.status === 'corrected' && correctedName
                          ? `Corrected → ${correctedName}`
                          : scan.user_verification.status}
                      </span>
                      {retrainFlag && (
                        <span className="font-mono text-[var(--accent-text)]">· Retrain Queue</span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums">
                      {formatScanSourceLabel(scan.source, true)} ·{' '}
                      {scan.timings.total_pipeline_ms.toFixed(0)} ms
                    </span>
                  </div>

                  {scan.user_verification.notes && (
                    <p className="text-[11px] text-[var(--text-secondary)] bg-[var(--bg-subtle)] rounded px-2.5 py-1.5">
                      {scan.user_verification.notes}
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openTriageModal(scan)}
                      className="btn btn-sm btn-secondary flex-1"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Triage</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenScan(scan.scan_id)}
                      className="btn btn-sm btn-secondary flex-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Inspect</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteScan(scan.scan_id)}
                      aria-label={`Delete scan ${scan.scan_id}`}
                      className="btn btn-icon btn-danger shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
              <th className="py-3 pl-4 pr-2 w-8">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAllFiltered}
                  aria-label="Select all visible scans"
                  className="rounded border-[var(--border-strong)]"
                />
              </th>
              <th className="py-3 px-3 font-semibold">Analyzed Specimen</th>
              <th className="py-3 px-3 font-semibold">Decision & Score</th>
              <th className="py-3 px-3 font-semibold">Mass</th>
              <th className="py-3 px-3 font-semibold">Verification / Retrain</th>
              <th className="py-3 px-3 font-semibold">Latency</th>
              <th className="py-3 px-3 font-semibold">Captured</th>
              <th className="py-3 px-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-[var(--text-muted)]">
                  No scans match the active filters.
                </td>
              </tr>
            ) : (
              filtered.map((scan) => {
                const massFmt = formatMassReadout(scan.mass.value_g, scan.mass.status);
                const retrainFlag = isRetrainCandidate(scan);
                const correctedName = scan.user_verification.corrected_specimen_id
                  ? specimensById[scan.user_verification.corrected_specimen_id]?.name ??
                    scan.user_verification.corrected_specimen_id
                  : null;
                return (
                  <tr
                    key={scan.scan_id}
                    className="hover:bg-[var(--bg-subtle)] transition-colors"
                  >
                    <td className="py-3 pl-4 pr-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(scan.scan_id)}
                        onChange={() => toggleRow(scan.scan_id)}
                        aria-label={`Select scan ${scan.scan_id}`}
                        className="rounded border-[var(--border-strong)]"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-3">
                        {scan.thumbnail_url ? (
                          <button
                            type="button"
                            onClick={() => openTriageModal(scan)}
                            aria-label={`Preview and relabel ${scan.predicted_name ?? scan.scan_id}`}
                            className="w-10 h-10 rounded bg-white p-0.5 border border-[var(--border-hairline)] shrink-0 hover:border-[var(--ochre-bright)] overflow-hidden"
                          >
                            <img
                              src={scan.thumbnail_url}
                              alt={scan.predicted_name ?? 'Scan thumbnail'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                            />
                          </button>
                        ) : (
                          <div className="w-10 h-10 rounded bg-[var(--bg-well)] shrink-0" />
                        )}
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">
                            {scan.predicted_name ?? 'Unclassified'}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {formatScanSourceLabel(scan.source, false)}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="font-medium text-[var(--text-primary)]">
                        {decisionLabel(scan.decision_status)}
                      </div>
                      <div className="font-mono tabular-nums text-[var(--text-muted)]">
                        {scan.top1_score !== null ? `${(scan.top1_score * 100).toFixed(1)}%` : '—'}
                      </div>
                    </td>

                    <td className="py-3 px-3 font-mono tabular-nums">
                      <div
                        className={
                          massFmt.available ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                        }
                      >
                        {massFmt.primary}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">{scan.mass.status}</div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`capitalize font-semibold ${
                            scan.user_verification.status === 'confirmed'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : scan.user_verification.status === 'corrected'
                                ? 'text-[var(--ochre)]'
                                : scan.user_verification.status === 'rejected'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {scan.user_verification.status === 'corrected' && correctedName
                            ? `Corrected → ${correctedName}`
                            : scan.user_verification.status}
                        </span>
                        {retrainFlag && (
                          <span className="text-[11px] font-mono text-[var(--accent-text)]">
                            · Retrain Queue
                          </span>
                        )}
                      </div>
                      {scan.user_verification.notes && (
                        <div className="text-[11px] text-[var(--text-muted)] max-w-[200px] truncate mt-0.5">
                          {scan.user_verification.notes}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 font-mono tabular-nums text-[var(--text-secondary)]">
                      {scan.timings.total_pipeline_ms.toFixed(1)} ms
                    </td>

                    <td className="py-3 px-3 font-mono tabular-nums text-[var(--text-muted)]">
                      {new Date(scan.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openTriageModal(scan)}
                          className="btn btn-sm btn-secondary"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Triage</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenScan(scan.scan_id)}
                          className="btn btn-sm btn-secondary"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Inspect</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteScan(scan.scan_id)}
                          aria-label={`Delete scan ${scan.scan_id}`}
                          className="btn btn-icon btn-danger"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Quick Triage & Relabel Modal */}
      {triageScan && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick scan triage and relabel"
          onClick={() => setTriageScanId(null)}
          className="fixed inset-0 z-50 bg-black/75 p-3 sm:p-4 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[92dvh] flex flex-col panel-card overflow-hidden"
          >
            <div className="panel-ribbon px-4 py-3 flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-2">
                <h2 className="text-sm font-semibold">Quick Triage & Retrain Labeling</h2>
                <p className="text-[11px] font-mono text-[#CBD3DF] truncate">
                  {triageScan.scan_id} · {decisionLabel(triageScan.decision_status)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTriageScanId(null)}
                aria-label="Close triage modal"
                className="btn btn-icon btn-compact btn-header shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-4 items-start overflow-y-auto">
              <div className="h-44 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-well)] p-1.5 flex items-center justify-center">
                {triageScan.captured_image_url ? (
                  <img
                    src={triageScan.captured_image_url}
                    alt={`Sample ${triageScan.scan_id}`}
                    className="max-h-full max-w-full object-contain rounded bg-white shadow-xs"
                  />
                ) : (
                  <span className="text-xs text-[var(--text-muted)]">No captured image</span>
                )}
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-[var(--text-muted)]">Model Prediction</div>
                  <div className="font-bold text-sm text-[var(--text-primary)]">
                    {triageScan.predicted_name ?? 'No Class Accepted'}{' '}
                    <span className="font-mono font-normal text-[var(--text-muted)]">
                      {triageScan.top1_score !== null ? `(${(triageScan.top1_score * 100).toFixed(1)}%)` : ''}
                    </span>
                  </div>
                </div>

                <div>
                  <label htmlFor="triage-class" className="block text-[var(--text-muted)] mb-1">
                    Assign Ground-Truth Class (for Retrain Dataset)
                  </label>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <select
                      id="triage-class"
                      value={triageCorrection}
                      onChange={(e) => setTriageCorrection(e.target.value)}
                      className="input-control w-full sm:flex-1"
                    >
                      {specimens.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        onVerify(triageScan.scan_id, 'corrected', triageCorrection, triageNotes.trim() || null);
                        setTriageScanId(null);
                      }}
                      className="btn btn-md btn-primary w-full sm:w-auto shrink-0"
                    >
                      Save Corrected Label
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="triage-notes" className="block text-[var(--text-muted)] mb-1">
                    Bench / Failure Notes
                  </label>
                  <input
                    id="triage-notes"
                    type="text"
                    value={triageNotes}
                    onChange={(e) => setTriageNotes(e.target.value)}
                    placeholder="Add grain size, fizz test, hardness, foliation, or kit number note..."
                    className="input-control w-full"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => {
                        onVerify(triageScan.scan_id, 'confirmed', null, triageNotes.trim() || null);
                        setTriageScanId(null);
                      }}
                      className="btn btn-sm btn-success flex-1 sm:flex-none"
                    >
                      Confirm Prediction
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onVerify(triageScan.scan_id, 'rejected', null, triageNotes.trim() || null);
                        setTriageScanId(null);
                      }}
                      className="btn btn-sm btn-danger flex-1 sm:flex-none"
                    >
                      Mark Incorrect
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenScan(triageScan.scan_id);
                      setTriageScanId(null);
                    }}
                    className="btn btn-sm btn-secondary w-full sm:w-auto"
                  >
                    Open in Live Scan →
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
