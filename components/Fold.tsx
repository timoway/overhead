"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronGlyph } from "./Glyphs";

type Props = {
  /** Names the section in storage and in the DOM. */
  id: string;
  title: string;
  /** The answer in one line, shown under the title while the section is closed. */
  summary?: ReactNode;
  /** Open or closed until the viewer chooses; after that the choice is remembered. */
  defaultOpen: boolean;
  as?: "section" | "footer";
  className?: string;
  children: ReactNode;
};

const key = (id: string) => `overhead-fold-${id}`;

/** A console section that folds down to its title and a one-line answer. */
export function Fold({ id, title, summary, defaultOpen, as: Tag = "section", className, children }: Props) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key(id));
      if (raw === "1" || raw === "0") setChosen(raw === "1");
    } catch {
      /* private mode */
    }
  }, [id]);
  const open = chosen ?? defaultOpen;
  const toggle = () => {
    setChosen(!open);
    try {
      localStorage.setItem(key(id), open ? "0" : "1");
    } catch {
      /* private mode */
    }
  };

  return (
    <Tag className={`fold${open ? " is-open" : ""}${className ? ` ${className}` : ""}`} aria-labelledby={Tag === "section" ? `${id}-title` : undefined}>
      <h2 className="fold-head">
        <button type="button" aria-expanded={open} aria-controls={`${id}-body`} onClick={toggle}>
          <span className="section-title" id={`${id}-title`}>
            {title}
          </span>
          <ChevronGlyph open={open} />
          {/* Open, the section says this itself. */}
          {summary && !open && <span className="fold-summary num">{summary}</span>}
        </button>
      </h2>
      {open && (
        <div className="fold-body" id={`${id}-body`}>
          {children}
        </div>
      )}
    </Tag>
  );
}
