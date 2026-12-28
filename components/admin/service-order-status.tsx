"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { ArrowRight, CircleAlert, X } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { paymentsToSave, resolvePayments, type PayLine } from "@/lib/admin/fees";
import { moneyInput, parseMoney } from "@/lib/admin/format";
import { publicStatusText, serviceFlow, serviceStatus, serviceSteps } from "@/lib/admin/labels";
import { isInCash, paymentLinesOf } from "@/lib/admin/service-form";
import type { OrderStock } from "@/lib/admin/queries";
import { adminActions } from "@/lib/admin/store";
import type { AdminData, ServiceOrder, ServiceStatus } from "@/lib/admin/types";
import { confirmDialog } from "./dialogs";
import { PartsClosingFields, closingToSave, emptyClosing, type ClosingState } from "./parts-picker";
import { PaymentLines } from "./payment-lines";
import { PointChargeDialog, canRegisterWithoutCharge, chargesOnTerminal, useTerminals } from "./point-charge";
import { useAction } from "./use-action";
import { Field, btn, iconBtn, inputClass } from "./ui";

/* ---------- Progresso ---------- */

/** Cinco traços com a etapa atual; OS encerrada sem conserto mostra um aviso. */
export function StatusProgress({ status }: { status: ServiceStatus }) {
  if (status === "cancelado" || status === "sem-conserto") {
    return (
      <p className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        {status === "cancelado" ? "Esta OS foi cancelada." : "Esta OS foi encerrada sem conserto."} Para retomar, mude o status.
      </p>
    );
  }
  const current = serviceSteps.findIndex((s) => s.statuses.includes(status));
  const done = status === "entregue";
  const next = serviceSteps[current + 1];
  return (
    <div>
      <ol aria-label="Etapas do conserto" className="grid grid-cols-5 gap-1.5 lg:gap-2.5">
        {serviceSteps.map((s, i) => (
          <li key={s.label} aria-current={i === current ? "step" : undefined}>
            <span aria-hidden className={`block h-1 rounded-full ${i <= current ? "bg-brand-orange" : "bg-text/12"}`} />
            <span className={`mt-1.5 block text-xs max-lg:sr-only ${i === current ? "font-semibold" : "text-muted"}`}>{s.label}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 flex justify-between gap-3 text-xs text-muted lg:hidden">
        <span>{done ? "Concluída" : `Etapa ${current + 1} de ${serviceSteps.length}`}</span>
        {next && <span>Próxima: {next.label}</span>}
      </p>
    </div>
  );
}

/* ---------- Mudança de status ---------- */

/** Status em que o serviço só deveria estar com o orçamento aprovado. */
const needsApproval: ServiceStatus[] = ["aguardando-peca", "em-reparo", "pronto", "entregue"];

type PayItem = ReturnType<typeof resolvePayments>["items"][number];
type Confirmed = ReturnType<typeof paymentsToSave>;
type MachinePaid = { account: string; paymentId: string; methodId: string; amount: number };

/**
 * Janela de mudança de status. Fica montada mesmo fechada: se a entrega falhar depois de
 * cobrar na maquininha, o que já foi pago continua guardado e não é cobrado de novo.
 */
export function StatusDialog({
  so,
  data,
  stock,
  selected,
  onSelect,
  onClose,
}: {
  so: ServiceOrder;
  data: AdminData;
  stock?: OrderStock;
  /** Status escolhido; `null` = janela fechada. */
  selected: ServiceStatus | null;
  onSelect: (status: ServiceStatus) => void;
  onClose: () => void;
}) {
  const open = selected !== null;
  const choice = selected ?? so.status;
  const id = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [note, setNote] = useState("");
  const [payments, setPayments] = useState<PayLine[]>(() => paymentLinesOf(so));
  /** O que aconteceu com as peças, ao cancelar ou encerrar sem conserto. */
  const [closing, setClosing] = useState<ClosingState>(emptyClosing);
  const action = useAction();
  const { terminals } = useTerminals();
  /** Conferindo o modo da maquininha antes de entregar. */
  const [checking, setChecking] = useState(false);
  /** Formas já pagas na maquininha nesta entrega (posição da forma → pagamento). */
  const [paidOnMachine, setPaidOnMachine] = useState<Record<number, MachinePaid>>({});
  /** Cobrando na maquininha: as formas que faltam cobrar, uma de cada vez. */
  const [charging, setCharging] = useState<{ lines: number[]; pos: number; items: PayItem[]; confirmed: Confirmed; discount: number } | null>(null);
  const needsPrice = choice === "entregue" && !so.price;
  // entregar lança o valor no caixa: antes, confirma como o cliente pagou
  const paying = choice === "entregue" && so.status !== "entregue" && so.price !== undefined && !isInCash(so, data);

  // desconto dado no balcão, na hora de entregar (começa com o que já está na OS)
  const subtotal = so.subtotal ?? so.price ?? 0;
  const [discountKind, setDiscountKind] = useState<"valor" | "pct">("valor");
  const [discountText, setDiscountText] = useState(() => (so.discount ? moneyInput(so.discount) : ""));
  // a janela fica montada: se a OS foi editada (valor ou desconto), volta ao que está nela
  const priceKey = `${subtotal}|${so.discount}`;
  const [seenPrice, setSeenPrice] = useState(priceKey);
  if (seenPrice !== priceKey) {
    setSeenPrice(priceKey);
    setDiscountKind("valor");
    setDiscountText(so.discount ? moneyInput(so.discount) : "");
  }
  const typed = parseMoney(discountText) ?? 0;
  const discount = Number.isNaN(typed) ? NaN : discountKind === "pct" ? Math.round(subtotal * typed) / 100 : typed;
  const discountError = Number.isNaN(discount) ? "Desconto inválido." : discount >= subtotal ? "O desconto precisa ser menor que o valor do serviço." : "";
  const total = discountError ? (so.price ?? 0) : Math.round((subtotal - discount) * 100) / 100;

  const unrepaired = (s: ServiceStatus) => s === "sem-conserto" || s === "cancelado";
  const stockLines = stock?.parts.filter((l) => !l.returnId) ?? [];
  const asksParts = unrepaired(choice) && !unrepaired(so.status) && !isInCash(so, data) && (stockLines.length > 0 || (so.partsCost ?? 0) > 0);

  // alguma forma vai ser cobrada na maquininha ligada ao sistema
  const usesMachine = paying && payments.some((l) => chargesOnTerminal(data.paymentMethods.find((m) => m.id === l.methodId), terminals));

  /** Grava a entrega e liga as formas pagas na maquininha aos pagamentos (conferidas, com a taxa real). */
  const deliver = async (confirmed: Confirmed | undefined, paid: Record<number, MachinePaid>, discount?: number) => {
    await adminActions.setServiceStatus(so.id, choice, note.trim() || undefined, confirmed, undefined, discount);
    for (const [line, p] of Object.entries(paid)) {
      // se a conferência falhar, a forma fica "a conferir" e dá para conferir na tela da OS
      await adminActions.confirmCardMatch({ refKind: "os", refId: so.id, line: Number(line), account: p.account, paymentId: p.paymentId }).catch(() => undefined);
    }
  };

  const busy = action.pending || checking || !!charging;
  const tryClose = useEffectEvent(() => {
    if (!busy) onClose();
  });
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && tryClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;
    if (asksParts || (unrepaired(choice) && so.stockCost > 0 && !stock)) {
      if (!stock && so.stockCost > 0) return action.setError("As peças desta OS ainda não carregaram. Espere um pouco e tente de novo.");
      const result = closingToSave(closing, so, stockLines);
      if ("error" in result) return action.setError(result.error);
      void action.run(() => adminActions.setServiceStatus(so.id, choice, note.trim() || undefined, undefined, result.parts));
      return;
    }
    let confirmed: Confirmed | undefined;
    let items: PayItem[] = [];
    if (paying) {
      if (discountError) return action.setError(discountError);
      const pay = resolvePayments(payments, data.paymentMethods, total);
      if (pay.error) return action.setError(pay.error);
      if (!pay.items.length) return action.setError("Confirme a forma de pagamento.");
      confirmed = paymentsToSave(pay.items);
      items = pay.items;
    }
    if (
      so.approval === "aguardando" &&
      needsApproval.includes(choice) &&
      !(await confirmDialog({
        title: "Orçamento não aprovado",
        message: `O cliente ainda não aprovou o orçamento desta OS. Mudar para "${serviceStatus[choice].label}" mesmo assim?`,
        confirmLabel: "Mudar mesmo assim",
      }))
    ) {
      return;
    }
    // só vale o que foi pago para a mesma forma e o mesmo valor (se mudou a forma depois, cobra de novo)
    const paid = Object.fromEntries(
      Object.entries(paidOnMachine).filter(([i, p]) => items[Number(i)]?.methodId === p.methodId && items[Number(i)]?.charged === p.amount),
    );
    const toCharge = items
      .map((it, i) => i)
      .filter((i) => !paid[i] && chargesOnTerminal(data.paymentMethods.find((m) => m.id === items[i].methodId), terminals));
    if (toCharge.length) {
      action.setError("");
      setPaidOnMachine(paid);
      setCharging({ lines: toCharge, pos: 0, items, confirmed: confirmed!, discount });
      return;
    }
    // as formas que ainda não foram pagas na maquininha vão ser só registradas
    setChecking(true);
    const check = await canRegisterWithoutCharge(
      items.filter((_, i) => !paid[i]).map((it) => data.paymentMethods.find((m) => m.id === it.methodId)),
    );
    setChecking(false);
    if (!check.ok) return action.setError(check.message ?? "");
    void action.run(() => deliver(confirmed, paid, paying ? discount : undefined));
  };

  /** Uma forma foi paga na maquininha: vai para a próxima, ou grava a entrega se era a última. */
  const chargedLine = async (payment: { account: string; paymentId: string }) => {
    if (!charging) return;
    const line = charging.lines[charging.pos];
    const it = charging.items[line];
    const paid = { ...paidOnMachine, [line]: { ...payment, methodId: it.methodId, amount: it.charged } };
    setPaidOnMachine(paid);
    if (charging.pos + 1 < charging.lines.length) {
      setCharging({ ...charging, pos: charging.pos + 1 });
      return;
    }
    await deliver(charging.confirmed, paid, charging.discount);
    setCharging(null);
  };

  return (
    <div className={`fixed inset-0 z-50 items-end justify-center sm:items-center sm:p-6 ${open ? "flex" : "hidden"}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-titulo`}>
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={() => !busy && onClose()} aria-hidden />
      <div className="relative max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={`${id}-titulo`} className="text-lg font-bold">Mudar status da OS #{so.number}</h2>
          <button ref={closeRef} type="button" onClick={() => !busy && onClose()} disabled={busy} className={`${iconBtn} -my-2 -mr-2`} aria-label="Fechar">
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <form className="space-y-4" onSubmit={submit}>
          <Field label="Mudar status para">
            <select value={choice} onChange={(e) => { onSelect(e.target.value as ServiceStatus); action.setError(""); }} className={inputClass}>
              {[...serviceFlow, "sem-conserto" as const, "cancelado" as const].map((s) => (
                <option key={s} value={s}>{serviceStatus[s].label}</option>
              ))}
            </select>
          </Field>
          {asksParts && (
            <div className="rounded-xl border border-line p-4">
              <PartsClosingFields so={so} lines={stockLines} value={closing} onChange={(c) => { setClosing(c); action.setError(""); }} />
            </div>
          )}
          {paying && (
            <div className="rounded-xl border border-line p-4">
              <div className="mb-4 flex items-end gap-2">
                <Field label={`Desconto (serviço de ${formatPrice(subtotal)})`} className="min-w-0 flex-1">
                  <input
                    value={discountText}
                    onChange={(e) => { setDiscountText(e.target.value); action.setError(""); }}
                    inputMode="decimal"
                    placeholder="0"
                    autoComplete="off"
                    className={`${inputClass} tabular-nums`}
                  />
                </Field>
                <select
                  aria-label="Desconto em reais ou porcentagem"
                  value={discountKind}
                  onChange={(e) => { setDiscountKind(e.target.value as "valor" | "pct"); action.setError(""); }}
                  className={`${inputClass} w-20! px-3!`}
                >
                  <option value="valor">R$</option>
                  <option value="pct">%</option>
                </select>
              </div>
              {discountError && discountText.trim() && <p className="-mt-2 mb-3 text-sm text-red-700 dark:text-red-300">{discountError}</p>}
              <p className="mb-3 font-semibold">Como o cliente pagou {formatPrice(total)}?</p>
              <PaymentLines lines={payments} onChange={setPayments} methods={data.paymentMethods} total={total} />
              {Object.keys(paidOnMachine).length > 0 && (
                <p className="mt-3 rounded-xl bg-emerald-500/10 px-3 py-2 text-sm">
                  Já pago na maquininha: {Object.values(paidOnMachine).map((p) => formatPrice(p.amount)).join(" + ")}. Clique em {usesMachine ? "Cobrar e entregar" : "Atualizar"} para concluir a entrega.
                </p>
              )}
            </div>
          )}
          <Field label="Observação (opcional)">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: trocado conector de carga" className={inputClass} />
          </Field>
          <p className={`rounded-xl px-4 py-3 text-sm ${needsPrice ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "bg-text/5 text-muted"}`}>
            {needsPrice
              ? "Atenção: esta OS está sem valor. Informe o valor em Editar OS para ela entrar no caixa ao ser entregue."
              : `O cliente verá: “${publicStatusText(choice, so.warrantyDays)}”`}
          </p>
          {action.error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
          <button type="submit" disabled={choice === so.status || action.pending || checking} className={`${btn.primary} min-h-12! w-full`}>
            <ArrowRight className="size-4" aria-hidden /> {action.pending || checking ? "Salvando…" : usesMachine ? "Cobrar e entregar" : "Atualizar"}
          </button>
        </form>
      </div>
      {charging && (() => {
        const line = charging.lines[charging.pos];
        const it = charging.items[line];
        return (
          <PointChargeDialog
            key={`${line}-${charging.pos}`}
            methodId={it.methodId}
            optionId={it.optionId}
            optionLabel={it.label.split(" · ").slice(1).join(" · ") || it.label}
            amount={it.charged}
            description={`Sampaio Cell · OS #${so.number}`}
            onPaid={chargedLine}
            onClose={() => setCharging(null)}
          />
        );
      })()}
    </div>
  );
}
