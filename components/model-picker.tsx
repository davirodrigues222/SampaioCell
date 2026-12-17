import Link from "next/link";
import type { Product } from "@/lib/catalog";

/** Modelos de um produto. Cada um tem o próprio endereço; trocar não rola a página. */
export function ModelPicker({ models, selected }: { models: Product[]; selected?: string }) {
  return (
    <nav aria-label="Modelos">
      <p className="text-sm font-semibold">{selected ? "Modelo" : "Escolha o modelo do seu aparelho"}</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {models.map((m) => {
          const active = m.id === selected;
          const soldOut = m.stock <= 0;
          return (
            <li key={m.id}>
              <Link
                href={`/produto/${m.slug}`}
                replace
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={`pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium ${
                  active
                    ? "border-brand-orange bg-brand-orange text-black"
                    : `border-line bg-card hover:border-text/30 active:border-text/30 ${soldOut ? "text-muted" : ""}`
                }`}
              >
                {m.variant}
                {soldOut && <span className="text-xs">(esgotado)</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
