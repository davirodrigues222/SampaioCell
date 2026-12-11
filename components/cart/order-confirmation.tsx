"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { cart } from "./cart-store";

/** Pedido pago: a sacola já virou compra. Só na primeira visita, para não apagar uma sacola nova. */
export function ClearCart({ order }: { order: number }) {
  useEffect(() => {
    const key = `sampaiocell:pago:${order}`;
    try {
      if (window.localStorage.getItem(key)) return;
      window.localStorage.setItem(key, "1");
    } catch {
      // armazenamento bloqueado: esvazia mesmo assim
    }
    cart.clear();
  }, [order]);
  return null;
}

/** Enquanto o pagamento não cai, confere de novo a cada 5 segundos (por até 5 minutos). */
export function WaitForPayment() {
  const router = useRouter();
  useEffect(() => {
    let tries = 0;
    const timer = setInterval(() => {
      if (++tries > 60) return clearInterval(timer);
      if (document.visibilityState === "visible") router.refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
