"use client";

import {Pot} from "./Pot";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Clock3,
  Eye,
  EyeOff,
  LockKeyhole,
  PiggyBank,
  ShieldCheck,
} from "lucide-react";
import { vaultExists } from "./vault";
import { beginGuest, beginVault } from "./vaultControl";
import styles from "./VaultGate.module.css";

type Stage = "choose" | "create" | "unlock" | "restore" | "open";
type Storage = "checking" | "empty" | "existing" | "unavailable";

// Cloud AI opt-in is independent of the local encrypted storage choice.
export default function VaultGate({ children }: { children: React.ReactNode }) {
  const [stage, setStage] = useState<Stage>("choose");
  const [storage, setStorage] = useState<Storage>("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const pass = useRef<HTMLInputElement>(null);
  const backup = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const vaultButton = useRef<HTMLButtonElement>(null);
  const started = useRef(false);

  function guest() {
    if (started.current) return;
    started.current = true;
    beginGuest();
    setStage("open");
  }

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("try") === "1") {
      guest();
      return;
    }
    let active = true;
    vaultExists()
      .then((found) => {
        if (active) setStorage(found ? "existing" : "empty");
      })
      .catch(() => {
        if (active) setStorage("unavailable");
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (started.current || busy) return;
    const value = pass.current?.value ?? "";
    const create = stage === "create";
    const file = stage === "restore" ? backup.current?.files?.[0] : undefined;
    if (stage === "restore" && !file) {
      setError("Choose your .undiyal file.");
      return;
    }
    if (create && value.trim().length < 12) {
      setError("Use at least 12 characters, excluding spaces at either end.");
      pass.current?.focus();
      return;
    }
    if (create && confirmation.current?.value !== value) {
      setError("The passphrases don't match. Type the second one again.");
      confirmation.current?.focus();
      return;
    }
    started.current = true;
    setBusy(true);
    setError("");
    setVisible(false);
    try {
      await beginVault(value, create, file);
      form.current?.reset();
      setStage("open");
    } catch {
      form.current?.reset();
      started.current = false;
      setError(
        file
          ? "Could not restore. Check the file, passphrase and available space. Reload if another tab created a vault."
          : create
          ? "Could not create the vault. Check browser storage permissions and reload to check for an existing vault."
          : "Could not unlock this vault. Check your passphrase and try again.",
      );
      setBusy(false);
      requestAnimationFrame(() => pass.current?.focus());
    }
  }

  if (stage === "open") return <>{children}</>;
  const existing = storage === "existing";
  const creating = stage === "create";
  const restoring = stage === "restore";

  return (
    <main className={styles.screen}>
      <div className={styles.wrap}>
        <div className={styles.brand}>
          <Pot /> Undiyal
        </div>
        {stage === "choose" ? (
          <>
            <h1>Where should your money history live?</h1>
            <p className={styles.intro}>Track spending and plan until payday. No sign-in needed.</p>
            <div className={styles.choices}>
              <section className={styles.card}>
                <span className={styles.icon}>
                  <LockKeyhole aria-hidden />
                </span>
                <h2>Personal Vault</h2>
                <p>
                  Keep transactions, budgets and merchant corrections encrypted
                  in this browser profile on this device.
                </p>
                {storage === "unavailable" ? (
                  <p role="alert">
                    Vault storage is unavailable. Check site permissions or
                    continue privately.
                  </p>
                ) : (
                  <button
                    type="button"
                    ref={vaultButton}
                    disabled={storage === "checking"}
                    onClick={() => setStage(existing ? "unlock" : "create")}
                  >
                    {storage === "checking"
                      ? "Checking this device…"
                      : existing
                        ? "Unlock vault"
                        : "Create vault"}
                    <ArrowRight aria-hidden size={18} />
                  </button>
                )}
                {storage === "empty" && (
                  <button className={styles.secondary} type="button" onClick={() => setStage("restore")}>
                    Restore encrypted vault
                  </button>
                )}
              </section>
              <section className={styles.card}>
                <span className={styles.icon}>
                  <Clock3 aria-hidden />
                </span>
                <h2>Private session</h2>
                <p>
                  Start with a blank ledger in this tab. Reload or close it to
                  clear your changes. Your vault stays locked.
                </p>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={guest}
                >
                  Continue privately <ArrowRight aria-hidden size={18} />
                </button>
              </section>
            </div>
            <a className={styles.link} href="/undiyal/?try=1">
              Explore 21 sample payments · No bank details needed{" "}
              <ArrowRight aria-hidden size={16} />
            </a>
          </>
        ) : (
          <form
            className={styles.form}
            ref={form}
            autoComplete="off"
            onSubmit={submit}
            aria-busy={busy}
          >
            <button
              className={styles.back}
              type="button"
              disabled={busy}
              onClick={() => {
                form.current?.reset();
                setVisible(false);
                setError("");
                setStage("choose");
                requestAnimationFrame(() => vaultButton.current?.focus());
              }}
            >
              <ArrowLeft aria-hidden size={16} /> Back
            </button>
            <h1>
              {restoring ? "Restore encrypted vault" : creating
                ? "Create your personal vault"
                : "Unlock your personal vault"}
            </h1>
            <p id="vault-details">
              {restoring
                ? "Choose your own .undiyal file (up to 64 MB) and enter its original vault passphrase. This creates an independent copy in this browser. Changes won’t sync."
                : creating
                ? "Use a unique passphrase of at least 12 characters. Save it somewhere safe. Undiyal cannot recover a forgotten passphrase."
                : "Enter the passphrase for this browser’s vault. There is no account reset or passphrase recovery."}
            </p>
            {restoring && (
              <>
                <label htmlFor="vault-file">Encrypted vault file</label>
                <input id="vault-file" type="file" ref={backup} accept=".undiyal" disabled={busy} required />
              </>
            )}
            <label htmlFor="vault-password">Passphrase</label>
            <div className={styles.password}>
              <input
                id="vault-password"
                aria-describedby="vault-details"
                type={visible ? "text" : "password"}
                required
                autoFocus={!restoring}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={busy}
                ref={pass}
              />
              <button
                type="button"
                aria-label={visible ? "Hide passphrase" : "Show passphrase"}
                disabled={busy}
                onClick={() => setVisible(!visible)}
              >
                {visible ? (
                  <EyeOff aria-hidden size={18} />
                ) : (
                  <Eye aria-hidden size={18} />
                )}
              </button>
            </div>
            {creating && (
              <>
                <label htmlFor="vault-repeat">Confirm passphrase</label>
                <input
                  id="vault-repeat"
                  type="password"
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={busy}
                  ref={confirmation}
                />
                <aside className={styles.notice}>
                  <ShieldCheck size={20} aria-hidden />
                  <span>
                    Use a regular browser window. Clearing site data or losing
                    this device can erase your vault. Export an encrypted backup
                    and keep it separately.
                  </span>
                </aside>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={busy}>
              {restoring ? (busy ? "Restoring…" : "Restore on this device") : busy
                ? creating
                  ? "Creating…"
                  : "Unlocking…"
                : creating
                  ? "Create vault"
                  : "Unlock vault"}
              <ArrowRight size={18} aria-hidden />
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
