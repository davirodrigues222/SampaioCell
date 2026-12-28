"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, ChevronDown, CirclePlus, EllipsisVertical, MessageCircle, Pencil, Printer, RefreshCw, RotateCcw, Trash2, UserRound, Wrench, X, type LucideIcon } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { customerWhatsapp } from "@/lib/admin/format";
import { closedServiceStatuses, serviceFlow, serviceNextLabel, serviceStatus } from "@/lib/admin/labels";
import { fetchOrderStock, fetchReturns, useRemote } from "@/lib/admin/queries";
import { adminActions, useServiceOrder } from "@/lib/admin/store";
import type { AdminData, ServiceOrder, ServiceStatus } from "@/lib/admin/types";
import { alertDialog, confirmDialog } from "./dialogs";
import { RefundRow } from "./part-refunds";
import {
  ChecklistCard,
  ChecklistSummary,
  CustomerCard,
  DatesCard,
  DeviceCard,
  NotesEditor,
  ProblemCard,
  TimelineCard,
  ValuesCard,
  checklistDefects,
  isErased,
} from "./service-order-cards";
import { ServiceOrderNotFound } from "./service-order-form";
import { serviceListReturn } from "./service-order-list";
import { PhotoGallery, useServicePhotos } from "./service-order-photos";
import { PrintReceipt } from "./service-order-receipt";
import { StatusDialog, StatusProgress } from "./service-order-status";
import { ReturnsCard } from "./service-warranties";
import { AdminLoading, Badge, Card, btn, iconBtn } from "./ui";

/** Tela larga: valor, cliente e prazos vão para a coluna da direita (mesmo limite do `lg:`). */
const wideQuery = "(width >= 64rem)";
function watchWidth(notify: () => void) {
  const mq = window.matchMedia(wideQuery);
  mq.addEventListener("change", notify);
  return () => mq.removeEventListener("change", notify);
}
const useIsWide = () => useSyncExternalStore(watchWidth, () => window.matchMedia(wideQuery).matches, () => false);

export function ServiceOrderDetail({ id }: { id: string }) {
  const { data, so, loading, error } = useServiceOrder(id);
  if (!data || loading) return <AdminLoading />;
  if (!so) return <ServiceOrderNotFound error={error} />;
  return <DetailView key={so.id} so={so} data={data} />;
}

type Tab = "resumo" | "checklist" | "historico";

function whatsappMessage(so: ServiceOrder) {
  const first = so.customer.name.split(" ")[0];
  if (so.status === "pronto") return `Olá, ${first}! Aqui é da Sampaio Cell. Seu ${so.device.brand} ${so.device.model} (OS nº ${so.number}) está pronto para retirada.`;
  if (so.status === "aguardando-aprovacao") {
    return `Olá, ${first}! Aqui é da Sampaio Cell. O orçamento do seu ${so.device.model} (OS nº ${so.number}) ficou em ${so.price ? formatPrice(so.price) : "—"}. Podemos fazer o serviço?`;
  }
  return `Olá, ${first}! Aqui é da Sampaio Cell, sobre a OS nº ${so.number} (${so.device.model}).`;
}

