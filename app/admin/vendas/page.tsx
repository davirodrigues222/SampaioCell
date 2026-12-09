import type { Metadata } from "next";
import { OrdersList } from "@/components/admin/orders";

export const metadata: Metadata = { title: "Vendas" };

export default function SalesPage() {
  return <OrdersList />;
}
