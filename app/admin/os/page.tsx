import type { Metadata } from "next";
import { ServiceOrdersList } from "@/components/admin/service-order-list";

export const metadata: Metadata = { title: "Ordens de serviço" };

export default function ServiceOrdersPage() {
  return <ServiceOrdersList />;
}
