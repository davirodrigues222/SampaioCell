import type { Address, ShippingQuote } from "@/lib/delivery";
import { formatPrice } from "@/lib/format";

const input = "mt-2 h-12 w-full rounded-xl border border-line bg-surface px-4 focus:border-brand-orange focus:outline-none disabled:opacity-70";

const fields: { key: keyof Address; label: string; wide?: boolean; numeric?: boolean; placeholder?: string; autoComplete: string }[] = [
  { key: "zip", label: "CEP", numeric: true, placeholder: "60000-000", autoComplete: "postal-code" },
  { key: "number", label: "Número", placeholder: "Ex.: 120", autoComplete: "off" },
  { key: "street", label: "Rua", wide: true, autoComplete: "address-line1" },
  { key: "complement", label: "Complemento ou ponto de referência", wide: true, placeholder: "Opcional", autoComplete: "address-line2" },
  { key: "district", label: "Bairro", autoComplete: "address-level3" },
  { key: "city", label: "Cidade", autoComplete: "address-level2" },
];

/** Endereço para receber em casa e o frete calculado. */
export function DeliveryAddress({
  address,
  quote,
  disabled,
  onChange,
}: {
  address: Address;
  quote: ShippingQuote | null;
  disabled: boolean;
  onChange: (a: Address) => void;
}) {
  return (
    <fieldset className="grid grid-cols-2 gap-x-3 gap-y-4" disabled={disabled}>
      <legend className="sr-only">Endereço de entrega</legend>
      {fields.map((f) => (
        <label key={f.key} className={f.wide ? "col-span-2 block" : "block min-w-0"}>
          <span className="text-sm font-semibold">{f.label}</span>
          <input
            value={address[f.key]}
            onChange={(e) => onChange({ ...address, [f.key]: e.target.value })}
            inputMode={f.numeric ? "numeric" : undefined}
            maxLength={f.numeric ? 9 : 120}
            placeholder={f.placeholder}
            autoComplete={f.autoComplete}
            enterKeyHint="next"
            className={input}
          />
        </label>
      ))}
      {quote && (
        <p role="status" className="col-span-2 flex items-baseline justify-between gap-3 rounded-xl bg-text/5 px-4 py-3 text-sm">
          <span>
            <span className="font-semibold">Frete</span>
            <span className="block text-xs text-muted">Cerca de {quote.minutes} min depois que a loja chamar o entregador</span>
          </span>
          <span className="font-semibold tabular-nums">{formatPrice(quote.fee)}</span>
        </p>
      )}
    </fieldset>
  );
}
