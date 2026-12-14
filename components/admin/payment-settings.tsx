"use client";

import { useEffect, useRef, useState } from "react";
import { Banknote, CreditCard, Pencil, Plus, QrCode, Trash2, Wallet, X, type LucideIcon } from "lucide-react";
import { machineAccounts } from "@/app/admin/maquininha/actions";
import { describeFee } from "@/lib/admin/fees";
import { paymentKind } from "@/lib/admin/labels";
import { adminActions, useAdminData } from "@/lib/admin/store";
import type { PaymentKind, PaymentSetting } from "@/lib/admin/types";
import { useAction } from "./use-action";
import { confirmDialog } from "./dialogs";
import { Card, EmptyState, Field, btn, iconBtn, inputClass } from "./ui";

const kindIcon: Record<PaymentKind, LucideIcon> = { dinheiro: Banknote, pix: QrCode, cartao: CreditCard, outro: Wallet };

function summary(m: PaymentSetting) {
  if (m.options.length === 1) return describeFee(m.options[0]);
  const pcts = m.options.map((o) => o.percent);
  const fmt = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
  const min = Math.min(...pcts);
  const max = Math.max(...pcts);
  return `${m.options.length} opções · ${min === max ? fmt(min) : `de ${fmt(min)} a ${fmt(max)}`}`;
}

