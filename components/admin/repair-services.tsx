"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { moneyInput, parseMoney } from "@/lib/admin/format";
import { adminActions, useAdminData } from "@/lib/admin/store";
import type { RepairService } from "@/lib/admin/types";
import { useAction } from "./use-action";
import { confirmDialog } from "./dialogs";
import { Badge, Card, EmptyState, Field, btn, inputClass } from "./ui";

/** Configurações: serviços da assistência, com preço e garantia sugeridos na Nova OS. */
export function RepairServiceSettings() {
  const data = useAdminData();
  const [editing, setEditing] = useState<string | null>(null); // id, ou "novo"
  if (!data) return null;
  const close = () => setEditing(null);

  return (
    <Card
      title="Serviços da assistência"
      action={
        <button type="button" onClick={() => setEditing("novo")} className={`${btn.secondary} min-h-10! px-3.5! text-sm`}>
          <Plus className="size-4" aria-hidden /> Novo
        </button>
      }
    >
      <p className="border-b border-line px-4 py-3 text-sm text-muted md:px-5">Na Nova OS, escolher um serviço já preenche o valor e a garantia.</p>
      {editing === "novo" && <ServiceEditor onClose={close} />}
      {data.repairServices.length ? (
        <ul className="divide-y divide-line">
          {data.repairServices.map((s) => (
            <li key={s.id}>
              {editing === s.id ? (
                <ServiceEditor service={s} onClose={close} />
              ) : (
                <button type="button" onClick={() => setEditing(s.id)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left hover:bg-text/3 md:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{s.name}</span>
                    <span className="block text-sm text-muted">{formatPrice(s.price)} · garantia de {s.warrantyDays} dias</span>
                  </span>
                  {!s.active && <Badge tone="neutral">Desativado</Badge>}
                  <Pencil className="size-4 shrink-0 text-muted" aria-label="Editar" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        editing !== "novo" && <EmptyState icon={Wrench} title="Nenhum serviço cadastrado" text="Ex.: Troca de tela, troca de bateria, conector de carga." />
      )}
    </Card>
  );
}

function ServiceEditor({ service, onClose }: { service?: RepairService; onClose: () => void }) {
  const [name, setName] = useState(service?.name ?? "");
  const [price, setPrice] = useState(moneyInput(service?.price));
  const [days, setDays] = useState(String(service?.warrantyDays ?? 90));
  const [active, setActive] = useState(service?.active ?? true);
  const action = useAction();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseMoney(price);
    const warrantyDays = Number(days);
    if (!name.trim()) return action.setError("Dê um nome ao serviço.");
    if (!value || !(value > 0)) return action.setError("Informe um preço maior que zero.");
    if (!Number.isInteger(warrantyDays) || warrantyDays < 90 || warrantyDays > 3650) return action.setError("A garantia precisa ter no mínimo 90 dias.");
    if (await action.run(() => adminActions.saveRepairService({ id: service?.id, name, price: value, warrantyDays, active }))) onClose();
  };

  const remove = async () => {
    if (!service) return;
    const sure = await confirmDialog({
      title: `Apagar "${service.name}"?`,
      message: "As OS antigas continuam com o nome dele.",
      confirmLabel: "Apagar",
      danger: true,
    });
    if (!sure) return;
    if (await action.run(() => adminActions.deleteRepairService(service.id))) onClose();
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 border-b border-line bg-text/3 p-4 sm:grid-cols-2 md:p-5">
      <Field label="Nome do serviço" className="sm:col-span-2">
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={120} placeholder="Ex.: Troca de tela iPhone 11" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Preço sugerido (R$)">
        <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <Field label="Garantia (dias)" hint="Mínimo de 90 dias.">
        <input value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm font-semibold sm:col-span-2">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-5 accent-brand-orange" />
        Aparece na Nova OS
      </label>
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Salvar"}</button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
        {service && (
          <button type="button" onClick={remove} disabled={action.pending} className={`${btn.danger} ml-auto`}>
            <Trash2 className="size-4" aria-hidden /> Apagar
          </button>
        )}
      </div>
    </form>
  );
}