function DetailView({ so, data }: { so: ServiceOrder; data: AdminData }) {
  const wide = useIsWide();
  const router = useRouter();
  const returns = useRemote(so.id, () => fetchReturns(so.id));
  const stock = useRemote(so.id, () => fetchOrderStock(so.id));
  const photos = useServicePhotos(so.id);
  const [tab, setTab] = useState<Tab>("resumo");
  /** Aba aberta por um atalho: a tela vai até a parte pedida depois que ela aparece. */
  const [jump, setJump] = useState<{ to: "abas" | "retornos" } | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const returnsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (jump) (jump.to === "abas" ? tabsRef : returnsRef).current?.scrollIntoView({ block: "start" });
  }, [jump]);

  /** Janela de status: o status escolhido nela e o da OS quando ela abriu. */
  const [changing, setChanging] = useState<{ to: ServiceStatus; from: ServiceStatus } | null>(null);
  // o status mudou: a janela já cumpriu o papel
  if (changing && changing.from !== so.status) setChanging(null);
  const changeTo = (to: ServiceStatus) => setChanging({ to, from: so.status });

  const st = serviceStatus[so.status];
  const idx = serviceFlow.indexOf(so.status);
  const next = idx >= 0 && idx < serviceFlow.length - 1 ? serviceFlow[idx + 1] : undefined;
  const erased = isErased(so);
  const defects = checklistDefects(so).length;
  const message = whatsappMessage(so);
  const technician = data.staff.find((s) => s.id === so.technicianId)?.name;

  const openChecklist = () => {
    setTab("checklist");
    setJump({ to: "abas" });
  };
  const openReturns = () => {
    setTab("resumo");
    setJump({ to: "retornos" });
  };

  const menu: MenuItem[] = [{ label: "Mudar status", icon: RefreshCw, onClick: () => changeTo(next ?? so.status) }];
  if (so.status === "entregue" || returns.value?.length) menu.push({ label: "Retornos em garantia", icon: RotateCcw, onClick: openReturns });
  if (so.customer.id && !erased) menu.push({ label: "Nova OS para este cliente", icon: CirclePlus, href: `/admin/os/nova?cliente=${so.customer.id}` });
  if (!closedServiceStatuses.includes(so.status)) {
    menu.push(
      { label: "Encerrar sem conserto", icon: Wrench, onClick: () => changeTo("sem-conserto") },
      { label: "Cancelar OS", icon: X, danger: true, onClick: () => changeTo("cancelado") },
    );
  }
  menu.push({ label: "Excluir OS", icon: Trash2, danger: true, onClick: () => void remove() });

  const remove = async () => {
    const ok = await confirmDialog({
      title: `Excluir a OS #${so.number}?`,
      message: (
        <>
          A OS some de vez: da lista, do caixa, do faturamento e dos relatórios. As fotos são apagadas e as peças do estoque
          usadas nela voltam para o estoque. <strong>Não dá para desfazer.</strong>
          {so.status === "entregue" && " Esta OS já foi entregue: o valor recebido sai do caixa."}
        </>
      ),
      confirmLabel: "Excluir de vez",
      danger: true,
    });
    if (!ok) return;
    try {
      await adminActions.deleteServiceOrder(so.id, () => router.replace(serviceListReturn));
    } catch (e) {
      await alertDialog(e instanceof Error ? e.message : "Não deu para excluir a OS. Tente de novo.");
    }
  };

  const quick = wide
    ? btn.secondary
    : "pressable flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-1 text-xs font-semibold shadow-soft hover:bg-text/5 active:bg-text/10";
  const quickIcon = wide ? "size-4" : "size-5";
  const green = "border-emerald-500/30! bg-emerald-500/10! text-emerald-800! hover:bg-emerald-500/20! dark:text-emerald-300!";
  const quickActions = (
    <>
      {so.customer.phone && (
        <a href={customerWhatsapp(so.customer.phone, message)} target="_blank" rel="noopener noreferrer" className={`${quick} ${green}`}>
          <MessageCircle className={quickIcon} aria-hidden /> WhatsApp
        </a>
      )}
      <PrintReceipt so={so} className={quick}>
        <Printer className={quickIcon} aria-hidden /> PDF
      </PrintReceipt>
      {!erased && (
        <Link href={`/admin/os/${so.id}/editar`} className={quick}>
          <Pencil className={quickIcon} aria-hidden /> Editar
        </Link>
      )}
      {so.customer.id && (
        <Link href={`/admin/assistencia/clientes/${so.customer.id}`} className={quick}>
          <UserRound className={quickIcon} aria-hidden /> Cliente
        </Link>
      )}
    </>
  );

  const nextButton = next && (
    <button type="button" onClick={() => changeTo(next)} aria-haspopup="dialog" className={`${btn.primary} max-lg:min-h-12! max-lg:w-full`}>
      <ArrowRight className="size-4" aria-hidden /> {serviceNextLabel[next]}
    </button>
  );

  const values = <ValuesCard so={so} data={data} returns={returns.value ?? []} stock={stock.value} />;
  const customer = <CustomerCard so={so} message={message} />;
  const dates = <DatesCard so={so} />;

  return (
    <>
      {/* Celular: no lugar da barra do painel (admin-shell.tsx) */}
      {!wide && (
        <div className="sticky top-0 z-30 -mx-4 -mt-5 border-b border-line bg-ink/95 pt-[env(safe-area-inset-top)] backdrop-blur md:-mx-6 md:-mt-8">
          <div className="flex h-14 items-center justify-between gap-2 px-1.5">
            <Link href={serviceListReturn} className={iconBtn} aria-label="Voltar para as ordens de serviço">
              <ArrowLeft className="size-5" aria-hidden />
            </Link>
            <span className="font-mono text-sm font-bold">OS #{so.number}</span>
            <ActionsMenu items={menu} />
          </div>
        </div>
      )}

      <header className="max-lg:pt-4">
        {wide && (
          <Link href={serviceListReturn} className="pressable -ml-2 mb-2 inline-flex min-h-11 items-center rounded-full px-2 text-sm font-semibold text-muted hover:text-text">
            ← Ordens de serviço
          </Link>
        )}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              {wide && <span className="font-mono font-bold text-accent-2">#{so.number}</span>}
              <button
                type="button"
                onClick={() => changeTo(next ?? so.status)}
                aria-haspopup="dialog"
                aria-label={`Status: ${st.label}. Mudar status`}
                className="pressable relative inline-flex rounded-full after:absolute after:-inset-2"
              >
                <Badge tone={st.tone}>
                  {st.label} <ChevronDown className="size-3.5" aria-hidden />
                </Badge>
              </button>
            </div>
            <h1 className="mt-2.5 font-display text-2xl font-extrabold tracking-tight md:text-3xl">
              {so.device.brand} {so.device.model}
            </h1>
            <p className="mt-1 text-muted">
              {so.customer.name} · {so.serviceName ?? so.problem}
            </p>
          </div>
          {wide && (
            <div className="flex flex-wrap items-center gap-2">
              {quickActions}
              <ActionsMenu items={menu} bordered />
              {nextButton}
            </div>
          )}
        </div>
        <div className="mt-4 lg:mt-6">
          <StatusProgress status={so.status} />
        </div>
        {!wide && <div className="mt-4 grid auto-cols-fr grid-flow-col gap-2">{quickActions}</div>}
      </header>

      <div className="mt-4 grid gap-4 lg:mt-6 lg:grid-cols-[1fr_21rem] lg:items-start [&>*]:min-w-0">
        <div className="space-y-4">
          <div ref={tabsRef} className="scroll-mt-[calc(4.5rem+env(safe-area-inset-top))] lg:scroll-mt-4">
            <Tabs
              value={tab}
              onChange={setTab}
              options={[
                { value: "resumo", label: "Resumo" },
                { value: "checklist", label: "Checklist", defects },
                { value: "historico", label: "Histórico" },
              ]}
            />
          </div>

          {/* as abas ficam montadas: trocar de aba não perde uma anotação nem um envio de foto */}
          <div role="tabpanel" aria-label="Resumo" hidden={tab !== "resumo"} className="space-y-4">
            {!wide && values}
            <ProblemCard so={so} technician={technician} />
            <ChecklistSummary so={so} photos={photos.photos} onOpen={openChecklist} />
            {!wide && customer}
            <DeviceCard so={so} />
            <div ref={returnsRef} className="scroll-mt-[calc(4.5rem+env(safe-area-inset-top))] empty:hidden lg:scroll-mt-4">
              <ReturnsCard so={so} returns={returns.value} stock={stock.value} error={returns.error ?? stock.error} />
            </div>
            {!!stock.value?.refunds.length && (
              <Card title="Peça devolvida ao fornecedor">
                <ul className="divide-y divide-line">
                  {stock.value.refunds.map((r) => (
                    <RefundRow key={`${r.id}-${r.refundedOn}`} r={r} />
                  ))}
                </ul>
              </Card>
            )}
            <NotesEditor so={so} />
            {!wide && dates}
          </div>
          <div role="tabpanel" aria-label="Checklist" hidden={tab !== "checklist"} className="space-y-4">
            <Card title="Fotos do aparelho">
              <PhotoGallery {...photos} />
            </Card>
            <ChecklistCard so={so} />
          </div>
          <div role="tabpanel" aria-label="Histórico" hidden={tab !== "historico"}>
            <TimelineCard so={so} />
          </div>
        </div>

        {wide && (
          <aside aria-label="Valor, cliente e prazos" className="space-y-4">
            {values}
            {customer}
            {dates}
          </aside>
        )}
      </div>

      {/* Celular: próxima etapa sempre à mão, logo acima da navegação de baixo */}
      {!wide && nextButton && (
        <>
          <div aria-hidden className="h-16" />
          <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t border-line bg-ink/95 px-4 py-2.5 backdrop-blur md:px-6">{nextButton}</div>
        </>
      )}

      <StatusDialog
        key={so.status}
        so={so}
        data={data}
        stock={stock.value}
        selected={changing?.to ?? null}
        onSelect={changeTo}
        onClose={() => setChanging(null)}
      />
    </>
  );
}

