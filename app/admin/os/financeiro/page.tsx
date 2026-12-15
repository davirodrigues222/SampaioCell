import type { Metadata } from "next";
import { Suspense } from "react";
import { FinancePage } from "@/components/admin/finance";
import { AdminLoading } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Caixa da assistência" };

export default function ServiceFinanceRoute() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <FinancePage area="assistencia" />
    </Suspense>
  );
}
