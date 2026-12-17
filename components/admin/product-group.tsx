"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, ImagePlus, Layers, Plus, Trash2, X } from "lucide-react";
import { categories } from "@/lib/catalog";
import { adminActions, useAdminData, type ProductGroupInput } from "@/lib/admin/store";
import type { AdminProduct } from "@/lib/admin/types";
import { alertDialog, confirmDialog } from "./dialogs";
import { Check, PhotoField, money, parseMoney } from "./products";
import { useAction } from "./use-action";
import { AdminLoading, Card, EmptyState, Field, PageTitle, btn, iconBtn, inputClass, textareaClass } from "./ui";

type Row = { key: string; id?: string; variant: string; price: string; cost: string; stock: string; stockWas: number; image?: string; photo?: File | null };

const toRow = (p: AdminProduct): Row => ({
  key: p.id,
  id: p.id,
  variant: p.variant ?? "",
  price: money(p.price),
  cost: money(p.cost),
  stock: String(p.stock),
  stockWas: p.stock,
  image: p.ownImage,
});

/** "Capinha Silicone iPhone 13" → "iPhone 13": sugestão do modelo para um produto que entra pronto. */
function guessModel(name: string) {
  return /\b(iphone|galaxy|samsung|moto|motorola|redmi|poco|xiaomi|realme|infinix)\b.*/i.exec(name)?.[0].replace(/^iphone/i, "iPhone") ?? name;
}

const byModel = (a: AdminProduct, b: AdminProduct) => (a.variant ?? "").localeCompare(b.variant ?? "", "pt-BR", { numeric: true });

/** Um produto com vários modelos (ex.: capinha para iPhone 11, 13, 16…), cada um com preço e estoque. */
export function ProductGroupForm({ groupId }: { groupId?: string }) {
  const data = useAdminData();
  if (!data) return <AdminLoading />;
  // o formulário guarda o que foi digitado: só monta depois que os dados chegaram
  return <GroupForm products={data.products} members={groupId ? data.products.filter((p) => p.group?.id === groupId).sort(byModel) : []} />;
}