/* ---------- Abas ---------- */

function Tabs({ value, onChange, options }: { value: Tab; onChange: (t: Tab) => void; options: { value: Tab; label: string; defects?: number }[] }) {
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = (options.findIndex((o) => o.value === value) + step + options.length) % options.length;
    onChange(options[i].value);
    (e.currentTarget.children[i] as HTMLElement).focus();
  };
  return (
    <div role="tablist" aria-label="Partes da OS" onKeyDown={move} className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-card p-1 shadow-soft">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={`pressable flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold ${active ? "bg-text/10 text-text" : "text-muted hover:bg-text/5 hover:text-text"}`}
          >
            {o.label}
            {!!o.defects && (
              <span className="min-w-5 rounded-full bg-red-500/12 px-1.5 text-center text-xs leading-5 font-bold text-red-700 tabular-nums dark:text-red-300">
                {o.defects}
                <span className="sr-only"> {o.defects === 1 ? "defeito" : "defeitos"}</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Menu de três pontos ---------- */

type MenuItem = { label: string; icon: LucideIcon; href?: string; onClick?: () => void; danger?: boolean };

function ActionsMenu({ items, bordered }: { items: MenuItem[]; bordered?: boolean }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Mais ações"
        className={`${iconBtn} ${bordered ? "border border-line bg-card" : ""}`}
      >
        <EllipsisVertical className="size-5" aria-hidden />
      </button>
      {open && (
        <>
          {/* altura própria: dentro da barra com desfoque, o inset-0 pararia na altura dela */}
          <div className="fixed inset-x-0 top-0 z-10 h-dvh" onClick={() => setOpen(false)} aria-hidden />
          <ul className="absolute top-full right-0 z-20 mt-2 w-64 rounded-2xl border border-line bg-card p-1.5 shadow-2xl">
            {items.map(({ label, icon: Icon, href, onClick, danger }) => {
              const cls = `flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold hover:bg-text/5 active:bg-text/10 ${danger ? "text-red-700 dark:text-red-300" : ""}`;
              const body = (
                <>
                  <Icon className="size-4 shrink-0" aria-hidden /> {label}
                </>
              );
              return (
                <li key={label}>
                  {href ? (
                    <Link href={href} onClick={() => setOpen(false)} className={cls}>{body}</Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onClick?.();
                      }}
                      className={cls}
                    >
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
