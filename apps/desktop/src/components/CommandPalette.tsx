import { useEffect, useMemo, useRef, useState } from "react";
import { filterCommands } from "@sable/core";

export interface PaletteCommand {
  id: string;
  title: string;
  keywords?: string[];
  run: () => void;
}

interface Props {
  commands: PaletteCommand[];
  onClose: () => void;
}

/** Ctrl/Cmd+K command palette: type, arrow, Enter. Fast keyboard-first control. */
export function CommandPalette({ commands, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => filterCommands(commands, query), [commands, query]);

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => setActive(0), [query]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return onClose();
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === "Enter") {
      e.preventDefault();
      const cmd = results[active];
      if (cmd) { cmd.run(); onClose(); }
    }
  };

  return (
    <div className="palette-overlay" onClick={onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="palette-input"
          placeholder="Type a command…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
        />
        <div className="palette-list">
          {results.length === 0 ? (
            <div className="palette-empty">No matching commands.</div>
          ) : (
            results.map((c, i) => (
              <button
                key={c.id}
                className={`palette-item${i === active ? " active" : ""}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => { c.run(); onClose(); }}
              >
                {c.title}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
