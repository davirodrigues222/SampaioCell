import type { MetadataRoute } from "next";
import { categories } from "@/lib/catalog";
import { getProducts } from "@/lib/catalog-server";
import { SITE_URL } from "@/lib/site-url";

/** Páginas que o Google deve conhecer. Categorias sem produto ficam de fora. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await getProducts();
  const usedCategories = new Set(products.map((p) => p.category));
  const paths = ["", "/loja", "/assistencia", "/sobre", "/contato", "/termos", "/privacidade"];

  return [
    ...paths.map((path) => ({ url: `${SITE_URL}${path}` })),
    ...categories.filter((c) => usedCategories.has(c.slug)).map((c) => ({ url: `${SITE_URL}/loja/${c.slug}` })),
    ...products.map((p) => ({ url: `${SITE_URL}/produto/${p.slug}` })),
  ];
}
