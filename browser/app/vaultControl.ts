import {
  createVault,
  unlockVault,
  saveVault,
  type VaultSession,
} from "./vault";
type Snapshot = {
  version: 1;
  ledger: string;
  settings: Record<string, string>;
};
type Mode = "closed" | "private" | "vault";
let mode: Mode = "closed",
  session: VaultSession | undefined;
let snapshot: Snapshot = { version: 1, ledger: "", settings: {} };
let tail = Promise.resolve(),
  failed = false,
  ending = false,
  dirty = 0;
const allowed = new Set([
  "undiyal_payday",
  "undiyal_theme",
  "undiyal_text_scale",
  "undiyal_upcoming_bills",
]);
export const personal = () => mode === "vault";
export const isClosing = () => ending || failed;
export const isSaving = () => dirty > 0;
export function beginGuest() {
  if (mode !== "closed") throw Error("Already open");
  mode = "private";
}
const encode = () => new TextEncoder().encode(JSON.stringify(snapshot));
export async function beginVault(pass: string, create: boolean) {
  if (mode !== "closed") throw Error("Already open");
  let restored: Snapshot = { version: 1, ledger: "", settings: {} };
  let next: VaultSession;
  if (create) {
    next = await createVault(pass, encode());
  } else {
    const unlocked = await unlockVault(pass);
    try {
      restored = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(unlocked.data),
      );
    } finally {
      unlocked.data.fill(0);
    }
    if (
      restored?.version !== 1 ||
      typeof restored.ledger !== "string" ||
      !restored.settings ||
      Object.entries(restored.settings).some(
        ([k, v]) => !allowed.has(k) || typeof v !== "string",
      )
    )
      throw Error("Unsupported vault");
    next = unlocked.session;
  }
  const { restoreEngine } = await import("./browser");
  await restoreEngine(restored.ledger);
  snapshot = restored;
  session = next;
  mode = "vault";
}
function signal() {
  window.dispatchEvent(new Event("vault-status"));
}
function discard() {
  session = undefined;
  mode = "closed";
  snapshot = { version: 1, ledger: "", settings: {} };
  window.dispatchEvent(new Event("vault-dispose"));
}
export function haltVault() {
  if (failed) return;
  failed = true;
  discard();
  const panel = document.createElement("main");
  panel.setAttribute("role", "alert");
  panel.style.cssText =
    "max-width:480px;margin:12vh auto;padding:30px;line-height:1.6";
  const title = document.createElement("h1");
  title.textContent = "Vault locked for safety";
  const notice = document.createElement("p");
  notice.textContent =
    "The last change could not be confirmed. Another tab may have saved first, or storage may be unavailable. Close other Undiyal tabs, check available space and unlock again to verify the last saved version.";
  const button = document.createElement("button");
  button.textContent = "Return to vault";
  button.onclick = () => location.replace("/undiyal/");
  panel.append(title, notice, button);
  document.body.replaceChildren(panel);
}
function persist() {
  if (!session || failed) return tail;
  const bytes = encode();
  dirty++;
  signal();
  tail = tail.then(async () => {
    try {
      if (session && !failed) await saveVault(session, bytes);
    } catch {
      haltVault();
    } finally {
      bytes.fill(0);
      dirty--;
      signal();
    }
  });
  return tail;
}
export function commitLedger(raw?: string) {
  if (personal() && raw !== undefined) {
    snapshot.ledger = raw;
    return persist();
  }
  return tail;
}
export const memory = {
  getItem: (k: string) => snapshot.settings[k] ?? null,
  setItem: (k: string, v: string) => {
    if (!allowed.has(k) || isClosing()) return;
    snapshot.settings[k] = v;
    void persist();
  },
  removeItem: (k: string) => {
    if (!allowed.has(k) || isClosing()) return;
    delete snapshot.settings[k];
    void persist();
  },
};
export function lockVault() {
  if (isClosing()) return;
  ending = true;
  document.body.style.visibility = "hidden";
  // No new work may enter after lock. Flush already acknowledged mutations.
  void tail.then(() => {
    if (!failed) {
      discard();
      location.replace("/undiyal/");
    } else document.body.style.visibility = "";
  });
}
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  window.addEventListener("pagehide", () => {
    ending = true;
    discard();
    document.body.replaceChildren();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
}
