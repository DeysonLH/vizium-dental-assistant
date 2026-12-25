export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-label="VIZIUM" role="img">
      <defs>
        <linearGradient id="vz-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b97ff" /><stop offset="1" stopColor="#5ee6d0" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="12" fill="#0d0f15" stroke="url(#vz-g)" strokeOpacity=".6" />
      <path d="M11 12 L20 29 L29 12" fill="none" stroke="url(#vz-g)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="12" r="2.2" fill="#5ee6d0" />
    </svg>
  );
}
