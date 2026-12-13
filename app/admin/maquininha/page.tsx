import type { Metadata } from "next";
import { CardReconciliation } from "@/components/admin/card-reconciliation";

export const metadata: Metadata = { title: "Conferência da maquininha" };

export default function CardMachinePage() {
  return <CardReconciliation />;
}
