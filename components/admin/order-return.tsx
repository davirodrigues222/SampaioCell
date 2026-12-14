"use client";

import { useEffect, useRef, useState } from "react";
import { CreditCard, Minus, Plus, Undo2, X } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { adminActions, orderTotal } from "@/lib/admin/store";
import type { Order } from "@/lib/admin/types";
import { useAction } from "./use-action";
import { alertDialog } from "./dialogs";
import { Field, btn, iconBtn, inputClass, textareaClass } from "./ui";

const reasons = ["Produto com defeito", "Cliente desistiu", "Produto errado / não serviu", "Outro motivo"] as const;
type Reason = (typeof reasons)[number];

type Line = { quantity: number; restock: boolean };

/** Estorno feito na maquininha do Mercado Pago (a devolução já vem preenchida). */
export type MachineRefund = {
  account: string;
  paymentId: string;
  /** Quanto voltou para o cartão do cliente. */
  refunded: number;
  /** Taxa que o Mercado Pago devolveu e ainda não saiu das despesas. */
  feeBack: number;
};

/** Janela para registrar a devolução de um pedido entregue. */
export function OrderReturnDialog({ order, machineRefund, onClose }: { order: Order; machineRefund?: MachineRefund; onClose: () => void }) {
  const items = order.items.filter((i) => i.id);
  const [lines, setLines] = useState<Line[]>(() => items.map((i) => ({ quantity: i.quantity, restock: true })));
  const [reason, setReason] = useState<Reason | null>(null);
  const [detail, setDetail] = useState("");
  const max = orderTotal(order);
  // estorno na maquininha: o valor devolvido é o que voltou para o cartão
  const [refund, setRefund] = useState<string | null>(() =>
    machineRefund ? Math.min(machineRefund.refunded, max).toFixed(2).replace(".", ",") : null,
  ); // null = calcula sozinho
  const action = useAction();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // desconto e acréscimo da venda são repartidos na proporção dos itens devolvidos
  const fullSubtotal = items.reduce((s, it) => s + it.price * it.quantity, 0);
  const discountFactor = fullSubtotal > 0 ? (fullSubtotal - order.discount + order.surcharge) / fullSubtotal : 1;
  const itemsValue = Math.round(items.reduce((s, it, i) => s + it.price * lines[i].quantity, 0) * discountFactor * 100) / 100;
  const refundValue = refund === null ? itemsValue : Number(refund.replace(",", "."));
  const units = lines.reduce((s, l) => s + l.quantity, 0);
  const restocked = lines.reduce((s, l) => s + (l.restock ? l.quantity : 0), 0);

  const update = (i: number, patch: Partial<Line>) => setLines((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const chooseReason = (r: Reason) => {
    setReason(r);
    // defeito: por padrão não volta para venda; os outros motivos voltam
    setLines((prev) => prev.map((l) => ({ ...l, restock: r !== "Produto com defeito" })));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason && !machineRefund) return action.setError("Escolha o motivo da devolução.");
    if (units === 0) return action.setError("Escolha pelo menos um item devolvido.");
    if (!Number.isFinite(refundValue) || refundValue < 0) return action.setError("Valor devolvido inválido.");
    if (refundValue > max) return action.setError(`O valor devolvido não pode passar de ${formatPrice(max)}.`);
    if (reason === "Outro motivo" && !detail.trim()) return action.setError("Escreva o motivo da devolução.");
    const base = reason ?? "Estorno na maquininha";
    const fullReason = reason === "Outro motivo" ? detail.trim() : detail.trim() ? `${base}: ${detail.trim()}` : base;
    const ok = await action.run(async () => {
      await adminActions.returnOrder(order.id, {
        items: items.flatMap((it, i) => (lines[i].quantity > 0 ? [{ itemId: it.id!, quantity: lines[i].quantity, restock: lines[i].restock }] : [])),
        refund: Math.round(refundValue * 100) / 100,
        reason: fullReason,
      });
      // e tira das despesas a taxa que o Mercado Pago devolveu
      if (machineRefund && machineRefund.feeBack > 0) {
        try {
          await adminActions.refundCardFee(machineRefund.account, machineRefund.paymentId);
        } catch (e) {
          await alertDialog(
            `A devolução foi registrada, mas a taxa não saiu das despesas (${e instanceof Error ? e.message : e}). Use “Tirar a taxa do caixa” na conferência da venda.`,
          );
        }
      }
    });
    if (ok) onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-stretch justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="devolucao-titulo">
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={onClose} aria-hidden />
      <form
        onSubmit={submit}
        className="relative flex h-full w-full flex-col bg-card pt-[env(safe-area-inset-top)] shadow-2xl sm:h-auto sm:max-h-[90dvh] sm:max-w-xl sm:rounded-2xl sm:pt-0"
      >
        <div className="flex items-center justify-between border-b border-line p-4">
          <h2 id="devolucao-titulo" className="text-lg font-bold">Devolução do pedido #{order.number}</h2>
          <button ref={closeRef} type="button" onClick={onClose} className={`${iconBtn} -mr-2`} aria-label="Fechar sem devolver">
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {machineRefund && (
            <div className="flex gap-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm">
              <CreditCard className="mt-0.5 size-5 shrink-0 text-red-700 dark:text-red-300" aria-hidden />
              <p>
                <strong>A maquininha devolveu {formatPrice(machineRefund.refunded)} para o cartão do cliente.</strong> Confira abaixo o que voltou
                e confirme: a devolução sai do caixa, os produtos voltam ao estoque
                {machineRefund.feeBack > 0 && (
                  <>
                    {" "}e a taxa de <strong className="tabular-nums">{formatPrice(machineRefund.feeBack)}</strong> que o Mercado Pago devolveu sai das despesas
                  </>
                )}
                , tudo de uma vez.
              </p>
            </div>
          )}

          <div>
            <p id="motivo-label" className="mb-1.5 text-sm font-semibold">Motivo{machineRefund ? " (opcional)" : ""}</p>
            <div role="group" aria-labelledby="motivo-label" className="flex flex-wrap gap-2">
              {reasons.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={reason === r}
                  onClick={() => chooseReason(r)}
                  className={`pressable inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm font-semibold ${
                    reason === r ? "border-transparent bg-text text-surface" : "border-line hover:bg-text/5"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <Field label={reason === "Outro motivo" ? "Qual o motivo?" : "Detalhes (opcional)"} className={reason ? "" : "hidden"}>
            <textarea value={detail} onChange={(e) => setDetail(e.target.value)} className={`${textareaClass} min-h-20`} placeholder="Ex.: tela veio riscada" />
          </Field>

          <div>
            <p className="mb-2 text-sm font-semibold">O que o cliente devolveu?</p>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {items.map((it, i) => {
                const l = lines[i];
                return (
                  <li key={it.id} className={`space-y-2 p-3 ${l.quantity === 0 ? "opacity-60" : ""}`}>
                    <div className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{it.name}</span>
                        <span className="text-sm text-muted tabular-nums">Comprou {it.quantity} × {formatPrice(it.price)}</span>
                      </span>
                      <span className="inline-flex items-center rounded-full border border-line">
                        <button type="button" className={iconBtn} aria-label={`Devolver menos ${it.name}`} disabled={l.quantity === 0} onClick={() => update(i, { quantity: l.quantity - 1 })}>
                          <Minus className="size-4" aria-hidden />
                        </button>
                        <span className="w-6 text-center font-semibold tabular-nums" aria-live="polite">{l.quantity}</span>
                        <button type="button" className={iconBtn} aria-label={`Devolver mais ${it.name}`} disabled={l.quantity >= it.quantity} onClick={() => update(i, { quantity: l.quantity + 1 })}>
                          <Plus className="size-4" aria-hidden />
                        </button>
                      </span>
                    </div>
                    {l.quantity > 0 && (
                      <label className="flex min-h-11 items-center gap-3 text-sm">
                        <input type="checkbox" checked={l.restock} onChange={(e) => update(i, { restock: e.target.checked })} className="size-5 accent-brand-orange" />
                        <span>
                          <span className="font-semibold">Volta para o estoque</span>
                          <span className="block text-muted">{l.restock ? "Produto em bom estado, pode vender de novo." : "Com defeito: não volta para a venda."}</span>
                        </span>
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <Field
            label="Valor devolvido ao cliente"
            hint={`Sai do caixa como "Devolução". Coloque 0 se for só troca, sem dinheiro de volta.${order.shipping ? ` O frete (${formatPrice(order.shipping)}) não entra na conta; some se for devolver.` : ""}${order.fee && !machineRefund ? " A taxa da maquininha só volta se o estorno for feito na própria maquininha do Mercado Pago (o sistema avisa e tira a taxa sozinho)." : ""}`}
          >
            <input
              inputMode="decimal"
              value={refund ?? itemsValue.toFixed(2).replace(".", ",")}
              onChange={(e) => setRefund(e.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
        </div>

        <div className="space-y-3 border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <p className="text-sm text-muted">
            {units} {units === 1 ? "item devolvido" : "itens devolvidos"} · {restocked} {restocked === 1 ? "volta" : "voltam"} para o estoque
          </p>
          {action.error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={`${btn.secondary} flex-1 sm:flex-none`}>Voltar</button>
            <button type="submit" disabled={action.pending || units === 0} className={`${btn.primary} flex-1`}>
              <Undo2 className="size-4" aria-hidden />
              {action.pending ? "Registrando…" : machineRefund ? "Registrar a devolução" : "Confirmar devolução"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
