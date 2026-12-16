"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, LogIn } from "lucide-react";
import { homeOf } from "@/lib/admin/area";
import { signIn, useAdminUser } from "@/lib/admin/session";
import { Field, btn, inputClass } from "./ui";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const user = useAdminUser();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  // endereço que a pessoa tentou abrir; sem ele, cada um entra na sua área
  const back = params.get("voltar");
  const home = user ? homeOf(user.role) : "/admin";
  const target = back && back.startsWith("/admin/") && !back.startsWith("/admin/entrar") ? back : home;

  // já está logado → vai direto para o painel
  useEffect(() => {
    if (user) router.replace(target);
  }, [user, router, target]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError("");
    const message = await signIn(String(f.get("email") ?? ""), String(f.get("senha") ?? ""));
    setPending(false);
    if (message) setError(message);
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 flex flex-col items-center text-center">
        <Image src="/images/sc-icone.png" alt="" width={355} height={459} className="h-14 w-auto" priority />
        <h1 className="mt-3 font-display text-2xl font-extrabold">Painel</h1>
        <p className="mt-1 text-sm text-muted">Sampaio Cell · acesso restrito</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-line bg-card p-5 shadow-soft">
        <Field label="E-mail">
          <input name="email" type="email" autoComplete="username" required aria-invalid={!!error} className={inputClass} />
        </Field>
        <Field label="Senha">
          <input name="senha" type="password" autoComplete="current-password" required aria-invalid={!!error} className={inputClass} />
        </Field>
        <p role="alert" className="min-h-5 text-sm font-medium text-red-700 dark:text-red-300">
          {error}
        </p>
        <button type="submit" disabled={pending} className={`${btn.primary} w-full`}>
          {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <LogIn className="size-4" aria-hidden />}
          {pending ? "Entrando…" : "Entrar"}
        </button>
      </form>
      <p className="mt-4 text-center text-xs text-muted">Esqueceu a senha? Ela pode ser trocada no painel do Supabase.</p>
    </div>
  );
}
