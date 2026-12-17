"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, MessageCircle, NotebookPen, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { normalize } from "@/lib/admin/device-models";
import { customerWhatsapp, formatRelative } from "@/lib/admin/format";
import { fetchProductRequests, useRemote, type ProductRequest } from "@/lib/admin/queries";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { store } from "@/lib/store-info";
import { confirmDialog } from "./dialogs";
import { SearchBox } from "./orders";
import { runOrAlert, useAction } from "./use-action";
import { AdminLoading, Card, EmptyState, Field, FilterPills, ListFooter, LoadFailed, PageTitle, btn, inputClass } from "./ui";

const PAGE = 40;
type Filter = "trazer" | "chegou";

const label = (r: ProductRequest) => `${r.quantity > 1 ? `${r.quantity}x ` : ""}${r.product}`;
const arrivedMessage = (r: ProductRequest) =>
  `Olá${r.customerName ? `, ${r.customerName.trim().split(/\s+/)[0]}` : ""}! Aqui é da ${store.name}. O produto que você pediu chegou: ${label(r)}. Quer que a gente separe para você?`;

/** Caderninho: o que os clientes pediram e não tinha na loja. */
export function ProductRequestsPage() {
  // entrar pelo menu abre a tela limpa; "voltar" mantém como estava
  return <ProductRequests key={useRouter().bfcacheId} />;
}

function ProductRequests() {
  const ready = !!useAdminData();
  const { value: all, error } = useRemote("caderninho", fetchProductRequests);
  const [filter, setFilter] = useState<Filter>("trazer");
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<string | null>(null); // id, ou "novo"
  /** Acabou de chegar: oferece avisar o cliente. */
  const [arrived, setArrived] = useState<ProductRequest | null>(null);
  if (!ready) return <AdminLoading />;

  const search = normalize(text);
  const digits = search.replace(/\D/g, "");
  const found = (all ?? []).filter(
    (r) =>
      normalize([r.product, r.customerName, r.note].join(" ")).includes(search) ||
      (digits.length >= 3 && !/[a-z]/.test(search) && !!r.customerPhone?.replace(/\D/g, "").includes(digits)),
  );
  const inFilter = (f: Filter) => found.filter((r) => !!r.arrivedAt === (f === "chegou"));
  const shown = inFilter(filter);
  const close = () => setEditing(null);

  return (
    <>
      <PageTitle
        title="Caderninho"
        description="O que os clientes pediram e não tinha na loja, para trazer na próxima compra."
        actions={
          <button type="button" onClick={() => { setEditing("novo"); setArrived(null); }} className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Anotar produto
          </button>
        }
      />

      {editing === "novo" && (
        <Card title="Anotar produto" className="mb-4">
          <RequestEditor onClose={close} onSaved={() => { setFilter("trazer"); setText(""); }} />
        </Card>
      )}

      {arrived && (
        <Card className="mb-4">
          <div role="status" className="flex flex-wrap items-center gap-2 p-4 md:p-5">
            <p className="mr-auto flex items-center gap-2 font-semibold wrap-anywhere">
              <CircleCheck className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden /> {label(arrived)}: chegou!
            </p>
            {arrived.customerPhone && <NotifyLink r={arrived} className={btn.primary} />}
            <button type="button" onClick={() => setArrived(null)} className={btn.ghost}>Fechar</button>
          </div>
        </Card>
      )}

      <div className="mb-4 space-y-3">
        <SearchBox value={text} onChange={(t) => { setText(t); setLimit(PAGE); }} placeholder="Buscar por produto, cliente ou telefone" />
        <FilterPills
          label="Filtrar o caderninho"
          options={[
            { value: "trazer" as const, label: "Para trazer", count: all && inFilter("trazer").length },
            { value: "chegou" as const, label: "Já chegou", count: all && inFilter("chegou").length },
          ]}
          value={filter}
          onChange={(f) => { setFilter(f); setLimit(PAGE); }}
        />
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      {(all || !error) && (
        <Card>
          {!all ? (
            <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Abrindo o caderninho…</p>
          ) : shown.length ? (
            <>
              <ul className="divide-y divide-line">
                {shown.slice(0, limit).map((r) =>
                  editing === r.id ? (
                    <li key={r.id} className="bg-text/3">
                      <RequestEditor request={r} onClose={close} />
                    </li>
                  ) : (
                    <RequestRow key={r.id} r={r} onEdit={() => setEditing(r.id)} onArrived={setArrived} />
                  ),
                )}
              </ul>
              <ListFooter shown={Math.min(limit, shown.length)} total={shown.length} loading={false} onMore={() => setLimit((l) => l + PAGE)} />
            </>
          ) : search ? (
            <EmptyState icon={NotebookPen} title="Nada encontrado" text="Mude a busca." />
          ) : filter === "trazer" ? (
            <EmptyState icon={NotebookPen} title="Nada para trazer" text="Quando um cliente pedir algo que não tem, toque em “Anotar produto”." />
          ) : (
            <EmptyState icon={NotebookPen} title="Nada por aqui ainda" text="O que você marcar como “Chegou” aparece aqui." />
          )}
        </Card>
      )}
    </>
  );
}

