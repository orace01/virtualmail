/** Marque : une enveloppe sur un timbre. */
export function LogoMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="9" className="fill-accent" />
      <path d="M7 10.5h18v11H7z M7.5 11l8.5 7 8.5-7" fill="none" strokeWidth="2" strokeLinejoin="round" className="stroke-on-accent" />
    </svg>
  );
}
