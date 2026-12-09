"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { LogIn } from "lucide-react";
import { DEMO_PASSWORD, demoUsers, signIn, useAdminUser } from "@/lib/admin/session";
import { Field, btn, inputClass } from "./ui";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const user = useAdminUser();
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const target = (() => {
    const v = params.get("voltar");
    return v && v.startsWith("/admin") && !v.startsWith("/admin/entrar") ? v : "/admin";
  })();

  // já está logado → vai direto para o painel
  useEffect(() => {
    if (user) router.replace(target);
  }, [user, router, target]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!signIn(email, password)) setError("E-mail ou senha incorretos.");
  }

  function fill(demoEmail: string) {
    setEmail(demoEmail);
    setPassword(DEMO_PASSWORD);
    setError("");
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 flex flex-col items-center text-center">
        <Image src="/images/sc-icone.png" alt="" width={355} height={459} className="h-14 w-auto" priority />
        <h1 className="mt-3 font-display text-2xl font-extrabold">Painel da loja</h1>
        <p className="mt-1 text-sm text-muted">Sampaio Cell · acesso restrito</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-line bg-card p-5 shadow-soft">
        <Field label="E-mail">
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!error}
            className={inputClass}
          />
        </Field>
        <Field label="Senha">
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!error}
            className={inputClass}
          />
        </Field>
        <p role="alert" className="min-h-5 text-sm font-medium text-red-700 dark:text-red-300">
          {error}
        </p>
        <button type="submit" className={`${btn.primary} w-full`}>
          <LogIn className="size-4" aria-hidden /> Entrar
        </button>
      </form>

      <div className="mt-4 rounded-2xl border border-dashed border-amber-500/50 bg-amber-500/10 p-4 text-sm">
        <p className="font-semibold">Demonstração: escolha uma conta</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {demoUsers.map((u) => (
            <button key={u.id} type="button" onClick={() => fill(u.email)} className={btn.secondary}>
              {u.name}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">
          O login de verdade (com senhas protegidas) chega junto com o banco de dados.
        </p>
      </div>
    </div>
  );
}
