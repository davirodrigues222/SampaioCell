"use client";

import Link from "next/link";
import { formatPrice } from "@/lib/format";
import { describeFee, emptyPayLine, feeOverride, feeOverrideError, resolvePayments, type PayLine } from "@/lib/admin/fees";
import { moneyInput, parseMoney } from "@/lib/admin/format";
import type { PaymentSetting } from "@/lib/admin/types";
import { ChoiceGroup, Field, btn, inputClass } from "./ui";

const cents = (v: number) => Math.round(v * 100) / 100;

/** Formas de pagamento da OS: uma só, ou o total dividido em duas. */
export function PaymentLines({
  lines,
  onChange,
  methods,
  total,
}: {
  lines: PayLine[];
  onChange: (lines: PayLine[]) => void;
  methods: PaymentSetting[];
  total: number;
}) {
  const split = lines.length > 1;
  const { items, missing } = resolvePayments(lines, methods, total);
  const update = (i: number, patch: Partial<PayLine>) => onChange(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const toggleSplit = () => {
    if (split) return onChange([{ ...lines[0], amount: "" }]);
    const half = cents(Math.floor(total * 50) / 100);
    onChange([
      { ...lines[0], amount: moneyInput(half) },
      { ...emptyPayLine, amount: moneyInput(cents(total - half)) },
    ]);
  };

  /** Coloca nesta forma o que falta para fechar o total. */
  const fillRest = (i: number) => {
    const other = parseMoney(lines[1 - i].amount) ?? 0;
    update(i, { amount: moneyInput(Math.max(cents(total - (Number.isFinite(other) ? other : 0)), 0)) });
  };

  if (!methods.length) {
    return (
      <p className="text-sm text-muted">
        Nenhuma forma de pagamento cadastrada. Cadastre em <Link href="/admin/configuracoes" className="font-semibold text-text underline">Configurações</Link>.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {lines.map((line, i) => {
        const method = methods.find((m) => m.id === line.methodId);
        const option = method && (method.options.length === 1 ? method.options[0] : method.options.find((o) => o.id === line.optionId));
        const item = split ? items.find((x) => x.methodId === line.methodId && x.optionId === option?.id && x.amount === parseMoney(line.amount)) : items[0];
        return (
          <div key={i} className={split ? "space-y-3 rounded-xl border border-line p-3" : "space-y-3"}>
            <ChoiceGroup
              label={split ? `${i + 1}ª forma` : "Forma de pagamento"}
              options={methods.map((m) => ({ value: m.id, label: m.name }))}
              value={line.methodId}
              onChange={(id) => update(i, id === line.methodId ? { methodId: "", optionId: "", fee: undefined, passFee: undefined } : { methodId: id, optionId: "", fee: undefined, passFee: undefined })}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              {method && method.options.length > 1 && (
                <Field label="Opção">
                  <select value={line.optionId} onChange={(e) => update(i, { optionId: e.target.value, fee: undefined })} className={inputClass}>
                    <option value="" disabled>Escolha…</option>
                    {method.options.map((o) => (
                      <option key={o.id} value={o.id}>{o.label} ({describeFee(o)})</option>
                    ))}
                  </select>
                </Field>
              )}
              {split && (
                <div className="flex items-end gap-2">
                  <Field label="Valor (R$)" className="min-w-0 flex-1">
                    <input value={line.amount} onChange={(e) => update(i, { amount: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
                  </Field>
                  {missing !== 0 && (
                    <button type="button" onClick={() => fillRest(i)} className={`${btn.ghost} px-3!`}>Usar restante</button>
                  )}
                </div>
              )}
            </div>
            {option && (option.percent > 0 || option.fixed > 0) && (
              <label className="flex min-h-11 items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={!!line.passFee}
                  onChange={(e) => update(i, { passFee: e.target.checked || undefined, fee: undefined })}
                  className="mt-0.5 size-5 shrink-0 accent-brand-orange"
                />
                <span>
                  <span className="font-semibold">Repassar a taxa para o cliente</span>
                  <span className="block text-muted tabular-nums">
                    {item && item.surcharge > 0 ? (
                      <>
                        Cliente paga <strong className="text-text">{formatPrice(item.charged)}</strong> ({formatPrice(item.amount)} + {formatPrice(item.surcharge)} de taxa).
                        Passe esse valor na maquininha.
                      </>
                    ) : (
                      "O cliente paga um pouco a mais e a loja recebe o valor cheio."
                    )}
                  </span>
                </span>
              </label>
            )}
            {item && (method?.kind === "cartao" || item.autoFee > 0) && (
              <FeeAdjust autoFee={item.autoFee} paid={item.charged} value={line.fee} onChange={(fee) => update(i, { fee })} />
            )}
          </div>
        );
      })}

      {split && missing !== 0 && (
        <p role="status" className="text-sm font-medium text-amber-800 dark:text-amber-300">
          {missing > 0 ? `Falta ${formatPrice(missing)}` : `Passou ${formatPrice(-missing)}`} para fechar {formatPrice(total)}.
        </p>
      )}
      <button type="button" onClick={toggleSplit} disabled={!split && total < 0.02} className={`${btn.secondary} w-full`}>
        {split ? "Usar uma forma só" : "Dividir em 2 formas"}
      </button>
    </div>
  );
}

/**
 * Mostra a taxa e o líquido. "Ajustar taxa" deixa digitar o que a maquininha
 * realmente cobrou, quando for diferente da cadastrada.
 */
export function FeeAdjust({
  autoFee,
  paid,
  value,
  onChange,
}: {
  autoFee: number;
  paid: number;
  /** undefined = usando a taxa cadastrada. */
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  if (value === undefined) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm text-muted tabular-nums">
        <span>
          {autoFee > 0 ? (
            <>Taxa {formatPrice(autoFee)} · líquido <strong className="text-text">{formatPrice(cents(paid - autoFee))}</strong></>
          ) : (
            "Sem taxa cadastrada"
          )}
        </span>
        <button type="button" onClick={() => onChange(moneyInput(autoFee))} className="min-h-11 font-semibold text-text underline underline-offset-2">
          Ajustar taxa
        </button>
      </div>
    );
  }
  const override = feeOverride(value, paid);
  const fee = override === undefined || Number.isNaN(override) ? autoFee : override;
  return (
    <div className="space-y-2 rounded-xl bg-text/5 p-3">
      <div className="flex items-end gap-2">
        <Field label="Taxa que a maquininha cobrou (R$)" className="min-w-0 flex-1">
          <input autoFocus value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
        </Field>
        <button type="button" onClick={() => onChange(undefined)} className={`${btn.ghost} px-3!`}>Usar a cadastrada</button>
      </div>
      {Number.isNaN(override) ? (
        <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{feeOverrideError}</p>
      ) : (
        <p className="text-sm text-muted tabular-nums">
          Cadastrada: {formatPrice(autoFee)} · você recebe <strong className="text-text">{formatPrice(cents(paid - fee))}</strong>
        </p>
      )}
    </div>
  );
}
