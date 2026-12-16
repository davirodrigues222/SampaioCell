import type { Metadata } from "next";
import { CustomersPage } from "@/components/admin/service-customers";

export const metadata: Metadata = { title: "Clientes da assistência" };

export default function CustomersRoute() {
  return <CustomersPage />;
}
