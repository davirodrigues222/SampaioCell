import type { Metadata } from "next";
import { NewCounterSale } from "@/components/admin/counter-sale";

export const metadata: Metadata = { title: "Nova venda" };

export default function NewSalePage() {
  return <NewCounterSale />;
}
