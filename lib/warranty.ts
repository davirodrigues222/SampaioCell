import { store } from "./store-info";

/** Prazo da garantia em texto. Sem dias = OS antiga, com o prazo padrão da loja (3 meses). */
export function warrantyLabel(days?: number | null) {
  return days ? `${days} dias` : `${store.repairWarrantyMonths} meses`;
}

/** Fim da garantia, contada da entrega do aparelho. */
export function warrantyEnd(deliveredAt: string, days?: number | null) {
  const d = new Date(deliveredAt);
  if (days) d.setDate(d.getDate() + days);
  else d.setMonth(d.getMonth() + store.repairWarrantyMonths);
  return d.toISOString();
}
