import { useEffect, useState, type ChangeEvent, type DragEvent } from 'react';
import { Upload, X } from 'lucide-react';

interface TestSpecimenModalProps {
  open: boolean;
  onClose: () => void;
  onRunPreset: (preset: 'pyrite' | 'magnetite' | 'calcite' | 'blur') => void;
  onUploadFile: (file: File) => void;
}

export function TestSpecimenModal({
  open,
  onClose,
  onRunPreset,
  onUploadFile,
}: TestSpecimenModalProps) {
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const processFile = (file: File | undefined) => {
    if (!file) return;
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setError('Unsupported file format. Choose JPEG, PNG, or WebP.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('Image exceeds the 15 MB limit.');
      return;
    }
    setError(null);
    onUploadFile(file);
    onClose();
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    processFile(e.target.files?.[0]);
  };

  const handleDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragOver(false);
    processFile(e.dataTransfer.files?.[0]);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="test-specimen-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90dvh] flex flex-col panel-card overflow-hidden"
      >
        <div className="panel-ribbon px-4 sm:px-5 py-3 flex items-center justify-between shrink-0">
          <h2 id="test-specimen-title" className="text-sm font-semibold">
            Browser Test Bench
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Test Specimen modal"
            className="btn btn-icon btn-compact btn-header"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto">
          <p className="text-[var(--text-secondary)] leading-relaxed">
            Runs an uploaded JPEG/PNG/WebP through the identical local quality gate and INT8 LiteRT pipeline.
            Source is tagged <span className="font-mono text-[var(--text-primary)]">browser-upload</span> with{' '}
            <span className="font-mono text-[var(--text-primary)]">mass: not_applicable</span>. Uploaded images cannot
            validate physical camera focus or rig lighting.
          </p>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center gap-2 p-6 rounded-md border border-dashed cursor-pointer transition-colors ${
              dragOver
                ? 'border-[var(--ochre-bright)] bg-[var(--ochre-soft)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--ochre-bright)]'
            }`}
          >
            <Upload className="w-5 h-5 text-[var(--ochre)]" aria-hidden="true" />
            <span className="font-medium text-[var(--text-primary)] text-center">
              Drop or select specimen image (JPEG, PNG, WebP · max 15 MB)
            </span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handleFileChange} />
          </label>

          {error && <p className="text-rose-700 dark:text-rose-400 font-semibold">{error}</p>}

          <div className="border-t border-[var(--border-hairline)] pt-4 space-y-2.5">
            <div className="font-semibold text-[var(--text-primary)]">
              Or run an instant sample test case:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onRunPreset('pyrite');
                  onClose();
                }}
                className="panel-well p-3 text-left hover:border-[var(--ochre-bright)] transition-colors"
              >
                <div className="font-bold text-[var(--text-primary)]">Pyrite Test Photo</div>
                <div className="text-[var(--text-muted)] font-mono mt-0.5">91.8% Accepted</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onRunPreset('magnetite');
                  onClose();
                }}
                className="panel-well p-3 text-left hover:border-[var(--ochre-bright)] transition-colors"
              >
                <div className="font-bold text-[var(--text-primary)]">Magnetite Test Photo</div>
                <div className="text-[var(--text-muted)] font-mono mt-0.5">33.2% Unknown Gate</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onRunPreset('calcite');
                  onClose();
                }}
                className="panel-well p-3 text-left hover:border-[var(--ochre-bright)] transition-colors"
              >
                <div className="font-bold text-[var(--text-primary)]">Calcite Reference</div>
                <div className="text-[var(--text-muted)] font-mono mt-0.5">54.2% Verify Required</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onRunPreset('blur');
                  onClose();
                }}
                className="panel-well p-3 text-left hover:border-[var(--ochre-bright)] transition-colors"
              >
                <div className="font-bold text-[var(--text-primary)]">Blurry Frame Check</div>
                <div className="text-[var(--text-muted)] font-mono mt-0.5">Rejected: Blur</div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
