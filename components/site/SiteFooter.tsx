import Link from "next/link";

const GROUPS = [
  {
    title: "Utiliser",
    links: [
      { href: "/", label: "Boîte temporaire" },
      { href: "/tarifs", label: "Tarifs" },
      { href: "/api-docs", label: "Documentation de l'API" },
      { href: "/faq", label: "Questions fréquentes" },
    ],
  },
  {
    title: "Cas d'usage",
    links: [
      { href: "/email-temporaire/proteger-sa-vie-privee", label: "Protéger sa vie privée" },
      { href: "/email-temporaire/tester-son-application", label: "Tester son application" },
    ],
  },
  {
    title: "Informations",
    links: [
      { href: "/conditions", label: "Conditions d'utilisation et de vente" },
      { href: "/confidentialite", label: "Politique de confidentialité" },
      { href: "/mentions-legales", label: "Mentions légales" },
      { href: "/contact", label: "Contact et signalement d'abus" },
    ],
  },
];

export function SiteFooter({ siteName }: { siteName: string }) {
  return (
    <footer className="mt-16 border-t border-border bg-surface">
      <div className="airmail" aria-hidden="true" />
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        {GROUPS.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2 className="mb-3 text-sm font-bold">{group.title}</h2>
            <ul className="space-y-1 text-sm text-muted">
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="hover:text-foreground">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <p className="mx-auto w-full max-w-6xl px-4 pb-8 text-xs text-muted">
        {siteName} — usage interdit pour le spam, l&apos;hameçonnage, la fraude ou le contournement des règles de services
        tiers.
      </p>
    </footer>
  );
}
