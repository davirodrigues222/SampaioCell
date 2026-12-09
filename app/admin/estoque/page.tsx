import type { Metadata } from "next";
import { Suspense } from "react";
import { StockPage } from "@/components/admin/stock";
import { AdminLoading } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Estoque" };

export default function StockRoute() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <StockPage />
    </Suspense>
  );
}
