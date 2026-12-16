"use client";

/** Fotos do aparelho na OS: bucket privado "os-fotos" (só a equipe), uma pasta por OS. */
import { supabaseBrowser } from "@/lib/supabase/client";
import { shrinkImage } from "./image";

export const MAX_PHOTOS = 15;
const bucket = () => supabaseBrowser().storage.from("os-fotos");

export type ServicePhoto = { path: string; url: string };

/** Envia uma a uma e devolve as que falharam. `onProgress` recebe o número da foto atual. */
export async function uploadServicePhotos(serviceOrderId: string, files: File[], onProgress: (current: number) => void): Promise<File[]> {
  const failed: File[] = [];
  for (const [i, file] of files.entries()) {
    onProgress(i + 1);
    try {
      const blob = await shrinkImage(file, 1600, "image/jpeg", 0.82);
      const { error } = await bucket().upload(`${serviceOrderId}/${Date.now()}-${i}.jpg`, blob, { contentType: "image/jpeg" });
      if (error) throw error;
    } catch (e) {
      console.error("Foto da OS:", e);
      failed.push(file);
    }
  }
  return failed;
}

/** Fotos da OS com endereço temporário (1 hora). */
export async function listServicePhotos(serviceOrderId: string): Promise<ServicePhoto[]> {
  const { data, error } = await bucket().list(serviceOrderId, { limit: 100, sortBy: { column: "name", order: "asc" } });
  if (error) throw error;
  if (!data.length) return [];
  const signed = await bucket().createSignedUrls(data.map((f) => `${serviceOrderId}/${f.name}`), 3600);
  if (signed.error) throw signed.error;
  return signed.data.flatMap((s) => (s.signedUrl && s.path ? [{ path: s.path, url: s.signedUrl }] : []));
}

/** Apaga todas as fotos da OS. */
export async function deleteServicePhotos(serviceOrderId: string) {
  const { data, error } = await bucket().list(serviceOrderId, { limit: 1000 });
  if (error) throw error;
  if (!data.length) return;
  const removed = await bucket().remove(data.map((f) => `${serviceOrderId}/${f.name}`));
  if (removed.error) throw removed.error;
  if (removed.data.length < data.length) throw new Error("Não deu para apagar todas as fotos. Tente de novo.");
}

export async function deleteServicePhoto(path: string) {
  const { error } = await bucket().remove([path]);
  if (error) throw error;
}
