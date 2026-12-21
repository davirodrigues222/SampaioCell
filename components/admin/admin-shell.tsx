"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  ChartColumn,
  CirclePlus,
  Cpu,
  FileText,
  LayoutDashboard,
  Menu,
  NotebookPen,
  Package,
  RefreshCw,
  ReceiptText,
  Settings,
  ShieldCheck,
  Tags,
  Truck,
  Users,
  WifiOff,
  ShoppingBag,
  Wallet,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { areaHome, areaOfPath, homeOf, rememberArea, useLastArea } from "@/lib/admin/area";
import { isAwaitingPayment, reloadAdminData, useAdminData, useAdminError } from "@/lib/admin/store";
import { useAdminUser } from "@/lib/admin/session";
import type { FinanceArea } from "@/lib/admin/types";
import { AdminLoading } from "./ui";

type NavItem = { href: string; label: string; short?: string; icon: LucideIcon };
type NavGroup = { title?: string; items: NavItem[] };

const settings = "Configurações";

/** Menu de cada área. Telas novas entram aqui quando existirem. */
const menus: Record<FinanceArea, { label: string; subtitle: string; groups: NavGroup[]; bar: NavItem[] }> = {
  loja: {
    label: "Loja",
    subtitle: "Painel da loja",
    groups: [
      {
        items: [
          { href: "/admin", label: "Painel", icon: LayoutDashboard },
          { href: "/admin/vendas", label: "Vendas", icon: ShoppingBag },
          { href: "/admin/produtos", label: "Produtos", icon: Package },
          { href: "/admin/estoque", label: "Estoque", icon: Boxes },
          { href: "/admin/caderninho", label: "Caderninho", icon: NotebookPen },
          { href: "/admin/financeiro", label: "Financeiro", icon: Wallet },
          { href: "/admin/configuracoes", label: settings, icon: Settings },
        ],
      },
    ],
    bar: [
      { href: "/admin", label: "Painel", icon: LayoutDashboard },
      { href: "/admin/vendas", label: "Vendas", icon: ShoppingBag },
      { href: "/admin/produtos", label: "Produtos", icon: Package },
      { href: "/admin/estoque", label: "Estoque", icon: Boxes },
      { href: "/admin/financeiro", label: "Financeiro", short: "Caixa", icon: Wallet },
    ],
  },
  assistencia: {
    label: "Assistência técnica",
    subtitle: "Assistência técnica",
    groups: [
      { items: [{ href: "/admin/assistencia", label: "Painel", icon: LayoutDashboard }] },
      {
        title: "Atendimento",
        items: [
          { href: "/admin/os", label: "Ordens de serviço", icon: Wrench },
          { href: "/admin/assistencia/orcamentos", label: "Orçamentos", icon: FileText },
          { href: "/admin/assistencia/clientes", label: "Clientes", icon: Users },
          { href: "/admin/assistencia/garantias", label: "Garantias", icon: ShieldCheck },
        ],
      },
      {
        title: "Cadastros",
        items: [
          { href: "/admin/assistencia/servicos", label: "Serviços", icon: Tags },
          { href: "/admin/assistencia/pecas", label: "Peças", icon: Cpu },
          { href: "/admin/assistencia/fornecedores", label: "Fornecedores", icon: Truck },
        ],
      },
      {
        title: "Financeiro",
        items: [
          { href: "/admin/os/financeiro", label: "Caixa", icon: Wallet },
          { href: "/admin/assistencia/contas", label: "Contas a pagar", icon: ReceiptText },
          { href: "/admin/assistencia/relatorios", label: "Relatórios", icon: ChartColumn },
        ],
      },
      { items: [{ href: "/admin/assistencia/configuracoes", label: settings, icon: Settings }] },
    ],
    bar: [
      { href: "/admin/assistencia", label: "Painel", icon: LayoutDashboard },
      { href: "/admin/os", label: "Ordens de serviço", short: "OS", icon: Wrench },
      { href: "/admin/os/nova", label: "Nova OS", icon: CirclePlus },
      { href: "/admin/assistencia/clientes", label: "Clientes", icon: Users },
      { href: "/admin/os/financeiro", label: "Caixa", icon: Wallet },
    ],
  },
};

const homes = Object.values(areaHome);

/** No celular, a tela de uma OS tem a própria barra no topo (voltar, número e ações). */
const hasOwnTopBar = (pathname: string) => /^\/admin\/os\/[0-9a-f-]{36}$/i.test(pathname);

