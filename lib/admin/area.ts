"use client";

/**
 * As duas áreas do painel: loja e assistência técnica. Quem diz a área é o endereço;
 * telas das duas (conferência da maquininha) ficam na última área visitada nesta aba.
 */
import { useSyncExternalStore } from "react";
import type { AdminRole, FinanceArea } from "./types";

export const areaHome: Record<FinanceArea, string> = { loja: "/admin", assistencia: "/admin/assistencia" };

/** Área em que cada pessoa entra. */
export const homeOf = (role: AdminRole) => areaHome[role === "tecnico" ? "assistencia" : "loja"];

const KEY = "painel-area";
/** Reserva para navegador sem armazenamento. */
let memory: FinanceArea | null = null;
const listeners = new Set<() => void>();
const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

function read(): FinanceArea | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return v === "loja" || v === "assistencia" ? v : null;
  } catch {
    return memory;
  }
}

/** Guarda a área aberta (`null` ao sair da conta). */
export function rememberArea(area: FinanceArea | null) {
  if (read() === area) return;
  memory = area;
  try {
    if (area) sessionStorage.setItem(KEY, area);
    else sessionStorage.removeItem(KEY);
  } catch {
    // navegador sem armazenamento: fica só na memória
  }
  listeners.forEach((l) => l());
}

/** Última área visitada nesta aba; `null` se acabou de entrar. */
export function useLastArea() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => null,
  );
}

/** Área do endereço; `undefined` nas telas que são das duas. */
export function areaOfPath(pathname: string): FinanceArea | undefined {
  if (under(pathname, "/admin/os") || under(pathname, "/admin/assistencia")) return "assistencia";
  if (under(pathname, "/admin/maquininha")) return undefined;
  return "loja";
}
