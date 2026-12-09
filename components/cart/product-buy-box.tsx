"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Minus, Plus, ShoppingBag, Zap } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { ONLINE_PAYMENT_ENABLED, startOnlineCheckout } from "@/lib/checkout";
import { whatsappUrl } from "@/lib/whatsapp";
import { WhatsAppIcon } from "../icons";
import { cart } from "./cart-store";

type Product = { id: string; slug: string; name: string; price: number; stock: number };

const pill = "pressable inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 font-semibold disabled:cursor-not-allowed";
const primary = `${pill} bg-brand-orange text-black hover:bg-brand-orange-strong active:bg-brand-orange-strong disabled:bg-line disabled:text-muted`;
const secondary = `${pill} border border-line bg-card hover:bg-text/5 active:bg-text/10 disabled:opacity-50`;
const whatsapp = `${pill} border border-[#1fa855]/60 text-[#15803d] hover:bg-[#25D366]/10 active:bg-[#25D366]/15 dark:border-[#25D366]/60 dark:text-[#25D366]`;

/**
 * "Comprar agora": paga online direto (quando o pagamento estiver ligado).
 * Enquanto não estiver, coloca na sacola e leva para finalizar por lá.
 */
export function useBuyNow(product: Product) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function buyNow(quantity: number) {
    if (!ONLINE_PAYMENT_ENABLED) {
      cart.add({ id: product.id, slug: product.slug, name: product.name, price: product.price, maxQuantity: product.stock }, quantity);
      router.push("/sacola");
      return;
    }
    setBusy(true);
    try {
      window.location.href = await startOnlineCheckout([{ productId: product.id, quantity }]);
    } catch {
      setBusy(false);
      alert("Não foi possível abrir o pagamento agora. Tente de novo ou finalize pelo WhatsApp.");
    }
  }
  return { buyNow, busy };
}

/** Bloco de compra da página do produto: quantidade + comprar agora, sacola e WhatsApp. */
export function ProductBuyBox({ product }: { product: Product }) {
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const { buyNow, busy } = useBuyNow(product);
  const soldOut = product.stock <= 0;

  function addToCart() {
    cart.add({ id: product.id, slug: product.slug, name: product.name, price: product.price, maxQuantity: product.stock }, qty);
    setAdded(true);
    setTimeout(() => setAdded(false), 1600);
  }

  const message = soldOut
    ? `Olá! O produto ${product.name} está esgotado no site. Vai chegar mais?`
    : `Olá! Quero comprar: ${qty}x ${product.name} (${formatPrice(product.price * qty)}).`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="inline-flex items-center justify-between rounded-full border border-line sm:w-36">
          <button
            type="button"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            className="pressable flex size-12 items-center justify-center rounded-full hover:bg-text/5 active:bg-text/10 disabled:opacity-40"
            disabled={qty <= 1 || soldOut}
            aria-label="Diminuir quantidade"
          >
            <Minus className="size-4" />
          </button>
          <span className="min-w-6 text-center font-semibold tabular-nums" aria-live="polite">
            {qty}
          </span>
          <button
            type="button"
            onClick={() => setQty((q) => Math.min(product.stock, q + 1))}
            className="pressable flex size-12 items-center justify-center rounded-full hover:bg-text/5 active:bg-text/10 disabled:opacity-40"
            disabled={qty >= product.stock || soldOut}
            aria-label="Aumentar quantidade"
          >
            <Plus className="size-4" />
          </button>
        </div>
        <button type="button" onClick={() => buyNow(qty)} disabled={soldOut || busy} className={`${primary} w-full sm:w-auto sm:flex-1`}>
          <Zap className="size-5" aria-hidden />
          {soldOut ? "Esgotado" : busy ? "Abrindo pagamento…" : "Comprar agora"}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" onClick={addToCart} disabled={soldOut} className={secondary}>
          {added ? <Check className="size-5" aria-hidden /> : <ShoppingBag className="size-5" aria-hidden />}
          <span aria-live="polite">{added ? "Adicionado!" : "Adicionar à sacola"}</span>
        </button>
        <a href={whatsappUrl(message)} target="_blank" rel="noopener noreferrer" className={whatsapp}>
          <WhatsAppIcon className="size-5" />
          {soldOut ? "Perguntar no WhatsApp" : "Comprar pelo WhatsApp"}
        </a>
      </div>
    </div>
  );
}
