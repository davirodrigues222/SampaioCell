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
  /** URL da foto. Sem foto, mostramos uma arte com o ícone da categoria. */
  image?: string;
};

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
