"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, CircleCheck, Pencil, Plus, ReceiptText, Trash2, Undo2, Wallet } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { dayKey, formatDay, formatMonth, moneyInput, monthKey, parseMoney, shiftMonth } from "@/lib/admin/format";
import { financeCategories } from "@/lib/admin/labels";
import { fetchBills, useDebounced, useRemote, type BillFilter, type ServiceBill } from "@/lib/admin/queries";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { confirmDialog } from "./dialogs";
import { SearchBox } from "./orders";
import { useAction } from "./use-action";
import { AdminLoading, Badge, Card, ChoiceGroup, EmptyState, Field, FilterPills, ListFooter, LoadFailed, PageTitle, StatTile, btn, inputClass, textareaClass } from "./ui";

const PAGE = 40;
const filters: { value: BillFilter; label: string }[] = [
  { value: "pagar", label: "A pagar" },
  { value: "vencidas", label: "Vencidas" },
  { value: "pagas", label: "Pagas" },
  { value: "todas", label: "Todas" },
];
const methods = ["Pix", "Dinheiro", "Boleto", "Cartão de crédito", "Cartão de débito", "Transferência", "Débito automático"];
// a taxa de cartão já entra sozinha no caixa
const categories = financeCategories.assistencia.saida.filter((c) => c !== "Taxas de cartão");

/** Contas a pagar da assistência. */
export function ServiceBillsPage() {
  // entrar pelo menu ou por um aviso abre a tela limpa
  return <ServiceBills key={`${useRouter().bfcacheId}?${useSearchParams()}`} />;
}

