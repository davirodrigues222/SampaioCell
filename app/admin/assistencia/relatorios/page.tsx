import type { Metadata } from "next";
import { ServiceReportsPage } from "@/components/admin/service-reports";

export const metadata: Metadata = { title: "Relatórios" };

export default function ServiceReportsRoute() {
  return <ServiceReportsPage />;
}
