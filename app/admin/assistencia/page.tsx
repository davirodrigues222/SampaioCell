import type { Metadata } from "next";
import { ServiceDashboard } from "@/components/admin/service-dashboard";

export const metadata: Metadata = { title: "Assistência técnica" };

export default function ServiceHomePage() {
  return <ServiceDashboard />;
}