/** Item do menu da tela aberta: o endereço mais específico que combina. */
function activeHref(pathname: string, items: NavItem[]) {
  return items
    .map((i) => i.href)
    .filter((href) => pathname === href || (!homes.includes(href) && pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

/**
 * Moldura do painel: confere o login (Supabase, só a equipe) e monta a navegação.
 * Desktop: menu lateral fixo. Celular: barra no topo + barra inferior + menu completo.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAdminUser();
  const data = useAdminData();
  const loadError = useAdminError();
  const isLogin = pathname === "/admin/entrar";
  const lastArea = useLastArea();
  const pathArea = areaOfPath(pathname);
  const area = pathArea ?? lastArea ?? (user?.role === "tecnico" ? "assistencia" : "loja");
  // acabou de abrir o painel por /admin: cada um começa na sua área
  const entering = !!user && pathname === "/admin" && lastArea === null && homeOf(user.role) !== "/admin";

  useEffect(() => {
    if (user === null && !isLogin) router.replace(`/admin/entrar?voltar=${encodeURIComponent(pathname)}`);
  }, [user, isLogin, pathname, router]);

  useEffect(() => {
    if (!user || isLogin) return;
    if (entering) router.replace(homeOf(user.role));
    else if (pathArea) rememberArea(pathArea);
  }, [user, isLogin, entering, pathArea, router]);

  if (isLogin) return <>{children}</>;

  if (user && !data && loadError) return <LoadError message={loadError} />;

  if (!user || !data || entering) {
    return (
      <div className="mx-auto w-full max-w-6xl p-4 md:p-8">
        <AdminLoading />
      </div>
    );
  }

  const newOrders = data.orders.filter((o) => o.status === "novo" && !isAwaitingPayment(o)).length;
  const badges: Record<string, number> = { "/admin/vendas": newOrders };

  return (
    <div className="flex min-h-full flex-1">
      {/* Menu lateral (desktop) */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line bg-ink lg:flex">
        <Brand area={area} />
        <div className="px-3 pb-2">
          <AreaSwitch area={area} />
        </div>
        <nav aria-label={menus[area].subtitle} className="flex-1 overflow-y-auto px-3 py-2">
          <NavList area={area} pathname={pathname} badges={badges} />
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra do topo (celular e tablet) */}
        <header className={`sticky top-0 z-30 border-b border-line bg-ink/95 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden ${hasOwnTopBar(pathname) ? "hidden" : ""}`}>
          <div className="flex h-14 items-center justify-between gap-2 px-[max(0.75rem,env(safe-area-inset-left))]">
            <Brand area={area} compact />
            <MobileDrawer area={area} pathname={pathname} badges={badges} />
          </div>
        </header>

        <main id="conteudo" className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-[calc(5rem+env(safe-area-inset-bottom))] md:px-6 md:pt-8 lg:px-8 lg:pb-12">
          {children}
        </main>
      </div>

      <MobileTabBar area={area} pathname={pathname} badges={badges} />
    </div>
  );
}

/** Troca entre a loja e a assistência. */
function AreaSwitch({ area, onNavigate }: { area: FinanceArea; onNavigate?: () => void }) {
  return (
    <nav aria-label="Área do painel" className="grid grid-cols-2 gap-1 rounded-2xl border border-line bg-text/5 p-1">
      {(["loja", "assistencia"] as const).map((a) => (
        <Link
          key={a}
          href={areaHome[a]}
          onClick={() => {
            rememberArea(a);
            onNavigate?.();
          }}
          aria-current={a === area ? "true" : undefined}
          className={`pressable flex min-h-11 items-center justify-center rounded-xl px-2 text-center text-sm leading-tight font-semibold ${
            a === area ? "bg-text text-surface" : "text-muted hover:bg-text/5 hover:text-text"
          }`}
        >
          {menus[a].label}
        </Link>
      ))}
    </nav>
  );
}

function Brand({ area, compact = false }: { area: FinanceArea; compact?: boolean }) {
  return (
    <Link href={areaHome[area]} className={`pressable flex min-h-11 items-center gap-2 rounded-xl ${compact ? "" : "mx-3 mt-4 mb-2 px-2"}`} aria-label="Painel Sampaio Cell">
      <Image src="/images/sc-icone.png" alt="" width={355} height={459} className="h-8 w-auto" />
      <span className="flex flex-col leading-tight">
        <span className="font-display text-sm font-extrabold">Sampaio Cell</span>
        <span className="text-xs text-muted">{menus[area].subtitle}</span>
      </span>
    </Link>
  );
}

