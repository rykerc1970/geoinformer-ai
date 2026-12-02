import { useEffect, useState } from 'react';
import { AlertTriangle, CheckSquare, Compass, Layers, Square } from 'lucide-react';
import type { ScanRecord, Specimen } from '../types';
import { buildAdvisoryLookalikes, formatRockCategoryLabel } from '../utils/workstationLogic';

interface SpecimenProfileProps {
  specimen: Specimen | null;
  scan?: ScanRecord | null;
  specimensById?: Record<string, Specimen>;
  scanKey?: string;
  source?: 'operator_correction' | 'model_prediction' | 'withheld';
  mode?: 'full' | 'compact';
  chromeless?: boolean;
  stageCleared?: boolean;
  className?: string;
}

export function SpecimenProfile({
  specimen,
  scan = null,
  specimensById = {},
  scanKey,
  source = 'model_prediction',
  mode = 'full',
  chromeless = false,
  stageCleared = false,
  className = '',
}: SpecimenProfileProps) {
  const [checkedByContext, setCheckedByContext] = useState<Record<string, Record<number, boolean>>>({});

  const contextKey = `${scanKey ?? 'atlas'}:${specimen?.id ?? 'none'}`;
  const checkedSteps = checkedByContext[contextKey] ?? {};

  useEffect(() => {
    // Keep keyboard state clean on specimen transition
  }, [contextKey]);

  const wrapperClass = chromeless
    ? `space-y-4 ${className}`.trim()
    : `panel-card p-4 sm:p-5 space-y-4 ${className}`.trim();

  if (!specimen && stageCleared) {
    return (
      <section aria-label="Specimen scientific profile" className={wrapperClass}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
          <div>
            <p className="text-xs text-[var(--text-muted)]">Classroom Bench Protocol · Rocks-Only Model</p>
            <h2 className="text-base font-bold text-[var(--text-primary)] mt-0.5">
              Pre-Capture Workflow (16 Rock Classes)
            </h2>
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)]">Igneous · Sedimentary · Metamorphic</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="panel-well p-3.5 space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">1. Verify Scale & Tare</div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              Ensure the HX711 pan reads 0.00 g empty (or proceed in image-only mode when no scale is connected).
            </p>
          </div>
          <div className="panel-well p-3.5 space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">2. Center Rock on White Pan</div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              Place the rock right of the two pan bolts inside the amber framing guide and press Capture Specimen.
            </p>
          </div>
          <div className="panel-well p-3.5 space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">3. Inspect Minerals & Origin</div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              Review predicted rock origin, mineral composition, formation process, and advisory lookalikes below.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (!specimen) {
    return (
      <section aria-label="Specimen scientific profile" className={wrapperClass}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
          <div>
            <p className="text-xs text-[var(--text-muted)]">Decision Gate Policy</p>
            <h2 className="text-base font-bold text-[var(--text-primary)] mt-0.5">
              Rock Profile Withheld
            </h2>
          </div>
          <span className="text-xs font-semibold text-[var(--ochre)]">
            Manual verification required
          </span>
        </div>
        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
          No rock profile is assigned for unknown or quality-rejected frames so an unverified identification is never
          presented as fact. Use physical field tests below or choose a rock class in{' '}
          <span className="font-semibold text-[var(--text-primary)]">Human Verification → Correct</span> to load its
          reference profile.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
          <div className="panel-well p-3.5">
            <div className="font-semibold text-[var(--text-primary)]">1. Grain & Texture Check</div>
            <p className="text-[var(--text-secondary)] mt-1 leading-relaxed">
              Inspect with a 10x loupe: coarse interlocking crystals (igneous), layered/clastic grains (sedimentary), or foliation (metamorphic).
            </p>
          </div>
          <div className="panel-well p-3.5">
            <div className="font-semibold text-[var(--text-primary)]">2. Hardness & Heft</div>
            <p className="text-[var(--text-secondary)] mt-1 leading-relaxed">
              Compare Mohs scratch (fingernail 2.5, steel 5.5, glass 5.5) against scale mass (pumice/coal are ultra-light).
            </p>
          </div>
          <div className="panel-well p-3.5">
            <div className="font-semibold text-[var(--text-primary)]">3. Carbonate Acid Test</div>
            <p className="text-[var(--text-secondary)] mt-1 leading-relaxed">
              Apply a drop of dilute HCl in a ventilated area to distinguish limestone and marble from sandstone or quartzite.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const categoryText = formatRockCategoryLabel(specimen.category);
  const subtitleParts = [
    categoryText,
    specimen.rock_subtype,
    specimen.chemical_formula,
    source === 'operator_correction' ? 'Loaded via operator verification' : null,
  ].filter(Boolean);

  const mohsText =
    specimen.mohs_hardness_min !== null && specimen.mohs_hardness_max !== null
      ? specimen.mohs_hardness_min === specimen.mohs_hardness_max
        ? `${specimen.mohs_hardness_min.toFixed(1)}`
        : `${specimen.mohs_hardness_min.toFixed(1)}–${specimen.mohs_hardness_max.toFixed(1)}`
      : 'Variable';

  const sgText =
    specimen.specific_gravity_min !== null && specimen.specific_gravity_max !== null
      ? `${specimen.specific_gravity_min.toFixed(2)}–${specimen.specific_gravity_max.toFixed(2)}`
      : 'Variable';

  const checklistItems = [
    ...specimen.diagnostic_features.slice(0, 2),
    specimen.verification_notes,
  ];

  const advisoryLookalikes = buildAdvisoryLookalikes(scan, specimen, specimensById);

  const toggleCheck = (idx: number) => {
    setCheckedByContext((prev) => ({
      ...prev,
      [contextKey]: {
        ...(prev[contextKey] ?? {}),
        [idx]: !(prev[contextKey]?.[idx]),
      },
    }));
  };

  return (
    <section aria-label="Specimen scientific profile" className={wrapperClass}>
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <p className="text-xs text-[var(--text-muted)]">
            {subtitleParts.join(' · ')}
          </p>
          <h2 className="text-lg font-bold text-[var(--text-primary)] mt-0.5">
            {specimen.name} Profile
          </h2>
        </div>
        <p className="text-xs font-semibold text-[var(--ochre)]">
          {source === 'operator_correction'
            ? '● Operator-selected rock — verify physically'
            : '▲ Visual prediction — not laboratory confirmation'}
        </p>
      </div>

      <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{specimen.description}</p>

      {/* Geology Origin: How It Formed & What It Contains */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div className="panel-well p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
            <Compass className="w-3.5 h-3.5 text-[var(--ochre)] shrink-0" aria-hidden="true" />
            <span>How It Formed</span>
          </div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            {specimen.formation_process || specimen.description}
          </p>
        </div>

        <div className="panel-well p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
            <Layers className="w-3.5 h-3.5 text-[var(--ochre)] shrink-0" aria-hidden="true" />
            <span>Minerals & Grains Contained</span>
          </div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            {specimen.mineral_composition || specimen.composition_notes}
          </p>
          {(specimen.texture || specimen.grain_size) && (
            <p className="text-[11px] font-mono text-[var(--text-muted)] pt-0.5">
              {[specimen.texture, specimen.grain_size].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </div>

      {/* Physical & Petrographic Properties Grid */}
      <div
        className={`grid gap-x-6 gap-y-2.5 text-xs ${
          mode === 'full' ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
        }`}
      >
        <div className="border-b border-[var(--border-hairline)] pb-2">
          <div className="text-[var(--text-muted)]">Mohs Hardness</div>
          <div className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-0.5">
            {mohsText}
          </div>
        </div>
        <div className="border-b border-[var(--border-hairline)] pb-2">
          <div className="text-[var(--text-muted)]">Specific Gravity</div>
          <div className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-0.5">
            {sgText}
          </div>
        </div>
        <div className="border-b border-[var(--border-hairline)] pb-2">
          <div className="text-[var(--text-muted)]">Rock Type & Texture</div>
          <div className="font-medium text-[var(--text-primary)] mt-0.5">
            {specimen.texture || specimen.crystal_system}
          </div>
        </div>
        <div className="border-b border-[var(--border-hairline)] pb-2">
          <div className="text-[var(--text-muted)]">Streak & Luster</div>
          <div className="font-medium text-[var(--text-primary)] mt-0.5">
            {specimen.streak} · {specimen.luster}
          </div>
        </div>
        <div className="border-b border-[var(--border-hairline)] pb-2">
          <div className="text-[var(--text-muted)]">Parting / Fracture</div>
          <div className="font-medium text-[var(--text-primary)] mt-0.5">
            {specimen.cleavage} / {specimen.fracture}
          </div>
        </div>
        <div className="border-b border-[var(--border-hairline)] pb-2">
          <div className="text-[var(--text-muted)]">Color Variation (Non-diagnostic)</div>
          <div className="font-medium text-[var(--text-primary)] mt-0.5">{specimen.color_range}</div>
        </div>
      </div>

      {/* Advisory Also-Resembles Lookalikes & Verification Checklist */}
      <div className={`grid gap-4 ${mode === 'full' ? 'grid-cols-1 lg:grid-cols-12' : 'grid-cols-1'}`}>
        <div className={mode === 'full' ? 'lg:col-span-7' : ''}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Also Resembles / Lab Kit Lookalikes (Advisory Only)
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Primary AI predicts single rock class independently
            </span>
          </div>
          <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
            {advisoryLookalikes.map((lk) => (
              <li
                key={`${lk.source}-${lk.name}`}
                className="panel-well px-3 py-2 leading-relaxed flex flex-col gap-0.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Could also be {lk.name}
                    {lk.specimenNumber ? (
                      <span className="font-mono text-[11px] font-normal text-[var(--text-muted)] ml-1.5">
                        [{lk.specimenNumber}]
                      </span>
                    ) : null}
                  </span>
                  <span className="text-[11px] font-mono text-[var(--ochre)]">
                    {lk.source === 'model_runner_up' && lk.scorePct !== undefined
                      ? `Visual runner-up · ${lk.scorePct.toFixed(1)}%`
                      : lk.category ?? 'Lookalike'}
                  </span>
                </div>
                <span>{lk.difference}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className={mode === 'full' ? 'lg:col-span-5' : ''}>
          <h3 className="text-xs font-semibold text-[var(--text-primary)] mb-2">
            Field Verification Checklist
          </h3>
          <div className="space-y-1.5">
            {checklistItems.map((step, idx) => {
              const checked = !!checkedSteps[idx];
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => toggleCheck(idx)}
                  aria-pressed={checked}
                  className="w-full min-h-[40px] flex items-start gap-2.5 text-left text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1.5 px-1.5 -mx-1.5 rounded hover:bg-[var(--bg-subtle)] transition-colors"
                >
                  {checked ? (
                    <CheckSquare className="w-4 h-4 text-[var(--ochre)] shrink-0 mt-0.5" />
                  ) : (
                    <Square className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
                  )}
                  <span className={checked ? 'line-through text-[var(--text-muted)]' : ''}>
                    {step}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Safety / PPE Warning */}
      <div className="flex items-start gap-2.5 p-3 rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50/75 dark:bg-rose-950/30 text-xs text-rose-900 dark:text-rose-200">
        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <span className="font-semibold">Safety & PPE Note: </span>
          {specimen.safety_note}
        </div>
      </div>
    </section>
  );
}
