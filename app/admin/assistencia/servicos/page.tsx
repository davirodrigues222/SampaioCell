import type { Metadata } from "next";
import { RepairServicesPage } from "@/components/admin/repair-services";

export const metadata: Metadata = { title: "Serviços da assistência" };

export default function RepairServicesRoute() {
  return <RepairServicesPage />;
}
