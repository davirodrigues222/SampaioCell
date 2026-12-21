"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Camera, ImagePlus, X } from "lucide-react";
import { errorMessage } from "@/lib/admin/store";
import { MAX_PHOTOS, deleteServicePhoto, listServicePhotos, uploadServicePhotos, type ServicePhoto } from "@/lib/admin/service-photos";
import { runOrAlert } from "./use-action";
import { confirmDialog } from "./dialogs";
import { btn } from "./ui";

export type PickedPhoto = { id: string; file: File; url: string };

/** Botões "Tirar foto" e "Galeria". */
function PhotoInputs({ onFiles, disabled }: { onFiles: (files: File[]) => void; disabled: boolean }) {
  const input = (capture: boolean) => (
    <input
      type="file"
      accept="image/*"
      multiple={!capture}
      capture={capture ? "environment" : undefined}
      disabled={disabled}
      className="sr-only"
      onChange={(e) => {
        onFiles([...(e.target.files ?? [])].filter((f) => f.type.startsWith("image/")));
        e.target.value = ""; // permite escolher a mesma foto de novo
      }}
    />
  );
  const cls = `${btn.secondary} cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-orange has-[:disabled]:pointer-events-none has-[:disabled]:opacity-50`;
  return (
    <div className="flex flex-wrap gap-2">
      <label className={cls}>
        <Camera className="size-4" aria-hidden /> Tirar foto {input(true)}
      </label>
      <label className={cls}>
        <ImagePlus className="size-4" aria-hidden /> Escolher da galeria {input(false)}
      </label>
    </div>
  );
}

function Thumb({ url, label, onRemove, href }: { url: string; label: string; onRemove: () => void; href?: string }) {
  // endereços temporários (blob e link assinado): o otimizador de imagens do Next não se aplica
  const img = <Image src={url} alt={label} fill unoptimized className="object-cover" />;
  return (
    <li className="relative aspect-square overflow-hidden rounded-xl border border-line bg-text/5">
      {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="absolute inset-0">{img}</a> : img}
      <button type="button" onClick={onRemove} className="pressable absolute top-1 right-1 inline-flex size-9 items-center justify-center rounded-full bg-black/70 text-white" aria-label={`Remover ${label}`}>
        <X className="size-4" aria-hidden />
      </button>
    </li>
  );
}

const grid = "grid grid-cols-3 gap-2 sm:grid-cols-5";

/** Nova OS: escolhe as fotos, que só são enviadas depois que a OS é criada. */
export function PhotoPicker({ photos, onChange }: { photos: PickedPhoto[]; onChange: (photos: PickedPhoto[]) => void }) {
  const [warning, setWarning] = useState("");
  const add = (files: File[]) => {
    const room = MAX_PHOTOS - photos.length;
    setWarning(files.length > room ? `O limite é de ${MAX_PHOTOS} fotos: ${files.length - room} ficaram de fora.` : "");
    onChange([...photos, ...files.slice(0, room).map((file) => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) }))]);
  };
  const remove = (photo: PickedPhoto) => {
    URL.revokeObjectURL(photo.url);
    setWarning("");
    onChange(photos.filter((p) => p.id !== photo.id));
  };

  return (
    <div className="space-y-3">
      <PhotoInputs onFiles={add} disabled={photos.length >= MAX_PHOTOS} />
      <p className="text-xs text-muted">{photos.length} de {MAX_PHOTOS} fotos. Só a equipe vê.</p>
      {warning && <p role="status" className="text-sm font-medium text-amber-800 dark:text-amber-300">{warning}</p>}
      {photos.length > 0 && (
        <ul className={grid}>
          {photos.map((p, i) => <Thumb key={p.id} url={p.url} label={`Foto ${i + 1}`} onRemove={() => remove(p)} />)}
        </ul>
      )}
    </div>
  );
}

/** Fotos guardadas da OS: a lista serve para a miniatura do resumo e para a galeria. */
export function useServicePhotos(serviceOrderId: string) {
  const [photos, setPhotos] = useState<ServicePhoto[] | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    try {
      setPhotos(await listServicePhotos(serviceOrderId));
    } catch (e) {
      setError(`Não foi possível carregar as fotos. ${errorMessage(e)}`);
    }
  };

  useEffect(() => {
    let current = true;
    listServicePhotos(serviceOrderId).then(
      (list) => current && setPhotos(list),
      (e) => current && setError(`Não foi possível carregar as fotos. ${errorMessage(e)}`),
    );
    return () => {
      current = false;
    };
  }, [serviceOrderId]);

  const add = async (files: File[]) => {
    const chosen = files.slice(0, MAX_PHOTOS - (photos?.length ?? 0));
    if (!chosen.length) return;
    setError("");
    const failed = await uploadServicePhotos(serviceOrderId, chosen, (n) => setStatus(`Enviando ${n} de ${chosen.length}…`));
    setStatus("");
    if (failed.length) setError(failed.length === 1 ? "1 foto não foi enviada. Tente de novo." : `${failed.length} fotos não foram enviadas. Tente de novo.`);
    else if (chosen.length < files.length) setError(`O limite é de ${MAX_PHOTOS} fotos: ${files.length - chosen.length} ficaram de fora.`);
    await load();
  };

  const remove = async (path: string) => {
    if (!(await confirmDialog({ title: "Apagar esta foto?", confirmLabel: "Apagar", danger: true }))) return;
    if (await runOrAlert(() => deleteServicePhoto(path))) await load();
  };

  return { photos, status, error, add, remove };
}

/** Tela da OS: mostra, envia e apaga as fotos guardadas. */
export function PhotoGallery({ photos, status, error, add, remove }: ReturnType<typeof useServicePhotos>) {
  return (
    <div className="space-y-3 p-4 md:p-5">
      {photos?.length ? (
        <ul className={grid}>
          {photos.map((p, i) => <Thumb key={p.path} url={p.url} href={p.url} label={`Foto ${i + 1}`} onRemove={() => void remove(p.path)} />)}
        </ul>
      ) : (
        <p className="text-sm text-muted">{photos ? "Nenhuma foto." : error ? "" : "Carregando…"}</p>
      )}
      <PhotoInputs onFiles={(f) => void add(f)} disabled={!!status || !photos || photos.length >= MAX_PHOTOS} />
      <p role="status" className={`text-sm ${error ? "font-medium text-red-700 dark:text-red-300" : "text-muted"}`}>{status || error}</p>
    </div>
  );
}
