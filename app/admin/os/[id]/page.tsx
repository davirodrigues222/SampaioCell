import type { Metadata } from "next";
import { ServiceOrderDetail } from "@/components/admin/service-orders";

export const metadata: Metadata = { title: "Ordem de serviço" };

export default async function ServiceOrderPage({ params }: PageProps<"/admin/os/[id]">) {
  const { id } = await params;
  return <ServiceOrderDetail id={id} />;
}
