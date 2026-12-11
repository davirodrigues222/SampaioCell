"use client";

import { useState } from "react";
import { inputClass } from "./ui";

export type ComboOption = { key: string; label: string; detail?: string };

/** Campo de texto livre com sugestões (setas, Enter e Esc). Quem usa calcula as sugestões a partir do texto. */
export function Combobox({
  id,
  label,
  hint,
  value,
  onChange,
  options,
  onPick,
  placeholder,
  className = "",
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (text: string) => void;
  options: ComboOption[];
  onPick: (key: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const showing = open && options.length > 0;

  const pick = (key: string) => {
    onPick(key);
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!options.length) return;
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive(showing ? (active + step + options.length + (active < 0 && step < 0 ? 1 : 0)) % options.length : step > 0 ? 0 : options.length - 1);
      setOpen(true);
    } else if (e.key === "Enter" && showing && options[active]) {
      e.preventDefault(); // escolhe a sugestão em vez de enviar o formulário
      pick(options[active].key);
    } else if (e.key === "Escape" && showing) {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className={`relative ${className}`}>
      <label htmlFor={id} className="block"><span className="text-sm font-semibold">{label}</span></label>
      <input
        id={id}
        role="combobox"
        aria-expanded={showing}
        aria-controls={`${id}-lista`}
        aria-autocomplete="list"
        aria-activedescendant={showing && active >= 0 ? `${id}-${active}` : undefined}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={onKeyDown}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        placeholder={placeholder}
        autoComplete="off"
        className={`${inputClass} mt-1.5`}
      />
      {showing && (
        <ul id={`${id}-lista`} role="listbox" aria-label={label} className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line bg-card p-1 shadow-2xl">
          {options.map((o, i) => (
            <li
              key={o.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              // sem tirar o foco do campo antes do clique
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o.key)}
              className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-1.5 ${i === active ? "bg-text/10" : "hover:bg-text/5"}`}
            >
              <span className="min-w-0 truncate font-medium">{o.label}</span>
              {o.detail && <span className="shrink-0 text-xs text-muted">{o.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </div>
  );
}
