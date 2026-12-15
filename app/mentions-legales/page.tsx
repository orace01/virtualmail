import type { Metadata } from "next";
import { Article } from "@/components/content/Article";
import { getContactEmail } from "@/lib/config/contact";
import { getSiteConfig } from "@/lib/config/site";

export const metadata: Metadata = {
  title: "Mentions légales",
  alternates: { canonical: "/mentions-legales" },
  // Brouillon : retirer cette ligne après validation juridique.
  robots: { index: false, follow: true },
};

export default function LegalNoticePage() {
  const site = getSiteConfig();
  const email = getContactEmail();
  return (
    <Article title="Mentions légales" draft>
      <h2>Éditeur du site {site.url.host}</h2>
      <ul>
        <li>Nom ou raison sociale : [À COMPLÉTER]</li>
        <li>Forme juridique et capital : [À COMPLÉTER]</li>
        <li>Adresse : [À COMPLÉTER]</li>
        <li>Numéro d&apos;immatriculation (SIRET, RCCM ou équivalent) : [À COMPLÉTER]</li>
        <li>Numéro de TVA, le cas échéant : [À COMPLÉTER]</li>
        <li>Contact : {email ?? "[À COMPLÉTER]"}</li>
        <li>Directeur ou directrice de la publication : [À COMPLÉTER]</li>
      </ul>
      <h2>Hébergement</h2>
      <ul>
        <li>Site et API : Vercel — [À COMPLÉTER : raison sociale et adresse exactes]</li>
        <li>Base de données : [À COMPLÉTER : prestataire et région]</li>
        <li>Réception des e-mails : Cloudflare — [À COMPLÉTER : raison sociale et adresse exactes]</li>
      </ul>
    </Article>
  );
}
