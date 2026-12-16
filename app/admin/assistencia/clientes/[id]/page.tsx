import type { Metadata } from "next";
import { CustomerDetail } from "@/components/admin/service-customers";

export const metadata: Metadata = { title: "Ficha do cliente" };

export default async function CustomerRoute({ params }: PageProps<"/admin/assistencia/clientes/[id]">) {
  const { id } = await params;
  return <CustomerDetail id={id} />;
}
