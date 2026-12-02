import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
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


  const cardBtn = (sp: Specimen, layout: 'row' | 'tile' | 'compact') => {
    const active = sp.id === selected.id;
    const ring = active ? 'border-[var(--ochre-bright)] ring-1 ring-[#D4942A]/35' : 'hover:border-[var(--border-strong)]';
    const img = (cls: string) => (
      <img src={sp.reference_image_url} alt={sp.name} referrerPolicy="no-referrer" className={cls} />
    );
    if (layout === 'tile')
      return (
        <button key={sp.id} type="button" onClick={() => handleSelectSpecimen(sp.id)}
          className={`panel-card text-left p-2 flex flex-col gap-2 transition-colors ${ring}`}>
          <div className="h-24 rounded border border-[var(--border-hairline)] bg-[var(--bg-well)] p-1 flex items-center justify-center overflow-hidden">
            {img('max-w-full max-h-full object-contain rounded bg-white')}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[var(--text-primary)] truncate">{sp.name}</div>
            <div className="text-[11px] text-[var(--text-muted)] truncate">{formatRockCategoryLabel(sp.category)} · Mohs {sp.mohs_hardness_min ?? '?'}–{sp.mohs_hardness_max ?? '?'}</div>
          </div>
        </button>
      );
    if (layout === 'compact')
      return (
        <button key={sp.id} type="button" onClick={() => handleSelectSpecimen(sp.id)}
          className={`panel-card text-left px-2 py-1.5 flex items-center gap-2.5 h-14 transition-colors ${ring}`}>
          <div className="w-12 h-10 shrink-0 rounded bg-[var(--bg-well)] p-0.5 flex items-center justify-center overflow-hidden">
            {img('max-w-full max-h-full object-contain rounded bg-white')}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-[var(--text-primary)] truncate">{sp.name}</div>
            <div className="text-[11px] font-mono text-[var(--text-muted)]">Mohs {sp.mohs_hardness_min ?? '?'}–{sp.mohs_hardness_max ?? '?'}</div>
          </div>
        </button>
      );
    return (
      <button key={sp.id} type="button" onClick={() => handleSelectSpecimen(sp.id)}
        className={`panel-card text-left p-2 flex items-center gap-3 h-[72px] transition-colors ${ring}`}>
        <div className="w-16 h-14 shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-well)] p-1 flex items-center justify-center overflow-hidden">
          {img('max-w-full max-h-full object-contain rounded bg-white')}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-[var(--text-primary)] truncate">{sp.name}</div>
          <div className="text-xs font-mono text-[var(--text-secondary)]">Mohs {sp.mohs_hardness_min ?? '?'}–{sp.mohs_hardness_max ?? '?'}</div>
        </div>
      </button>
    );
  };

  const heroCard = (
    <div className="panel-card overflow-hidden grid grid-cols-1 sm:grid-cols-[220px_1fr]">
      <div className="bg-[var(--bg-well)] p-3 flex items-center justify-center h-48 sm:h-52 border-b sm:border-b-0 sm:border-r border-[var(--border-hairline)]">
        <img src={selected.reference_image_url} alt={selected.name} referrerPolicy="no-referrer" className="max-h-full max-w-full object-contain rounded bg-white" />
      </div>
      <div className="p-4 space-y-1.5">
        <div className="text-xs text-[var(--text-muted)]">Curated Reference Specimen</div>
        <h2 className="text-lg font-bold text-[var(--text-primary)]">{selected.name}</h2>
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{selected.description}</p>
        <div className="pt-2 text-xs text-[var(--text-muted)]">Source: {selected.reference_image_source} · {selected.reference_image_license}</div>
      </div>
    </div>
  );

  const notes: ReactNode = (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <section className="panel-card p-4 flex items-start gap-3">
        <HelpCircle className="w-5 h-5 text-[var(--ochre)] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 text-xs text-[var(--text-secondary)]">
          <h2 className="font-bold text-[var(--text-primary)]">Out of Scope / Unknown Rock Policy</h2>
          <p className="leading-relaxed">Rocks outside the {supported.length} supported classes are flagged as <span className="font-mono font-semibold text-[var(--text-primary)]">unknown_specimen</span> instead of forcing a guess.</p>
        </div>
      </section>
      <section className="panel-card p-4 text-xs text-[var(--text-secondary)]">
        <h2 className="font-bold text-[var(--text-primary)]">Reference only, not classified ({referenceOnly.length})</h2>
        <p className="mt-1 leading-relaxed">{referenceOnly.map((s) => s.name).join(', ')}.</p>
      </section>
    </div>
  );

  const title = (
    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
      <div>
        <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">Rock Atlas ({supported.length} Supported Classes)</h1>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">Igneous, sedimentary, and metamorphic references with composition, origin, and lookalikes</p>
      </div>
    </div>
  );
  const groups = [
    ['igneous', 'Igneous'],
    ['sedimentary', 'Sedimentary'],
    ['metamorphic', 'Metamorphic'],
  ] as const;

  return (
    <div className="space-y-5">
      {title}
      <div ref={listRef} className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
        {supported.map((s) => cardBtn(s, 'tile'))}
      </div>
      <div ref={detailRef} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-4">
          <div className="panel-card overflow-hidden">
            <div className="bg-[var(--bg-well)] p-3 flex items-center justify-center h-64">
              <img src={selected.reference_image_url} alt={selected.name} referrerPolicy="no-referrer" className="max-h-full max-w-full object-contain rounded bg-white" />
            </div>
            <div className="p-4 space-y-1.5">
              <h2 className="text-lg font-bold text-[var(--text-primary)]">{selected.name}</h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{selected.description}</p>
              <div className="pt-2 text-xs text-[var(--text-muted)]">Source: {selected.reference_image_source}</div>
            </div>
          </div>
        </div>
        <div className="lg:col-span-8 space-y-5">
          <SpecimenProfile specimen={selected} mode="full" />
        </div>
      </div>
      {notes}
    </div>
  );
}
