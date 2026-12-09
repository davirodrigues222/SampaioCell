import type { FeeOption } from "./types";

const cents = (v: number) => Math.round(v * 100) / 100;

/**
 * Mesma conta do banco (create_counter_sale):
 * - sem repasse: cliente paga o valor da venda e a taxa sai do que a loja recebe;
 * - com repasse: o valor sobe para a loja receber o valor cheio.
 */
export function computeFee(base: number, option: Pick<FeeOption, "percent" | "fixed"> | undefined, passFee: boolean) {
  const pct = option?.percent ?? 0;
  const fixed = option?.fixed ?? 0;
  const gross = passFee && (pct > 0 || fixed > 0) ? cents((base + fixed) / (1 - pct / 100)) : cents(base);
  const fee = cents((gross * pct) / 100 + fixed);
  return { gross, fee, net: cents(gross - fee), surcharge: cents(gross - base) };
}

/** "3,15%" ou "3,15% + R$ 0,50" ou "sem taxa". */
export function describeFee(o: Pick<FeeOption, "percent" | "fixed">) {
  const parts: string[] = [];
  if (o.percent) parts.push(`${o.percent.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`);
  if (o.fixed) parts.push(o.fixed.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
  return parts.length ? parts.join(" + ") : "sem taxa";
}
