// Nothing is opened at module load. Guest sessions never need IndexedDB.
const DB = "undiyal-personal-vault";
const STORE = "vault";
const RECORD = "current";
const VERSION = 1;
const ITERATIONS = 600_000;
const encoder = new TextEncoder();

type Bytes = Uint8Array<ArrayBuffer>;
type Envelope = {
  version: 1;
  revision: number;
  salt: Bytes;
  iv: Bytes;
  ciphertext: ArrayBuffer;
};

// Never store this in IndexedDB, a URL, the ledger or an exported backup.
export type VaultSession = {
  readonly key: CryptoKey;
  readonly salt: Bytes;
  revision: number;
};

function validate(value: unknown): asserts value is Envelope {
  const v = value as Envelope;
  if (
    !v ||
    typeof v !== "object" ||
    Object.keys(v).sort().join(",") !== "ciphertext,iv,revision,salt,version" ||
    v.version !== VERSION ||
    !Number.isSafeInteger(v.revision) ||
    v.revision < 1 ||
    !(v.salt instanceof Uint8Array) ||
    v.salt.byteLength !== 16 ||
    !(v.iv instanceof Uint8Array) ||
    v.iv.byteLength !== 12 ||
    !(v.ciphertext instanceof ArrayBuffer) ||
    v.ciphertext.byteLength < 16
  ) {
    throw Error(
      "Unsupported or damaged vault. The saved copy was not changed.",
    );
  }
}

function openDatabase(create: boolean): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    if (!globalThis.crypto?.subtle || !globalThis.indexedDB) {
      reject(Error("A secure browser with local storage enabled is required."));
      return;
    }
    const request = indexedDB.open(DB, VERSION);
    let absent = false;
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(Error("Close other Undiyal tabs and retry."));
    };
    request.onupgradeneeded = () => {
      // A read on a new profile must not create an empty database.
      if (!create || blocked) {
        absent = true;
        request.transaction!.abort();
        return;
      }
      request.result.createObjectStore(STORE);
    };
    request.onerror = () => {
      if (absent) resolve(null);
      else
        reject(Error("Vault storage unavailable. Check browser permissions."));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked || !db.objectStoreNames.contains(STORE)) {
        db.close();
        reject(Error("Cannot open this vault format."));
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

async function readVault(): Promise<Envelope | undefined> {
  const db = await openDatabase(false);
  if (!db) return undefined;
  try {
    const value = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const read = tx.objectStore(STORE).get(RECORD);
      tx.oncomplete = () => resolve(read.result);
      tx.onabort = () => reject(Error("Could not read this device’s vault."));
    });
    if (value === undefined) return undefined;
    validate(value);
    return value;
  } finally {
    db.close();
  }
}

// Do all Web Crypto work before the transaction. No awaits between checking
// the current revision and queuing its replacement in this same transaction.
async function commit(next: Envelope) {
  validate(next);
  const creating = next.revision === 1;
  const db = await openDatabase(creating);
  if (!db) throw Error("The vault was removed. Changes were not saved.");
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite", { durability: "strict" });
      const store = tx.objectStore(STORE);
      let message =
        "Vault write failed. Check available storage before retrying.";
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(Error(message));
      if (creating) {
        const add = store.add(next, RECORD);
        add.onerror = () => {
          if (add.error?.name === "ConstraintError")
            message = "A vault already exists. Unlock it instead.";
        };
        return;
      }
      const read = store.get(RECORD);
      read.onsuccess = () => {
        const current: unknown = read.result;
        try {
          validate(current);
          if (
            current.revision !== next.revision - 1 ||
            !current.salt.every((b, i) => b === next.salt[i])
          ) {
            throw Error(
              "Vault changed in another tab. Unlock again to load the latest data.",
            );
          }
          store.put(next, RECORD);
        } catch (e) {
          if (e instanceof Error) message = e.message;
          tx.abort();
        }
      };
    });
  } finally {
    db.close();
  }
}

