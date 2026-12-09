import type { Metadata } from "next";
import { ProductForm } from "@/components/admin/products";

export const metadata: Metadata = { title: "Editar produto" };

export default async function EditProductPage({ params }: PageProps<"/admin/produtos/[id]">) {
  const { id } = await params;
  return <ProductForm id={id} />;
}
