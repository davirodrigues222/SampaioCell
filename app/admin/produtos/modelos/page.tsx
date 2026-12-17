import type { Metadata } from "next";
import { ProductGroupForm } from "@/components/admin/product-group";

export const metadata: Metadata = { title: "Novo produto com modelos" };

export default function NewProductGroupPage() {
  return <ProductGroupForm />;
}
