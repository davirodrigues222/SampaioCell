"use client";

/**
 * Login do painel (Supabase Auth).
 * Só entra quem tem conta no Supabase E está na tabela `staff` (a equipe da loja).
 */
import { useSyncExternalStore } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { rememberArea } from "./area";
import { clearAdminData, errorMessage, reloadAdminData } from "./store";
import type { AdminUser } from "./types";

/** `undefined` = ainda verificando; `null` = ninguém logado. */
let user: AdminUser | null | undefined = undefined;
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function loadStaff(userId: string, email: string): Promise<AdminUser | null> {
  const { data } = await supabaseBrowser().from("staff").select("name, role").eq("id", userId).maybeSingle();
  return data ? { id: userId, email, name: data.name, role: data.role } : null;
}

function start() {
  if (started) return;
  started = true;
  const sb = supabaseBrowser();
  sb.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) {
      user = null;
      rememberArea(null);
      clearAdminData();
      emit();
      return;
    }
    if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
      // fora do callback (o Supabase pede para não chamar a API dentro dele)
      setTimeout(async () => {
        user = await loadStaff(session.user.id, session.user.email ?? "");
        emit();
        if (user) void reloadAdminData();
      }, 0);
    }
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  start();
  return () => listeners.delete(listener);
}

export function useAdminUser(): AdminUser | null | undefined {
  return useSyncExternalStore(subscribe, () => user, () => undefined);
}

/** Entra; devolve a mensagem de erro, ou `null` se deu certo. */
export async function signIn(email: string, password: string): Promise<string | null> {
  const sb = supabaseBrowser();
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) {
    return error.message.includes("Invalid login") ? "E-mail ou senha incorretos." : errorMessage(error);
  }
  const staff = await loadStaff(data.user.id, data.user.email ?? "");
  if (!staff) {
    await sb.auth.signOut();
    return "Esta conta não tem acesso ao painel. Peça para cadastrá-la na equipe.";
  }
  user = staff;
  emit();
  void reloadAdminData();
  return null;
}

export async function signOut() {
  await supabaseBrowser().auth.signOut();
  user = null;
  clearAdminData();
  emit();
}
