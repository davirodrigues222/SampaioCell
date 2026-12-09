import type { Metadata } from "next";
import { ProductForm } from "@/components/admin/products";

export const metadata: Metadata = { title: "Novo produto" };

export default function NewProductPage() {
  return <ProductForm />;
}
