import Link from "next/link";
import type { CategoryIcon, Product } from "@/lib/catalog";
import { formatPrice } from "@/lib/format";
import { ProductVisual } from "./product-visual";

/**
 * Modelos de um produto. Cada um tem o próprio endereço; trocar não rola a página.
 * Com foto em algum modelo, viram quadros com foto e preço; sem nenhuma, botões só com o nome.
 */
export function ModelPicker({ models, selected, icon }: { models: Product[]; selected?: string; icon: CategoryIcon }) {
  const withPhotos = models.some((m) => m.ownImage);
  return (
    <nav aria-label="Modelos">
      <p className="text-sm font-semibold">{selected ? "Modelo" : "Escolha o modelo do seu aparelho"}</p>
      <ul className={`mt-2 ${withPhotos ? "grid grid-cols-3 gap-2 sm:grid-cols-4" : "flex flex-wrap gap-2"}`}>
        {models.map((m) => {
          const active = m.id === selected;
          const soldOut = m.stock <= 0;
          const link = { href: `/produto/${m.slug}`, replace: true, scroll: false, "aria-current": active ? ("page" as const) : undefined };
          return (
            <li key={m.id} className={withPhotos ? "flex min-w-0" : undefined}>
              {withPhotos ? (
                <Link
                  {...link}
                  className={`pressable flex w-full flex-col rounded-2xl border-2 bg-card p-1.5 text-center ${
                    active ? "border-brand-orange" : "border-line hover:border-text/30 active:border-text/30"
                  }`}
                >
                  <ProductVisual name="" image={m.image} icon={icon} size="thumb" className={`rounded-xl ${soldOut ? "opacity-50" : ""}`} />
                  <span className={`mt-1.5 text-xs leading-tight font-semibold sm:text-sm ${soldOut ? "text-muted" : ""}`}>{m.variant}</span>
                  <span className="mt-auto pt-0.5 text-xs text-muted tabular-nums">{soldOut ? "Esgotado" : formatPrice(m.price)}</span>
                </Link>
              ) : (
                <Link
                  {...link}
                  className={`pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium ${
                    active
                      ? "border-brand-orange bg-brand-orange text-black"
                      : `border-line bg-card hover:border-text/30 active:border-text/30 ${soldOut ? "text-muted" : ""}`
                  }`}
                >
                  {m.variant}
                  {soldOut && <span className="text-xs">(esgotado)</span>}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