function GroupForm({ members, products }: { members: AdminProduct[]; products: AdminProduct[] }) {
  const router = useRouter();
  const action = useAction();
  const [first] = useState<AdminProduct | undefined>(members[0]);
  // o número nasce com a tela: clicar duas vezes não cria dois produtos
  const [group] = useState(() => first?.group?.id ?? crypto.randomUUID());
  const [rows, setRows] = useState<Row[]>(() => members.map(toRow));
  const [removed, setRemoved] = useState<string[]>([]);
  const [names, setNames] = useState("");
  const [photo, setPhoto] = useState<{ file: File | null; remove: boolean }>({ file: null, remove: false });

  const setRow = (key: string, patch: Partial<Row>) => setRows((p) => p.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function addModels() {
    const known = new Set(rows.map((r) => r.variant.trim().toLowerCase()));
    const last = rows.at(-1);
    const added: Row[] = [];
    for (const name of names.split(/[,;\n]/)) {
      const variant = name.replace(/\s+/g, " ").trim();
      if (!variant || known.has(variant.toLowerCase())) continue;
      known.add(variant.toLowerCase());
      // os valores costumam ser parecidos: começa igual ao último
      added.push({ key: crypto.randomUUID(), variant, price: last?.price ?? "", cost: last?.cost ?? "", stock: "0", stockWas: 0 });
    }
    setRows([...rows, ...added]);
    setNames("");
  }

  // produtos sozinhos que podem virar modelo deste
  const loose = products.filter((p) => !p.group && !rows.some((r) => r.id === p.id)).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  async function removeRow(r: Row) {
    if (r.id && members.some((m) => m.id === r.id)) {
      const sure = await confirmDialog({
        title: `Tirar o modelo "${r.variant}"?`,
        message: "Ele sai da loja quando você salvar. As vendas antigas continuam no histórico. Se só acabou, deixe o estoque em 0.",
        confirmLabel: "Tirar",
        danger: true,
      });
      if (!sure) return;
      setRemoved((p) => [...p, r.id!]);
    }
    setRows((p) => p.filter((x) => x.key !== r.key));
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("nome") ?? "").trim();
    if (!name) return action.setError("Informe o nome do produto.");
    if (names.trim()) return action.setError("Toque em Adicionar para incluir os modelos que você digitou.");
    if (!rows.length) return action.setError("Adicione pelo menos um modelo.");
    const seen = new Set<string>();
    const models: ProductGroupInput["models"] = [];
    for (const r of rows) {
      const variant = r.variant.trim();
      const price = parseMoney(r.price);
      const cost = parseMoney(r.cost);
      if (!variant) return action.setError("Tem um modelo sem nome.");
      if (seen.has(variant.toLowerCase())) return action.setError(`O modelo "${variant}" está repetido.`);
      seen.add(variant.toLowerCase());
      if (!price) return action.setError(`Informe o preço de "${variant}".`);
      if (r.cost.trim() && !cost) return action.setError(`Confira o custo de "${variant}".`);
      models.push({ id: r.id, variant, price, cost, stock: Number(r.stock) || 0, stockWas: r.stockWas });
    }
    let failed: string[] = [];
    const ok = await action.run(async () => {
      failed = await adminActions.saveProductGroup(
        group,
        {
          name,
          category: String(f.get("categoria")),
          description: String(f.get("descricao") ?? "").trim(),
          minStock: Math.max(0, Math.floor(Number(f.get("minimo")) || 0)),
          featured: f.get("destaque") === "on",
          active: f.get("ativo") === "on",
          models,
          removed,
        },
        photo.file,
        photo.remove,
        rows.filter((r) => r.photo !== undefined).map((r) => ({ variant: r.variant.trim(), file: r.photo! })),
      );
    });
    if (!ok) return;
    if (failed.length) await alertDialog(`O produto foi salvo, mas faltou enviar: ${failed.join(", ")}. Abra o produto e tente a foto de novo.`, "Foto não enviada");
    router.push("/admin/produtos");
  }

  async function removeAll() {
    const sure = await confirmDialog({
      title: `Apagar "${first?.group?.name}"?`,
      message: "Apaga o produto e todos os modelos dele. Para só tirar do site, desmarque “Aparece no site”.",
      confirmLabel: "Apagar tudo",
      danger: true,
    });
    if (sure && (await action.run(() => adminActions.deleteProductGroup(group)))) router.push("/admin/produtos");
  }

  return (
    <>
      <PageTitle
        title={first ? "Editar produto com modelos" : "Novo produto com modelos"}
        description="Um produto só na loja. O cliente abre e escolhe o modelo do aparelho."
        back={{ href: "/admin/produtos", label: "Produtos" }}
        actions={
          first?.active && first.group ? (
            <Link href={`/produto/${first.group.slug}`} target="_blank" className={btn.ghost}>
              <ExternalLink className="size-4" aria-hidden /> Ver no site
            </Link>
          ) : undefined
        }
      />
      <form onSubmit={handleSubmit} className="space-y-4">
        <Card title="Informações">
          <div className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
            <Field label="Nome do produto" hint="Sem o modelo. Ex.: Top Case Silicone" className="sm:col-span-2">
              <input name="nome" required defaultValue={first?.group?.name} autoComplete="off" className={inputClass} />
            </Field>
            <Field label="Categoria">
              <select name="categoria" defaultValue={first?.category ?? categories[0].slug} className={inputClass}>
                {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </Field>
            <div className="flex flex-col justify-end gap-1">
              <Check name="ativo" label="Aparece no site" defaultChecked={first?.active ?? true} />
              <Check name="destaque" label="Destaque na página inicial" defaultChecked={first?.featured ?? false} />
            </div>
            <Field label="Descrição" className="sm:col-span-2">
              <textarea name="descricao" defaultValue={first?.description} className={textareaClass} />
            </Field>
          </div>
        </Card>

        <Card title={`Modelos${rows.length ? ` (${rows.length})` : ""}`}>
          {rows.length ? (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.key} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2 px-4 py-3 sm:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_auto] md:px-5">
                  <div className="col-span-3 flex items-end gap-3 sm:col-span-1">
                    <ModelPhoto name={r.variant} current={r.image} photo={r.photo} onChange={(file) => setRow(r.key, { photo: file })} />
                    <Field label="Modelo" className="min-w-0 flex-1">
                      <input value={r.variant} onChange={(e) => setRow(r.key, { variant: e.target.value })} autoComplete="off" className={inputClass} />
                    </Field>
                  </div>
                  <button type="button" onClick={() => removeRow(r)} className={`${iconBtn} text-muted sm:order-last`} aria-label={`Tirar ${r.variant || "modelo"}`}>
                    <X className="size-4" aria-hidden />
                  </button>
                  <Field label="Preço (R$)">
                    <input value={r.price} onChange={(e) => setRow(r.key, { price: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
                  </Field>
                  <Field label="Custo (R$)">
                    <input value={r.cost} onChange={(e) => setRow(r.key, { cost: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
                  </Field>
                  <Field label="Estoque">
                    <input value={r.stock} onChange={(e) => setRow(r.key, { stock: e.target.value.replace(/\D/g, "") })} inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
                  </Field>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Layers} title="Nenhum modelo ainda" text="Digite abaixo os modelos que você tem na loja." />
          )}
          <div className="flex flex-col gap-2 border-t border-line p-4 sm:flex-row sm:items-center md:px-5">
            <Field label="Adicionar modelos" hint="Pode colocar vários, separados por vírgula. O preço começa igual ao do último." className="flex-1">
              <input
                value={names}
                onChange={(e) => setNames(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  addModels();
                }}
                placeholder="iPhone 11, iPhone 13, iPhone 16"
                autoComplete="off"
                className={inputClass}
              />
            </Field>
            <button type="button" onClick={addModels} disabled={!names.trim()} className={btn.secondary}>
              <Plus className="size-4" aria-hidden /> Adicionar
            </button>
          </div>
          {loose.length > 0 && (
            <div className="border-t border-line p-4 md:px-5">
              <Field label="Ou traga um produto que já está cadastrado" hint="Ele vira um modelo deste, com a foto, o preço e o estoque que já tem, e sai da loja como produto separado.">
                <select
                  value=""
                  onChange={(e) => {
                    const p = loose.find((x) => x.id === e.target.value);
                    if (p) setRows([...rows, { ...toRow(p), variant: guessModel(p.name) }]);
                  }}
                  className={inputClass}
                >
                  <option value="">Escolha um produto…</option>
                  {loose.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
            </div>
          )}
          <div className="border-t border-line p-4 sm:max-w-xs md:px-5">
            <Field label="Avisar quando um modelo chegar a" hint="Alerta de estoque baixo no painel.">
              <input name="minimo" type="number" min={0} inputMode="numeric" defaultValue={first?.minStock ?? 1} className={inputClass} />
            </Field>
          </div>
        </Card>

        <Card title="Foto principal">
          <p className="px-4 pt-4 text-sm text-muted md:px-5">Aparece na loja e nos modelos que não têm foto própria. Sem ela, vale a foto do primeiro modelo.</p>
          <PhotoField current={photo.remove ? undefined : first?.group?.image} onChange={setPhoto} />
        </Card>

        <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          {first && (
            <button type="button" className={`${btn.danger} sm:mr-auto`} disabled={action.pending} onClick={removeAll}>
              <Trash2 className="size-4" aria-hidden /> Apagar
            </button>
          )}
          <Link href="/admin/produtos" className={`${btn.secondary} sm:ml-auto`}>Cancelar</Link>
          <button type="submit" disabled={action.pending} className={btn.primary}>
            {action.pending ? "Salvando…" : first ? "Salvar alterações" : "Cadastrar produto"}
          </button>
        </div>
      </form>
    </>
  );
}

/** Foto de um modelo: toca no quadrado para escolher ou trocar. `photo` nulo = tirar a que tem. */
function ModelPhoto({ name, current, photo, onChange }: { name: string; current?: string; photo?: File | null; onChange: (file: File | null | undefined) => void }) {
  const [preview, setPreview] = useState<string>();
  const shown = photo ? preview : photo === null ? undefined : current;
  const label = name || "modelo";
  return (
    <div className="relative shrink-0">
      <label className="pressable flex size-16 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-line bg-surface text-muted hover:border-text/30 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-orange">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- prévia local (blob:) antes do envio
          <img src={shown} alt="" className="size-full object-cover" />
        ) : (
          <ImagePlus className="size-5" aria-hidden />
        )}
        <input
          type="file"
          accept="image/*"
          aria-label={`Foto de ${label}`}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (preview) URL.revokeObjectURL(preview);
            setPreview(URL.createObjectURL(file));
            onChange(file);
          }}
        />
      </label>
      {shown && (
        <button
          type="button"
          onClick={() => onChange(current ? null : undefined)}
          className="pressable absolute -top-2 -right-2 inline-flex size-7 items-center justify-center rounded-full border border-line bg-card text-muted shadow-soft"
          aria-label={`Tirar a foto de ${label}`}
        >
          <X className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}
