"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  WifiOff,
  ShoppingBag,
  Wallet,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { reloadAdminData, useAdminData, useAdminError } from "@/lib/admin/store";
import { signOut, useAdminUser } from "@/lib/admin/session";
import { ThemeToggle } from "@/components/theme-toggle";
import { AdminLoading } from "./ui";

type NavItem = { href: string; label: string; short?: string; icon: LucideIcon; mobile?: boolean };

const nav: NavItem[] = [
  { href: "/admin", label: "Painel", icon: LayoutDashboard, mobile: true },
  { href: "/admin/pedidos", label: "Pedidos", icon: ShoppingBag, mobile: true },
  { href: "/admin/os", label: "Ordens de serviço", short: "OS", icon: Wrench, mobile: true },
  { href: "/admin/produtos", label: "Produtos", icon: Package, mobile: true },
  { href: "/admin/estoque", label: "Estoque", icon: Boxes },
  { href: "/admin/financeiro", label: "Financeiro", short: "Caixa", icon: Wallet, mobile: true },
];

function isActive(pathname: string, href: string) {
  return href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`);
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

  useEffect(() => {
    if (user === null && !isLogin) router.replace(`/admin/entrar?voltar=${encodeURIComponent(pathname)}`);
  }, [user, isLogin, pathname, router]);

  if (isLogin) return <>{children}</>;

  if (user && !data && loadError) return <LoadError message={loadError} />;

  if (!user || !data) {
    return (
      <div className="mx-auto w-full max-w-6xl p-4 md:p-8">
        <AdminLoading />
      </div>
    );
  }

  const newOrders = data.orders.filter((o) => o.status === "novo").length;
  const badges: Record<string, number> = { "/admin/pedidos": newOrders };

  return (
    <div className="flex min-h-full flex-1">
      {/* Menu lateral (desktop) */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line bg-ink lg:flex">
        <Brand />
        <nav aria-label="Painel" className="flex-1 overflow-y-auto px-3 py-2">
          <NavList pathname={pathname} badges={badges} />
        </nav>
        <div className="border-t border-line p-3">
          <AccountBlock name={user.name} role={user.role} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra do topo (celular e tablet) */}
        <header className="sticky top-0 z-30 border-b border-line bg-ink/95 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden">
          <div className="flex h-14 items-center justify-between gap-2 px-[max(0.75rem,env(safe-area-inset-left))]">
            <Brand compact />
            <MobileDrawer pathname={pathname} badges={badges} name={user.name} role={user.role} />
          </div>
        </header>

        <main id="conteudo" className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-[calc(5rem+env(safe-area-inset-bottom))] md:px-6 md:pt-8 lg:px-8 lg:pb-12">
          {children}
        </main>
      </div>

      <MobileTabBar pathname={pathname} badges={badges} />
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/admin" className={`pressable flex min-h-11 items-center gap-2 rounded-xl ${compact ? "" : "mx-3 mt-4 mb-2 px-2"}`} aria-label="Painel Sampaio Cell">
      <Image src="/images/sc-icone.png" alt="" width={355} height={459} className="h-8 w-auto" />
      <span className="flex flex-col leading-tight">
        <span className="font-display text-sm font-extrabold">Sampaio Cell</span>
        <span className="text-xs text-muted">Painel da loja</span>
      </span>
    </Link>
  );
}

function NavList({ pathname, badges, onNavigate }: { pathname: string; badges: Record<string, number>; onNavigate?: () => void }) {
  return (
    <ul className="space-y-1">
      {nav.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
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
  );
}

function AccountBlock({ name, role }: { name: string; role: string }) {
  const router = useRouter();
  return (
    <div className="space-y-1">
      <div className="px-3 pb-2">
        <p className="font-semibold">{name}</p>
        <p className="text-xs text-muted">{role === "dono" ? "Vendas e produtos" : "Assistência técnica"}</p>
      </div>
      <Link href="/" target="_blank" className="pressable flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold hover:bg-text/5">
        <ExternalLink className="size-4" aria-hidden /> Ver o site
      </Link>
      <ThemeToggle variant="row" className="min-h-11! px-3! text-sm" />
      <button
        type="button"
        onClick={async () => {
          await signOut();
          router.replace("/admin/entrar");
        }}
        className="pressable flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-red-700 hover:bg-red-500/10 dark:text-red-300"
      >
        <LogOut className="size-4" aria-hidden /> Sair
      </button>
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

function MobileTabBar({ pathname, badges }: { pathname: string; badges: Record<string, number> }) {
  return (
    <nav
      aria-label="Navegação rápida do painel"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul className="mx-auto grid h-16 max-w-lg grid-cols-5">
        {nav
          .filter((n) => n.mobile)
          .map(({ href, label, short, icon: Icon }) => {
            const active = isActive(pathname, href);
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

function MobileDrawer({ pathname, badges, name, role }: { pathname: string; badges: Record<string, number>; name: string; role: string }) {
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
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu do painel">
          <div className="absolute inset-0 animate-fade-in bg-black/50" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[min(20rem,88vw)] animate-drawer-in flex-col overflow-y-auto bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-line px-4">
              <span className="font-semibold">Menu</span>
              <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="pressable inline-flex size-11 items-center justify-center rounded-full hover:bg-text/10" aria-label="Fechar menu">
                <X className="size-6" aria-hidden />
              </button>
            </div>
            <nav aria-label="Painel" className="p-3">
              <NavList pathname={pathname} badges={badges} onNavigate={() => setOpen(false)} />
            </nav>
            <div className="mt-auto border-t border-line p-3">
              <AccountBlock name={name} role={role} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
