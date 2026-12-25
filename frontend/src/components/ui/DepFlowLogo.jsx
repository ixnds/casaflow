/**
 * Original DepFlow brand mark combining:
 * - Architectural apartment "D" monolith with floor windows
 * - Ascending sage-green cash-flow ribbon
 * - Minimalist balance ring arc
 */
export default function DepFlowLogo({ size = 40, showWordmark = false, subtitle = "" }) {
  return (
    <div className="inline-flex items-center gap-3 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 drop-shadow-[0_0_16px_rgba(232,106,51,0.18)]"
        aria-label="DepFlow logo"
      >
        <defs>
          <linearGradient id="dfMiniBg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1c1714" />
            <stop offset="100%" stopColor="#0f0d0b" />
          </linearGradient>
          <linearGradient id="dfMiniFlow" x1="15%" y1="85%" x2="85%" y2="15%">
            <stop offset="0%" stopColor="#c94f21" />
            <stop offset="100%" stopColor="#fcd6bc" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill="url(#dfMiniBg)" />
        <rect
          x="1"
          y="1"
          width="62"
          height="62"
          rx="15"
          stroke="rgba(232,106,51,0.24)"
          strokeWidth="1.25"
        />
        {/* Subtle outer cycle arc */}
        <path
          d="M 32 8.5 A 23.5 23.5 0 1 1 12.2 44.6"
          stroke="rgba(232,106,51,0.45)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {/* Architectural D monolith */}
        <path
          d="M 20.5 19.5 H 31.8 C 40.6 19.5 46 24.7 46 32 C 46 39.3 40.6 44.5 31.8 44.5 H 20.5 C 19.4 44.5 18.5 43.6 18.5 42.5 V 21.5 C 18.5 20.4 19.4 19.5 20.5 19.5 Z"
          stroke="#f4f4f5"
          strokeWidth="3.1"
          strokeLinejoin="round"
        />
        {/* Apartment floor windows */}
        <rect x="22.8" y="24.5" width="3" height="3" rx="0.8" fill="#f4f4f5" fillOpacity="0.9" />
        <rect x="22.8" y="30.5" width="3" height="3" rx="0.8" fill="#f4f4f5" fillOpacity="0.52" />
        <rect x="22.8" y="36.5" width="3" height="3" rx="0.8" fill="#e86a33" />
        {/* Ascending flow curve */}
        <path
          d="M 28.2 37.2 C 31.4 37.2 32.5 32.8 35.6 31 C 38.4 29.4 40.5 28 42.2 25.8"
          stroke="url(#dfMiniFlow)"
          strokeWidth="2.9"
          strokeLinecap="round"
        />
        <circle cx="42.4" cy="25.6" r="1.9" fill="#fcd6bc" />
      </svg>

      {showWordmark && (
        <div className="min-w-0 leading-tight">
          <div className="text-base font-semibold tracking-tight text-zinc-50">
            Dep<span className="text-[#e86a33]">Flow</span>
          </div>
          {subtitle && (
            <p className="truncate text-[11px] text-zinc-500">{subtitle}</p>
          )}
        </div>
      )}
    </div>
  );
}