function NotifyLink({ r, className }: { r: ProductRequest; className: string }) {
  return (
    <a href={customerWhatsapp(r.customerPhone!, arrivedMessage(r))} target="_blank" rel="noopener noreferrer" className={className}>
      <MessageCircle className="size-4" aria-hidden /> Avisar no WhatsApp
    </a>
  );
}

function RequestRow({ r, onEdit, onArrived }: { r: ProductRequest; onEdit: () => void; onArrived: (r: ProductRequest | null) => void }) {
  const [pending, setPending] = useState(false);
  const small = `${btn.ghost} px-3!`;
  const mark = async (arrived: boolean) => {
    setPending(true);
    const ok = await runOrAlert(() => adminActions.markProductRequest(r.id, arrived));
    setPending(false);
    if (ok) onArrived(arrived ? r : null);
  };

  return (
    <li className="px-4 py-3 md:px-5">
      <p className="font-semibold wrap-anywhere">{label(r)}</p>
      {(r.customerName || r.customerPhone) && <p className="text-sm wrap-anywhere">{[r.customerName, r.customerPhone].filter(Boolean).join(" · ")}</p>}
      {r.note && <p className="text-sm whitespace-pre-line text-muted wrap-anywhere">{r.note}</p>}
      <p className="text-xs text-muted">{r.arrivedAt ? `Chegou ${formatRelative(r.arrivedAt)}` : `Anotado ${formatRelative(r.createdAt)} por ${r.createdBy}`}</p>
      <div className="mt-1 -ml-3 flex flex-wrap gap-1">
        {r.arrivedAt ? (
          <>
            {r.customerPhone && <NotifyLink r={r} className={small} />}
            <button type="button" onClick={() => mark(false)} disabled={pending} className={small}><Undo2 className="size-4" aria-hidden /> Ainda não chegou</button>
          </>
        ) : (
          <button type="button" onClick={() => mark(true)} disabled={pending} className={small}><CircleCheck className="size-4" aria-hidden /> Chegou</button>
        )}
        <button type="button" onClick={onEdit} className={small} aria-label={`Editar ${r.product}`}><Pencil className="size-4" aria-hidden /> Editar</button>
      </div>
    </li>
  );
}

function RequestEditor({ request, onClose, onSaved }: { request?: ProductRequest; onClose: () => void; onSaved?: () => void }) {
  // salvar de novo depois de uma falha de internet não anota duas vezes
  const [newId] = useState(() => (request ? undefined : globalThis.crypto?.randomUUID?.()));
  const [v, setV] = useState({
    product: request?.product ?? "",
    quantity: String(request?.quantity ?? 1),
    customerName: request?.customerName ?? "",
    customerPhone: request?.customerPhone ?? "",
    note: request?.note ?? "",
  });
  const action = useAction();
  const set = (patch: Partial<typeof v>) => {
    setV((p) => ({ ...p, ...patch }));
    action.setError("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = v.customerPhone.replace(/\D/g, "").length;
    const quantity = Number(v.quantity);
    if (!v.product.trim()) return action.setError("Escreva qual é o produto.");
    if (!(quantity >= 1 && quantity <= 999)) return action.setError("A quantidade precisa ser de 1 a 999.");
    if (v.customerPhone.trim() && (digits < 10 || digits > 13)) return action.setError("Informe o telefone com DDD, ou deixe vazio.");
    if (await action.run(() => adminActions.saveProductRequest({ id: request?.id, newId, ...v, quantity }))) {
      onSaved?.();
      onClose();
    }
  };

  const remove = async () => {
    if (!request) return;
    const sure = await confirmDialog({ title: `Apagar "${request.product}"?`, message: "Sai do caderninho. Não dá para desfazer.", confirmLabel: "Apagar", danger: true });
    if (sure && (await action.run(() => adminActions.deleteProductRequest(request.id)))) onClose();
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <div className="grid grid-cols-[1fr_5.5rem] gap-4 sm:col-span-2">
        <Field label="Produto *">
          <input value={v.product} onChange={(e) => set({ product: e.target.value })} autoFocus placeholder="Ex.: capinha Moto G30" maxLength={200} autoComplete="off" className={inputClass} />
        </Field>
        <Field label="Quantidade">
          <input value={v.quantity} onChange={(e) => set({ quantity: e.target.value.replace(/\D/g, "") })} inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
        </Field>
      </div>
      <Field label="Cliente (opcional)">
        <input value={v.customerName} onChange={(e) => set({ customerName: e.target.value })} maxLength={120} autoComplete="off" autoCapitalize="words" className={inputClass} />
      </Field>
      <Field label="WhatsApp (opcional)" hint="Para avisar quando chegar.">
        <input value={v.customerPhone} onChange={(e) => set({ customerPhone: e.target.value })} type="tel" inputMode="tel" placeholder="(85) 9 0000-0000" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Observação (opcional)" className="sm:col-span-2">
        <input value={v.note} onChange={(e) => set({ note: e.target.value })} placeholder="Ex.: de preferência preta" maxLength={500} autoComplete="off" className={inputClass} />
      </Field>
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Salvar"}</button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
        {request && (
          <button type="button" onClick={remove} disabled={action.pending} className={`${btn.danger} ml-auto`}>
            <Trash2 className="size-4" aria-hidden /> Apagar
          </button>
        )}
      </div>
    </form>
  );
}
