import { parseMoney } from "./format";
import type { FeeOption, PaymentSetting } from "./types";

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

/* ---------- Pagamento da OS (uma ou duas formas) ---------- */

/** O que está na tela: a forma, a opção e o valor digitado (o valor só conta quando são duas). */
export type PayLine = { methodId: string; optionId: string; amount: string };

export const emptyPayLine: PayLine = { methodId: "", optionId: "", amount: "" };

/** Confere as formas escolhidas e calcula taxas. Nada escolhido = lista vazia, sem erro. */
export function resolvePayments(lines: PayLine[], methods: PaymentSetting[], total: number) {
  const split = lines.length > 1;
  const result = { items: [] as { methodId: string; optionId: string; label: string; amount: number; fee: number; net: number }[], fees: 0, missing: 0, error: "" };
  if (!split && !lines[0]?.methodId) return result;

  let sum = 0;
  for (const line of lines) {
    const amount = split ? (parseMoney(line.amount) ?? 0) : total;
    const method = methods.find((m) => m.id === line.methodId);
    const option = method && (method.options.length === 1 ? method.options[0] : method.options.find((o) => o.id === line.optionId));
    if (!method) result.error ||= "Escolha a forma de pagamento.";
    else if (!option) result.error ||= `Escolha a opção de ${method.name} (débito, crédito...).`;
    if (!(amount > 0)) {
      result.error ||= "Cada forma de pagamento precisa de um valor maior que zero.";
      continue;
    }
    sum = cents(sum + amount);
    if (!method || !option) continue;
    const { fee, net } = computeFee(amount, option, false);
    const label = method.options.length > 1 ? `${method.name} · ${option.label}` : method.name;
    result.items.push({ methodId: method.id, optionId: option.id, label, amount, fee, net });
    result.fees = cents(result.fees + fee);
  }
  result.missing = cents(total - sum);
  if (result.missing !== 0) result.error ||= "A soma das formas de pagamento precisa ser igual ao total.";
  return result;
}
