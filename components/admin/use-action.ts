"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/admin/store";
import { alertDialog } from "./dialogs";

/**
 * Roda uma ação do banco controlando "salvando…" e a mensagem de erro.
 * `run` devolve `true` se deu certo.
 */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function run(fn: () => Promise<unknown>) {
    setPending(true);
    setError("");
    try {
      await fn();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setPending(false);
    }
  }

  return { pending, error, setError, run };
}

/** Para botões rápidos (sem lugar para mostrar erro): avisa num alerta. */
export async function runOrAlert(fn: () => Promise<unknown>) {
  try {
    await fn();
    return true;
  } catch (e) {
    await alertDialog(errorMessage(e));
    return false;
  }
}
