import type { Metadata } from "next";
import { PartRefundsPage } from "@/components/admin/part-refunds";

export const metadata: Metadata = { title: "Devoluções a fornecedores" };

export default function PartRefundsRoute() {
  return <PartRefundsPage />;
}
