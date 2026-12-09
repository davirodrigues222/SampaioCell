"use client";

import { useState } from "react";
import { Check, ShoppingBag } from "lucide-react";
import { cart } from "./cart-store";

type Props = {
  product: { id: string; slug: string; name: string; price: number; stock: number };
  /** compact: botão dos cards · icon: só o ícone (barra fixa da página do produto) */
  variant?: "compact" | "icon";
};

const base =
  "pressable inline-flex items-center justify-center gap-2 rounded-full bg-brand-orange font-semibold text-black hover:bg-brand-orange-strong active:bg-brand-orange-strong disabled:cursor-not-allowed disabled:bg-line disabled:text-muted";

export function AddToCartButton({ product, variant = "compact" }: Props) {
  const [added, setAdded] = useState(false);
  const soldOut = product.stock <= 0;

  function add() {
    cart.add(
      { id: product.id, slug: product.slug, name: product.name, price: product.price, maxQuantity: product.stock },
      1,
    );
    setAdded(true);
    setTimeout(() => setAdded(false), 1600);
  }

  const label = soldOut ? "Esgotado" : added ? "Adicionado!" : "Adicionar à sacola";
  const shortLabel = soldOut ? "Esgotado" : added ? "Adicionado!" : "Adicionar";
  const Icon = added ? Check : ShoppingBag;

  if (variant === "compact") {
    // No card estreito do celular, o texto curto ("Adicionar") cabe em uma linha
    return (
      <button
        type="button"
        onClick={add}
        disabled={soldOut}
        aria-label={soldOut ? `${product.name} esgotado` : `Adicionar ${product.name} à sacola`}
        className={`${base} min-h-11 w-full px-3 text-sm`}
      >
        <Icon className="size-4 shrink-0" aria-hidden />
        <span className="lg:hidden">{shortLabel}</span>
        <span className="hidden lg:inline">{label}</span>
      </button>
    );
  }

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={add}
        disabled={soldOut}
        aria-label={added ? "Adicionado à sacola" : `Adicionar ${product.name} à sacola`}
        className="pressable inline-flex size-12 shrink-0 items-center justify-center rounded-full border border-line bg-card hover:bg-text/5 active:bg-text/10 disabled:opacity-50"
      >
        <Icon className="size-5" aria-hidden />
      </button>
    );
  }

  return null;
}
