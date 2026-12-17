import type { Metadata } from "next";
import { ProductRequestsPage } from "@/components/admin/product-requests";

export const metadata: Metadata = { title: "Caderninho" };

export default function ProductRequestsRoute() {
  return <ProductRequestsPage />;
}