function ServiceBills() {
  const params = useSearchParams();
  const ready = !!useAdminData();
  const [filter, setFilter] = useState<BillFilter>(() => filters.find((f) => f.value === params.get("filtro"))?.value ?? "pagar");
  const [month, setMonth] = useState("");
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(PAGE);
  /** Formulário aberto: uma conta nova ou uma linha da lista. */
  const [open, setOpen] = useState<{ id: string; form: "editar" | "pagar" } | "nova" | null>(null);
  const search = useDebounced(text);
  const query = { filter, month, search, limit };
  const { value: result, error, loading } = useRemote(JSON.stringify(query), () => fetchBills(query));
  if (!ready) return <AdminLoading />;

  const thisMonth = monthKey(new Date());
  const months = Array.from({ length: 25 }, (_, i) => shiftMonth(thisMonth, i - 12));
  const reset = () => setLimit(PAGE);
  const narrowed = !!month || !!search;

  return (
    <>
      <PageTitle
        title="Contas a pagar"
        description="Contas da assistência. Ao marcar como paga, a saída entra sozinha no caixa."
        actions={
          <button type="button" onClick={() => setOpen("nova")} className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Nova conta
          </button>
        }
      />

      {open === "nova" && (
        <Card title="Nova conta" className="mb-4">
          <BillEditor onClose={() => setOpen(null)} />
        </Card>
      )}

      {result && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="A pagar" value={formatPrice(result.sums.open)} hint={month ? formatMonth(month) : narrowed ? "na busca" : "todos os meses"} icon={ReceiptText} />
          <StatTile label="Vencidas" value={formatPrice(result.sums.late)} icon={CalendarClock} alert={result.sums.late > 0} />
          <StatTile label="Vencem em 7 dias" value={formatPrice(result.sums.week)} icon={CalendarClock} />
          <StatTile label="Pagas" value={formatPrice(result.sums.paid)} icon={Wallet} />
        </div>
      )}

      <div className="mb-4 space-y-3">
        <div className="grid gap-2 sm:grid-cols-[1fr_15rem]">
          <SearchBox value={text} onChange={(t) => { setText(t); reset(); }} placeholder="Buscar por descrição, categoria ou fornecedor" />
          <select aria-label="Mês do vencimento" value={month} onChange={(e) => { setMonth(e.target.value); reset(); }} className={inputClass}>
            <option value="">Todos os meses</option>
            {months.map((m) => (
              <option key={m} value={m}>Vencimento: {formatMonth(m)}</option>
            ))}
          </select>
        </div>
        <FilterPills label="Filtrar contas" options={filters.map((f) => ({ ...f, count: result?.counts[f.value] }))} value={filter} onChange={(f) => { setFilter(f); reset(); }} />
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      {(result || !error) && (
        <Card>
          {!result ? (
            <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Buscando as contas…</p>
          ) : result.items.length ? (
            <>
              <ul className={`divide-y divide-line ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
                {result.items.map((b) => (
                  <BillRow
                    key={b.id}
                    b={b}
                    form={open !== "nova" && open?.id === b.id ? open.form : undefined}
                    onOpen={(form) => setOpen(form ? { id: b.id, form } : null)}
                  />
                ))}
              </ul>
              <ListFooter shown={result.items.length} total={result.total} loading={loading} onMore={() => setLimit((l) => l + PAGE)} />
            </>
          ) : narrowed ? (
            <EmptyState icon={ReceiptText} title="Nenhuma conta aqui" text="Mude o mês, os filtros ou a busca." />
          ) : filter === "vencidas" ? (
            <EmptyState icon={CircleCheck} title="Nenhuma conta vencida" />
          ) : (
            <EmptyState icon={ReceiptText} title={filter === "pagas" ? "Nenhuma conta paga ainda" : "Nenhuma conta a pagar"} text="Cadastre aluguel, energia, internet e outras contas para não perder o vencimento." />
          )}
        </Card>
      )}
    </>
  );
}

function BillRow({ b, form, onOpen }: { b: ServiceBill; form?: "editar" | "pagar"; onOpen: (form?: "editar" | "pagar") => void }) {
  const action = useAction();
  const today = dayKey(new Date());
  const undo = async () => {
    const sure = await confirmDialog({
      title: "Desfazer o pagamento?",
      message: `A saída de ${formatPrice(b.paidAmount ?? b.amount)} sai do caixa e a conta volta para "a pagar".`,
      confirmLabel: "Desfazer",
      danger: true,
    });
    if (sure) await action.run(() => adminActions.undoBillPayment(b.id));
  };

  return (
    <li>
      <div className="px-4 py-3 md:px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold">
              {b.description}
              {b.seriesTotal && <span className="font-normal text-muted"> ({b.seriesPos}/{b.seriesTotal})</span>}
            </p>
            <p className="text-sm text-muted">{[b.category, b.supplier, b.method].filter(Boolean).join(" · ")}</p>
            <p className="text-sm text-muted">
              {b.paidOn ? `Paga em ${formatDay(b.paidOn)} · vencimento ${formatDay(b.dueDate)}` : `Vence ${b.dueDate === today ? "hoje" : `em ${formatDay(b.dueDate)}`}`}
            </p>
            {b.notes && <p className="mt-1 text-sm whitespace-pre-line text-muted">{b.notes}</p>}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1 text-right">
            <span className="font-semibold tabular-nums">{formatPrice(b.paidAmount ?? b.amount)}</span>
            {b.paidAmount !== null && b.paidAmount !== b.amount && <span className="text-xs text-muted tabular-nums">valor: {formatPrice(b.amount)}</span>}
            {b.paidOn ? <Badge tone="success">Paga</Badge> : b.late ? <Badge tone="danger">Vencida</Badge> : <Badge tone={b.dueDate === today ? "warning" : "neutral"}>A pagar</Badge>}
          </div>
        </div>
        {!form && (
          <div className="mt-1 -ml-3 flex flex-wrap gap-1">
            {b.paidOn ? (
              <button type="button" onClick={undo} disabled={action.pending} className={`${btn.ghost} px-3!`}>
                <Undo2 className="size-4" aria-hidden /> Desfazer pagamento
              </button>
            ) : (
              <>
                <button type="button" onClick={() => onOpen("pagar")} className={`${btn.ghost} px-3!`}>
                  <CircleCheck className="size-4" aria-hidden /> Marcar como paga
                </button>
                <button type="button" onClick={() => onOpen("editar")} className={`${btn.ghost} px-3!`}>
                  <Pencil className="size-4" aria-hidden /> Editar
                </button>
              </>
            )}
          </div>
        )}
        {action.error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
      </div>
      {form && (
        <div className="border-t border-line bg-text/3">
          {form === "pagar" ? <PayForm b={b} onClose={() => onOpen()} /> : <BillEditor bill={b} onClose={() => onOpen()} />}
        </div>
      )}
    </li>
  );
}

function MethodField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Forma de pagamento">
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">Não informada</option>
        {methods.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
    </Field>
  );
}

function PayForm({ b, onClose }: { b: ServiceBill; onClose: () => void }) {
  const today = dayKey(new Date());
  const [v, setV] = useState({ paidOn: today, amount: moneyInput(b.amount), method: b.method ?? "" });
  const action = useAction();
  const set = (patch: Partial<typeof v>) => setV((p) => ({ ...p, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseMoney(v.amount);
    if (amount === undefined || !(amount > 0)) return action.setError("Informe o valor pago.");
    if (!v.paidOn || v.paidOn > today) return action.setError("A data do pagamento não pode ser no futuro.");
    if (await action.run(() => adminActions.payBill(b.id, { ...v, amount }))) onClose();
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-3 md:p-5">
      <Field label="Valor pago (R$)" hint="Mude se teve juros ou desconto.">
        <input value={v.amount} onChange={(e) => set({ amount: e.target.value })} autoFocus inputMode="decimal" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <Field label="Paga em">
        <input type="date" value={v.paidOn} max={today} onChange={(e) => set({ paidOn: e.target.value })} className={inputClass} />
      </Field>
      <MethodField value={v.method} onChange={(method) => set({ method })} />
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-3 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-3">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Confirmar pagamento"}</button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
      </div>
    </form>
  );
}

function BillEditor({ bill, onClose }: { bill?: ServiceBill; onClose: () => void }) {
  const suppliers = useAdminData()?.serviceSuppliers ?? [];
  const today = dayKey(new Date());
  // o mesmo id em todo clique: salvar duas vezes não cria duas contas
  const [newId] = useState(() => (bill ? undefined : globalThis.crypto?.randomUUID?.()));
  const [v, setV] = useState({
    description: bill?.description ?? "",
    category: bill?.category ?? "",
    amount: moneyInput(bill?.amount),
    dueDate: bill?.dueDate ?? "",
    supplier: bill?.supplier ?? "",
    method: bill?.method ?? "",
    notes: bill?.notes ?? "",
    repeats: "nao" as "nao" | "sim",
    months: "12",
    paid: "nao" as "nao" | "sim",
    paidOn: today,
    next: false,
  });
  const action = useAction();
  const set = (patch: Partial<typeof v>) => setV((p) => ({ ...p, ...patch }));
  const hasNext = !!bill?.seriesTotal && (bill.seriesPos ?? 0) < bill.seriesTotal;
  const day = Number(v.dueDate.slice(8));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseMoney(v.amount);
    const repeat = !bill && v.repeats === "sim" ? Number(v.months) : 1;
    if (!v.description.trim()) return action.setError("Informe a descrição da conta.");
    if (!v.category) return action.setError("Escolha a categoria.");
    if (amount === undefined || !(amount > 0)) return action.setError("Informe um valor maior que zero.");
    if (!v.dueDate) return action.setError("Informe o vencimento.");
    if (!bill && v.repeats === "sim" && !(repeat >= 2 && repeat <= 60)) return action.setError("Repita de 2 a 60 meses.");
    if (!bill && v.paid === "sim" && (!v.paidOn || v.paidOn > today)) return action.setError("A data do pagamento não pode ser no futuro.");
    const { description, category, dueDate, supplier, method, notes } = v;
    const saved = await action.run(() =>
      adminActions.saveBill(bill?.id ?? null, {
        description, category, amount, dueDate, supplier, method, notes,
        ...(bill ? { next: hasNext && v.next } : { newId, repeat, paidOn: v.paid === "sim" ? v.paidOn : undefined }),
      }),
    );
    if (saved) onClose();
  };

  const remove = async () => {
    if (!bill) return;
    const next = hasNext && v.next;
    const sure = await confirmDialog({
      title: next ? "Apagar esta conta e as próximas em aberto?" : "Apagar esta conta?",
      message: next ? "As que já foram pagas continuam." : `"${bill.description}", de ${formatDay(bill.dueDate)}.`,
      confirmLabel: "Apagar",
      danger: true,
    });
    if (sure && (await action.run(() => adminActions.deleteBill(bill.id, next)))) onClose();
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <Field label="Descrição *">
        <input value={v.description} onChange={(e) => set({ description: e.target.value })} autoFocus placeholder="Ex.: aluguel da sala" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Categoria *">
        <select value={v.category} onChange={(e) => set({ category: e.target.value })} className={inputClass}>
          <option value="">Escolha</option>
          {[...new Set([...(bill ? [bill.category] : []), ...categories])].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </Field>
      <Field label="Valor (R$) *">
        <input value={v.amount} onChange={(e) => set({ amount: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <Field label="Vencimento *">
        <input type="date" value={v.dueDate} onChange={(e) => set({ dueDate: e.target.value })} className={inputClass} />
      </Field>
      <Field label="Fornecedor" hint="Opcional. Nome novo é cadastrado ao salvar.">
        <input value={v.supplier} onChange={(e) => set({ supplier: e.target.value })} list="conta-fornecedores" autoComplete="off" className={inputClass} />
        <datalist id="conta-fornecedores">
          {suppliers.map((s) => (
            <option key={s.id} value={s.name} />
          ))}
        </datalist>
      </Field>
      <MethodField value={v.method} onChange={(method) => set({ method })} />
      {!bill && (
        <>
          <ChoiceGroup label="Repete todo mês?" options={[{ value: "nao", label: "Não" }, { value: "sim", label: "Sim" }]} value={v.repeats} onChange={(repeats) => set({ repeats })} />
          {v.repeats === "sim" && (
            <Field label="Por quantos meses" hint={day > 28 ? `Contando com este. Mês sem dia ${day} vence no último dia.` : "Contando com este."}>
              <input value={v.months} onChange={(e) => set({ months: e.target.value.replace(/\D/g, "") })} inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
            </Field>
          )}
          <ChoiceGroup
            label="Já foi paga?"
            options={[{ value: "nao", label: "Não" }, { value: "sim", label: "Sim" }]}
            value={v.paid}
            onChange={(paid) => set({ paid })}
            className="sm:col-start-1"
            hint={v.paid === "sim" ? `Lança a saída no caixa${v.repeats === "sim" ? ". Vale só para a primeira" : ""}.` : undefined}
          />
          {v.paid === "sim" && (
            <Field label="Paga em">
              <input type="date" value={v.paidOn} max={today} onChange={(e) => set({ paidOn: e.target.value })} className={inputClass} />
            </Field>
          )}
        </>
      )}
      <Field label="Observações" className="sm:col-span-2">
        <textarea value={v.notes} onChange={(e) => set({ notes: e.target.value })} className={textareaClass} />
      </Field>
      {hasNext && (
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold sm:col-span-2">
          <input type="checkbox" checked={v.next} onChange={(e) => set({ next: e.target.checked })} className="size-5 shrink-0 accent-brand-orange" />
          Mudar (ou apagar) também as próximas em aberto. O vencimento delas não muda.
        </label>
      )}
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Salvar"}</button>
        {bill && (
          <button type="button" onClick={remove} disabled={action.pending} className={btn.danger}>
            <Trash2 className="size-4" aria-hidden /> Apagar
          </button>
        )}
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
      </div>
    </form>
  );
}
