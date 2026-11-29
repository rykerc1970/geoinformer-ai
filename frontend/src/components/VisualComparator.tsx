import { useEffect, useState, type MouseEvent, type WheelEvent } from 'react';
import { Camera, Maximize2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ScanRecord } from '../types';
import type { DisplayedSpecimenResolution } from '../utils/workstationLogic';

interface VisualComparatorProps {
  scan: ScanRecord | null;
  resolved: DisplayedSpecimenResolution;
  panPreset: 'pyrite' | 'magnetite' | 'empty' | 'overload';
  viewMode: 'compare' | 'live_feed';
  onChangeViewMode: (mode: 'compare' | 'live_feed') => void;
  heightClass?: string;
  isLiveBackend?: boolean;
  className?: string;
}

const LIVE_FEED_PREVIEW_BY_PAN: Record<'pyrite' | 'magnetite' | 'empty' | 'overload', { url: string | null; label: string }> = {
  pyrite: {
    url: '/assets/specimens/pyrite.jpg',
    label: 'OV5647 Live Preview · 1296×972 · Center framing nominal',
  },
  magnetite: {
    url: '/assets/specimens/magnetite.jpg',
    label: 'OV5647 Live Preview · 1296×972 · Low-albedo dark specimen detected',
  },
  empty: {
    url: null,
    label: 'OV5647 Live Preview · 1296×972 · Platform empty',
  },
  overload: {
    url: '/assets/specimens/pyrite.jpg',
    label: 'OV5647 Live Preview · 1296×972 · Camera ready (scale overloaded)',
  },
};

