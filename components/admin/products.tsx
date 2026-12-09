"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, ImageOff, Package, Plus, Trash2 } from "lucide-react";
import { categories, getCategory } from "@/lib/catalog";
import { formatPrice } from "@/lib/format";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { useAdminUser } from "@/lib/admin/session";
import type { AdminProduct } from "@/lib/admin/types";
import { SearchBox } from "./orders";
import { AdminLoading, Badge, Card, EmptyState, Field, PageTitle, btn, inputClass, textareaClass } from "./ui";

/* ---------- Lista ---------- */

export function ProductsList() {
  const data = useAdminData();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  if (!data) return <AdminLoading />;

  const q = query.trim().toLowerCase();
  const list = data.products
    .filter((p) => !category || p.category === category)
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  return (
    <>
      <PageTitle
        title="Produtos"
        description={`${data.products.length} produtos cadastrados · ${data.products.filter((p) => p.active).length} aparecem no site`}
        actions={
          <Link href="/admin/produtos/novo" className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Novo produto
          </Link>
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
            {list.map((p) => (
              <li key={p.id}>
                <Link href={`/admin/produtos/${p.id}`} className={`flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5 ${p.active ? "" : "opacity-60"}`}>
                  <span className="hidden size-11 shrink-0 items-center justify-center rounded-xl bg-text/6 text-muted sm:inline-flex">
                    <Package className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{p.name}</p>
                    <p className="truncate text-sm text-muted">
                      {getCategory(p.category)?.name ?? p.category}
                      {!p.active && " · oculto no site"}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="font-semibold tabular-nums">{formatPrice(p.price)}</span>
                    <StockBadge product={p} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Package} title="Nenhum produto encontrado" />
        )}
      </Card>
    </>
  );
}

export function StockBadge({ product }: { product: AdminProduct }) {
  if (product.stock === 0) return <Badge tone="danger">Esgotado</Badge>;
  if (product.stock <= product.minStock) return <Badge tone="warning">{product.stock} un.</Badge>;
  return <Badge tone="neutral">{product.stock} un.</Badge>;
}

/* ---------- Formulário (novo / editar) ---------- */

function parseMoney(value: FormDataEntryValue | null) {
  const n = Number(String(value ?? "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
}
const money = (v?: number) => (v ? v.toFixed(2).replace(".", ",") : "");

export function ProductForm({ id }: { id?: string }) {
  const data = useAdminData();
  const user = useAdminUser();
  const router = useRouter();
  const [error, setError] = useState("");
  if (!data || !user) return <AdminLoading />;

  const product = id ? data.products.find((p) => p.id === id) : undefined;
  if (id && !product) {
    return (
      <>
        <PageTitle title="Produto não encontrado" back={{ href: "/admin/produtos", label: "Produtos" }} />
        <Card><EmptyState icon={Package} title="Este produto não existe" /></Card>
      </>
    );
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    const price = parseMoney(f.get("preco"));
    const stock = Math.max(0, Math.floor(Number(get("estoque") || 0)));
    if (!get("nome") || !price) {
      setError("Informe pelo menos o nome e o preço de venda.");
      return;
    }
    const compareAtPrice = parseMoney(f.get("preco_antigo"));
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
        image: product?.image,
      },
      user!.name,
    );
    router.push("/admin/produtos");
  }

  const margin = product?.cost ? Math.round(((product.price - product.cost) / product.price) * 100) : undefined;

  return (
    <>
      <PageTitle
        title={product ? "Editar produto" : "Novo produto"}
        back={{ href: "/admin/produtos", label: "Produtos" }}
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
          <div className="flex items-center gap-3 p-4 text-sm text-muted md:p-5">
            <ImageOff className="size-5 shrink-0" aria-hidden />
            O envio de fotos chega junto com o banco de dados. Por enquanto, o site mostra a arte da categoria.
          </div>
        </Card>

        <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{error}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          {product && (
            <button
              type="button"
              className={`${btn.danger} sm:mr-auto`}
              onClick={() => {
                if (confirm(`Apagar "${product.name}"? Para só tirar do site, desmarque "Aparece no site".`)) {
                  adminActions.deleteProduct(product.id);
                  router.push("/admin/produtos");
                }
              }}
            >
              <Trash2 className="size-4" aria-hidden /> Apagar
            </button>
          )}
          <Link href="/admin/produtos" className={`${btn.secondary} sm:ml-auto`}>Cancelar</Link>
          <button type="submit" className={btn.primary}>{product ? "Salvar alterações" : "Cadastrar produto"}</button>
        </div>
      </form>
    </>
  );
}

function Check({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-5 accent-brand-orange" />
      <span className="font-semibold">{label}</span>
    </label>
  );
}
