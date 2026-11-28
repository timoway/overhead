"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { labelOf, shapeOf } from "@/lib/classify";
import { fmtAltShort, titleCase } from "@/lib/format";
import { store } from "@/lib/store";
import { useStoreVersion } from "@/lib/useStore";
import type { Aircraft } from "@/lib/types";
import type { Ramp } from "@/lib/altitude";
import { PlaneGlyph, SearchGlyph } from "./Glyphs";

const MAX_RESULTS = 7;

function rank(a: Aircraft, q: string): number {
  const fl = a.fl?.toUpperCase() ?? "";
  const reg = a.reg?.toUpperCase() ?? "";
  if (fl === q || reg === q) return 0;
  if (fl.startsWith(q)) return 1;
  if (reg.startsWith(q)) return 2;
  if (a.type?.toUpperCase() === q) return 3;
  if (fl.includes(q) || reg.includes(q)) return 4;
  if (a.op?.toUpperCase().includes(q)) return 5;
  if (a.desc?.toUpperCase().includes(q)) return 6;
  if (a.hex.toUpperCase() === q) return 0;
  return -1;
}

export function Search({ ramp, onPick }: { ramp: Ramp | null; onPick: (hex: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  // The highlight follows an aircraft, not a row number: results reorder as polls land.
  const [activeHex, setActiveHex] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const version = useStoreVersion();

  const results = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (q.length < 2) return [];
    const scored: { a: Aircraft; r: number }[] = [];
    for (const a of store.all().values()) {
      const r = rank(a, q);
      if (r >= 0) scored.push({ a, r });
    }
    scored.sort((x, y) => x.r - y.r || labelOf(x.a).localeCompare(labelOf(y.a)));
    return scored.slice(0, MAX_RESULTS).map((s) => s.a);
    // The store is mutable; `version` is what tells us it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, version]);

  const active = Math.max(0, results.findIndex((a) => a.hex === activeHex));
  const move = (step: number) => {
    if (!results.length) return;
    const next = results[Math.min(results.length - 1, Math.max(0, active + step))];
    if (next) setActiveHex(next.hex);
  };

  // "/" jumps to search from anywhere, the way it does in most tools people already use.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pick = (a: Aircraft) => {
    onPick(a.hex);
    setQuery("");
    setOpen(false);
    input.current?.blur();
  };

  const showList = open && query.trim().length >= 2;

  return (
    <div className="search">
      <label className="search-field">
        <SearchGlyph />
        <span className="visually-hidden">Search aircraft</span>
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? `${listId}-${active}` : undefined}
          placeholder="Callsign, tail number or type"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActiveHex(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              move(1);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              move(-1);
            } else if (e.key === "Enter") {
              const a = results[active];
              if (a) pick(a);
            } else if (e.key === "Escape") {
              setQuery("");
              input.current?.blur();
            }
          }}
        />
        <kbd className="search-key" aria-hidden="true">
          /
        </kbd>
      </label>

      {showList && (
        <ul className="search-results" id={listId} role="listbox" aria-label="Matching aircraft">
          {results.length === 0 && (
            <li className="search-empty" role="option" aria-selected="false" aria-disabled="true">
              Nothing in the air matches “{query.trim()}”.
            </li>
          )}
          {results.map((a, i) => (
            <li
              key={a.hex}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "is-active" : undefined}
              // mousedown, not click: the input's blur would close the list before a click lands.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(a);
              }}
              // Move, not enter: a list that opens under a resting pointer must not steal the highlight.
              onMouseMove={() => {
                if (activeHex !== a.hex) setActiveHex(a.hex);
              }}
            >
              <PlaneGlyph shape={shapeOf(a)} color={ramp ? (a.gnd ? ramp.ground : ramp.at(a.alt)) : "currentColor"} track={a.trk} />
              <span className="search-main">
                <b>{labelOf(a)}</b>
                <span>{[a.type, a.op ? titleCase(a.op) : a.reg].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="num">{fmtAltShort(a.alt, a.gnd)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
