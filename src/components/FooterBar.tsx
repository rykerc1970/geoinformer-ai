import { Mail } from 'lucide-react';
import { GeoInformerIcon } from './PosterMarks';

const TEAM_MEMBERS = [
  { name: 'Ahmed Ragab', email: 'Ahmed.2224006@stemsharkya.moe.edu.eg' },
  { name: 'Hytham Hamada', email: 'hytham.222065@stemsharkya.moe.edu.eg' },
  { name: 'Mohamed Walid', email: 'mohamed.2224056@stemsharkya.moe.edu.eg' },
];

export function FooterBar() {
  return (
    <footer className="mt-8 sm:mt-10 pb-20 md:pb-0 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      {/* Poster-inspired top accent stripe */}
      <div className="h-[3px] w-full bg-gradient-to-r from-[#1C232D] via-[#D4942A] to-[#1C232D]" />

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 sm:py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-center">
          {/* Left: Station Identity & Academic Metadata */}
          <div className="lg:col-span-5 flex items-start gap-3 min-w-0">
            <GeoInformerIcon className="w-9 h-9 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="text-sm font-bold tracking-tight text-[var(--text-primary)] leading-snug">
                GeoInformer AI
                <span className="font-normal text-[var(--text-secondary)]">
                  {' '}
                  · Classroom Rock & Mass Station
                </span>
              </div>
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                Sharkya STEM School · Grade 12 · Group 22307 ·{' '}
                <span className="whitespace-nowrap">2026–2027 (Sem 1)</span>
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                LiteRT Vision · HX711 · Raspberry Pi · IoT
              </div>
            </div>
          </div>

          {/* Right: Balanced 3-Column Team Contacts */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0">
            {TEAM_MEMBERS.map((member) => (
              <a
                key={member.email}
                href={`mailto:${member.email}`}
                title={`${member.name} — ${member.email}`}
                className="group panel-well px-2.5 py-2 flex flex-col gap-0.5 min-w-0 hover:border-[var(--ochre-bright)] transition-colors"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Mail
                    className="w-3.5 h-3.5 text-[var(--ochre)] shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--ochre)] transition-colors truncate">
                    {member.name}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-[var(--text-muted)] truncate">
                  {member.email}
                </span>
              </a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
