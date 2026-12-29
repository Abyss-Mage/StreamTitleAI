// The sign of the app: a title and how much of its room it uses
export default function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <rect width="24" height="24" rx="7" fill="var(--accent)" />
      <rect x="5" y="7" width="14" height="4" rx="2" fill="var(--accent-ink)" />
      <rect x="5" y="13.5" width="8" height="4" rx="2" fill="var(--accent-ink)" />
    </svg>
  );
}
