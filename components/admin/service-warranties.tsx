"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CircleCheck, Pencil, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { warrantyEnd } from "@/lib/warranty";
import { dayKey, formatDay, moneyInput, parseMoney } from "@/lib/admin/format";
import type { Tone } from "@/lib/admin/labels";
import { fetchWarranties, useDebounced, useRemote, type OrderStock, type WarrantyFilter, type WarrantySummary } from "@/lib/admin/queries";
import { adminActions, useAdminData } from "@/lib/admin/store";
import type { PartLine, ServiceOrder, ServiceReturn } from "@/lib/admin/types";
import { confirmDialog } from "./dialogs";
import { SearchBox } from "./orders";
import { PartsPicker } from "./parts-picker";
import { useAction } from "./use-action";
import { AdminLoading, Badge, Card, ChoiceGroup, EmptyState, Field, FilterPills, ListFooter, LoadFailed, PageTitle, btn, inputClass, textareaClass } from "./ui";

const PAGE = 40;
const SOON = 15;

const filters: { value: WarrantyFilter; label: string }[] = [
  { value: "vigentes", label: "Vigentes" },
  { value: "a-vencer", label: `A vencer em ${SOON} dias` },
  { value: "retorno", label: "Com retorno em andamento" },
  { value: "vencidas", label: "Vencidas" },
  { value: "todas", label: "Todas" },
];

/** Dias que faltam em texto e cor. 0 = hoje é o último dia. */
function remaining(days: number): { text: string; tone: Tone } {
  if (days < 0) return { text: days === -1 ? "Venceu ontem" : `Venceu há ${-days} dias`, tone: "neutral" };
  if (days === 0) return { text: "Último dia", tone: "warning" };
  return { text: days === 1 ? "Falta 1 dia" : `Faltam ${days} dias`, tone: days <= SOON ? "warning" : "success" };
}

/* ---------- Lista ---------- */

export function WarrantiesPage() {
  // entrar pelo menu abre a tela limpa; "voltar" mantém como estava
  return <WarrantiesList key={`${useRouter().bfcacheId}?${useSearchParams()}`} />;
}

