"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";

interface Preview {
  email: string;
  purpose: "login" | "claim_purchase";
  sameBrowser: boolean;
  alreadySignedInAs: string | null;
}

type State =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error"; message: string }
  | { kind: "ready"; token: string; preview: Preview }
  | { kind: "confirming"; token: string; preview: Preview }
  | { kind: "done"; email: string };

/** Lit le jeton dans le fragment (#token=…) puis l'efface de la barre d'adresse et de l'historique. */
function takeTokenFromHash(): string | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const token = params.get("token");
  if (window.location.hash) {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  return token;
}

export function VerifyLogin() {
  const [state, setState] = useState<State>({ kind: "loading" });
  // La ref survit à la double exécution des effets en développement : le fragment n'est lu qu'une fois.
  const tokenRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (tokenRef.current === undefined) tokenRef.current = takeTokenFromHash();
    const token = tokenRef.current;
    const request = token
      ? apiFetch<Preview>("/api/auth/verify", { method: "POST", json: { token, confirm: false } }).then(
          (preview): State => ({ kind: "ready", token, preview }),
          (err): State => ({ kind: "error", message: err instanceof ApiError ? err.message : "Une erreur est survenue." }),
        )
      : Promise.resolve<State>({ kind: "missing" });
    let active = true;
    request.then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, []);

  async function confirm() {
    if (state.kind !== "ready") return;
    setState({ kind: "confirming", token: state.token, preview: state.preview });
    try {
      const result = await apiFetch<{ account: { email: string } }>("/api/auth/verify", {
        method: "POST",
        json: { token: state.token, confirm: true },
      });
      setState({ kind: "done", email: result.account.email });
    } catch (err) {
      setState({ kind: "error", message: err instanceof ApiError ? err.message : "Une erreur est survenue." });
    }
  }

  const box = "rounded-xl border border-border bg-surface p-5";

  switch (state.kind) {
    case "loading":
      return <p className={`${box} text-muted`}>Vérification du lien…</p>;
    case "missing":
      return (
        <div className={box}>
          <p>Ce lien est incomplet.</p>
          <p className="mt-2 text-sm">
            <Link href="/connexion" className="text-accent underline">
              Demander un nouveau lien
            </Link>
          </p>
        </div>
      );
    case "error":
      return (
        <div role="alert" className={box}>
          <p>{state.message}</p>
          <p className="mt-2 text-sm">
            <Link href="/connexion" className="text-accent underline">
              Demander un nouveau lien
            </Link>
          </p>
        </div>
      );
    case "done":
      return (
        <div role="status" className={box}>
          <p className="font-medium">Vous êtes connecté avec {state.email}.</p>
          <p className="mt-2 flex gap-4 text-sm">
            <Link href="/compte" className="text-accent underline">
              Mon compte
            </Link>
            <Link href="/" className="text-accent underline">
              Mes adresses
            </Link>
          </p>
        </div>
      );
    case "ready":
    case "confirming": {
      const { preview } = state;
      return (
        <div className={`${box} flex flex-col gap-3`}>
          <p>
            Connexion au compte <strong className="break-all">{preview.email}</strong>.
          </p>
          {preview.purpose === "claim_purchase" && <p className="text-sm text-muted">Votre achat sera rattaché à ce compte.</p>}
          {preview.purpose === "login" && preview.sameBrowser && (
            <p className="text-sm text-muted">Les adresses temporaires et achats de ce navigateur seront rattachés à ce compte.</p>
          )}
          {preview.purpose === "login" && !preview.sameBrowser && (
            <p className="text-sm text-muted">
              Ce lien a été demandé depuis un autre navigateur : rien n&apos;y sera transféré, et les adresses anonymes
              créées ici ne seront plus accessibles.
            </p>
          )}
          {preview.alreadySignedInAs && preview.alreadySignedInAs !== preview.email && (
            <p className="text-sm text-amber-300">
              Vous êtes actuellement connecté avec {preview.alreadySignedInAs}. Vous serez déconnecté de ce compte.
            </p>
          )}
          <p className="text-sm text-muted">Si vous n&apos;êtes pas à l&apos;origine de cette demande, fermez simplement cette page.</p>
          <button
            type="button"
            onClick={confirm}
            disabled={state.kind === "confirming"}
            className="self-start rounded-md bg-accent px-4 py-2 font-medium text-black hover:brightness-110 disabled:opacity-50"
          >
            {state.kind === "confirming" ? "Connexion…" : "Confirmer la connexion"}
          </button>
        </div>
      );
    }
  }
}
