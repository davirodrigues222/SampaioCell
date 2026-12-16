"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, LogOut, Smartphone, UserRound } from "lucide-react";
import { signOut, useAdminUser } from "@/lib/admin/session";
import { ThemeToggle } from "@/components/theme-toggle";
import type { FinanceArea } from "@/lib/admin/types";
import { PaymentSettings } from "./payment-settings";
import { RepairServiceSettings } from "./repair-services";
import { TerminalList } from "./terminal-settings";
import { AdminLoading, Card, PageTitle } from "./ui";

const rowClass = "pressable flex min-h-14 w-full items-center gap-3 px-4 text-left font-semibold hover:bg-text/5 md:px-5";

/** Configurações de cada área. Conta, formas de pagamento e maquininhas são as mesmas nas duas. */
export function SettingsPage({ area }: { area: FinanceArea }) {
  const user = useAdminUser();
  const router = useRouter();
  if (!user) return <AdminLoading />;

  return (
    <>
      <PageTitle
        title="Configurações"
        description={
          area === "assistencia"
            ? "Serviços da assistência, sua conta, formas de pagamento e aparência do painel. As formas de pagamento valem também para a loja."
            : "Sua conta, formas de pagamento, aparência do painel e acesso ao site. As formas de pagamento valem também para a assistência."
        }
      />

      <div className="max-w-xl space-y-4">
        <Card title="Conta">
          <div className="flex items-center gap-4 px-4 py-4 md:px-5">
            <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-orange/15 text-accent">
              <UserRound className="size-6" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold">{user.name}</p>
              <p className="text-sm text-muted">{user.role === "dono" ? "Vendas e produtos" : "Assistência técnica"}</p>
              <p className="truncate text-sm text-muted">{user.email}</p>
            </div>
          </div>
        </Card>

        <PaymentSettings />

        {area === "assistencia" && <RepairServiceSettings />}

        <Card title="Maquininhas do Mercado Pago">
          <TerminalList />
          <Link href="/admin/maquininha" className={`${rowClass} border-t border-line`}>
            <Smartphone className="size-5" aria-hidden /> Conferência da maquininha
          </Link>
        </Card>

        <Card title="Aparência">
          <div className="px-2 py-2 md:px-3">
            <ThemeToggle variant="row" className="min-h-12! px-2! md:px-2!" />
          </div>
        </Card>

        <Card title="Site">
          <Link href="/" target="_blank" className={rowClass}>
            <ExternalLink className="size-5" aria-hidden /> Ver o site
            <span className="sr-only">(abre em outra aba)</span>
          </Link>
        </Card>

        <Card>
          <button
            type="button"
            onClick={async () => {
              await signOut();
              router.replace("/admin/entrar");
            }}
            className={`${rowClass} rounded-2xl text-red-700 hover:bg-red-500/10 dark:text-red-300`}
          >
            <LogOut className="size-5" aria-hidden /> Sair da conta
          </button>
        </Card>
      </div>
    </>
  );
}