/** Lista das formas de pagamento em Configurações. */
export function PaymentSettings() {
  const data = useAdminData();
  const [editing, setEditing] = useState<PaymentSetting | "nova" | null>(null);
  if (!data) return null;

  return (
    <Card
      title="Formas de pagamento"
      action={
        <button type="button" onClick={() => setEditing("nova")} className={`${btn.secondary} min-h-10! px-3.5! text-sm`}>
          <Plus className="size-4" aria-hidden /> Nova
        </button>
      }
    >
      <p className="border-b border-line px-4 py-3 text-sm text-muted md:px-5">
        Cadastre a sua maquininha com as taxas de cada opção (débito, crédito, parcelado). Na venda, a taxa sai do caixa sozinha como
        “Taxas de cartão”, e o Financeiro mostra o que realmente entrou.
      </p>
      {data.paymentMethods.length ? (
        <ul className="divide-y divide-line">
          {data.paymentMethods.map((m) => {
            const Icon = kindIcon[m.kind];
            return (
              <li key={m.id}>
                <button type="button" onClick={() => setEditing(m)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left hover:bg-text/3 md:px-5">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-text/5">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{m.name}</span>
                    <span className="block truncate text-sm text-muted">{summary(m)}</span>
                  </span>
                  <Pencil className="size-4 shrink-0 text-muted" aria-label="Editar" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={CreditCard} title="Nenhuma forma cadastrada" text="Toque em Nova para cadastrar Pix, dinheiro ou a sua maquininha." />
      )}
      {editing && <PaymentEditor method={editing === "nova" ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

/* ---------- Editor ---------- */

type Row = { id: string; label: string; percent: string; fixed: string };

const toText = (v: number) => (v ? String(v).replace(".", ",") : "");
const parseNum = (s: string) => (s.trim() ? Number(s.replace(",", ".")) : 0);
const newId = () => Math.random().toString(36).slice(2, 10);

/** Modelo de maquininha: débito, crédito à vista e parcelado de 2x a 12x (taxas em branco). */
function cardTemplate(current: Row[]): Row[] {
  const labels = ["Débito", "Crédito à vista", ...Array.from({ length: 11 }, (_, i) => `Crédito ${i + 2}x`)];
  return labels.map((label) => {
    const existing = current.find((r) => r.label.trim().toLowerCase() === label.toLowerCase());
    return existing ?? { id: newId(), label, percent: "", fixed: "" };
  });
}

function PaymentEditor({ method, onClose }: { method: PaymentSetting | null; onClose: () => void }) {
  const [name, setName] = useState(method?.name ?? "");
  const [kind, setKind] = useState<PaymentKind>(method?.kind ?? "cartao");
  const [mpAccount, setMpAccount] = useState(method?.mpAccount ?? "");
  // contas do Mercado Pago com token no servidor (vazio = não há conferência configurada)
  const [accounts, setAccounts] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>(() =>
    method
      ? method.options.map((o) => ({ id: o.id, label: o.label, percent: toText(o.percent), fixed: toText(o.fixed) }))
      : cardTemplate([]),
  );
  const action = useAction();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let alive = true;
    machineAccounts()
      .then((list) => alive && setAccounts(list))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const update = (id: string, patch: Partial<Row>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const chooseKind = (k: PaymentKind) => {
    setKind(k);
    // forma nova: já sugere as opções certas para o tipo
    if (!method && (k === "dinheiro" || k === "pix")) setRows([{ id: "unico", label: "À vista", percent: "", fixed: "" }]);
    if (!method && k === "cartao") setRows(cardTemplate([]));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return action.setError("Dê um nome, ex.: Maquininha Stone.");
    if (!rows.length) return action.setError("Adicione pelo menos uma opção.");
    const labels = rows.map((r) => r.label.trim().toLowerCase());
    if (labels.some((l) => !l)) return action.setError("Toda opção precisa de um nome (ex.: Débito).");
    if (new Set(labels).size !== labels.length) return action.setError("Há opções com o mesmo nome.");
    const options = rows.map((r) => ({ id: r.id, label: r.label.trim(), percent: parseNum(r.percent), fixed: parseNum(r.fixed) }));
    const bad = options.find((o) => !Number.isFinite(o.percent) || o.percent < 0 || o.percent >= 100 || !Number.isFinite(o.fixed) || o.fixed < 0);
    if (bad) return action.setError(`Taxa inválida em "${bad.label}". Use só números, ex.: 3,15.`);
    const ok = await action.run(() => adminActions.savePaymentMethod({ id: method?.id, name, kind, options, mpAccount: accounts.length ? mpAccount : undefined }));
    if (ok) onClose();
  };

  const remove = async () => {
    if (!method) return;
    const sure = await confirmDialog({
      title: `Apagar "${method.name}"?`,
      message: "As vendas antigas continuam mostrando essa forma de pagamento.",
      confirmLabel: "Apagar",
      danger: true,
    });
    if (!sure) return;
    const ok = await action.run(() => adminActions.deletePaymentMethod(method.id));
    if (ok) onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-stretch justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="forma-titulo">
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={onClose} aria-hidden />
      <form
        onSubmit={submit}
        className="relative flex h-full w-full flex-col bg-card pt-[env(safe-area-inset-top)] shadow-2xl sm:h-auto sm:max-h-[90dvh] sm:max-w-xl sm:rounded-2xl sm:pt-0"
      >
        <div className="flex items-center justify-between border-b border-line p-4">
          <h2 id="forma-titulo" className="text-lg font-bold">{method ? "Editar forma de pagamento" : "Nova forma de pagamento"}</h2>
          <button ref={closeRef} type="button" onClick={onClose} className={`${iconBtn} -mr-2`} aria-label="Fechar sem salvar">
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          <div>
            <p id="tipo-label" className="mb-1.5 text-sm font-semibold">Tipo</p>
            <div role="group" aria-labelledby="tipo-label" className="grid grid-cols-2 gap-2">
              {(Object.keys(paymentKind) as PaymentKind[]).map((k) => {
                const Icon = kindIcon[k];
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={kind === k}
                    onClick={() => chooseKind(k)}
                    className={`pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-2 text-sm font-semibold ${kind === k ? "border-transparent bg-text text-surface" : "border-line hover:bg-text/5"}`}
                  >
                    <Icon className="size-4" aria-hidden /> {paymentKind[k]}
                  </button>
                );
              })}
            </div>
          </div>

          <Field label="Nome" hint="É o que aparece na hora da venda.">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "cartao" ? "Ex.: Maquininha Stone" : "Ex.: Pix"} autoComplete="off" className={inputClass} />
          </Field>

          {kind === "cartao" && accounts.length > 0 && (
            <Field label="Conta do Mercado Pago" hint="Para conferir as vendas desta maquininha com o que caiu na conta.">
              <select value={mpAccount} onChange={(e) => setMpAccount(e.target.value)} className={inputClass}>
                <option value="">Não conferir (outra operadora)</option>
                {[...new Set([...accounts, ...(mpAccount ? [mpAccount] : [])])].map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </Field>
          )}

          <div>
            <p className="text-sm font-semibold">Taxas</p>
            <p className="mb-2 text-xs text-muted">
              Copie do app ou do contrato da maquininha. Deixe em branco o que não tem taxa. “Fixo” é um valor em reais cobrado por venda, se houver.
            </p>
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={r.id} className="grid grid-cols-[1fr_4.75rem_4.5rem_2.75rem] items-center gap-1.5 sm:grid-cols-[1fr_5.5rem_5.5rem_auto] sm:gap-2">
                  <input value={r.label} onChange={(e) => update(r.id, { label: e.target.value })} aria-label="Nome da opção" placeholder="Ex.: Débito" className={`${inputClass} min-w-0 px-3!`} />
                  <span className="relative">
                    <input value={r.percent} onChange={(e) => update(r.id, { percent: e.target.value })} inputMode="decimal" aria-label={`Taxa em % — ${r.label}`} placeholder="0" className={`${inputClass} pr-7! pl-2.5! tabular-nums`} />
                    <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm text-muted">%</span>
                  </span>
                  <span className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted">R$</span>
                    <input value={r.fixed} onChange={(e) => update(r.id, { fixed: e.target.value })} inputMode="decimal" aria-label={`Valor fixo em reais — ${r.label}`} placeholder="fixo" className={`${inputClass} pr-1.5! pl-7! tabular-nums`} />
                  </span>
                  <button type="button" onClick={() => setRows((p) => p.filter((x) => x.id !== r.id))} className={`${iconBtn} -mx-1 text-muted`} aria-label={`Tirar ${r.label || "opção"}`}>
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => setRows((p) => [...p, { id: newId(), label: "", percent: "", fixed: "" }])} className={`${btn.secondary} min-h-10! px-3.5! text-sm`}>
                <Plus className="size-4" aria-hidden /> Adicionar opção
              </button>
              {kind === "cartao" && (
                <button type="button" onClick={() => setRows((p) => cardTemplate(p))} className={`${btn.ghost} min-h-10! px-3.5! text-sm`}>
                  Completar débito, crédito e 2x a 12x
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-3 border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {action.error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
          <div className="flex gap-2">
            {method && (
              <button type="button" onClick={remove} disabled={action.pending} className={btn.danger} aria-label={`Apagar ${method.name}`}>
                <Trash2 className="size-4" aria-hidden />
                <span className="max-sm:sr-only">Apagar</span>
              </button>
            )}
            <button type="submit" disabled={action.pending} className={`${btn.primary} flex-1`}>
              {action.pending ? "Salvando…" : "Salvar"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
