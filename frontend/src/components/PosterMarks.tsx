interface PosterMarkProps {
  className?: string;
}

/**
 * GeoInformer AI project emblem: a faceted mineral crystal inside an optical
 * scan reticle resting above a calibrated scale pan bar.
 */
export function GeoInformerIcon({ className = 'w-7 h-7' }: PosterMarkProps) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#1C232D" />
      <rect x="2" y="2" width="60" height="60" rx="12" stroke="#334052" strokeWidth="1.5" />

      {/* Optical scan reticle corners */}
      <path
        d="M12 20V14C12 12.8954 12.8954 12 14 12H20M44 12H50C51.1046 12 52 12.8954 52 14V20M52 44V50C52 51.1046 51.1046 52 50 52H44M20 52H14C12.8954 52 12 51.1046 12 50V44"
        stroke="#E2A43B"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Faceted mineral specimen */}
      <polygon
        points="32,14 45,25 39,40 25,40 19,25"
        fill="#2A3544"
        stroke="#F5F7FA"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <polygon points="32,14 45,25 32,27" fill="#E2A43B" fillOpacity="0.9" />
      <polygon points="32,27 45,25 39,40 32,40" fill="#E2A43B" fillOpacity="0.32" />
      <path
        d="M32 14V40M19 25L32 27L45 25"
        stroke="#F5F7FA"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />

      {/* Precision scale pan datum */}
      <path d="M19 45.5H45" stroke="#E2A43B" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M27.5 49.5H36.5" stroke="#CBD3DF" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
