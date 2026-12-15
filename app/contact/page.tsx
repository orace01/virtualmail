import type { Metadata } from "next";
import { AbuseForm } from "@/components/content/AbuseForm";
import { Article } from "@/components/content/Article";
import { getContactEmail } from "@/lib/config/contact";

export const metadata: Metadata = {
  title: "Contact et signalement d'abus",
  description: "Nous contacter ou signaler un abus commis avec une adresse temporaire.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  const email = getContactEmail();
  return (
    <Article title="Contact et signalement d'abus">
      <h2>Nous contacter</h2>
      <p>
        {email ? (
          <a href={`mailto:${email}`}>{email}</a>
        ) : (
          <span>[À COMPLÉTER : adresse de contact]</span>
        )}
      </p>
      <p>Pour un achat, indiquez la référence qui commence par « VM- ». N&apos;envoyez jamais de mot de passe ni de clé API.</p>
      <h2>Signaler un abus</h2>
      <p>
        Spam, hameçonnage, fraude ou autre usage interdit lié à une adresse ou à un domaine du service : décrivez-le
        ci-dessous. Une adresse, un compte ou un domaine peut être suspendu.
      </p>
      <AbuseForm />
    </Article>
  );
}
