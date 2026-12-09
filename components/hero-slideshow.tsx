"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Pause, Play } from "lucide-react";

type Slide = { src: string; alt: string; position: string };

/** Fotos do topo da página inicial, na ordem em que aparecem. A primeira carrega antes (é a que aparece ao abrir). */
const slides: Slide[] = [
  { src: "/images/tecnico-reparo-1.webp", alt: "Técnico da Sampaio Cell reparando um celular na bancada", position: "50% 45%" },
  { src: "/images/proprietarios-fachada.webp", alt: "Casal em pé na entrada da Sampaio Cell, com as prateleiras de capinhas ao fundo", position: "50% 58%" },
  { src: "/images/entrada-loja.webp", alt: "Entrada da Sampaio Cell com o letreiro laranja e azul e o corredor de prateleiras ao fundo", position: "50% 50%" },
  { src: "/images/interior-audio.webp", alt: "Estante com fones de ouvido, caixas de som e kits gamer, ao lado da parede de carregadores", position: "50% 55%" },
  { src: "/images/fachada-loja.webp", alt: "Fachada da Sampaio Cell à noite, com a loja aberta e duas pessoas sentadas na entrada", position: "50% 70%" },
  { src: "/images/interior-capinhas.webp", alt: "Parede com dezenas de capinhas coloridas para iPhone, Samsung, Motorola e Xiaomi", position: "50% 50%" },
];

const INTERVAL_MS = 5000;

/**
 * Fotos que se alternam sozinhas (troca suave a cada 5 s).
 * Para quando a pessoa passa o mouse, quando a aba fica oculta ou se ela tocar em "pausar".
 * Quem pediu menos movimento no aparelho (prefers-reduced-motion) vê as fotos paradas.
 */
export function HeroSlideshow() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const running = !paused && !hovering && !reduceMotion;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % slides.length);
    }, INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [running, index]);

  return (
    <div
      className="absolute inset-0"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      role="group"
      aria-roledescription="carrossel"
      aria-label="Fotos da loja"
    >
      {slides.map((s, i) => (
        <Image
          key={s.src}
          src={s.src}
          alt={s.alt}
          fill
          preload={i === 0}
          sizes="(min-width: 1024px) 40vw, (min-width: 640px) 576px, 100vw"
          aria-hidden={i !== index}
          className={`object-cover ${reduceMotion ? "" : "transition-opacity duration-1000 ease-in-out"} ${i === index ? "opacity-100" : "opacity-0"}`}
          style={{ objectPosition: s.position }}
        />
      ))}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />

      {/* controles: bolinhas + pausar (canto inferior direito, longe do selo de garantia) */}
      <div className="absolute right-3 bottom-3 flex items-center gap-1 rounded-full bg-black/35 px-1.5 backdrop-blur-sm">
        {slides.map((s, i) => (
          <button
            key={s.src}
            type="button"
            onClick={() => setIndex(i)}
            aria-label={`Mostrar foto ${i + 1} de ${slides.length}`}
            aria-current={i === index ? "true" : undefined}
            className="group inline-flex size-7 items-center justify-center"
          >
            <span className={`block h-1.5 rounded-full bg-white transition-all ${i === index ? "w-4 opacity-100" : "w-1.5 opacity-55 group-hover:opacity-90"}`} />
          </button>
        ))}
        {!reduceMotion && (
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Continuar trocando as fotos" : "Pausar as fotos"}
            className="inline-flex size-8 items-center justify-center text-white"
          >
            {paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
          </button>
        )}
      </div>
    </div>
  );
}
