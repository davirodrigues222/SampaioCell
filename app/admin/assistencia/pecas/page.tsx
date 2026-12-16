import type { Metadata } from "next";
import { RepairPartsPage } from "@/components/admin/repair-parts";

export const metadata: Metadata = { title: "Peças" };

export default function RepairPartsRoute() {
  return <RepairPartsPage />;
}
