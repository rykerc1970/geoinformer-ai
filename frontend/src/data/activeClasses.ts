/**
 * Rock types the station is scoped to (poster scope: 8 classes).
 * Must match "active_classes" in model_release/calibration.json on the Pi.
 * The model still has 16 outputs; the other 8 are masked and return unknown_specimen.
 */
export const ACTIVE_CLASS_IDS: readonly string[] = [
  'granite',
  'obsidian',
  'scoria',
  'limestone',
  'coal',
  'gneiss',
  'schist',
  'marble',
];

export function isActiveClass(id: string): boolean {
  return ACTIVE_CLASS_IDS.includes(id);
}
