"use client";

import { useState } from "react";
import Link from "next/link";
import { Minus, Plus, Trash2 } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { parseMoney } from "@/lib/admin/format";
import { fetchParts, useDebounced, useRemote } from "@/lib/admin/queries";
import type { PartLine, PartsClosing, ServiceOrder } from "@/lib/admin/types";
import { Combobox } from "./combobox";
import { ChoiceGroup, Field, iconBtn, inputClass } from "./ui";

export const linesCost = (lines: PartLine[]) => Math.round(lines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0) * 100) / 100;

/** Peças para a busca: some na hora quando o texto é apagado. */
function usePartSearch(text: string) {
  const search = useDebounced(text);
  const result = useRemote(`pecas:${search}`, async () => (search.length < 2 ? [] : (await fetchParts({ filter: "todas", search, category: "", sort: "nome", limit: 8 })).items));
  return { ...result, parts: text.trim().length < 2 ? [] : (result.value ?? []), searched: search.length >= 2 && result.value !== undefined && !result.loading };
}

/** Escolhe peças do estoque e a quantidade. Quem usa salva junto com a OS ou o retorno. */
export function PartsPicker({ id, lines, onChange, locked = false }: { id: string; lines: PartLine[]; onChange: (lines: PartLine[]) => void; locked?: boolean }) {
  const [text, setText] = useState("");
  /** Peça tocada que está sem estoque. */
  const [empty, setEmpty] = useState("");
  const { parts, error, searched } = usePartSearch(text);
  const free = parts.filter((p) => !lines.some((l) => l.partId === p.id));

  const pick = (partId: string) => {
    const p = parts.find((x) => x.id === partId);
    if (!p) return;
    if (p.quantity <= 0) return setEmpty(p.name);
    onChange([...lines, { partId: p.id, name: p.name, quantity: 1, unitCost: p.cost, max: p.quantity }]);
    setText("");
  };
  const setQuantity = (line: PartLine, quantity: number) =>
    onChange(lines.map((l) => (l.partId === line.partId ? { ...l, quantity: Math.min(Math.max(quantity, 1), l.max) } : l)));

  return (
    <div className="space-y-3">
      {!locked && (
        <Combobox
          id={id}
          label="Peças do estoque"
          hint={error ?? (empty ? `${empty} está sem estoque. Dê entrada na tela Peças primeiro.` : searched && !free.length ? "Nenhuma peça encontrada. Cadastre na tela Peças ou use o custo de outras peças." : "Busque pelo nome, modelo ou código. A baixa é feita ao salvar.")}
          value={text}
          onChange={(t) => {
            setText(t);
            setEmpty("");
          }}
          options={free.map((p) => ({ key: p.id, label: p.models ? `${p.name} (${p.models})` : p.name, detail: p.quantity ? `${p.quantity} un. · ${formatPrice(p.cost)}` : "sem estoque" }))}
          onPick={pick}
          placeholder="Ex.: tela A15"
        />
      )}
      {locked && <p className="text-sm font-semibold">Peças do estoque</p>}
      {lines.length > 0 ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {lines.map((l) => (
            <li key={l.partId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <div className="min-w-0 flex-1 basis-36">
                <p className="truncate text-sm font-semibold">{l.name}</p>
                <p className="text-xs text-muted tabular-nums">
                  {locked && `${l.quantity} × `}
                  {formatPrice(l.unitCost)} cada{!locked && ` · até ${l.max}`}
                </p>
              </div>
              {!locked && (
                <div className="flex items-center">
                  <button type="button" onClick={() => setQuantity(l, l.quantity - 1)} disabled={l.quantity <= 1} className={iconBtn} aria-label={`Diminuir ${l.name}`}>
                    <Minus className="size-4" aria-hidden />
                  </button>
                  <span className="min-w-8 text-center font-semibold tabular-nums" aria-live="polite">{l.quantity}</span>
                  <button type="button" onClick={() => setQuantity(l, l.quantity + 1)} disabled={l.quantity >= l.max} className={iconBtn} aria-label={`Aumentar ${l.name}`}>
                    <Plus className="size-4" aria-hidden />
                  </button>
                  <button type="button" onClick={() => onChange(lines.filter((x) => x.partId !== l.partId))} className={iconBtn} aria-label={`Tirar ${l.name}`}>
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        locked && <p className="text-sm text-muted">Nenhuma.</p>
      )}
      {locked && <p className="text-xs text-muted">OS encerrada: as peças do estoque não mudam mais.</p>}
    </div>
  );
}

/* ---------- Cancelar ou encerrar sem conserto ---------- */

export type ClosingState = {
  /** Peças do estoque que NÃO voltam. */
  lost: string[];
  outcome: "" | "devolvida" | "estoque" | "perdida";
  amount: string;
  received: "sim" | "nao";
  partId: string;
  partName: string;
  quantity: string;
};

export const emptyClosing: ClosingState = { lost: [], outcome: "", amount: "", received: "nao", partId: "", partName: "", quantity: "1" };

/** Confere as respostas e monta o que o banco espera. */
export function closingToSave(v: ClosingState, so: ServiceOrder, lines: PartLine[]): { error: string } | { parts?: PartsClosing } {
  const outside = so.partsCost ?? 0;
  if (!lines.length && !outside) return {};
  const parts: PartsClosing = { back: lines.filter((l) => !v.lost.includes(l.partId)).map((l) => l.partId) };
  if (outside) {
    if (!v.outcome) return { error: "Diga o que aconteceu com a peça comprada para esta OS." };
    if (v.outcome === "devolvida") {
      const amount = v.amount.trim() ? parseMoney(v.amount) : outside;
      if (amount === undefined || !(amount >= 0)) return { error: "Confira o valor do reembolso." };
      parts.outside = { outcome: "devolvida", amount, received: v.received === "sim" };
    } else if (v.outcome === "estoque") {
      const quantity = Number(v.quantity);
      if (!v.partId && !v.partName.trim()) return { error: "Escolha a peça do estoque ou digite o nome de uma nova." };
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return { error: "Informe quantas peças ficaram." };
      parts.outside = { outcome: "estoque", partId: v.partId || null, partName: v.partName.trim(), quantity };
    } else parts.outside = { outcome: "perdida" };
  }
  return { parts };
}

/** O que aconteceu com as peças da OS que não vai ser consertada. */
export function PartsClosingFields({ so, lines, value: v, onChange }: { so: ServiceOrder; lines: PartLine[]; value: ClosingState; onChange: (v: ClosingState) => void }) {
  const set = (patch: Partial<ClosingState>) => onChange({ ...v, ...patch });
  const { parts } = usePartSearch(v.outcome === "estoque" && !v.partId ? v.partName : "");
  const outside = so.partsCost ?? 0;
  return (
    <div className="space-y-4">
      <p className="font-semibold">O que aconteceu com as peças?</p>
      {lines.length > 0 && (
        <fieldset>
          <legend className="text-sm font-semibold">Voltam para o estoque</legend>
          <p className="text-xs text-muted">Desmarque a que não dá para aproveitar.</p>
          {lines.map((l) => (
            <label key={l.partId} className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={!v.lost.includes(l.partId)}
                onChange={(e) => set({ lost: e.target.checked ? v.lost.filter((x) => x !== l.partId) : [...v.lost, l.partId] })}
                className="size-5 shrink-0 accent-brand-orange"
              />
              {l.quantity} × {l.name}
            </label>
          ))}
        </fieldset>
      )}
      {outside > 0 && (
        <>
          <ChoiceGroup
            label={`Peça comprada para esta OS (${formatPrice(outside)}${so.supplier ? `, ${so.supplier}` : ""})`}
            options={[
              { value: "devolvida", label: "Devolvi ao fornecedor" },
              { value: "estoque", label: "Ficou comigo" },
              { value: "perdida", label: "Não dá para devolver" },
            ]}
            value={v.outcome}
            onChange={(outcome) => set({ outcome })}
            hint={v.outcome === "perdida" ? "O custo vira perda." : v.outcome === "estoque" ? "Entra no estoque de peças com este custo." : undefined}
          />
          {v.outcome === "devolvida" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Valor do reembolso (R$)" hint="Vazio = o custo inteiro.">
                <input value={v.amount} onChange={(e) => set({ amount: e.target.value })} inputMode="decimal" placeholder={formatPrice(outside).replace(/[^\d.,]/g, "")} autoComplete="off" className={`${inputClass} tabular-nums`} />
              </Field>
              <ChoiceGroup
                label="O dinheiro já voltou?"
                options={[
                  { value: "sim", label: "Sim, recebi" },
                  { value: "nao", label: "Ainda não" },
                ]}
                value={v.received}
                onChange={(received) => set({ received })}
                hint={v.received === "sim" ? "Entra no caixa da assistência hoje. Não conta como lucro." : "Fica em Peças → Devoluções até você receber."}
              />
            </div>
          )}
          {v.outcome === "estoque" && (
            <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
              <Combobox
                id="os-peca-ficou"
                label="Peça"
                hint={v.partId ? "Soma na peça já cadastrada." : "Escolha uma cadastrada ou digite o nome de uma nova."}
                value={v.partName}
                onChange={(partName) => set({ partName, partId: "" })}
                options={parts.map((p) => ({ key: p.id, label: p.name, detail: p.models ?? undefined }))}
                onPick={(partId) => set({ partId, partName: parts.find((p) => p.id === partId)?.name ?? "" })}
                placeholder="Ex.: Tela iPhone 11"
              />
              <Field label="Quantidade">
                <input value={v.quantity} onChange={(e) => set({ quantity: e.target.value.replace(/\D/g, "") })} inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
              </Field>
            </div>
          )}
        </>
      )}
      {(so.partsShipping ?? 0) > 0 && <p className="text-sm text-muted">O frete de {formatPrice(so.partsShipping ?? 0)} continua como custo desta OS.</p>}
      {lines.length > 0 && <p className="text-xs text-muted">Confira o saldo em <Link href="/admin/assistencia/pecas" className="font-semibold underline">Peças</Link>.</p>}
    </div>
  );
}
