"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, ImageOff, ImagePlus, Layers, Package, Plus, Trash2 } from "lucide-react";
import { categories, getCategory, groupProducts } from "@/lib/catalog";
import { formatPrice } from "@/lib/format";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { useAction } from "./use-action";
import type { AdminProduct } from "@/lib/admin/types";
import { ProductGroupForm } from "./product-group";
import { SearchBox } from "./orders";
import { confirmDialog } from "./dialogs";
import { AdminLoading, Badge, Card, EmptyState, Field, PageTitle, btn, inputClass, textareaClass } from "./ui";

/* ---------- Lista ---------- */

export function ProductsList() {
  const data = useAdminData();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  if (!data) return <AdminLoading />;

  const q = query.trim().toLowerCase();
  const byId = new Map(data.products.map((p) => [p.id, p]));
  // produto com modelos: `own` é o primeiro modelo, que abre a tela de todos
  const all = groupProducts(data.products).map((item) => ({ item, own: byId.get(item.models?.[0].id ?? item.id)! }));
  const list = all
    .filter(({ item }) => !category || item.category === category)
    .filter(({ item }) => !q || [item, ...(item.models ?? [])].some((m) => m.name.toLowerCase().includes(q)))
    .sort((a, b) => a.item.name.localeCompare(b.item.name, "pt-BR"));

  return (
    <>
      <PageTitle
        title="Produtos"
        description={`${all.length} produtos cadastrados · ${all.filter((p) => p.own.active).length} aparecem no site`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/produtos/modelos" className={btn.secondary}>
              <Layers className="size-4" aria-hidden /> Produto com modelos
            </Link>
            <Link href="/admin/produtos/novo" className={btn.primary}>
              <Plus className="size-4" aria-hidden /> Novo produto
            </Link>
          </div>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_16rem]">
        <SearchBox value={query} onChange={setQuery} placeholder="Buscar produto" />
        <label>
          <span className="sr-only">Categoria</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
            <option value="">Todas as categorias</option>
            {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
        </label>
      </div>

      <Card>
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map(({ item: p, own }) => (
              <li key={p.id}>
                <Link href={`/admin/produtos/${own.id}`} className={`flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5 ${own.active ? "" : "opacity-60"}`}>
                  <span className="inline-flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-text/6 text-muted">
                    {p.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- miniatura pequena, sem otimização
                      <img src={p.image} alt="" className="size-full object-cover" loading="lazy" />
                    ) : (
                      <Package className="size-5" aria-hidden />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{p.name}</p>
                    <p className="truncate text-sm text-muted">
                      {getCategory(p.category)?.name ?? p.category}
                      {p.models && ` · ${p.models.length} ${p.models.length === 1 ? "modelo" : "modelos"}`}
                      {!own.active && " · oculto no site"}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="font-semibold tabular-nums">
                      {p.priceVaries && <span className="text-xs font-normal text-muted">a partir de </span>}
                      {formatPrice(p.price)}
                    </span>
                    <StockBadge product={{ stock: p.stock, minStock: p.models ? 0 : own.minStock }} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          data.products.length ? (
            <EmptyState icon={Package} title="Nenhum produto encontrado" text="Mude a busca ou a categoria." />
          ) : (
            <div className="flex flex-col items-center px-4 py-12 text-center">
              <Package className="size-8 text-muted" aria-hidden />
              <p className="mt-3 font-semibold">Nenhum produto cadastrado ainda</p>
              <p className="mt-1 max-w-sm text-sm text-muted">Cadastre os produtos da loja: eles aparecem no site assim que forem salvos.</p>
              <Link href="/admin/produtos/novo" className={`${btn.primary} mt-5`}>
                <Plus className="size-4" aria-hidden /> Cadastrar o primeiro produto
              </Link>
            </div>
          )
        )}
      </Card>
    </>
  );
}

export function StockBadge({ product }: { product: Pick<AdminProduct, "stock" | "minStock"> }) {
  if (product.stock === 0) return <Badge tone="danger">Esgotado</Badge>;
  if (product.stock <= product.minStock) return <Badge tone="warning">{product.stock} un.</Badge>;
  return <Badge tone="neutral">{product.stock} un.</Badge>;
}

/* ---------- Formulário (novo / editar) ---------- */

export function parseMoney(value: FormDataEntryValue | null) {
  const n = Number(String(value ?? "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
}
export const money = (v?: number) => (v ? v.toFixed(2).replace(".", ",") : "");

export function ProductForm({ id }: { id?: string }) {
  const data = useAdminData();
  const router = useRouter();
  const action = useAction();
  const [photo, setPhoto] = useState<{ file: File | null; remove: boolean }>({ file: null, remove: false });
  if (!data) return <AdminLoading />;

  const product = id ? data.products.find((p) => p.id === id) : undefined;
  if (id && !product) {
    return (
      <>
        <PageTitle title="Produto não encontrado" back={{ href: "/admin/produtos", label: "Produtos" }} />
        <Card><EmptyState icon={Package} title="Este produto não existe" /></Card>
      </>
    );
  }

  if (product?.group) return <ProductGroupForm key={product.group.id} groupId={product.group.id} />;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    const price = parseMoney(f.get("preco"));
    const stock = Math.max(0, Math.floor(Number(get("estoque") || 0)));
    if (!get("nome") || !price) {
      action.setError("Informe pelo menos o nome e o preço de venda.");
      return;
    }
    const compareAtPrice = parseMoney(f.get("preco_antigo"));
    const ok = await action.run(() =>
      adminActions.saveProduct(
        {
          id: product?.id,
          name: get("nome"),
          category: get("categoria"),
          price,
          compareAtPrice: compareAtPrice && compareAtPrice > price ? compareAtPrice : undefined,
          cost: parseMoney(f.get("custo")),
          description: get("descricao"),
          stock,
          minStock: Math.max(0, Math.floor(Number(get("minimo") || 0))),
          featured: f.get("destaque") === "on",
          active: f.get("ativo") === "on",
        },
        photo.file,
        photo.remove,
      ),
    );
    if (ok) router.push("/admin/produtos");
  }

  const margin = product?.cost ? Math.round(((product.price - product.cost) / product.price) * 100) : undefined;

  return (
    <>
      <PageTitle
        title={product ? "Editar produto" : "Novo produto"}
        back={{ href: "/admin/produtos", label: "Produtos" }}
        description={
          product ? undefined : (
            <>
              Serve para vários aparelhos, como uma capinha?{" "}
              <Link href="/admin/produtos/modelos" className="font-semibold text-text underline">Cadastre com modelos</Link>.
            </>
          )
        }
        actions={
          product?.active ? (
            <Link href={`/produto/${product.slug}`} target="_blank" className={btn.ghost}>
              <ExternalLink className="size-4" aria-hidden /> Ver no site
            </Link>
          ) : undefined
        }
      />
      <form key={product?.id ?? "novo"} onSubmit={handleSubmit} className="space-y-4">
        <Card title="Informações">
          <div className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
            <Field label="Nome do produto" className="sm:col-span-2">
              <input name="nome" required defaultValue={product?.name} autoComplete="off" className={inputClass} />
            </Field>
            <Field label="Categoria">
              <select name="categoria" defaultValue={product?.category ?? categories[0].slug} className={inputClass}>
                {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </Field>
            <div className="flex flex-col justify-end gap-1">
              <Check name="ativo" label="Aparece no site" defaultChecked={product?.active ?? true} />
              <Check name="destaque" label="Destaque na página inicial" defaultChecked={product?.featured ?? false} />
            </div>
            <Field label="Descrição" className="sm:col-span-2">
              <textarea name="descricao" defaultValue={product?.description} className={textareaClass} />
            </Field>
          </div>
        </Card>

        <Card title="Preço">
          <div className="grid gap-4 p-4 sm:grid-cols-3 md:p-5">
            <Field label="Preço de venda (R$)">
              <input name="preco" required inputMode="decimal" defaultValue={money(product?.price)} placeholder="0,00" className={inputClass} />
            </Field>
            <Field label="Preço antigo (R$)" hint="Preencha para mostrar como promoção.">
              <input name="preco_antigo" inputMode="decimal" defaultValue={money(product?.compareAtPrice)} placeholder="0,00" className={inputClass} />
            </Field>
            <Field label="Preço de custo (R$)" hint={margin !== undefined ? `Margem atual: ${margin}%` : "Só a equipe vê."}>
              <input name="custo" inputMode="decimal" defaultValue={money(product?.cost)} placeholder="0,00" className={inputClass} />
            </Field>
          </div>
        </Card>

        <Card title="Estoque">
          <div className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
            <Field label="Quantidade em estoque" hint={product ? "Mudanças aqui ficam registradas como ajuste. Para entradas de mercadoria, use a tela Estoque." : undefined}>
              <input name="estoque" type="number" min={0} inputMode="numeric" defaultValue={product?.stock ?? 0} className={inputClass} />
            </Field>
            <Field label="Avisar quando chegar a" hint="Alerta de estoque baixo no painel.">
              <input name="minimo" type="number" min={0} inputMode="numeric" defaultValue={product?.minStock ?? 3} className={inputClass} />
            </Field>
          </div>
        </Card>

        <Card title="Foto">
          <PhotoField current={photo.remove ? undefined : product?.image} onChange={setPhoto} />
        </Card>

        <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          {product && (
            <button
              type="button"
              className={`${btn.danger} sm:mr-auto`}
              disabled={action.pending}
              onClick={async () => {
                const sure = await confirmDialog({
                  title: `Apagar "${product.name}"?`,
                  message: "Para só tirar do site, desmarque “Aparece no site”.",
                  confirmLabel: "Apagar",
                  danger: true,
                });
                if (!sure) return;
                if (await action.run(() => adminActions.deleteProduct(product.id))) router.push("/admin/produtos");
              }}
            >
              <Trash2 className="size-4" aria-hidden /> Apagar
            </button>
          )}
          <Link href="/admin/produtos" className={`${btn.secondary} sm:ml-auto`}>Cancelar</Link>
          <button type="submit" disabled={action.pending} className={btn.primary}>
            {action.pending ? "Salvando…" : product ? "Salvar alterações" : "Cadastrar produto"}
          </button>
        </div>
      </form>
    </>
  );
}

/** Escolher/trocar/remover a foto. No celular, abre a câmera ou a galeria. */
export function PhotoField({ current, onChange }: { current?: string; onChange: (v: { file: File | null; remove: boolean }) => void }) {
  const [preview, setPreview] = useState<string | null>(null);
  const shown = preview ?? current;

  return (
    <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center md:p-5">
      <div className="relative size-32 shrink-0 overflow-hidden rounded-2xl border border-line bg-surface">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- prévia local (blob:) antes do envio
          <img src={shown} alt="Foto do produto" className="size-full object-cover" />
        ) : (
          <span className="flex size-full flex-col items-center justify-center gap-1 text-xs text-muted">
            <ImageOff className="size-6" aria-hidden /> Sem foto
          </span>
        )}
      </div>
      <div className="space-y-2 text-sm">
        <label className={`${btn.secondary} cursor-pointer`}>
          <ImagePlus className="size-4" aria-hidden />
          {shown ? "Trocar foto" : "Escolher foto"}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (preview) URL.revokeObjectURL(preview);
              setPreview(URL.createObjectURL(file));
              onChange({ file, remove: false });
            }}
          />
        </label>
        {shown && (
          <button
            type="button"
            className={`${btn.ghost} text-red-700 dark:text-red-300`}
            onClick={() => {
              if (preview) URL.revokeObjectURL(preview);
              setPreview(null);
              onChange({ file: null, remove: true });
            }}
          >
            Remover foto
          </button>
        )}
        <p className="text-xs text-muted">Foto quadrada fica melhor. Ela é diminuída automaticamente antes de enviar.</p>
      </div>
    </div>
  );
}

export function Check({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-5 accent-brand-orange" />
      <span className="font-semibold">{label}</span>
    </label>
  );
}
