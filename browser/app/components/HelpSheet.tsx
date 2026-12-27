"use client";

import { useEffect } from "react";
import { Compass, Lightbulb, X } from "lucide-react";
import type { TFn } from "../i18n";

export function HelpSheet({
  open,
  t,
  onClose,
  onTour,
}: {
  open: boolean;
  t: TFn;
  onClose: () => void;
  onTour: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const tips = [
    ["help.1t", "help.1b"],
    ["help.2t", "help.2b"],
    ["help.3t", "help.3b"],
    ["help.4t", "help.4b"],
  ] as const;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet help-sheet">
        <div className="tour-head">
          <div>
            <span className="badge">
              <Lightbulb size={13} aria-hidden="true" /> Undiyal
            </span>
            <h2 id="help-title" className="tour-title">
              {t("help.title")}
            </h2>
          </div>
          <button
            type="button"
            className="btn-ghost btn-icon"
            aria-label={t("common.close")}
            onClick={onClose}
            autoFocus
          >
            <X size={16} />
          </button>
        </div>
        <ul className="help-list">
          {tips.map(([title, body]) => (
            <li key={title}>
              <strong>{t(title)}</strong>
              <p>{t(body)}</p>
            </li>
          ))}
        </ul>
        <div className="onboard-nav">
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t("common.close")}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onTour();
            }}
          >
            <Compass size={15} /> {t("help.tourCta")}
          </button>
        </div>
      </div>
    </div>
  );
}
