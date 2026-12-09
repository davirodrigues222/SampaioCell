import type { Metadata } from "next";
import { ProductsList } from "@/components/admin/products";

export const metadata: Metadata = { title: "Produtos" };

export default function ProductsPage() {
  return <ProductsList />;
}
