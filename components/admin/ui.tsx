import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { Tone } from "@/lib/admin/labels";

/* Peças visuais reaproveitadas em todas as telas do painel. */

const toneClass: Record<Tone, string> = {
  neutral: "bg-text/8 text-text",
  info: "bg-brand-blue/12 text-accent-2",
  warning: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  success: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  danger: "bg-red-500/12 text-red-700 dark:text-red-300",
  brand: "bg-brand-orange/20 text-accent",
};

const dotClass: Record<Tone, string> = {
  neutral: "bg-muted",
  info: "bg-brand-blue",
  warning: "bg-amber-500",
  success: "bg-emerald-500",
  danger: "bg-red-500",
  brand: "bg-brand-orange",
};

export function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${toneClass[tone]}`}>
      <span aria-hidden className={`size-1.5 rounded-full ${dotClass[tone]}`} />
      {children}
    </span>
  );
}

export function PageTitle({
  title,
  description,
  back,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 md:mb-7">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="pressable -ml-2 mb-1 inline-flex min-h-11 items-center rounded-full px-2 text-sm font-semibold text-muted hover:text-text">
            ← {back.label}
          </Link>
        )}
        <h1 className="font-display text-2xl font-extrabold tracking-tight md:text-3xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, action, children, className = "" }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-line bg-card shadow-soft ${className}`}>
      {title && (
        <header className="flex min-h-14 items-center justify-between gap-3 border-b border-line px-4 py-2 md:px-5">
          <h2 className="font-semibold">{title}</h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  href,
  alert = false,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: LucideIcon;
  href?: string;
  /** Destaca o número (algo precisa de atenção). */
  alert?: boolean;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted">{label}</span>
        <Icon className="size-4 text-muted" aria-hidden />
      </div>
      <p className={`mt-2 font-semibold tracking-tight md:text-3xl ${value.length > 10 ? "text-xl" : "text-2xl"} ${alert ? "text-red-700 dark:text-red-300" : ""}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </>
  );
  const cls = "block rounded-2xl border border-line bg-card p-4 shadow-soft md:p-5";
  return href ? (
    <Link href={href} className={`pressable ${cls} hover:border-text/25`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function EmptyState({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text?: string }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <Icon className="size-8 text-muted" aria-hidden />
      <p className="mt-3 font-semibold">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-muted">{text}</p>}
    </div>
  );
}

/** Uma busca no banco falhou. */
export function LoadFailed({ message, className = "" }: { message: string; className?: string }) {
  return (
    <p role="alert" className={`rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300 ${className}`}>
      Não deu para carregar. {message}
    </p>
  );
}

/** Fim das listas buscadas em partes no banco. */
export function ListFooter({ shown, total, loading, onMore }: { shown: number; total: number; loading: boolean; onMore: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm text-muted md:px-5">
      <span aria-live="polite">Mostrando {shown} de {total}</span>
      {shown < total && (
        <button type="button" onClick={onMore} disabled={loading} className={btn.secondary}>
          {loading ? "Buscando…" : "Mostrar mais"}
        </button>
      )}
    </div>
  );
}

/* ---------- Botões ---------- */

const btnBase = "pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold disabled:pointer-events-none disabled:opacity-50";

/** Botão quadrado só com ícone (44px). */
export const iconBtn = "pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full text-text hover:bg-text/10 active:bg-text/15 disabled:pointer-events-none disabled:opacity-40";

export const btn = {
  primary: `${btnBase} bg-brand-orange text-black hover:bg-brand-orange-strong active:bg-brand-orange-strong`,
  secondary: `${btnBase} border border-line bg-card text-text hover:bg-text/5 active:bg-text/10`,
  blue: `${btnBase} bg-brand-blue text-white hover:bg-brand-blue-strong active:bg-brand-blue-strong`,
  danger: `${btnBase} border border-red-500/40 text-red-700 hover:bg-red-500/10 active:bg-red-500/15 dark:text-red-300`,
  ghost: `${btnBase} text-text hover:bg-text/5 active:bg-text/10`,
};

/* ---------- Formulários ---------- */

export const inputClass =
  "h-12 w-full rounded-xl border border-line bg-surface px-4 text-text placeholder:text-muted/70 focus:border-brand-blue focus:outline-none aria-[invalid=true]:border-red-500";
export const textareaClass =
  "min-h-24 w-full rounded-xl border border-line bg-surface px-4 py-3 text-text placeholder:text-muted/70 focus:border-brand-blue focus:outline-none";

export function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="text-sm font-semibold">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** Abas/filtros em pílulas que rolam de lado no celular. */
export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="scroller bleed-x gap-2 pb-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={`pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold whitespace-nowrap ${
              active ? "border-transparent bg-text text-surface" : "border-line bg-card text-text hover:bg-text/5"
            }`}
          >
            {o.label}
            {o.count !== undefined && <span className={`tabular-nums ${active ? "opacity-70" : "text-muted"}`}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Esqueleto enquanto o painel lê os dados do navegador. */
export function AdminLoading() {
  return (
    <div aria-busy="true" aria-label="Carregando" className="animate-pulse space-y-4">
      <div className="h-8 w-48 rounded-lg bg-text/10" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-28 rounded-2xl bg-text/8" />
        ))}
      </div>
      <div className="h-64 rounded-2xl bg-text/8" />
    </div>
  );
}

/** Botões de escolha única (o escolhido fica preenchido). */
export function ChoiceGroup<T extends string>({
  label,
  hint,
  options,
  value,
  onChange,
  className = "",
}: {
  label: string;
  hint?: string;
  options: { value: T; label: string }[];
  value: T | "";
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={className}>
      <p aria-hidden><span className="text-sm font-semibold">{label}</span></p>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={`pressable min-h-11 flex-auto rounded-xl border px-3 text-sm font-semibold disabled:opacity-50 ${
              o.value === value ? "border-transparent bg-text text-surface" : "border-line hover:bg-text/5"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