function NavList({ area, pathname, badges, onNavigate }: { area: FinanceArea; pathname: string; badges: Record<string, number>; onNavigate?: () => void }) {
  const { groups } = menus[area];
  const current = activeHref(pathname, groups.flatMap((g) => g.items));
  return (
    <div className="space-y-4">
      {groups.map((group, i) => (
        <div key={group.title ?? i}>
          {group.title && <p className="px-3 pb-1 text-xs font-semibold text-muted">{group.title}</p>}
          <ul className="space-y-1">
            {group.items.map(({ href, label, icon: Icon }) => {
              const active = href === current;
              const badge = badges[href];
              return (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`pressable flex min-h-12 items-center gap-3 rounded-xl px-3 font-semibold ${
                      active ? "bg-brand-orange/15 text-accent" : "text-text hover:bg-text/5 active:bg-text/10"
                    }`}
                  >
                    <Icon className="size-5" aria-hidden />
                    <span className="flex-1">{label}</span>
                    {badge ? (
                      <span className="rounded-full bg-brand-orange px-2 py-0.5 text-xs font-bold text-black tabular-nums" aria-label={`${badge} novos`}>
                        {badge}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function LoadError({ message }: { message: string }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center p-6 text-center">
      <WifiOff className="size-10 text-muted" aria-hidden />
      <h1 className="mt-4 text-xl font-bold">Não foi possível carregar o painel</h1>
      <p className="mt-2 text-sm text-muted">Confira a internet e tente de novo. Detalhe: {message}</p>
      <button
        type="button"
        onClick={() => void reloadAdminData()}
        className="pressable mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-orange px-5 font-semibold text-black"
      >
        <RefreshCw className="size-4" aria-hidden /> Tentar de novo
      </button>
    </div>
  );
}

function MobileTabBar({ area, pathname, badges }: { area: FinanceArea; pathname: string; badges: Record<string, number> }) {
  const { bar } = menus[area];
  const current = activeHref(pathname, bar);
  return (
    <nav
      aria-label="Navegação rápida do painel"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul className="mx-auto grid h-16 max-w-lg auto-cols-fr grid-flow-col">
        {bar.map(({ href, label, short, icon: Icon }) => {
          const active = href === current;
          const badge = badges[href];
          return (
            <li key={href} className="flex">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                aria-label={badge ? `${label}, ${badge} novos` : label}
                className={`pressable relative flex flex-1 flex-col items-center justify-center gap-1 text-xs font-medium ${active ? "text-accent" : "text-muted"}`}
              >
                <span aria-hidden className={`absolute top-0 h-0.5 w-8 rounded-full bg-brand-orange ${active ? "opacity-100" : "opacity-0"}`} />
                <span className="relative">
                  <Icon className="size-6" strokeWidth={active ? 2.25 : 1.75} aria-hidden />
                  {badge ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-5 rounded-full bg-brand-orange px-1 text-center text-[0.6875rem] leading-5 font-bold text-black">{badge}</span>
                  ) : null}
                </span>
                {short ?? label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function MobileDrawer({ area, pathname, badges }: { area: FinanceArea; pathname: string; badges: Record<string, number> }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="pressable inline-flex size-11 items-center justify-center rounded-full hover:bg-text/10" aria-label="Abrir menu do painel" aria-expanded={open}>
        <Menu className="size-6" aria-hidden />
      </button>
      {/* fora da barra do topo: o desfoque dela prenderia a janela na altura da barra */}
      {open && createPortal(
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu do painel">
          <div className="absolute inset-0 animate-fade-in bg-black/50" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[min(20rem,88vw)] animate-drawer-in flex-col overflow-y-auto bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-line px-4">
              <span className="font-semibold">Menu</span>
              <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="pressable inline-flex size-11 items-center justify-center rounded-full hover:bg-text/10" aria-label="Fechar menu">
                <X className="size-6" aria-hidden />
              </button>
            </div>
            <div className="px-3 pt-3">
              <AreaSwitch area={area} onNavigate={() => setOpen(false)} />
            </div>
            <nav aria-label={menus[area].subtitle} className="p-3">
              <NavList area={area} pathname={pathname} badges={badges} onNavigate={() => setOpen(false)} />
            </nav>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
