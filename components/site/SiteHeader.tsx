import Link from "next/link";
import { LogoMark } from "./Logo";

const NAV = [
  { href: "/tarifs", label: "Tarifs" },
  { href: "/api-docs", label: "API" },
  { href: "/faq", label: "FAQ" },
  { href: "/compte", label: "Compte" },
];

export function SiteHeader({ siteName }: { siteName: string }) {
  return (
    <header>
      <div className="airmail" aria-hidden="true" />
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
        <Link href="/" className="flex items-center gap-2.5 font-display text-xl font-bold tracking-tight">
          <LogoMark />
          {siteName}
        </Link>
        <nav aria-label="Navigation principale">
          <ul className="flex items-center gap-1 text-sm font-medium">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="rounded-full px-3 py-2 text-muted transition hover:bg-surface hover:text-foreground">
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
