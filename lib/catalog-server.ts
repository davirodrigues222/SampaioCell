import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { supabasePublic } from "@/lib/supabase/server";
import type { Product } from "./catalog";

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
    image: r.image_url ?? undefined,
  };
}

/** Todos os produtos ativos (em cache; renovado pelo painel). */
export async function getProducts(): Promise<Product[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");
  const { data, error } = await supabasePublic()
    .from("products")
    .select("id, slug, name, category, price, compare_at_price, description, stock, featured, image_url")
    .eq("active", true)
    .order("name");
  if (error) throw new Error(`Não foi possível carregar os produtos: ${error.message}`);
  return (data as Row[]).map(toProduct);
}

export async function getProduct(slug: string) {
  return (await getProducts()).find((p) => p.slug === slug);
}

export async function getProductsByCategory(slug: string) {
  return (await getProducts()).filter((p) => p.category === slug);
}

/** Destaques; sem nenhum marcado, mostra os primeiros com estoque. */
export async function getFeaturedProducts(limit = 8) {
  const all = await getProducts();
  const featured = all.filter((p) => p.featured);
  return (featured.length ? featured : all.filter((p) => p.stock > 0)).slice(0, limit);
}

export async function getRelatedProducts(product: Product, limit = 4) {
  return (await getProducts()).filter((p) => p.category === product.category && p.id !== product.id).slice(0, limit);
}
