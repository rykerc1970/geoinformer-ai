import { useRef, useState } from 'react';
import { ArrowUp, HelpCircle } from 'lucide-react';
import type { Specimen } from '../types';
import { formatRockCategoryLabel } from '../utils/workstationLogic';
import { SpecimenProfile } from './SpecimenProfile';
import { isActiveClass } from '../data/activeClasses';

interface AtlasViewProps {
  specimens: Specimen[];
}

export function AtlasView({ specimens }: AtlasViewProps) {
  const [category, setCategory] = useState<'all' | 'igneous' | 'sedimentary' | 'metamorphic'>('all');
  const [selectedId, setSelectedId] = useState<string>(specimens[0]?.id || 'granite');
  const listRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  const supported = specimens.filter((s) => isActiveClass(s.id));
  const referenceOnly = specimens.filter((s) => !isActiveClass(s.id));
  const countOf = (cat: string) => supported.filter((s) => s.category === cat).length;
  const visible = supported.filter((s) => category === 'all' || s.category === category);
  const selected = visible.find((s) => s.id === selectedId) ?? visible[0] ?? supported[0] ?? specimens[0];

  const handleSelectSpecimen = (id: string) => {
    setSelectedId(id);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      window.requestAnimationFrame(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
            Rock Atlas ({supported.length} Supported Classes)
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Igneous, sedimentary, and metamorphic references with mineral composition, origin, and lab kit lookalikes
          </p>
        </div>

        <div className="w-full lg:w-auto overflow-x-auto">
          <div className="inline-flex items-center gap-1 p-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] min-w-max">
            {[
              { id: 'all', label: `All (${supported.length})` },
              { id: 'igneous', label: `Igneous (${countOf('igneous')})` },
              { id: 'sedimentary', label: `Sedimentary (${countOf('sedimentary')})` },
              { id: 'metamorphic', label: `Metamorphic (${countOf('metamorphic')})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id as typeof category)}
                className={`btn btn-sm btn-compact !h-8 whitespace-nowrap shrink-0 ${
                  category === tab.id ? 'btn-primary' : 'btn-secondary !border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        <div className="md:col-span-5 space-y-4 md:sticky md:top-4 md:self-start">
        <div
          ref={listRef}
          className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 auto-rows-fr"
        >
          {visible.map((sp) => {
            const active = sp.id === selected.id;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => handleSelectSpecimen(sp.id)}
                className={`panel-card text-left p-2.5 flex items-center gap-3 h-[84px] transition-colors ${
                  active
                    ? 'border-[var(--ochre-bright)] ring-1 ring-[#D4942A]/35'
                    : 'hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="w-20 h-16 shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-well)] p-1 flex items-center justify-center overflow-hidden">
                  <img
                    src={sp.reference_image_url}
                    alt={sp.name}
                    referrerPolicy="no-referrer"
                    className="max-w-full max-h-full object-contain rounded bg-white shadow-xs"
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                    {sp.name}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5 font-mono tabular-nums">
                    Mohs {sp.mohs_hardness_min ?? '?'}–{sp.mohs_hardness_max ?? '?'}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                    {formatRockCategoryLabel(sp.category)}
                    {sp.rock_subtype ? ` · ${sp.rock_subtype}` : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

          {referenceOnly.length > 0 && (
            <details className="panel-card p-3.5 text-xs text-[var(--text-secondary)]">
              <summary className="cursor-pointer font-bold text-[var(--text-primary)]">
                Reference only, not classified by this station ({referenceOnly.length})
              </summary>
              <p className="mt-2 leading-relaxed">
                {referenceOnly.map((s) => s.name).join(', ')}. Scans of these rocks return unknown specimen.
              </p>
            </details>
          )}

          {/* Out-of-Scope / Unknown Specimen guidance */}
          <section className="panel-card p-3.5 flex items-start gap-3">
            <HelpCircle className="w-5 h-5 text-[var(--ochre)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 text-xs text-[var(--text-secondary)]">
              <h2 className="font-bold text-[var(--text-primary)]">
                Out of Scope / Unknown Rock Policy
              </h2>
              <p className="leading-relaxed">
                Rocks outside the {supported.length} supported classes (for example basalt, sandstone, shale, or
                lab-kit varieties such as pegmatite, breccia, quartzite, or phyllite) are flagged as{' '}
                <span className="font-mono font-semibold text-[var(--text-primary)]">unknown_specimen</span> instead of
                forcing a guess. The station classifies only the {supported.length} supported rock types, while lookalike notes remain
                advisory for physical hand-lens, acid, and hardness checks.
              </p>
            </div>
          </section>
        </div>

        <div ref={detailRef} className="md:col-span-7 space-y-5 scroll-mt-4">
          {selected && (
            <>
              <div className="flex md:hidden items-center justify-between gap-2">
                <span className="text-xs font-mono text-[var(--text-muted)]">
                  Selected specimen
                </span>
                <button
                  type="button"
                  onClick={() =>
                    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="btn btn-sm btn-secondary"
                >
                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>All Specimens</span>
                </button>
              </div>

              <div className="panel-card overflow-hidden grid grid-cols-1 sm:grid-cols-[220px_1fr] lg:grid-cols-[260px_1fr]">
                <div className="bg-[var(--bg-well)] p-3 flex items-center justify-center h-48 sm:h-56 border-b sm:border-b-0 sm:border-r border-[var(--border-hairline)]">
                  <img
                    src={selected.reference_image_url}
                    alt={`Reference ${selected.name}`}
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full object-contain rounded bg-white shadow-xs"
                  />
                </div>
                <div className="p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--text-muted)]">
                      Curated Reference Specimen ·{' '}
                      <span className="font-mono text-[var(--text-secondary)]">
                        {selected.chemical_formula || selected.crystal_system}
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-[var(--text-primary)]">
                      {selected.name}
                    </h2>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {selected.description}
                    </p>
                  </div>
                  <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-1 text-xs text-[var(--text-muted)]">
                    <div>Source: {selected.reference_image_source}</div>
                    <div>
                      License: {selected.reference_image_license} · {selected.reference_image_attribution}
                    </div>
                  </div>
                </div>
              </div>
              <SpecimenProfile specimen={selected} mode="full" />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
