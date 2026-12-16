"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { normalize } from "@/lib/admin/device-models";
import { formatDuration, moneyInput, parseMoney } from "@/lib/admin/format";
import { fetchCatalogUsage, useRemote } from "@/lib/admin/queries";
import { adminActions, useAdminData } from "@/lib/admin/store";
import type { RepairService } from "@/lib/admin/types";
import { useAction } from "./use-action";
import { confirmDialog } from "./dialogs";
import { SearchBox } from "./orders";
import { AdminLoading, Badge, Card, EmptyState, Field, FilterPills, LoadFailed, PageTitle, btn, inputClass, textareaClass } from "./ui";

type Filter = "todos" | "ativos" | "desativados";

/** Serviços da assistência, com preço, garantia e tempo sugeridos na Nova OS. */
export function RepairServicesPage() {
  // entrar pelo menu abre a tela limpa; "voltar" mantém como estava
  return <RepairServicesList key={useRouter().bfcacheId} />;
}

function RepairServicesList() {
  const data = useAdminData();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("todos");
  const [editing, setEditing] = useState<string | null>(null); // id, ou "novo"
  const { value: usage, error } = useRemote("uso", fetchCatalogUsage);
  if (!data) return <AdminLoading />;

  const all = data.repairServices;
  const search = normalize(text);
  const found = all.filter((s) => normalize(`${s.name} ${s.description ?? ""}`).includes(search));
  const by = (f: Filter) => found.filter((s) => f === "todos" || s.active === (f === "ativos"));
  const shown = by(filter);
  const close = () => setEditing(null);

  return (
    <>
      <PageTitle
        title="Serviços"
        description="Na Nova OS, escolher um serviço já preenche o valor e a garantia."
        actions={
          <button type="button" onClick={() => setEditing("novo")} className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Novo serviço
          </button>
        }
      />

      {editing === "novo" && (
        <Card title="Novo serviço" className="mb-4">
          <ServiceEditor onClose={close} />
        </Card>
      )}

      <div className="mb-4 space-y-3">
        <SearchBox value={text} onChange={setText} placeholder="Buscar serviço" />
        <FilterPills
          label="Filtrar serviços"
          options={[
            { value: "todos", label: "Todos", count: found.length },
            { value: "ativos", label: "Ativos", count: by("ativos").length },
            { value: "desativados", label: "Desativados", count: by("desativados").length },
          ]}
          value={filter}
          onChange={setFilter}
        />
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      <Card>
        {shown.length ? (
          <ul className="divide-y divide-line">
            {shown.map((s) => (
              <li key={s.id}>
                {editing === s.id ? (
                  <div className="bg-text/3">
                    <ServiceEditor service={s} onClose={close} />
                  </div>
                ) : (
                  <button type="button" onClick={() => setEditing(s.id)} className="flex min-h-18 w-full items-center gap-3 px-4 py-3 text-left hover:bg-text/3 md:px-5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{s.name}</span>
                      <span className="block text-sm text-muted">
                        {formatPrice(s.price)} · garantia de {s.warrantyDays} dias
                        {s.estimatedMinutes && ` · ${formatDuration(s.estimatedMinutes)}`}
                      </span>
                      {s.description && <span className="block truncate text-sm text-muted">{s.description}</span>}
                      <span className="block text-xs text-muted">{usage ? usedLabel(usage.services[s.id] ?? 0) : " "}</span>
                    </span>
                    {!s.active && <Badge tone="neutral">Desativado</Badge>}
                    <Pencil className="size-4 shrink-0 text-muted" aria-label="Editar" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : all.length ? (
          <EmptyState icon={Wrench} title="Nenhum serviço aqui" text="Mude o filtro ou a busca." />
        ) : (
          <EmptyState icon={Wrench} title="Nenhum serviço cadastrado" text="Ex.: Troca de tela, troca de bateria, conector de carga." />
        )}
      </Card>
    </>
  );
}

const usedLabel = (n: number) => (n === 0 ? "Ainda não usado" : n === 1 ? "Usado 1 vez" : `Usado ${n} vezes`);

/** Tempo estimado: minutos, horas ou dias. */
const units = { min: { label: "minutos", minutes: 1 }, h: { label: "horas", minutes: 60 }, d: { label: "dias", minutes: 1440 } };
type Unit = keyof typeof units;
const unitOf = (minutes?: number): Unit => (!minutes ? "h" : minutes % 1440 === 0 ? "d" : minutes % 60 === 0 ? "h" : "min");

function ServiceEditor({ service, onClose }: { service?: RepairService; onClose: () => void }) {
  const [name, setName] = useState(service?.name ?? "");
  const [price, setPrice] = useState(moneyInput(service?.price));
  const [days, setDays] = useState(String(service?.warrantyDays ?? 90));
  const [unit, setUnit] = useState<Unit>(() => unitOf(service?.estimatedMinutes));
  const [time, setTime] = useState(() => (service?.estimatedMinutes ? String(service.estimatedMinutes / units[unitOf(service.estimatedMinutes)].minutes) : ""));
  const [description, setDescription] = useState(service?.description ?? "");
  const [active, setActive] = useState(service?.active ?? true);
  const action = useAction();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseMoney(price);
    const warrantyDays = Number(days);
    if (!name.trim()) return action.setError("Dê um nome ao serviço.");
    if (!value || !(value > 0)) return action.setError("Informe um preço maior que zero.");
    if (!Number.isInteger(warrantyDays) || warrantyDays < 90 || warrantyDays > 3650) return action.setError("A garantia precisa ter no mínimo 90 dias.");
    // "1,5" hora vale 90 minutos
    const estimatedMinutes = time.trim() ? Math.round(Number(time.replace(",", ".")) * units[unit].minutes) : undefined;
    if (estimatedMinutes !== undefined && !(estimatedMinutes > 0 && estimatedMinutes <= 365 * 1440)) return action.setError("Confira o tempo estimado.");
    if (await action.run(() => adminActions.saveRepairService({ id: service?.id, name, price: value, warrantyDays, active, estimatedMinutes, description }))) onClose();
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
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <Field label="Nome do serviço" className="sm:col-span-2">
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={120} placeholder="Ex.: Troca de tela iPhone 11" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Preço sugerido (R$)">
        <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <Field label="Garantia (dias)" hint="Mínimo de 90 dias.">
        <input value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <div className="flex items-end gap-2">
        <Field label="Tempo estimado" className="min-w-0 flex-1">
          <input value={time} onChange={(e) => setTime(e.target.value.replace(/[^\d,.]/g, ""))} inputMode="decimal" placeholder="Ex.: 2" autoComplete="off" className={`${inputClass} tabular-nums`} />
        </Field>
        <select aria-label="Unidade do tempo estimado" value={unit} onChange={(e) => setUnit(e.target.value as Unit)} className={`${inputClass} w-32! px-3!`}>
          {(Object.keys(units) as Unit[]).map((u) => (
            <option key={u} value={u}>{units[u].label}</option>
          ))}
        </select>
      </div>
      <Field label="Descrição" hint="O que está incluído. Só a equipe vê." className="sm:col-span-2">
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} />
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
