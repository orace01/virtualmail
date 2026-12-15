/** Mise en page des pages de texte. `draft` affiche l'avertissement des brouillons juridiques. */
export function Article({ title, draft = false, children }: { title: string; draft?: boolean; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-10">
      <h1 className="text-3xl font-semibold">{title}</h1>
      {draft && (
        <p role="note" className="rounded-lg border border-amber-500/50 p-3 text-sm">
          <strong>Brouillon.</strong> Ce texte doit être complété et validé par un juriste avant la mise en ligne. Les
          mentions « [À COMPLÉTER] » sont volontairement laissées vides.
        </p>
      )}
      <div className="flex flex-col gap-3 text-sm leading-relaxed [&_a]:text-accent [&_a]:underline [&_h2]:mt-4 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
    </main>
  );
}
