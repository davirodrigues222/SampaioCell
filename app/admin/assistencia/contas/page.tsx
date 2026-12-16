import type { Metadata } from "next";
import { ServiceBillsPage } from "@/components/admin/service-bills";

export const metadata: Metadata = { title: "Contas a pagar" };

export default function ServiceBillsRoute() {
  return <ServiceBillsPage />;
}
