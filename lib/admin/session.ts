"use client";

/**
 * Login de DEMONSTRAÇÃO. Não protege nada de verdade: qualquer pessoa com acesso ao
 * código vê as senhas abaixo. Na Fase 4 é substituído pelo login do Supabase (Auth),
 * com as duas contas reais e senhas guardadas com segurança no servidor.
 */
import { useSyncExternalStore } from "react";
import type { AdminUser } from "./types";

const SESSION_KEY = "sampaiocell:admin-sessao";

export const DEMO_PASSWORD = "demo123";

export const demoUsers: AdminUser[] = [
  { id: "u-dono", name: "Dono", email: "dono@sampaiocell.demo", role: "dono" },
  { id: "u-tecnico", name: "Técnico", email: "tecnico@sampaiocell.demo", role: "tecnico" },
];

let cached: { raw: string | null; user: AdminUser | null } = { raw: null, user: null };
const listeners = new Set<() => void>();

function read(): AdminUser | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(SESSION_KEY);
  } catch {
    raw = null;
  }
  if (raw !== cached.raw) {
    cached = { raw, user: demoUsers.find((u) => u.id === raw) ?? null };
  }
  return cached.user;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SESSION_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function write(value: string | null) {
  try {
    if (value) window.localStorage.setItem(SESSION_KEY, value);
    else window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // armazenamento bloqueado
  }
  listeners.forEach((l) => l());
}

/** `undefined` = ainda lendo o navegador; `null` = ninguém logado. */
export function useAdminUser(): AdminUser | null | undefined {
  return useSyncExternalStore(subscribe, read, () => undefined);
}

export function signIn(email: string, password: string): AdminUser | null {
  const user = demoUsers.find((u) => u.email === email.trim().toLowerCase());
  if (!user || password !== DEMO_PASSWORD) return null;
  write(user.id);
  return user;
}

export function signOut() {
  write(null);
}
