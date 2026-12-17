import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { supabasePublic } from "@/lib/supabase/server";
import { groupProducts, type Product } from "./catalog";

/** Etiqueta do cache do catálogo: o painel a renova sempre que um produto muda. */
export const CATALOG_TAG = "catalogo";

/** Endereço reservado para o build quando a loja ainda não tem produtos (exigência do Cache Components). */
export const PLACEHOLDER_SLUG = "__sem-produtos__";

type Row = {
  id: string;
  slug: string;
  name: string;
  category: string;
  price: number;
  compare_at_price: number | null;
  description: string;
  stock: number;
  featured: boolean;
  image_url: string | null;
  group_id: string | null;
  group_name: string | null;
  group_slug: string | null;
  group_image_url: string | null;
  variant: string | null;
};

function toProduct(r: Row): Product {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    category: r.category,
    price: Number(r.price),
    compareAtPrice: r.compare_at_price ? Number(r.compare_at_price) : undefined,
    description: r.description,
    stock: r.stock,
    featured: r.featured,
    image: r.image_url ?? r.group_image_url ?? undefined,
    ownImage: r.image_url ?? undefined,
    variant: r.variant ?? undefined,
    group: r.group_id ? { id: r.group_id, name: r.group_name!, slug: r.group_slug!, image: r.group_image_url ?? undefined } : undefined,
  };
}

/** Todos os produtos ativos, um por modelo (em cache; renovado pelo painel). */
export async function getProducts(): Promise<Product[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");
  const { data, error } = await supabasePublic()
    .from("products")
    .select("id, slug, name, category, price, compare_at_price, description, stock, featured, image_url, group_id, group_name, group_slug, group_image_url, variant")
    .eq("active", true)
    .order("name");
  if (error) throw new Error(`Não foi possível carregar os produtos: ${error.message}`);
  return (data as Row[]).map(toProduct);
}

/** Como aparece na loja: os modelos do mesmo produto juntos num cartão só. */
export async function getListedProducts() {
  return groupProducts(await getProducts());
}

/**
 * Produto da página. `siblings`: todos os modelos, quando ele tem.
 * No endereço do produto com modelos, nenhum foi escolhido ainda (`product.models`).
 */
export async function getProduct(slug: string): Promise<{ product: Product; siblings?: Product[] } | undefined> {
  const all = await getProducts();
  const listed = groupProducts(all);
  const product = listed.find((p) => p.slug === slug) ?? all.find((p) => p.slug === slug);
  if (!product) return undefined;
  return { product, siblings: product.models ?? listed.find((p) => p.id === product.group?.id)?.models };
}

export async function getProductsByCategory(slug: string) {
  return (await getListedProducts()).filter((p) => p.category === slug);
}

/** Destaques; sem nenhum marcado, mostra os primeiros com estoque. */
export async function getFeaturedProducts(limit = 8) {
  const all = await getListedProducts();
  const featured = all.filter((p) => p.featured);
  return (featured.length ? featured : all.filter((p) => p.stock > 0)).slice(0, limit);
}

export async function getRelatedProducts(product: Product, limit = 4) {
  const self = product.group?.id ?? product.id;
  return (await getListedProducts()).filter((p) => p.category === product.category && p.id !== self).slice(0, limit);
}
