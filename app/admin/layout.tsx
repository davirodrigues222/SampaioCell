import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import { DialogHost } from "@/components/admin/dialogs";
import { AdminLoading } from "@/components/admin/ui";

export const metadata: Metadata = {
  title: { default: "Painel", template: "%s | Painel Sampaio Cell" },
  // o painel nunca aparece no Google
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    // o painel lê a URL (menu ativo, ids) e o navegador (login, dados): tudo acontece no cliente
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl p-4 md:p-8">
          <AdminLoading />
        </div>
      }
    >
      <AdminShell>{children}</AdminShell>
      <DialogHost />
    </Suspense>
  );
}
