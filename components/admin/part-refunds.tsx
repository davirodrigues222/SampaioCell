"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, Undo2 } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { dayKey, formatDay, moneyInput, parseMoney } from "@/lib/admin/format";
import { fetchPartRefunds, useDebounced, useRemote, type RefundFilter } from "@/lib/admin/queries";
import { adminActions, useAdminData } from "@/lib/admin/store";
import type { PartRefund } from "@/lib/admin/types";
import { confirmDialog } from "./dialogs";
import { SearchBox } from "./orders";
import { useAction } from "./use-action";
import { AdminLoading, Badge, Card, EmptyState, Field, FilterPills, ListFooter, LoadFailed, PageTitle, btn, inputClass } from "./ui";

const PAGE = 40;
const filters: { value: RefundFilter; label: string }[] = [
  { value: "aguardando", label: "Aguardando" },
  { value: "recebidas", label: "Recebidas" },
  { value: "todas", label: "Todas" },
];

/** Peças devolvidas a fornecedores e o reembolso de cada uma. */
export function PartRefundsPage() {
  return <PartRefundsList key={useRouter().bfcacheId} />;
}

function PartRefundsList() {
  const ready = !!useAdminData();
  const [filter, setFilter] = useState<RefundFilter>("aguardando");
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const search = useDebounced(text);
  const query = { filter, search, limit };
  const { value: result, error, loading } = useRemote(JSON.stringify(query), () => fetchPartRefunds(query));
  if (!ready) return <AdminLoading />;

  return (
    <>
      <PageTitle
        title="Devoluções a fornecedores"
        back={{ href: "/admin/assistencia/pecas", label: "Peças" }}
        description={result?.pending ? `${formatPrice(result.pending)} para receber dos fornecedores.` : "Peças de OS que não foram consertadas e voltaram para o fornecedor."}
      />
      <div className="mb-4 space-y-3">
        <SearchBox value={text} onChange={(t) => { setText(t); setLimit(PAGE); }} placeholder="Buscar por OS, fornecedor, cliente ou aparelho" />
        <FilterPills label="Filtrar devoluções" options={filters.map((f) => ({ ...f, count: result?.counts[f.value] }))} value={filter} onChange={(f) => { setFilter(f); setLimit(PAGE); }} />
      </div>
      {error && <LoadFailed message={error} className="mb-4" />}
      {(result || !error) && (
        <Card>
          {!result ? (
            <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Buscando as devoluções…</p>
          ) : result.items.length ? (
            <>
              <ul className={`divide-y divide-line ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
                {result.items.map((r) => (
                  <RefundRow key={r.id} r={r} title={<Link href={`/admin/os/${r.orderId}`} className="hover:underline">OS #{r.number} · {r.device}</Link>} />
                ))}
              </ul>
              <ListFooter shown={result.items.length} total={result.total} loading={loading} onMore={() => setLimit((l) => l + PAGE)} />
            </>
          ) : (
            <EmptyState icon={Undo2} title="Nenhuma devolução aqui" text="Ao cancelar uma OS com peça comprada, escolha “Devolvi ao fornecedor”." />
          )}
        </Card>
      )}
    </>
  );
}

/** Uma devolução, com receber e desfazer. Serve para a lista e para a tela da OS. */
export function RefundRow({ r, title }: { r: PartRefund; title?: React.ReactNode }) {
  const [receiving, setReceiving] = useState(false);
  const [amount, setAmount] = useState(() => moneyInput(r.amount));
  const action = useAction();

  const receive = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseMoney(amount);
    if (value === undefined || !(value >= 0)) return action.setError("Informe quanto o fornecedor devolveu (0 se não devolveu nada).");
    if (await action.run(() => adminActions.settlePartRefund(r.id, value))) setReceiving(false);
  };
  const undo = async () => {
    const sure = await confirmDialog(
      r.refundedOn
        ? { title: "Desfazer o recebimento?", message: r.amount > 0 ? `A entrada de ${formatPrice(r.amount)} sai do caixa da assistência.` : "A devolução volta para “aguardando”.", confirmLabel: "Desfazer", danger: true }
        : { title: "Desfazer a devolução?", message: `O custo de ${formatPrice(r.cost)} volta para a OS.`, confirmLabel: "Desfazer", danger: true },
    );
    if (sure) await action.run(() => adminActions.undoPartRefund(r.id));
  };

  return (
    <li className="space-y-2 px-4 py-4 text-sm md:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{title ?? r.supplier ?? "Fornecedor não informado"}</p>
        {r.refundedOn ? (
          <Badge tone={r.amount > 0 ? "success" : "neutral"}>{r.amount > 0 ? `Recebido em ${formatDay(r.refundedOn)}` : "Não reembolsado"}</Badge>
        ) : (
          <Badge tone="warning">Aguardando reembolso</Badge>
        )}
      </div>
      <p className="text-muted">
        {title && `${r.supplier ?? "Fornecedor não informado"} · `}custou {formatPrice(r.cost)} · {r.refundedOn ? "devolveu" : "a receber"} {formatPrice(r.amount)} · devolvida em {formatDay(dayKey(r.createdAt))}
      </p>
      {receiving ? (
        <form onSubmit={receive} noValidate className="flex flex-wrap items-end gap-2">
          <Field label="Quanto voltou (R$)" hint="Entra no caixa hoje. 0 = não devolveu nada." className="basis-48">
            <input value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus inputMode="decimal" autoComplete="off" className={`${inputClass} tabular-nums`} />
          </Field>
          <div className="flex gap-2 pb-5">
            <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Confirmar"}</button>
            <button type="button" onClick={() => setReceiving(false)} className={btn.ghost}>Cancelar</button>
          </div>
        </form>
      ) : (
        <div className="-ml-3 flex flex-wrap gap-1">
          {!r.refundedOn && (
            <button type="button" onClick={() => setReceiving(true)} className={`${btn.ghost} px-3!`}>
              <CircleCheck className="size-4" aria-hidden /> Recebi o dinheiro
            </button>
          )}
          <button type="button" onClick={undo} disabled={action.pending} className={`${btn.ghost} px-3!`}>
            <Undo2 className="size-4" aria-hidden /> {r.refundedOn ? "Desfazer recebimento" : "Desfazer devolução"}
          </button>
        </div>
      )}
      {action.error && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{action.error}</p>}
    </li>
  );
}