export function VisualComparator({
  scan,
  resolved,
  panPreset,
  viewMode,
  onChangeViewMode,
  heightClass = 'h-48 sm:h-56 md:h-64 lg:h-56',
  isLiveBackend = false,
  className = '',
}: VisualComparatorProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDragging(false);
  }, [scan?.scan_id]);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded]);

  const showRef = resolved.source !== 'withheld' && Boolean(resolved.referenceUrl);

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    setDragging(true);
    setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!dragging || zoom <= 1) return;
    setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setZoom((prev) => {
      const next = Math.min(3, Math.max(1, Number((prev + delta).toFixed(2))));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const liveStage = LIVE_FEED_PREVIEW_BY_PAN[panPreset];

  const renderCompareGrid = (frameHeight: string) => {
    if (!scan) {
      return (
        <div className="p-10 text-center">
          <p className="text-sm text-[var(--text-muted)]">
            No scan selected. Capture a specimen on the bench or upload a test image to inspect side-by-side.
          </p>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]">
        {/* Left: Captured Sample */}
        <figure className="p-3 flex flex-col">
          <figcaption className="flex items-center justify-between text-xs mb-2">
            <span className="font-semibold text-[var(--text-primary)]">Captured sample</span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              {scan.source === 'pi-camera' ? 'Pi OV5647 · 1296×972' : 'Browser upload'}
            </span>
          </figcaption>
          <div
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={() => setDragging(false)}
            onMouseLeave={() => setDragging(false)}
            onWheel={handleWheel}
            className={`relative ${frameHeight} w-full overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-well)] p-1.5 flex items-center justify-center ${
              zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
            }`}
          >
            {scan.captured_image_url ? (
              <img
                src={scan.captured_image_url}
                alt={`Captured sample for ${scan.predicted_name ?? 'unclassified specimen'}`}
                referrerPolicy="no-referrer"
                draggable={false}
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                }}
                className="max-h-full max-w-full object-contain rounded bg-white shadow-xs transition-transform duration-100 select-none"
              />
            ) : (
              <div className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                <Maximize2 className="w-4 h-4" aria-hidden="true" />
                <span>Captured media unavailable</span>
              </div>
            )}
          </div>
        </figure>

        {/* Right: Reference Image */}
        <figure className="p-3 flex flex-col">
          <figcaption className="flex items-center justify-between text-xs mb-2">
            <span className="font-semibold text-[var(--text-primary)]">Reference image</span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              {showRef && resolved.specimen
                ? resolved.source === 'operator_correction'
                  ? `Verified · ${resolved.specimen.name}`
                  : `Curated · ${resolved.specimen.name}`
                : 'Withheld by decision gate'}
            </span>
          </figcaption>
          <div
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={() => setDragging(false)}
            onMouseLeave={() => setDragging(false)}
            onWheel={handleWheel}
            className={`relative ${frameHeight} w-full overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-well)] p-1.5 flex items-center justify-center ${
              showRef && zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
            }`}
          >
            {showRef && resolved.referenceUrl ? (
              <img
                src={resolved.referenceUrl}
                alt={`Curated reference specimen of ${resolved.specimen?.name ?? scan.predicted_name}`}
                referrerPolicy="no-referrer"
                draggable={false}
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                }}
                className="max-h-full max-w-full object-contain rounded bg-white shadow-xs transition-transform duration-100 select-none"
              />
            ) : (
              <div className="max-w-xs px-4 text-center space-y-2">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  No reference image shown
                </p>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {scan.decision_status === 'unknown_specimen'
                    ? 'Prediction confidence fell below the 35% open-set gate. A reference image is withheld so an unverified match is never implied.'
                    : 'Frame rejected by image quality gate. Retake the capture before comparing against a reference specimen.'}
                </p>
                {scan.predicted_name && scan.top1_score !== null && (
                  <p className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
                    Closest candidate: {scan.predicted_name} ({(scan.top1_score * 100).toFixed(1)}%)
                  </p>
                )}
              </div>
            )}
          </div>
        </figure>
      </div>
    );
  };

  return (
    <>
      <section aria-label="Visual specimen comparator" className={`panel-card overflow-hidden ${className}`.trim()}>
        <div className="px-3 sm:px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-xs">
            <div
              role="tablist"
              aria-label="Comparator stage mode"
              className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5 gap-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'compare'}
                onClick={() => onChangeViewMode('compare')}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                  viewMode === 'compare'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Compare Scan
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'live_feed'}
                onClick={() => onChangeViewMode('live_feed')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded transition-colors ${
                  viewMode === 'live_feed'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Live Camera</span>
              </button>
            </div>

            {viewMode === 'compare' && (
              <span className="font-mono tabular-nums text-[var(--text-muted)]">
                {zoom.toFixed(1)}x{zoom > 1 ? ' · Drag to pan' : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {viewMode === 'compare' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setZoom((z) => {
                      const next = Math.max(1, Number((z - 0.25).toFixed(2)));
                      if (next === 1) setPan({ x: 0, y: 0 });
                      return next;
                    })
                  }
                  disabled={zoom <= 1}
                  aria-label="Zoom out specimen images"
                  className="btn btn-icon btn-secondary"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  disabled={zoom >= 3}
                  aria-label="Zoom in specimen images"
                  className="btn btn-icon btn-secondary"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetView}
                  aria-label="Reset zoom and pan"
                  className="btn btn-sm btn-secondary"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(true)}
                  aria-label="Expand comparator fullscreen"
                  className="btn btn-icon btn-secondary"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {viewMode === 'live_feed' ? (
          <div className="p-3 sm:p-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs mb-2">
              <span className="font-semibold text-[var(--text-primary)]">Live Rig Viewfinder</span>
              <span className="font-mono text-[11px] sm:text-xs text-[var(--text-muted)]">
                {isLiveBackend
                  ? 'OV5647 On-Demand · 1296×972 · Ready for Capture'
                  : liveStage.label}
              </span>
            </div>
            <div
              className={`relative ${heightClass} w-full overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-well)] p-2 flex items-center justify-center`}
            >
              {isLiveBackend ? (
                <p className="relative z-10 text-xs text-[var(--text-muted)] text-center max-w-sm px-3 py-1.5 rounded bg-[var(--bg-well)]/90">
                  OV5647 captures a full-frame still when you press Capture Specimen. Center your rock inside the frame.
                </p>
              ) : liveStage.url ? (
                <img
                  src={liveStage.url}
                  alt="Live camera stage preview"
                  referrerPolicy="no-referrer"
                  className="max-h-full max-w-full object-contain rounded bg-white shadow-xs select-none"
                />
              ) : (
                <p className="text-xs text-[var(--text-muted)] text-center px-4">
                  Empty weighing platform — place a specimen inside the center framing guide before capturing.
                </p>
              )}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-40 h-40 border border-dashed border-[#D4942A]/75 rounded-lg" />
              </div>
            </div>
          </div>
        ) : (
          renderCompareGrid(heightClass)
        )}
      </section>

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Expanded specimen comparator"
          onClick={() => setExpanded(false)}
          className="fixed inset-0 z-50 bg-black/75 p-3 sm:p-6 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-6xl max-h-[92dvh] flex flex-col panel-card overflow-hidden"
          >
            <div className="panel-ribbon px-4 py-3 flex items-center justify-between shrink-0">
              <span className="text-xs sm:text-sm font-semibold truncate pr-2">
                Full-Scale Specimen Comparator · Zoom {zoom.toFixed(1)}x
              </span>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label="Close expanded comparator"
                className="btn btn-icon btn-compact btn-header shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto">
              {renderCompareGrid('h-[32vh] sm:h-[62vh]')}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