async function derive(pass: string, salt: Bytes) {
  if (!globalThis.crypto?.subtle)
    throw Error("Open Undiyal over HTTPS to use Personal Vault.");
  const bytes = encoder.encode(pass);
  try {
    const material = await crypto.subtle.importKey(
      "raw",
      bytes,
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    bytes.fill(0);
  }
}

function params(iv: Bytes, revision: number) {
  return {
    name: "AES-GCM",
    iv,
    tagLength: 128,
    additionalData: encoder.encode("Undiyal/personal/v1/" + revision),
  };
}

export async function vaultExists(): Promise<boolean> {
  return !!(await readVault());
}

export async function createVault(
  pass: string,
  data: Uint8Array,
): Promise<VaultSession> {
  if (pass.trim().length < 12)
    throw Error("Use at least 12 characters for your passphrase.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const session = { key: await derive(pass, salt), salt, revision: 0 };
  await saveVault(session, data);
  return session;
}

export async function unlockVault(
  pass: string,
): Promise<{ session: VaultSession; data: Uint8Array }> {
  const saved = await readVault();
  if (!saved) throw Error("No Personal Vault found in this browser profile.");
  return decryptEnvelope(saved, pass);
}

async function decryptEnvelope(saved: Envelope, pass: string) {
  const { salt, revision, iv, ciphertext } = saved;
  const key = await derive(pass, salt);
  try {
    const plain = await crypto.subtle.decrypt(
      params(iv, revision),
      key,
      ciphertext,
    );
    return { session: { key, salt, revision }, data: new Uint8Array(plain) };
  } catch {
    throw Error(
      "Incorrect passphrase or damaged vault. The saved copy was not changed.",
    );
  }
}

// Portable copy of the persisted, authenticated envelope. No plaintext,
// session key, filename, account details or service credentials in the header.
const magic = encoder.encode("UNDYVLT1");
const headerSize = 44; // magic 8, revision 8, salt 16, IV 12
const maxFileSize = 64 * 1024 * 1024;

export async function exportVaultFile(session: VaultSession): Promise<Blob> {
  const saved = await readVault();
  if (!saved || saved.revision !== session.revision ||
      !saved.salt.every((n, i) => n === session.salt[i]))
    throw Error("Vault changed. Unlock the latest copy and retry.");
  if (saved.ciphertext.byteLength + headerSize > maxFileSize)
    throw Error("This vault exceeds the 64 MB backup limit.");
  const header = new Uint8Array(headerSize);
  header.set(magic);
  new DataView(header.buffer).setFloat64(8, saved.revision);
  header.set(saved.salt, 16);
  header.set(saved.iv, 32);
  return new Blob([header, saved.ciphertext], { type: "application/octet-stream" });
}

export async function readVaultFile(file: Blob, pass: string) {
  if (file.size < headerSize + 16 || file.size > maxFileSize)
    throw Error("Invalid backup size.");
  const buffer = await file.arrayBuffer();
  const header = new Uint8Array(buffer, 0, headerSize);
  if (!magic.every((n, i) => header[i] === n)) throw Error("Unknown backup format.");
  const saved: Envelope = {
    version: VERSION,
    revision: new DataView(buffer).getFloat64(8),
    salt: header.slice(16, 32),
    iv: header.slice(32),
    ciphertext: buffer.slice(headerSize),
  };
  validate(saved);
  return decryptEnvelope(saved, pass);
}

export async function saveVault(
  session: VaultSession,
  data: Uint8Array,
): Promise<void> {
  const revision = session.revision + 1;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new Uint8Array(data);
  try {
    const ciphertext = await crypto.subtle.encrypt(
      params(iv, revision),
      session.key,
      plain,
    );
    await commit({
      version: VERSION,
      revision,
      salt: session.salt,
      iv,
      ciphertext,
    });
    session.revision = revision;
  } finally {
    plain.fill(0);
  }
}
