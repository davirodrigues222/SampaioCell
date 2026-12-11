import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "./env";

/**
 * Cliente com a chave SECRETA do Supabase: só no servidor, só para o pagamento online.
 * A chave fica em SUPABASE_SECRET_KEY (.env.local e Vercel) e nunca pode ter o prefixo NEXT_PUBLIC_.
 */
export function supabaseAdmin() {
  return createClient(SUPABASE_URL, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
