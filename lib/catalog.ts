/**
 * Catálogo: tipos e categorias.
 * Os produtos vêm do banco (Supabase) — veja lib/catalog-server.ts.
 * As categorias ficam aqui no código porque mudam raramente e definem os ícones.
 */

export type CategoryIcon =
  | "case"
  | "screen"
  | "charger"
  | "headphones"
  | "speaker"
  | "watch"
  | "games"
  | "home"
  | "cap"
  | "phone";

export type Category = {
  slug: string;
  name: string;
  description: string;
  icon: CategoryIcon;
};

export type Product = {
  id: string;
  slug: string;
  name: string;
  category: string; // slug da categoria
  price: number;
  /** Preço antigo, quando houver promoção */
  compareAtPrice?: number;
  description: string;
  stock: number;
  featured?: boolean;
  /** (Modelo sem foto própria mostra a foto principal do produto.) URL da foto. Sem foto, mostramos uma arte com o ícone da categoria. */
  image?: string;
  /** Modelo de um produto com vários (ex.: "iPhone 13"). O `name` já vem completo. */
  variant?: string;
  group?: { id: string; name: string; slug: string; image?: string };
  /** Foto só deste modelo. */
  ownImage?: string;
  /** Só no item que junta os modelos: `price` é o menor e `stock` é a soma. */
  models?: Product[];
  priceVaries?: boolean;
};

const byModel = (a: Product, b: Product) => (a.variant ?? "").localeCompare(b.variant ?? "", "pt-BR", { numeric: true });

/** Junta os modelos do mesmo produto num item só. */
export function groupProducts(products: Product[]): Product[] {
  const groups = new Map<string, Product[]>();
  for (const p of products) if (p.group) groups.set(p.group.id, [...(groups.get(p.group.id) ?? []), p]);
  const seen = new Set<string>();
  return products.flatMap((p) => {
    if (!p.group) return [p];
    if (seen.has(p.group.id)) return [];
    seen.add(p.group.id);
    const models = groups.get(p.group.id)!.sort(byModel);
    // modelo esgotado só conta no "a partir de" se todos estiverem esgotados
    const inStock = models.filter((m) => m.stock > 0);
    const prices = (inStock.length ? inStock : models).map((m) => m.price);
    const price = Math.min(...prices);
    return [
      {
        id: p.group.id,
        slug: p.group.slug,
        name: p.group.name,
        category: p.category,
        description: p.description,
        featured: p.featured,
        image: p.group.image ?? models.find((m) => m.ownImage)?.ownImage,
        price,
        priceVaries: prices.some((v) => v !== price),
        stock: models.reduce((s, m) => s + m.stock, 0),
        models,
      },
    ];
  });
}

export const categories: Category[] = [
  { slug: "capinhas", name: "Capinhas", description: "Proteção com estilo para o seu aparelho", icon: "case" },
  { slug: "peliculas", name: "Películas", description: "Vidro 3D, privacidade e cerâmica", icon: "screen" },
  { slug: "carregadores-e-cabos", name: "Carregadores e Cabos", description: "Turbo, USB-C, Lightning e veicular", icon: "charger" },
  { slug: "fones", name: "Fones de Ouvido", description: "Bluetooth, com fio e esportivos", icon: "headphones" },
  { slug: "caixas-de-som", name: "Caixas de Som", description: "Portáteis e bluetooth", icon: "speaker" },
  { slug: "smartwatches", name: "Smartwatches", description: "Relógios inteligentes e pulseiras", icon: "watch" },
  { slug: "games", name: "Games", description: "Videogames retrô e controles", icon: "games" },
  { slug: "casa-e-variedades", name: "Casa e Variedades", description: "Controles de TV, rádios, garrafas e mais", icon: "home" },
  { slug: "bones", name: "Bonés", description: "Modelos aba curva e ajustáveis", icon: "cap" },
  { slug: "celulares", name: "Celulares", description: "Aparelhos disponíveis na loja", icon: "phone" },
];

export function getCategory(slug: string) {
  return categories.find((c) => c.slug === slug);
}
