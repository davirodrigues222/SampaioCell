import type { Metadata } from "next";
import { Suspense } from "react";
import { FinancePage } from "@/components/admin/finance";
import { AdminLoading } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Financeiro da loja" };

export default function FinanceRoute() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <FinancePage area="loja" />
    </Suspense>
  );
}
