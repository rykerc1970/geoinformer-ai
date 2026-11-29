import JSZip from 'jszip';
import type { ScanRecord, Specimen } from '../types';
import {
  buildRetrainManifestCsv,
  buildScanImageFilename,
  buildScansCsv,
  resolveRetrainTargetClass,
} from './workstationLogic';

export interface ZipExportResult {
  scanCount: number;
  imageCount: number;
  labeledCount: number;
  needsReviewCount: number;
  filename: string;
}

async function fetchImageBytes(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportScansZipBundle(
  scans: ScanRecord[],
  filename = 'geoinformer-scans-bundle.zip'
): Promise<ZipExportResult> {
  const zip = new JSZip();
  const imgFolder = zip.folder('images');
  let imageCount = 0;

  const manifestRecords = await Promise.all(
    scans.map(async (scan) => {
      const imageName = buildScanImageFilename(scan);
      let bundledPath: string | null = null;
      if (scan.captured_image_url && imgFolder) {
        const bytes = await fetchImageBytes(scan.captured_image_url);
        if (bytes) {
          imgFolder.file(imageName, bytes);
          bundledPath = `images/${imageName}`;
          imageCount += 1;
        }
      }
      return {
        ...scan,
        bundled_image_path: bundledPath,
      };
    })
  );

  zip.file('scans.csv', buildScansCsv(scans));
  zip.file('scans.json', JSON.stringify(manifestRecords, null, 2));

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, filename);

  return {
    scanCount: scans.length,
    imageCount,
    labeledCount: scans.length,
    needsReviewCount: 0,
    filename,
  };
}

export async function exportRetrainDatasetZip(
  scans: ScanRecord[],
  specimensById: Record<string, Specimen>,
  filename = 'geoinformer-retrain-dataset.zip'
): Promise<ZipExportResult> {
  const zip = new JSZip();
  const datasetRoot = zip.folder('dataset');
  const needsLabelRoot = zip.folder('needs_labeling');

  let imageCount = 0;
  let labeledCount = 0;
  let needsReviewCount = 0;

  const manifestJson = await Promise.all(
    scans.map(async (scan) => {
      const targetClass = resolveRetrainTargetClass(scan);
      const imageName = buildScanImageFilename(scan);
      let zipImagePath: string | null = null;

      if (scan.captured_image_url) {
        const bytes = await fetchImageBytes(scan.captured_image_url);
        if (bytes) {
          if (targetClass && datasetRoot) {
            datasetRoot.folder(targetClass)?.file(imageName, bytes);
            zipImagePath = `dataset/${targetClass}/${imageName}`;
            labeledCount += 1;
          } else if (needsLabelRoot) {
            needsLabelRoot.file(imageName, bytes);
            zipImagePath = `needs_labeling/${imageName}`;
            needsReviewCount += 1;
          }
          imageCount += 1;
        }
      }

      return {
        scan_id: scan.scan_id,
        created_at: scan.created_at,
        bucket: targetClass
          ? 'corrected_labeled'
          : scan.user_verification.status === 'rejected'
            ? 'rejected_needs_review'
            : 'unknown_needs_review',
        target_class_id: targetClass,
        target_class_name: targetClass ? specimensById[targetClass]?.name ?? targetClass : null,
        predicted_class_id: scan.predicted_class_id,
        predicted_name: scan.predicted_name,
        top1_score: scan.top1_score,
        decision_status: scan.decision_status,
        verification_status: scan.user_verification.status,
        sample_mass_g: scan.mass.value_g,
        blur_score: scan.quality.blur_score,
        notes: scan.user_verification.notes,
        dataset_image_path: zipImagePath,
      };
    })
  );

  zip.file('retrain_manifest.csv', buildRetrainManifestCsv(scans));
  zip.file('retrain_manifest.json', JSON.stringify(manifestJson, null, 2));
  zip.file(
    'README_RETRAIN.txt',
    [
      'GeoInformer AI — Offline Retraining & Hard-Example Export',
      '==========================================================',
      '',
      'Folder structure:',
      '  dataset/<class_id>/<scan_id>_<class>.jpg  -> Operator-corrected examples ready for ImageFolder training.',
      '  needs_labeling/<scan_id>_*.jpg            -> Rejected or unknown_specimen scans; review & move into a class folder (or out-of-scope negative set) before training.',
      '  retrain_manifest.csv / .json              -> Full predictions, confidence scores, scale mass, and bench notes.',
      '',
      'Recommended fine-tuning workflow (on training PC, not on Pi 3B):',
      '  1. Merge dataset/<class_id>/ images into your existing 16-class training split (do not train on failures alone to avoid catastrophic forgetting).',
      '  2. Fine-tune MobileNetV2 with lower learning rate + balanced sampling.',
      '  3. Re-export INT8 LiteRT (.tflite) and re-run calibration.json threshold tuning on validation split.',
      '  4. Sync updated model_dir to /home/pi/geopi-bench and verify parity tests pass.',
    ].join('\n')
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, filename);

  return {
    scanCount: scans.length,
    imageCount,
    labeledCount,
    needsReviewCount,
    filename,
  };
}
