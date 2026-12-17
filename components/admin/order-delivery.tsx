"use client";

import { useEffect, useState } from "react";
import { Bike, ExternalLink, RefreshCw, X } from "lucide-react";
import { callCourier, cancelCourier, checkCourier, courierPrice, refreshDelivery } from "@/app/admin/vendas/actions";
import { fetchOrderDelivery, useRemote } from "@/lib/admin/queries";
import { reloadAdminData } from "@/lib/admin/store";
import type { Tone } from "@/lib/admin/labels";
import type { Order } from "@/lib/admin/types";
import { addressText, isDeliveryActive, type DeliveryStatus } from "@/lib/delivery";
import { formatPrice } from "@/lib/format";
import { confirmDialog } from "./dialogs";
import { Badge, Card, LoadFailed, btn } from "./ui";
import { useAction } from "./use-action";

const statusInfo: Record<DeliveryStatus, { label: string; tone: Tone }> = {
  aguardando: { label: "Falta chamar", tone: "warning" },
  pedindo: { label: "Sem resposta", tone: "warning" },
  procurando: { label: "Procurando entregador", tone: "info" },
  buscando: { label: "Vindo buscar", tone: "info" },
  coletado: { label: "Pacote coletado", tone: "info" },
  "a-caminho": { label: "A caminho do cliente", tone: "info" },
  entregue: { label: "Entregue", tone: "success" },
  cancelada: { label: "Entrega cancelada", tone: "danger" },
  devolvida: { label: "Voltou para a loja", tone: "danger" },
};

const orThrow = (r: object) => {
  if ("error" in r) throw new Error(String(r.error));
};

/** Entrega paga no site: endereço, entregador e andamento. Só aparece em pedido com entrega. */
export function OrderDelivery({ order }: { order: Order }) {
  const { value: d, error } = useRemote(`entrega-${order.id}`, () => fetchOrderDelivery(order.id));
  const [busy, setBusy] = useState("");
  const { run, error: actionError } = useAction();
  const active = !!d && isDeliveryActive(d.status);

  // com o entregador em andamento, confere sozinho a cada 20 segundos
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const r = await refreshDelivery(order.id).catch(() => null);
      if (r && "ok" in r) await reloadAdminData();
    }, 20_000);
    return () => clearInterval(timer);
  }, [active, order.id]);

  // a taxa do cancelamento é acertada no servidor alguns segundos depois
  const settling = d?.status === "cancelada" && d.cost > 0;
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(reloadAdminData, 25_000);
    return () => clearTimeout(timer);
  }, [settling]);

  if (error) return <LoadFailed message={error} />;
  if (!d) return null;

  const act = async (name: string, fn: () => Promise<object>) => {
    setBusy(name);
    await run(async () => {
      try {
        orThrow(await fn());
      } finally {
        await reloadAdminData();
      }
    });
    setBusy("");
  };

  async function call() {
    setBusy("chamar");
    let price: { fee: number; minutes: number } | null = null;
    await run(async () => {
      const r = await courierPrice(order.id);
      orThrow(r);
      price = r as { fee: number; minutes: number };
    });
    setBusy("");
    if (!price) return;
    const { fee, minutes } = price as { fee: number; minutes: number };
    const diff = fee - order.shipping;
    const ok = await confirmDialog({
      title: "Chamar o entregador agora?",
      message: [
        `A Uber cobra ${formatPrice(fee)}. O cliente pagou ${formatPrice(order.shipping)} de frete.`,
        diff > 0.004 && `A diferença de ${formatPrice(diff)} sai da loja.`,
        `Deixe o pacote pronto: a entrega leva cerca de ${minutes} min, contando a busca.`,
      ]
        .filter(Boolean)
        .join("\n"),
      confirmLabel: "Chamar entregador",
      cancelLabel: "Voltar",
    });
    if (ok) await act("chamar", () => callCourier(order.id, fee));
  }

  async function cancel() {
    const ok = await confirmDialog({
      title: "Cancelar a entrega?",
      message: "O entregador é dispensado, e a Uber pode cobrar uma taxa se ele já estiver vindo. O pedido continua aberto.",
      confirmLabel: "Cancelar a entrega",
      cancelLabel: "Voltar",
      danger: true,
    });
    if (ok) await act("cancelar", () => cancelCourier(order.id));
  }

  const closed = ["entregue", "cancelado", "devolvido"].includes(order.status);
  const canCall = ["aguardando", "cancelada", "devolvida"].includes(d.status) && !closed;
  const info = statusInfo[d.status];

  return (
    <Card title="Entrega" action={closed && d.status === "aguardando" ? undefined : <Badge tone={info.tone}>{info.label}</Badge>}>
      <div className="space-y-3 px-4 py-3 text-sm md:px-5">
        <p>{addressText(d.address)}</p>
        <dl className="space-y-1 rounded-xl bg-text/5 px-3 py-2">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{order.paid ? "Frete pago pelo cliente" : "Frete"}</dt>
            <dd className="tabular-nums">{formatPrice(order.shipping)}</dd>
          </div>
          {d.cost > 0 && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">A Uber cobrou{d.live ? "" : " (teste)"}</dt>
              <dd className="tabular-nums">{formatPrice(d.cost)}</dd>
            </div>
          )}
          {d.courier && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Entregador</dt>
              <dd className="text-right">{d.courier}</dd>
            </div>
          )}
        </dl>

        {d.trackingUrl && (active || d.status === "entregue") && (
          <a href={d.trackingUrl} target="_blank" rel="noopener noreferrer" className={`${btn.secondary} w-full`}>
            <ExternalLink className="size-4" aria-hidden /> Acompanhar no mapa
          </a>
        )}
        {canCall &&
          (order.paid ? (
            <button type="button" className={`${btn.primary} w-full`} disabled={!!busy} onClick={call}>
              <Bike className="size-4" aria-hidden /> {busy ? "Aguarde…" : d.status === "aguardando" ? "Chamar entregador" : "Chamar outro entregador"}
            </button>
          ) : (
            <p className="text-muted">O botão de chamar o entregador aparece quando o cliente pagar.</p>
          ))}
        {d.status === "pedindo" && (
          <button type="button" className={`${btn.primary} w-full`} disabled={!!busy} onClick={() => act("chamar", () => checkCourier(order.id))}>
            <RefreshCw className="size-4" aria-hidden /> {busy ? "Aguarde…" : "Conferir a chamada"}
          </button>
        )}
        {active && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${btn.secondary} flex-1`} disabled={!!busy} onClick={() => act("atualizar", () => refreshDelivery(order.id))}>
              <RefreshCw className="size-4" aria-hidden /> {busy === "atualizar" ? "Conferindo…" : "Atualizar"}
            </button>
            {(d.status === "procurando" || d.status === "buscando") && (
              <button type="button" className={`${btn.danger} flex-1`} disabled={!!busy} onClick={cancel}>
                <X className="size-4" aria-hidden /> {busy === "cancelar" ? "Cancelando…" : "Cancelar"}
              </button>
            )}
          </div>
        )}
        {active && order.status === "cancelado" && (
          <p role="alert" className="font-medium text-red-700 dark:text-red-300">O pedido foi cancelado, mas o entregador ainda está em andamento.</p>
        )}
        {actionError && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{actionError}</p>}
      </div>
    </Card>
  );
}
