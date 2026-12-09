import type { Metadata } from "next";
import { ServiceOrderDetail } from "@/components/admin/service-orders";

export const metadata: Metadata = { title: "Ordem de serviço" };

export default async function ServiceOrderPage({ params, searchParams }: PageProps<"/admin/os/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <ServiceOrderDetail id={id} justCreated={query.criada === "1"} />;
}
