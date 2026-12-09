"use server";

import { updateTag } from "next/cache";
import { CATALOG_TAG } from "@/lib/catalog-server";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Chamada pelo painel depois de mexer em produtos/estoque:
 * renova o cache da loja para o site mostrar a mudança na hora.
 * Só funciona para quem está logado e é da equipe.
 */
export async function refreshCatalog() {
  const supabase = await supabaseServer();
  const { data: isStaff } = await supabase.rpc("is_staff");
  if (isStaff !== true) return;
  updateTag(CATALOG_TAG);
}
