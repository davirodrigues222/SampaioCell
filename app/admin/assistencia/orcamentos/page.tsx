import type { Metadata } from "next";
import { ServiceQuotesPage } from "@/components/admin/service-quotes";

export const metadata: Metadata = { title: "Orçamentos" };

export default function ServiceQuotesRoute() {
  return <ServiceQuotesPage />;
}
