"use client";

import { useState } from "react";

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    // Repli pour les contextes sans API Clipboard.
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

export function CopyButton({
  value,
  label,
  copiedLabel = "Copié",
  className = "",
}: {
  value: string;
  label: string;
  copiedLabel?: string;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");

  return (
    <button
      type="button"
      onClick={async () => {
        const ok = await copyText(value);
        setState(ok ? "copied" : "error");
        window.setTimeout(() => setState("idle"), 1800);
      }}
      className={`inline-flex items-center justify-center rounded-md bg-accent px-3 py-2 text-sm font-medium text-black transition hover:brightness-110 ${className}`}
    >
      <span aria-live="polite">{state === "copied" ? copiedLabel : state === "error" ? "Échec de la copie" : label}</span>
    </button>
  );
}
