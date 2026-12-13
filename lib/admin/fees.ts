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

/**
 * O que está na tela: a forma, a opção e o valor digitado (o valor só conta quando são duas).
 * `fee` preenchido = taxa ajustada na mão (o que a maquininha realmente cobrou).
 * `passFee` = repassar a taxa: o cliente paga a parte dele + a taxa, e a loja recebe a parte cheia.
 */
export type PayLine = { methodId: string; optionId: string; amount: string; fee?: string; passFee?: boolean };

export const emptyPayLine: PayLine = { methodId: "", optionId: "", amount: "" };

/** Taxa digitada na mão: undefined = usar a cadastrada; NaN = inválida. */
export function feeOverride(text: string | undefined, paid: number) {
  if (text === undefined || !text.trim()) return undefined;
  const fee = parseMoney(text);
  return fee !== undefined && Number.isFinite(fee) && fee >= 0 && cents(fee) < paid ? cents(fee) : NaN;
}

export const feeOverrideError = "A taxa ajustada precisa ser um valor menor que o valor pago.";

/** Confere as formas escolhidas e calcula taxas. Nada escolhido = lista vazia, sem erro. */
export function resolvePayments(lines: PayLine[], methods: PaymentSetting[], total: number) {
  const split = lines.length > 1;
  const result = {
    items: [] as {
      methodId: string;
      optionId: string;
      label: string;
      /** Parte do total da OS paga nesta forma. */
      amount: number;
      /** Acréscimo da taxa repassada (0 sem repasse). */
      surcharge: number;
      /** O que o cliente pagou nesta forma (amount + surcharge). */
      charged: number;
      fee: number;
      net: number;
      passFee: boolean;
      feeAdjusted: boolean;
      autoFee: number;
    }[],
    fees: 0,
    surcharge: 0,
    missing: 0,
    error: "",
  };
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
    const calc = computeFee(amount, option, !!line.passFee);
    const autoFee = calc.fee;
    const override = feeOverride(line.fee, calc.gross);
    if (Number.isNaN(override)) result.error ||= feeOverrideError;
    const feeAdjusted = override !== undefined && !Number.isNaN(override);
    const fee = feeAdjusted ? override : autoFee;
    const label = method.options.length > 1 ? `${method.name} · ${option.label}` : method.name;
    const passFee = calc.surcharge > 0;
    result.items.push({ methodId: method.id, optionId: option.id, label, amount, surcharge: calc.surcharge, charged: calc.gross, fee, net: cents(calc.gross - fee), passFee, feeAdjusted, autoFee });
    result.fees = cents(result.fees + fee);
    result.surcharge = cents(result.surcharge + calc.surcharge);
  }
  result.missing = cents(total - sum);
  if (result.missing !== 0) result.error ||= "A soma das formas de pagamento precisa ser igual ao total.";
  return result;
}

/** O que vai para o banco: a taxa só quando foi ajustada na mão (senão o banco calcula). */
export function paymentsToSave(items: ReturnType<typeof resolvePayments>["items"]) {
  return items.map(({ methodId, optionId, amount, fee, feeAdjusted, passFee }) => ({
    methodId,
    optionId,
    amount,
    ...(passFee && { passFee }),
    ...(feeAdjusted && { fee }),
  }));
}
