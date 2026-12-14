import Link from "next/link";

const NAV = [
  { href: "/tarifs", label: "Tarifs" },
  { href: "/api-docs", label: "API" },
  { href: "/faq", label: "FAQ" },
  { href: "/compte", label: "Compte" },
];

export function SiteHeader({ siteName }: { siteName: string }) {
  return (
    <header className="border-b border-border">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          {siteName}
        </Link>
        <nav aria-label="Navigation principale">
          <ul className="flex flex-wrap gap-4 text-sm">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="text-muted hover:text-foreground">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
