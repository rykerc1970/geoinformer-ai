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
      <div className="h-1 w-full bg-gradient-to-r from-[#1C232D] via-[#D4942A] to-[#1C232D]" />

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <GeoInformerIcon className="w-9 h-9 shrink-0" />
          <div className="space-y-0.5 min-w-0">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              GeoInformer AI — Smart Rock Identification and Measurement Station for the Classroom
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              2026–2027 · Semester 1 · Grade 12 · Group 22307 · Sharkya STEM School
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Keywords: Rock classification · Load cell (HX711) · Raspberry Pi · Image classification · Internet of Things (IoT)
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap lg:justify-end gap-x-5 gap-y-2 text-xs">
          {TEAM_MEMBERS.map((member) => (
            <a
              key={member.email}
              href={`mailto:${member.email}`}
              className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[var(--text-secondary)] hover:text-[var(--ochre)] transition-colors min-w-0"
            >
              <Mail className="w-3.5 h-3.5 text-[var(--ochre)] shrink-0" aria-hidden="true" />
              <span className="font-semibold text-[var(--text-primary)]">{member.name}</span>
              <span className="font-mono text-[11px] text-[var(--text-muted)] break-all sm:break-normal">
                {member.email}
              </span>
            </a>
          ))}
        </div>
      </div>
    </footer>
  );
}
