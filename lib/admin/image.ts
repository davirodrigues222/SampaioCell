/** Diminui a foto no navegador antes de enviar (celular tira fotos de vários MB). */
export async function shrinkImage(file: File, max = 1200, type: "image/webp" | "image/jpeg" = "image/webp", quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  if (type === "image/jpeg") {
    // JPEG não tem transparência: sem isto, o fundo de um print em PNG sairia preto
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
  if (!blob) throw new Error("Não foi possível preparar a foto.");
  return blob;
}
