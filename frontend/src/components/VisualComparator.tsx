import { useCallback, useEffect, useRef, useState, type ChangeEvent, type MouseEvent, type WheelEvent } from 'react';
import {
  Camera,
  Flashlight,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Smartphone,
  SwitchCamera,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CameraSource, DeviceCameraFacing, HealthPayload, ScanRecord } from '../types';
import { captureVideoFrameToFile } from '../utils/cameraCapture';
import {
  assessDeviceCameraSupport,
  buildDeviceCameraConstraints,
  formatScanSourceLabel,
  type DisplayedSpecimenResolution,
} from '../utils/workstationLogic';

interface VisualComparatorProps {
  scan: ScanRecord | null;
  resolved: DisplayedSpecimenResolution;
  cameraStatus?: HealthPayload['camera'];
  viewMode: 'compare' | 'live_feed';
  onChangeViewMode: (mode: 'compare' | 'live_feed') => void;
  cameraSource?: CameraSource;
  onChangeCameraSource?: (source: CameraSource) => void;
  onCaptureDeviceFile?: (file: File) => void;
  onRegisterCaptureHandler?: (handler: (() => void) | null) => void;
  isCapturing?: boolean;
  heightClass?: string;
  isLiveBackend?: boolean;
  className?: string;
}

export function VisualComparator({
  scan,
  resolved,
  cameraStatus,
  viewMode,
  onChangeViewMode,
  cameraSource = 'pi_rig',
  onCaptureDeviceFile,
  onRegisterCaptureHandler,
  isCapturing = false,
  heightClass = 'h-48 sm:h-56 md:h-64 lg:h-56',
  isLiveBackend = false,
  className = '',
}: VisualComparatorProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [expanded, setExpanded] = useState(false);

  const [piStreamStatus, setPiStreamStatus] = useState<'connecting' | 'active' | 'unavailable'>('connecting');
  const [piStreamEpoch, setPiStreamEpoch] = useState(0);

  // Auto-retry the live stream: the stream drops while a capture holds the camera or the
  // server restarts it, so reconnect on its own instead of waiting for a manual retry.
  useEffect(() => {
    if (piStreamStatus !== 'unavailable') return undefined;
    const timer = window.setTimeout(() => {
      setPiStreamStatus('connecting');
      setPiStreamEpoch((e) => e + 1);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [piStreamStatus]);

  const [facingMode, setFacingMode] = useState<DeviceCameraFacing>('environment');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [streamState, setStreamState] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [streamResolution, setStreamResolution] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (viewMode === 'live_feed' && cameraSource === 'pi_rig' && isLiveBackend && cameraStatus?.ready) {
      setPiStreamStatus('connecting');
      setPiStreamEpoch((e) => e + 1);
    }
  }, [viewMode, cameraSource, isLiveBackend, cameraStatus?.ready]);

  const stopDeviceStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamResolution(null);
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  const refreshVideoDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const vids = all.filter((d) => d.kind === 'videoinput');
      setVideoDevices(vids);
    } catch {
      // ignore enumeration errors
    }
  }, []);

  const startDeviceStream = useCallback(
    async (facing: DeviceCameraFacing, deviceId?: string) => {
      stopDeviceStream();
      const support = assessDeviceCameraSupport();
      if (!support.liveStreamSupported) {
        setStreamState('error');
        setCameraError(support.reason);
        return;
      }

      setStreamState('starting');
      setCameraError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia(
          buildDeviceCameraConstraints(facing, deviceId || null)
        );
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        const track = stream.getVideoTracks()[0];
        const settings = track?.getSettings();
        if (settings?.width && settings?.height) {
          setStreamResolution(`${settings.width}×${settings.height}`);
        }
        if (settings?.deviceId) {
          setSelectedDeviceId(settings.deviceId);
        }
        const caps = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        setTorchSupported(Boolean(caps?.torch));
        setStreamState('active');
        void refreshVideoDevices();
      } catch (err) {
        stopDeviceStream();
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Camera permission was blocked. Allow camera access in your browser site settings, or tap Use OS Camera.'
            : err instanceof DOMException && err.name === 'NotFoundError'
              ? 'No active camera found in this browser. Tap Use OS Camera to snap with your device camera app.'
              : 'Unable to open live browser camera stream. Tap Use OS Camera to capture directly.';
        setStreamState('error');
        setCameraError(msg);
      }
    },
    [refreshVideoDevices, stopDeviceStream]
  );

  useEffect(() => {
    if (viewMode === 'live_feed' && cameraSource === 'device_camera') {
      void startDeviceStream(facingMode, selectedDeviceId || undefined);
    } else {
      stopDeviceStream();
      setStreamState('idle');
      setCameraError(null);
    }
    return () => {
      stopDeviceStream();
    };
  }, [viewMode, cameraSource, facingMode, selectedDeviceId, startDeviceStream, stopDeviceStream]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore if device rejects torch constraint
    }
  };

  const handleSnapDeviceFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || !onCaptureDeviceFile) {
      nativeCameraInputRef.current?.click();
      return;
    }
    setShutterFlash(true);
    window.setTimeout(() => setShutterFlash(false), 180);
    const file = await captureVideoFrameToFile(video, 1296, 0.92);
    if (file) {
      onCaptureDeviceFile(file);
    }
  }, [onCaptureDeviceFile]);

  useEffect(() => {
    if (!onRegisterCaptureHandler) return;
    if (cameraSource === 'device_camera') {
      onRegisterCaptureHandler(() => {
        if (streamState === 'active') {
          void handleSnapDeviceFrame();
        } else {
          nativeCameraInputRef.current?.click();
        }
      });
    } else {
      onRegisterCaptureHandler(null);
    }
    return () => onRegisterCaptureHandler(null);
  }, [cameraSource, streamState, handleSnapDeviceFrame, onRegisterCaptureHandler]);

  const handleNativeCameraFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file && onCaptureDeviceFile) {
      onCaptureDeviceFile(file);
    }
  };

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
              {scan.source === 'pi-camera'
                ? 'Pi OV5647 · 1296×972'
                : formatScanSourceLabel(scan.source)}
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
                    ? 'Prediction confidence fell below the 35% open-set gate. A reference rock plate is withheld so an unverified identification is never implied.'
                    : 'Frame rejected by image quality gate. Retake the capture before comparing against a reference rock.'}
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

          <div className="flex flex-wrap items-center gap-1.5">
            {viewMode === 'live_feed' && (
              <span className="font-mono text-[11px] sm:text-xs text-[var(--text-muted)]">
                {cameraSource === 'device_camera' ? 'Phone / Tablet Cam' : 'Pi OV5647 · 1296×972'}
              </span>
            )}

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
          <div className="p-3 sm:p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                {cameraSource === 'device_camera' ? 'Phone / Tablet Camera Viewfinder' : 'Live Rig Viewfinder'}
              </span>
              <span className="font-mono text-[11px] sm:text-xs text-[var(--text-muted)]">
                {cameraSource === 'device_camera'
                  ? streamState === 'active'
                    ? `Live ${facingMode === 'environment' ? 'Rear' : 'Front'} Camera · ${streamResolution ?? 'Active'}`
                    : streamState === 'starting'
                      ? 'Requesting device camera access...'
                      : 'Direct photo capture ready'
                  : isLiveBackend
                    ? cameraStatus?.ready
                      ? piStreamStatus === 'active'
                        ? `OV5647 Live MJPEG · ${cameraStatus.resolution.join('×')}`
                        : `OV5647 Ready · ${cameraStatus.resolution.join('×')}`
                      : `OV5647 Offline (${cameraStatus?.error ?? 'not detected'})`
                    : 'Pi Station Offline'}
              </span>
            </div>

            {cameraSource === 'device_camera' ? (
              <div className="space-y-2.5">
                <div className="relative aspect-[4/3] min-h-[260px] sm:min-h-[320px] max-h-[58vh] w-full overflow-hidden rounded-md border border-[var(--border-hairline)] bg-neutral-950 flex items-center justify-center">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`h-full w-full object-contain ${
                      streamState === 'active' ? 'block' : 'hidden'
                    }`}
                  />

                  {shutterFlash && (
                    <div className="pointer-events-none absolute inset-0 bg-white/75 transition-opacity duration-150" />
                  )}

                  {streamState === 'active' && (
                    <div className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                      <span className="inline-flex items-center gap-1.5 rounded bg-black/70 px-2.5 py-1 text-[11px] font-mono text-white">
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                        LIVE · {streamResolution ?? 'Active'}
                      </span>

                      <div className="flex items-center gap-1.5 pointer-events-auto">
                        {torchSupported && (
                          <button
                            type="button"
                            onClick={() => void handleToggleTorch()}
                            aria-pressed={torchOn}
                            aria-label="Toggle camera flash torch"
                            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              torchOn
                                ? 'bg-[#E2A43B] text-[#14171F]'
                                : 'bg-black/70 text-white hover:bg-black/85'
                            }`}
                          >
                            <Flashlight className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{torchOn ? 'Flash On' : 'Flash'}</span>
                          </button>
                        )}
                        {videoDevices.length > 1 ? (
                          <select
                            aria-label="Select camera lens"
                            value={selectedDeviceId}
                            onChange={(e) => setSelectedDeviceId(e.target.value)}
                            className="rounded bg-black/75 text-white text-[11px] px-2 py-1 border border-white/20 max-w-[170px] truncate"
                          >
                            {videoDevices.map((dev, idx) => (
                              <option key={dev.deviceId} value={dev.deviceId}>
                                {dev.label || `Camera ${idx + 1}`}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDeviceId('');
                              setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'));
                            }}
                            className="inline-flex items-center gap-1 rounded bg-black/70 text-white hover:bg-black/85 px-2.5 py-1 text-[11px] font-semibold"
                          >
                            <SwitchCamera className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{facingMode === 'environment' ? 'Rear' : 'Front'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {streamState === 'starting' && (
                    <p className="text-xs text-neutral-300 text-center px-4">
                      Opening phone / tablet camera... Approve browser camera access if prompted.
                    </p>
                  )}

                  {streamState === 'error' && (
                    <div className="relative z-10 text-center max-w-sm px-5 space-y-3.5">
                      <div className="mx-auto w-10 h-10 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-[#E2A43B]">
                        <Smartphone className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <p className="text-xs text-neutral-200 leading-relaxed">{cameraError}</p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => nativeCameraInputRef.current?.click()}
                          disabled={isCapturing}
                          className="btn btn-md btn-primary"
                        >
                          <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Use OS Camera App</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void startDeviceStream(facingMode, selectedDeviceId || undefined)}
                          className="btn btn-md btn-header"
                        >
                          <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Retry Live Camera</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {streamState !== 'error' && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-44 h-44 sm:w-52 sm:h-52 border border-dashed border-[#E2A43B]/80 rounded-lg" />
                    </div>
                  )}
                </div>

                {streamState === 'active' && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSnapDeviceFrame()}
                      disabled={isCapturing}
                      className="btn btn-md btn-primary flex-1 sm:flex-none"
                    >
                      <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{isCapturing ? 'Analyzing...' : 'Snap & Identify'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => nativeCameraInputRef.current?.click()}
                      disabled={isCapturing}
                      className="btn btn-md btn-secondary"
                    >
                      <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Use OS Camera App</span>
                    </button>
                  </div>
                )}

                <input
                  ref={nativeCameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleNativeCameraFile}
                  className="sr-only"
                  aria-label="Capture photo with phone or tablet OS camera"
                />
              </div>
            ) : (
              <div
                className={`relative ${heightClass} w-full overflow-hidden rounded-md border border-[var(--border-hairline)] bg-neutral-950/90 p-2 flex items-center justify-center`}
              >
                {!isLiveBackend ? (
                  <p className="relative z-10 text-xs text-neutral-300 text-center max-w-sm px-4">
                    Pi station offline — connect to http://pi.local:8000 (or your HTTPS URL) to view the live OV5647 camera feed.
                  </p>
                ) : !cameraStatus?.ready ? (
                  <p className="relative z-10 text-xs text-rose-300 text-center max-w-sm px-4">
                    {cameraStatus?.error || 'Pi OV5647 camera not detected or not ready.'}
                  </p>
                ) : isCapturing ? (
                  <p className="relative z-10 text-xs text-neutral-200 text-center px-4">
                    Capturing full-frame specimen...
                  </p>
                ) : (
                  <>
                    <img
                      key={piStreamEpoch}
                      src={`/api/camera/stream?t=${piStreamEpoch}`}
                      alt="Live Pi OV5647 camera feed"
                      onLoad={() => setPiStreamStatus('active')}
                      onError={() => setPiStreamStatus('unavailable')}
                      className={`max-h-full max-w-full object-contain rounded select-none ${
                        piStreamStatus === 'active' ? 'block' : 'hidden'
                      }`}
                    />
                    {piStreamStatus === 'active' && (
                      <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded bg-black/70 px-2.5 py-1 text-[11px] font-mono text-white">
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                        LIVE · {cameraStatus.model}
                      </span>
                    )}
                    {piStreamStatus === 'connecting' && (
                      <p className="relative z-10 text-xs text-neutral-300 text-center px-4">
                        Connecting to Pi OV5647 live stream...
                      </p>
                    )}
                    {piStreamStatus === 'unavailable' && (
                      <div className="relative z-10 text-center max-w-sm px-4 space-y-2.5">
                        <p className="text-xs text-neutral-200 leading-relaxed">
                          Pi live stream endpoint (<span className="font-mono">/api/camera/stream</span>) is not running yet. Capture Specimen still works for full-frame stills.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setPiStreamStatus('connecting');
                            setPiStreamEpoch((e) => e + 1);
                          }}
                          className="btn btn-sm btn-header"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Retry Live Feed</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-40 h-40 border border-dashed border-[#E2A43B]/80 rounded-lg" />
                </div>
              </div>
            )}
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
