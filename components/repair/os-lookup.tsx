"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { formatDate, formatDateTime } from "@/lib/admin/format";
import { publicStatusText, serviceFlow, serviceStatus } from "@/lib/admin/labels";
import type { ServiceStatus } from "@/lib/admin/types";
import { supabaseBrowser } from "@/lib/supabase/client";
import { warrantyEnd } from "@/lib/warranty";
import { whatsappUrl } from "@/lib/whatsapp";
import { FieldError } from "./field-error";
import { useFieldErrors } from "./use-field-errors";

const messages = {
  os: "Informe o número da OS (só números).",
  telefone: "Digite os 4 últimos dígitos do telefone.",
};

type LookupResult = {
  number: number;
  device: string;
  status: ServiceStatus;
  public_note: string | null;
  created_at: string;
  updated_at: string;
  delivered_at: string | null;
  price: number | null;
  /** Vazio em OS antiga (3 meses). */
  warranty_days: number | null;
};

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "found"; os: LookupResult }
  | { kind: "not-found"; os: string }
  | { kind: "error"; os: string };

/**
 * Consulta de Ordem de Serviço.
 * Identificação: número da OS + 4 últimos dígitos do telefone (evita pedir CPF).
 * O banco só devolve o necessário (status, aparelho, recado) — nunca nome ou telefone.
 */
export function OsLookup() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const { errors, validate, fieldProps } = useFieldErrors(messages);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!validate(e.currentTarget)) return;
    const data = new FormData(e.currentTarget);
    const os = String(data.get("os") ?? "").trim();
    const last4 = String(data.get("telefone") ?? "").trim();
    setState({ kind: "loading" });
    const { data: rows, error } = await supabaseBrowser().rpc("lookup_service_order", {
      p_number: Number(os),
      p_last4: last4,
    });
    if (error) return setState({ kind: "error", os });
    const found = (rows as LookupResult[] | null)?.[0];
    setState(found ? { kind: "found", os: found } : { kind: "not-found", os });
  }

  const field = (name: string) =>
    `mt-2 h-12 w-full rounded-xl border bg-surface px-4 text-text tabular-nums focus:border-brand-blue focus:outline-none ${
      errors[name] ? "border-red-500" : "border-line"
    }`;

  return (
    <div>
      <form onSubmit={handleSubmit} noValidate className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
        <label className="block">
          <span className="text-sm font-semibold">Número da OS</span>
          <input
            {...fieldProps("os")}
            type="text"
            required
            inputMode="numeric"
            pattern="[0-9]+"
            autoComplete="off"
            enterKeyHint="next"
            placeholder="Ex.: 1024"
            className={field("os")}
          />
          <FieldError name="os" message={errors.os} />
        </label>
        <label className="block">
          <span className="text-sm font-semibold">4 últimos dígitos do telefone</span>
          <input
            {...fieldProps("telefone")}
            type="tel"
            required
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            autoComplete="off"
            enterKeyHint="search"
            placeholder="Ex.: 1234"
            className={field("telefone")}
          />
          <FieldError name="telefone" message={errors.telefone} />
        </label>
        <button
          type="submit"
          disabled={state.kind === "loading"}
          className="pressable inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand-blue px-6 font-semibold text-white hover:bg-brand-blue-strong active:bg-brand-blue-strong disabled:opacity-70 sm:mt-7"
        >
          <Search className="size-4" aria-hidden />
          {state.kind === "loading" ? "Consultando…" : "Consultar"}
        </button>
      </form>

      <div aria-live="polite">
        {state.kind === "found" && <OsResult os={state.os} />}
        {(state.kind === "not-found" || state.kind === "error") && (
          <div className="mt-6 rounded-2xl border border-line bg-surface p-5 text-sm">
            <p className="font-semibold">
              {state.kind === "not-found" ? "Não encontramos essa OS." : "Não foi possível consultar agora."}
            </p>
            <p className="mt-1 text-muted">
              {state.kind === "not-found"
                ? "Confira o número da OS (está no seu comprovante) e os 4 últimos dígitos do telefone que você deixou na loja."
                : "Verifique sua internet e tente de novo, ou fale com a gente no WhatsApp."}
            </p>
            <a
              href={whatsappUrl(`Olá! Gostaria de saber o status da minha OS nº ${state.os}.`)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-11 items-center font-semibold text-accent-2 hover:underline active:opacity-70"
            >
              Consultar pelo WhatsApp →
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

/** Resultado da consulta: status atual, etapas e o recado da loja. */
function OsResult({ os }: { os: LookupResult }) {
  const st = serviceStatus[os.status];
  const step = serviceFlow.indexOf(os.status);
  const tone =
    os.status === "pronto"
      ? "border-emerald-500/40 bg-emerald-500/10"
      : os.status === "aguardando-aprovacao"
        ? "border-amber-500/40 bg-amber-500/10"
        : os.status === "sem-conserto" || os.status === "cancelado"
          ? "border-red-500/40 bg-red-500/10"
          : "border-brand-blue/40 bg-brand-blue/10";
  const warrantyUntil = os.delivered_at ? warrantyEnd(os.delivered_at, os.warranty_days) : null;

  return (
    <div className={`mt-6 rounded-2xl border p-5 text-sm ${tone}`}>
      <p className="text-muted">
        OS nº <span className="tabular-nums">{os.number}</span> · {os.device}
      </p>
      <p className="mt-1 text-xl font-bold">{st.label}</p>
      <p className="mt-1">{publicStatusText(os.status, os.warranty_days)}</p>
      {os.public_note && <p className="mt-3 rounded-xl bg-surface/70 p-3">{os.public_note}</p>}
      {os.price !== null && (
        <p className="mt-3">
          Valor do serviço: <strong className="tabular-nums">{formatPrice(Number(os.price))}</strong>
        </p>
      )}

      {step >= 0 && (
        <ol aria-label="Andamento do conserto" className="mt-4 flex gap-1">
          {serviceFlow.map((s, i) => (
            <li key={s} className="flex-1">
              <span className={`block h-1.5 rounded-full ${i <= step ? "bg-brand-orange" : "bg-text/15"}`} aria-hidden />
              <span className="sr-only">
                {serviceStatus[s].label}: {i <= step ? "concluído" : "pendente"}
              </span>
            </li>
          ))}
        </ol>
      )}

      <p className="mt-3 text-xs text-muted">
        Aberta em {formatDate(os.created_at)} · atualizada em {formatDateTime(os.updated_at)}
        {warrantyUntil && ` · garantia até ${formatDate(warrantyUntil)}`}
      </p>
      {(os.status === "aguardando-aprovacao" || os.status === "pronto") && (
        <a
          href={whatsappUrl(
            os.status === "pronto"
              ? `Olá! Vi que a OS nº ${os.number} está pronta. Posso buscar hoje?`
              : `Olá! Quero aprovar o orçamento da OS nº ${os.number}.`,
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex min-h-11 items-center font-semibold text-accent-2 hover:underline active:opacity-70"
        >
          {os.status === "pronto" ? "Combinar a retirada no WhatsApp →" : "Aprovar o orçamento no WhatsApp →"}
        </a>
      )}
    </div>
  );
}
