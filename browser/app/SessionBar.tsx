"use client";
import { useRef, useState, useEffect } from "react";
import { personal, lockVault, isSaving, downloadPersonalVault } from "./vaultControl";
import { connect, hostedAI } from "./browser";
export default function SessionBar() {
  const vault = personal();
  const [saving, setSaving] = useState(isSaving);
  const [exporting, setExporting] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  useEffect(() => {
    if (!vault) return;
    const status = () => setSaving(isSaving());
    const interval = 5 * 60 * 1000;
    let last = Date.now();
    const check = () => {
      if (Date.now() - last >= interval) lockVault();
    };
    const reset = () => {
      check();
      last = Date.now();
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    const timer = setInterval(check, 5000);
    events.forEach((k) => window.addEventListener(k, reset, true));
    window.addEventListener("vault-status", status);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      events.forEach((k) => window.removeEventListener(k, reset, true));
      window.removeEventListener("vault-status", status);
      document.removeEventListener("visibilitychange", check);
    };
  }, [vault]);
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const show=()=>dialog.current?.showModal()
    window.addEventListener("undiyal-connect",show)
    return ()=>window.removeEventListener("undiyal-connect",show)
  },[])
  const [on, set] = useState(false);
  useEffect(() => {
    const disable = () =>
      document
        .querySelectorAll(
          "input:not([autocomplete]),textarea:not([autocomplete]),form:not([autocomplete])",
        )
        .forEach((e) => e.setAttribute("autocomplete", "off"));
    disable();
    const obs = new MutationObserver(disable);
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);
  return (
    <div className="session-note"
      style={{
        background: "var(--binding)",
        color: "white",
        display: "flex",
        justifyContent: "center",
        gap: 12,
        alignItems: "center",
        padding: "7px 10px",
        fontSize: 13,
        flexWrap: "wrap",
      }}
    >
      <span role="status">
        {vault
          ? saving
            ? "Encrypting changes…"
            : "Personal Vault · Encrypted on device · Locks after 5 min idle"
          : "Private session · Reload clears data"}
      </span>
      {vault && (
        <button
          type="button"
          style={{ color: "inherit", background: "transparent", textDecoration: "underline" }}
          disabled={saving || exporting}
          onClick={async () => {
            setExporting(true);
            try {
              await downloadPersonalVault();
              setBackupMessage("Check Downloads for the .undiyal file. Restore in a browser with no vault using this vault’s passphrase. Copies don’t sync.");
            } catch (error) {
              setBackupMessage(error instanceof Error ? error.message : "Backup unavailable. Try again.");
            } finally {
              setExporting(false);
            }
          }}
        >
          {exporting ? "Preparing…" : "Back up vault"}
        </button>
      )}
      <button
        style={{
          background: "#ffdcc5",
          color: "#103734",
          borderRadius: 16,
          padding: "4px 12px",
        }}
        onClick={() => dialog.current?.showModal()}
      >
        {hostedAI ? (on ? "Sarvam AI enabled" : "Enable Sarvam AI") : (on ? "Sarvam key set" : "Optional AI key")}
      </button>
      <button
        style={{ color: "white", background: "transparent", border: 0 }}
        onClick={() => {
          if (vault) lockVault();
          else if (confirm(hostedAI ? "Clear this tab’s data?" : "Clear this tab’s data and key?"))
            location.replace("/undiyal/");
        }}
      >
        {vault ? "Lock vault" : "End session"}
      </button>
      {backupMessage && (
        <div role="status" style={{ flexBasis: "100%", textAlign: "center" }}>
          {backupMessage}{" "}
          <button type="button" style={{ color: "inherit", background: "transparent" }} onClick={() => setBackupMessage("")}>Dismiss</button>
        </div>
      )}
      <dialog
        ref={dialog}
        style={{
          margin: "auto",
          width: "min(420px,92vw)",
          padding: 24,
          borderRadius: 18,
          border: 0,
          fontSize: 16,
          lineHeight: 1.5,
        }}
        onClose={() => {
          if (input.current) input.current.value = "";
        }}
      >
        <h2>Sarvam AI · optional</h2>
        <p>
          Your ledger stays on this device. AI features send relevant input
          {hostedAI ? "through Undiyal’s Vercel server to Sarvam" : "directly to Sarvam"}, including audio, questions, merchant hints,
          category labels or financial summaries. Sarvam’s data policies apply.
          Avoid personal details.
        </p>
        {hostedAI ? (
          <p>No API key needed. Usage limits apply. AI access ends when you disconnect or reload. Local features work without AI.</p>
        ) : (<>
        <p>
          Use a temporary key you control. Don’t let your browser save it.
          Downloaded backups remain on your device.
        </p>
        <input
          ref={input}
          style={{ width: "100%", margin: "14px 0" }}
          type="password"
          placeholder="Sarvam API key"
          autoComplete="off"
        />
        </>)}
        {(!hostedAI || !on) && <button
          onClick={() => {
            const key = hostedAI ? "hosted" : input.current!.value.trim();
            if (!key) return;
            connect(key);
            set(true);
            dialog.current?.close();
          }}
        >
          Use for this tab
        </button>}
        {on && (
          <button
            onClick={() => {
              connect("");
              set(false);
              dialog.current?.close();
            }}
          >
            Disconnect
          </button>
        )}
        <button onClick={() => dialog.current?.close()}>Cancel</button>
      </dialog>
    </div>
  );
}
