import type { Metadata } from "next";
import { SuppliersPage } from "@/components/admin/service-suppliers";

export const metadata: Metadata = { title: "Fornecedores" };

export default function SuppliersRoute() {
  return <SuppliersPage />;
}
