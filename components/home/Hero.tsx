import { Icon, type IconName } from "@/components/ui/Icon";
import { PLAN_LIMITS } from "@/lib/config/plans";
import { formatDuration } from "@/lib/format";

const CHIPS: { icon: IconName; text: string }[] = [
  { icon: "bolt", text: "Sans inscription" },
  { icon: "clock", text: `Supprimée après ${formatDuration(PLAN_LIMITS.free.inboxTtlSeconds)} en gratuit` },
  { icon: "shield", text: "Images distantes bloquées" },
];

/** Timbre décoratif à bords dentelés. */
function Stamp({ icon, className }: { icon: IconName; className: string }) {
  return (
    <span aria-hidden="true" className={`stamp absolute hidden lg:flex ${className}`}>
      <Icon name={icon} className="h-9 w-9" />
    </span>
  );
}

/** Cachet de la poste décoratif. */
function Postmark({ className }: { className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 160 80" fill="none" stroke="currentColor" strokeWidth="2" className={`absolute hidden lg:block ${className}`}>
      <circle cx="40" cy="40" r="34" />
      <circle cx="40" cy="40" r="25" />
      <path d="M28 40h24" />
      {[22, 34, 46, 58].map((y) => (
        <path key={y} d={`M80 ${y}q10-8 20 0t20 0 20 0 20 0`} />
      ))}
    </svg>
  );
}

export function Hero() {
  return (
    <section className="hero relative">
      <div className="relative mx-auto flex w-full max-w-6xl flex-col items-center gap-5 px-4 py-10 text-center sm:py-14">
        <Stamp icon="mail" className="float left-6 top-12 -rotate-12 text-accent" />
        <Stamp icon="code" className="float-late bottom-10 left-28 rotate-6 text-air" />
        <Stamp icon="shield" className="float-late right-8 top-10 rotate-12 text-air" />
        <Stamp icon="trash" className="float bottom-12 right-28 -rotate-6 text-accent" />
        <Postmark className="right-36 top-4 w-36 -rotate-12 text-muted opacity-30" />

        <p className="rounded-full border border-border bg-surface px-4 py-1.5 text-xs font-bold uppercase tracking-[0.18em] text-muted">
          Courrier éphémère
        </p>
        <h1 className="max-w-4xl text-4xl font-extrabold leading-[1.02] sm:text-6xl">
          Adresse <span className="whitespace-nowrap">e-mail</span> temporaire,{" "}
          <span className="underline-hand text-accent">sans inscription</span>
        </h1>
        <p className="max-w-xl text-base text-muted sm:text-lg">
          Protégez votre adresse principale du spam et testez les e-mails de vos applications. Votre boîte est déjà là,
          juste en dessous.
        </p>
        <ul className="flex flex-wrap justify-center gap-2 text-sm font-medium">
          {CHIPS.map((chip) => (
            <li key={chip.text} className="flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5">
              <Icon name={chip.icon} className="h-4 w-4 text-accent" />
              {chip.text}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
