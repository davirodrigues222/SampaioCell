"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, Pencil, Plus, Trash2, Truck } from "lucide-react";
import { normalize } from "@/lib/admin/device-models";
import { customerWhatsapp } from "@/lib/admin/format";
import { fetchCatalogUsage, useRemote } from "@/lib/admin/queries";
import { adminActions, useAdminData } from "@/lib/admin/store";
import type { ServiceSupplier } from "@/lib/admin/types";
import { confirmDialog } from "./dialogs";
import { SearchBox } from "./orders";
import { useAction } from "./use-action";
import { AdminLoading, Card, EmptyState, Field, FilterPills, LoadFailed, PageTitle, btn, iconBtn, inputClass, textareaClass } from "./ui";

const ALL = "todos";
const NONE = "sem-categoria";
const suggested = ["Telas", "Baterias", "Peças em geral", "Acessórios", "Ferramentas"];

/** Fornecedores de peças da assistência. */
export function SuppliersPage() {
  // entrar pelo menu abre a tela limpa; "voltar" mantém como estava
  return <SuppliersList key={useRouter().bfcacheId} />;
}

function SuppliersList() {
  const data = useAdminData();
  const [text, setText] = useState("");
  const [category, setCategory] = useState(ALL);
  const [editing, setEditing] = useState<string | null>(null); // id, ou "novo"
  const { value: usage, error } = useRemote("uso", fetchCatalogUsage);
  if (!data) return <AdminLoading />;

  const all = data.serviceSuppliers;
  const search = normalize(text);
  const digits = search.replace(/\D/g, "");
  const found = all.filter(
    (s) =>
      normalize([s.name, s.category, s.email].join(" ")).includes(search) ||
      (digits.length >= 3 && !/[a-z]/.test(search) && [s.phone, s.doc].some((x) => x?.replace(/\D/g, "").includes(digits))),
  );
  const categories = [...new Set(all.flatMap((s) => (s.category ? [s.category] : [])))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const inCategory = (c: string) => found.filter((s) => c === ALL || (c === NONE ? !s.category : s.category === c));
  // a categoria escolhida pode ter sumido depois de uma edição
  const current = category === ALL || category === NONE || categories.includes(category) ? category : ALL;
  const shown = inCategory(current);
  const close = () => setEditing(null);

  return (
    <>
      <PageTitle
        title="Fornecedores"
        description="De quem você compra as peças. Nome novo digitado na OS também entra aqui sozinho."
        actions={
          <button type="button" onClick={() => setEditing("novo")} className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Novo fornecedor
          </button>
        }
      />

      {editing === "novo" && (
        <Card title="Novo fornecedor" className="mb-4">
          <SupplierEditor categories={categories} onClose={close} />
        </Card>
      )}

      <div className="mb-4 space-y-3">
        <SearchBox value={text} onChange={setText} placeholder="Buscar por nome, categoria ou telefone" />
        {categories.length > 0 && (
          <FilterPills
            label="Filtrar por categoria"
            options={[
              { value: ALL, label: "Todos", count: found.length },
              ...categories.map((c) => ({ value: c, label: c, count: inCategory(c).length })),
              { value: NONE, label: "Sem categoria", count: inCategory(NONE).length },
            ]}
            value={current}
            onChange={setCategory}
          />
        )}
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      <Card>
        {shown.length ? (
          <ul className="divide-y divide-line">
            {shown.map((s) =>
              editing === s.id ? (
                <li key={s.id} className="bg-text/3">
                  <SupplierEditor supplier={s} used={usage?.suppliers[s.id] ?? 0} categories={categories} onClose={close} />
                </li>
              ) : (
                <li key={s.id} className="flex items-center pr-2 hover:bg-text/3 md:pr-3">
                  <button type="button" onClick={() => setEditing(s.id)} className="flex min-h-18 min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left md:px-5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{s.name}</span>
                      <span className="block truncate text-sm text-muted">{[s.category, s.phone, s.email].filter(Boolean).join(" · ") || "Só o nome cadastrado"}</span>
                      <span className="block text-xs text-muted">{usage ? `Em ${usage.suppliers[s.id] ?? 0} OS` : " "}</span>
                    </span>
                    <Pencil className="size-4 shrink-0 text-muted" aria-label="Editar" />
                  </button>
                  {s.phone && (
                    <a href={customerWhatsapp(s.phone)} target="_blank" rel="noopener noreferrer" className={iconBtn} aria-label={`WhatsApp de ${s.name}`}>
                      <MessageCircle className="size-5" aria-hidden />
                    </a>
                  )}
                </li>
              ),
            )}
          </ul>
        ) : all.length ? (
          <EmptyState icon={Truck} title="Nenhum fornecedor aqui" text="Mude o filtro ou a busca." />
        ) : (
          <EmptyState icon={Truck} title="Nenhum fornecedor cadastrado" text="Cadastre aqui ou digite o nome na OS, no custo da peça." />
        )}
      </Card>
    </>
  );
}

function SupplierEditor({ supplier, used = 0, categories, onClose }: { supplier?: ServiceSupplier; used?: number; categories: string[]; onClose: () => void }) {
  const [v, setV] = useState({
    name: supplier?.name ?? "",
    phone: supplier?.phone ?? "",
    email: supplier?.email ?? "",
    doc: supplier?.doc ?? "",
    category: supplier?.category ?? "",
    notes: supplier?.notes ?? "",
  });
  const action = useAction();
  const set = (key: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = v.phone.replace(/\D/g, "").length;
    if (!v.name.trim()) return action.setError("Informe o nome do fornecedor.");
    if (v.phone.trim() && (digits < 10 || digits > 13)) return action.setError("Informe o telefone com DDD.");
    if (v.email.trim() && !/^\S+@\S+\.\S+$/.test(v.email.trim())) return action.setError("Confira o e-mail.");
    if (await action.run(() => adminActions.saveServiceSupplier({ id: supplier?.id, ...v }))) onClose();
  };

  const remove = async () => {
    if (!supplier) return;
    const sure = await confirmDialog({
      title: `Apagar "${supplier.name}"?`,
      message: used ? `${used === 1 ? "A OS dele continua" : `As ${used} OS dele continuam`} com o nome escrito.` : "Não dá para desfazer.",
      confirmLabel: "Apagar",
      danger: true,
    });
    if (sure && (await action.run(() => adminActions.deleteServiceSupplier(supplier.id)))) onClose();
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <Field label="Nome *">
        <input value={v.name} onChange={set("name")} autoFocus autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Categoria" hint="Ex.: Telas, Baterias.">
        <input value={v.category} onChange={set("category")} list="fornecedor-categorias" autoComplete="off" className={inputClass} />
      </Field>
      <datalist id="fornecedor-categorias">
        {[...new Set([...categories, ...suggested])].map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <Field label="Telefone / WhatsApp">
        <input value={v.phone} onChange={set("phone")} type="tel" inputMode="tel" placeholder="(85) 9 0000-0000" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="E-mail">
        <input value={v.email} onChange={set("email")} type="email" inputMode="email" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="CNPJ / CPF">
        <input value={v.doc} onChange={set("doc")} inputMode="numeric" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Observações" hint="Prazo, forma de pagamento, política de devolução…" className="sm:col-span-2">
        <textarea value={v.notes} onChange={set("notes")} className={textareaClass} />
      </Field>
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Salvar"}</button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
        {supplier && (
          <button type="button" onClick={remove} disabled={action.pending} className={`${btn.danger} ml-auto`}>
            <Trash2 className="size-4" aria-hidden /> Apagar
          </button>
        )}
      </div>
    </form>
  );
}
