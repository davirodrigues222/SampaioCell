import type { Metadata } from "next";
import { WarrantiesPage } from "@/components/admin/service-warranties";

export const metadata: Metadata = { title: "Garantias" };

export default function WarrantiesRoute() {
  return <WarrantiesPage />;
}
