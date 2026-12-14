"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { RefreshCw, TriangleAlert, WifiOff } from "lucide-react";

/** Erro que vale mostrar como "sem internet" em vez de "algo deu errado". */
function looksOffline(error: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg = error instanceof Error ? error.message : String(error);
  return /failed to fetch|network|load failed|fetch failed/i.test(msg);
}

/**
 * Tela de "algo deu errado" usada pelas páginas de erro do site e do painel.
 * Mostra o código do erro (digest) para achar nos registros do servidor.
 */
export function ErrorScreen({
  error,
  retry,
  home,
  compact = false,
}: {
  error: unknown;
  retry: () => void;
  home: { href: string; label: string };
  /** Dentro do painel: sem o espaço grande de página. */
  compact?: boolean;
}) {
  const [retrying, setRetrying] = useState(false);
  const offline = looksOffline(error);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";

  useEffect(() => {
    console.error(error);
  }, [error]);

  const tryAgain = () => {
    setRetrying(true);
    retry();
    // se o erro voltar, a tela continua aqui: libera o botão de novo
    setTimeout(() => setRetrying(false), 1500);
  };

  const Icon = offline ? WifiOff : TriangleAlert;
  return (
    <div className={`mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center text-center ${compact ? "p-6 py-16" : "container-page py-16 md:py-28"}`}>
      <span className="flex size-16 items-center justify-center rounded-full bg-brand-orange/15 text-brand-orange">
        <Icon className="size-8" aria-hidden />
      </span>
      <h1 className="mt-5 text-2xl font-bold">{offline ? "Sem conexão com a internet" : "Ops! Algo deu errado"}</h1>
      <p className="mt-2 text-muted">
        {offline
          ? "Confira o Wi-Fi ou os dados móveis e tente de novo."
          : "Não foi possível abrir esta página agora. Tente de novo; se continuar, volte daqui a pouco."}
      </p>
      <div className="mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <button
          type="button"
          onClick={tryAgain}
          disabled={retrying}
          className="pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-orange px-6 font-semibold text-black hover:bg-brand-orange-strong active:bg-brand-orange-strong disabled:opacity-60"
        >
          <RefreshCw className={`size-4 ${retrying ? "animate-spin" : ""}`} aria-hidden /> Tentar de novo
        </button>
        <Link href={home.href} className="pressable inline-flex min-h-12 items-center justify-center rounded-full border border-line px-6 font-semibold hover:bg-text/5 active:bg-text/10">
          {home.label}
        </Link>
      </div>
      {digest && <p className="mt-6 text-xs text-muted">Código do erro: <span className="font-mono">{digest}</span></p>}
    </div>
  );
}