function WarrantiesList() {
  const params = useSearchParams();
  const ready = !!useAdminData();
  const [filter, setFilter] = useState<WarrantyFilter>(() => filters.find((f) => f.value === params.get("filtro"))?.value ?? "vigentes");
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(PAGE);
  /** OS em que um retorno está sendo registrado. */
  const [registering, setRegistering] = useState<string | null>(null);
  const search = useDebounced(text);
  const query = { filter, search, limit };
  const { value: result, error, loading } = useRemote(JSON.stringify(query), () => fetchWarranties(query));
  if (!ready) return <AdminLoading />;

  return (
    <>
      <PageTitle title="Garantias" description="OS entregues e quanto falta da garantia, contada do dia da entrega." />
      <div className="mb-4 space-y-3">
        <SearchBox value={text} onChange={(t) => { setText(t); setLimit(PAGE); }} placeholder="Buscar por nº, cliente, telefone ou aparelho" />
        <FilterPills
          label="Filtrar garantias"
          options={filters.map((f) => ({ ...f, count: result?.counts[f.value] }))}
          value={filter}
          onChange={(f) => { setFilter(f); setLimit(PAGE); }}
        />
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      {(result || !error) && (
        <Card>
          {!result ? (
            <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Buscando as garantias…</p>
          ) : result.items.length ? (
            <>
              <ul className={`divide-y divide-line ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
                {result.items.map((w) => (
                  <WarrantyRow key={w.id} w={w} registering={registering === w.id} onRegister={setRegistering} />
                ))}
              </ul>
              <ListFooter shown={result.items.length} total={result.total} loading={loading} onMore={() => setLimit((l) => l + PAGE)} />
            </>
          ) : (
            <EmptyState icon={ShieldCheck} title="Nenhuma garantia aqui" text={search ? "Mude o filtro ou a busca." : "As OS entram nesta lista quando são entregues."} />
          )}
        </Card>
      )}
    </>
  );
}

function WarrantyRow({ w, registering, onRegister }: { w: WarrantySummary; registering: boolean; onRegister: (id: string | null) => void }) {
  const left = remaining(w.daysLeft);
  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-3 pr-4 hover:bg-text/3 max-sm:pb-3 md:pr-5">
        <Link href={`/admin/os/${w.id}`} className="min-w-0 flex-1 basis-64 px-4 py-3 md:pl-5">
          <p className="truncate font-semibold">
            <span className="text-muted tabular-nums">#{w.number}</span> {w.device}
          </p>
          <p className="truncate text-sm text-muted">{w.customer} · {w.problem}</p>
          <p className="text-xs text-muted">
            {w.deliveredAt && `Entregue ${formatDay(dayKey(w.deliveredAt))} · `}garantia até {formatDay(w.endsOn)}
          </p>
          {w.returns > 0 && (
            <p className="text-xs font-semibold">
              {w.returns === 1 ? "1 retorno" : `${w.returns} retornos`}
              {w.returnsCost > 0 && ` · custo ${formatPrice(w.returnsCost)}`}
              {w.openReturns > 0 && <span className="text-accent"> · em andamento</span>}
            </p>
          )}
        </Link>
        <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between max-sm:pl-4">
          <Badge tone={left.tone}>{left.text}</Badge>
          {w.daysLeft >= 0 && !registering && (
            <button type="button" onClick={() => onRegister(w.id)} className={`${btn.secondary} px-4!`}>
              <RotateCcw className="size-4" aria-hidden /> Registrar retorno
            </button>
          )}
        </div>
      </div>
      {registering && w.deliveredAt && (
        <div className="border-t border-line bg-text/3">
          <ReturnForm orderId={w.id} deliveredOn={dayKey(w.deliveredAt)} endsOn={w.endsOn} lines={[]} onClose={() => onRegister(null)} />
        </div>
      )}
    </li>
  );
}

/* ---------- Registrar / editar ---------- */

/** `lines` vazio: não deu para carregar as peças do estoque; ficam como estão. */
function ReturnForm({ orderId, deliveredOn, endsOn, current, lines, onClose }: { orderId: string; deliveredOn: string; endsOn: string; current?: ServiceReturn; lines?: PartLine[]; onClose: () => void }) {
  const today = dayKey(new Date());
  const lastDay = endsOn < today ? endsOn : today;
  const [v, setV] = useState({
    returnedOn: current?.returnedOn ?? lastDay,
    problem: current?.problem ?? "",
    part: current?.part ?? "",
    cost: current?.partCost ? moneyInput(current.partCost) : "",
    shipping: current?.partShipping ? moneyInput(current.partShipping) : "",
    status: current?.resolvedOn ? "resolvido" : "andamento",
    resolvedOn: current?.resolvedOn ?? today,
    parts: lines,
  });
  const action = useAction();
  const set = (patch: Partial<typeof v>) => setV((p) => ({ ...p, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const partCost = parseMoney(v.cost) ?? 0;
    const partShipping = parseMoney(v.shipping) ?? 0;
    const dateChanged = v.returnedOn !== current?.returnedOn;
    if (!v.returnedOn) return action.setError("Informe a data do retorno.");
    if (dateChanged && v.returnedOn > today) return action.setError("A data do retorno não pode ser no futuro.");
    if (dateChanged && v.returnedOn < deliveredOn) return action.setError(`O aparelho foi entregue em ${formatDay(deliveredOn)}: o retorno não pode ser antes.`);
    if (dateChanged && v.returnedOn > endsOn) return action.setError(`A garantia desta OS terminou em ${formatDay(endsOn)}.`);
    if (!v.problem.trim()) return action.setError("Descreva o defeito apresentado.");
    if (!(partCost >= 0) || !(partShipping >= 0)) return action.setError("Confira o custo e o frete.");
    const resolved = v.status === "resolvido";
    if (resolved && !v.resolvedOn) return action.setError("Informe quando foi resolvido.");
    if (resolved && (v.resolvedOn < v.returnedOn || v.resolvedOn > today)) return action.setError("A data em que foi resolvido precisa ficar entre o retorno e hoje.");
    const saved = await action.run(() =>
      adminActions.saveServiceReturn({
        id: current?.id,
        orderId,
        returnedOn: v.returnedOn,
        problem: v.problem,
        part: v.part,
        partCost,
        partShipping,
        resolvedOn: resolved ? v.resolvedOn : undefined,
        parts: v.parts?.map((l) => ({ partId: l.partId, quantity: l.quantity })),
      }),
    );
    if (saved) onClose();
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <p className="font-semibold sm:col-span-2">{current ? "Editar retorno" : "Registrar retorno em garantia"}</p>
      <Field label="Data do retorno *" hint={`Garantia até ${formatDay(endsOn)}.`}>
        <input type="date" value={v.returnedOn} min={deliveredOn} max={lastDay} onChange={(e) => set({ returnedOn: e.target.value })} className={inputClass} />
      </Field>
      <Field label="Peça substituída" hint="Vazio se não trocou nada.">
        <input value={v.part} onChange={(e) => set({ part: e.target.value })} autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Defeito apresentado *" className="sm:col-span-2">
        <textarea value={v.problem} onChange={(e) => set({ problem: e.target.value })} autoFocus className={textareaClass} />
      </Field>
      {v.parts && (
        <div className="sm:col-span-2">
          <PartsPicker id={`retorno-pecas-${current?.id ?? "novo"}`} lines={v.parts} onChange={(parts) => set({ parts })} />
        </div>
      )}
      <Field label="Custo de outra peça (R$)" hint="Fora do estoque.">
        <input value={v.cost} onChange={(e) => set({ cost: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <Field label="Frete (R$)">
        <input value={v.shipping} onChange={(e) => set({ shipping: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <ChoiceGroup
        label="Situação"
        options={[
          { value: "andamento", label: "Em andamento" },
          { value: "resolvido", label: "Resolvido" },
        ]}
        value={v.status}
        onChange={(status) => set({ status })}
      />
      {v.status === "resolvido" && (
        <Field label="Resolvido em">
          <input type="date" value={v.resolvedOn} min={v.returnedOn} max={today} onChange={(e) => set({ resolvedOn: e.target.value })} className={inputClass} />
        </Field>
      )}
      <p className="text-sm text-muted sm:col-span-2">As peças e o frete saem do lucro no mês do retorno. Não lança nada no caixa: se pagou uma peça agora, lance a saída no Caixa.</p>
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Salvar retorno"}</button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
      </div>
    </form>
  );
}

/* ---------- Na OS ---------- */

export const returnsCost = (returns: ServiceReturn[]) => returns.reduce((sum, r) => sum + r.partCost + r.partShipping + r.stockCost, 0);

/** Retornos da OS, com o custo total. Aparece depois da entrega. */
export function ReturnsCard({ so, returns, stock, error }: { so: ServiceOrder; returns?: ServiceReturn[]; stock?: OrderStock; error?: string }) {
  const [editing, setEditing] = useState<string | null>(null); // id, ou "novo"
  const action = useAction();
  const delivered = so.status === "entregue" && so.deliveredAt;
  if (!delivered && !returns?.length) return null;
  const deliveredOn = dayKey(so.deliveredAt ?? so.createdAt);
  const endsOn = dayKey(warrantyEnd(so.deliveredAt ?? so.createdAt, so.warrantyDays));
  const expired = endsOn < dayKey(new Date());
  const total = returnsCost(returns ?? []);
  const close = () => setEditing(null);

  const remove = async (r: ServiceReturn) => {
    const sure = await confirmDialog({ title: "Apagar este retorno?", message: `O custo dele volta para o lucro do mês${r.stockCost > 0 ? " e as peças voltam ao estoque" : ""}. Não dá para desfazer.`, confirmLabel: "Apagar", danger: true });
    if (sure) await action.run(() => adminActions.deleteServiceReturn(r.id));
  };

  return (
    <Card
      title="Retornos em garantia"
      action={
        delivered && editing !== "novo" ? (
          <button type="button" onClick={() => setEditing("novo")} className={`${btn.secondary} min-h-10! shrink-0 px-3.5! text-sm`}>
            <RotateCcw className="size-4" aria-hidden /> Registrar retorno
          </button>
        ) : undefined
      }
    >
      {error && <LoadFailed message={error} className="m-4" />}
      {editing === "novo" && (
        <div className="border-b border-line bg-text/3">
          <ReturnForm orderId={so.id} deliveredOn={deliveredOn} endsOn={endsOn} lines={[]} onClose={close} />
        </div>
      )}
      {returns?.length ? (
        <>
          <ul className="divide-y divide-line">
            {returns.map((r) =>
              editing === r.id ? (
                <li key={r.id} className="bg-text/3">
                  <ReturnForm orderId={so.id} deliveredOn={deliveredOn} endsOn={endsOn} current={r} lines={stock?.parts.filter((l) => l.returnId === r.id)} onClose={close} />
                </li>
              ) : (
                <li key={r.id} className="space-y-2 px-4 py-4 text-sm md:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">Voltou em {formatDay(r.returnedOn)}</p>
                    {r.resolvedOn ? <Badge tone="success">Resolvido em {formatDay(r.resolvedOn)}</Badge> : <Badge tone="warning">Em andamento</Badge>}
                  </div>
                  <p className="whitespace-pre-line">{r.problem}</p>
                  <p className="text-muted">
                    {[r.part, ...(stock?.parts ?? []).filter((l) => l.returnId === r.id).map((l) => `${l.quantity} × ${l.name} do estoque`)].filter(Boolean).join(" + ") || "Sem troca de peça"}
                    {r.stockCost > 0 && ` · estoque ${formatPrice(r.stockCost)}`}
                    {r.partCost > 0 && ` · custo ${formatPrice(r.partCost)}`}
                    {r.partShipping > 0 && ` · frete ${formatPrice(r.partShipping)}`}
                    {` · registrado por ${r.createdBy}`}
                  </p>
                  <div className="-ml-3 flex flex-wrap gap-1">
                    {!r.resolvedOn && (
                      <button type="button" onClick={() => void action.run(() => adminActions.saveServiceReturn({ ...r, resolvedOn: dayKey(new Date()) }))} disabled={action.pending} className={`${btn.ghost} px-3!`}>
                        <CircleCheck className="size-4" aria-hidden /> Marcar como resolvido
                      </button>
                    )}
                    <button type="button" onClick={() => setEditing(r.id)} className={`${btn.ghost} px-3!`}>
                      <Pencil className="size-4" aria-hidden /> Editar
                    </button>
                    <button type="button" onClick={() => void remove(r)} disabled={action.pending} className={`${btn.ghost} px-3! text-red-700! dark:text-red-300!`}>
                      <Trash2 className="size-4" aria-hidden /> Apagar
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
          <p className="flex justify-between gap-3 border-t border-line px-4 py-3 text-sm font-semibold md:px-5">
            <span>Custo total dos retornos</span>
            <span className="tabular-nums">{formatPrice(total)}</span>
          </p>
        </>
      ) : (
        !error && editing !== "novo" && <p className="px-4 py-4 text-sm text-muted md:px-5">{returns ? "Nenhum retorno." : "Buscando…"}</p>
      )}
      {expired && delivered && (
        <p className="border-t border-line px-4 py-3 text-sm text-muted md:px-5">A garantia terminou em {formatDay(endsOn)}. Só dá para registrar um retorno que aconteceu até esse dia.</p>
      )}
      {action.error && <p role="alert" className="px-4 pb-4 text-sm font-medium text-red-700 md:px-5 dark:text-red-300">{action.error}</p>}
    </Card>
  );
}
