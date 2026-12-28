import { personal, commitLedger, haltVault, isClosing } from "./vaultControl";
export { memory } from "./vaultControl";
export const hostedAI = process.env.NEXT_PUBLIC_HOSTED_AI === "1";
let worker: Worker | undefined,
  seq = 0;
const pending = new Map<number, (r: Response) => void>();
function engine() {
  if (!worker) {
    worker = new Worker("/undiyal/session-worker.js?v=6" + (hostedAI ? "&hosted=1" : ""));
    worker.onmessage = async ({ data: d }) => {
      if (isClosing()) return;
      if (personal()) await commitLedger(d.changed);
      if (!isClosing())
        pending.get(d.id)?.(new Response(hostedAI && d.status === 422 && /HTTP 429|returned 429/.test(d.body) ? "AI usage limit reached. Continue using local tools or try again later." : d.body, { status: d.status }));
    };
    worker.onerror = () => {
      if (personal()) {
        haltVault();
        return;
      }
      for (const f of pending.values())
        f(
          new Response("Private engine unavailable. Reload to retry.", {
            status: 422,
          }),
        );
    };
  }
  return worker;
}
let active = false;
export const connected = () => active;
export function connect(key: string) {
  active = !!key;
  engine().postMessage({ key: hostedAI && key ? "hosted" : key });
}
function dispose() {
  worker?.terminate();
  worker = undefined;
  active = false;
  for (const f of pending.values())
    f(new Response("Session ended", { status: 422 }));
}
if (typeof window !== "undefined")
  window.addEventListener("vault-dispose", dispose);
export async function restoreEngine(raw: string) {
  try {
    const r = await sessionFetch("vault/init", raw);
    if (!r.ok) throw Error("Could not open vault data");
  } catch (e) {
    dispose();
    throw e;
  }
}
async function scan(body: BodyInit) {
  const base = location.origin + "/undiyal/ocr/";
  const w = window as any;
  if (!w.Tesseract)
    await new Promise<void>((ok, no) => {
      const s = document.createElement("script");
      s.src = base + "tesseract.min.js";
      s.onload = () => ok();
      s.onerror = no;
      document.head.append(s);
    });
  const t = await w.Tesseract.createWorker("eng", 1, {
    workerPath: base + "worker.min.js",
    corePath: base + "tesseract-core-lstm.wasm.js",
    langPath: base.slice(0, -1),
    cacheMethod: "none",
    workerBlobURL: false,
  });
  try {
    const img = Uint8Array.from(
      atob(JSON.parse(String(body)).dataBase64.split(",").pop()),
      (c) => c.charCodeAt(0),
    );
    const result = await t.recognize(new Blob([img]));
    return Response.json({ ocrAvailable: true, text: result.data.text });
  } finally {
    await t.terminate();
  }
}
export async function sessionFetch(path: string, body?: BodyInit) {
  if (
    isClosing() ||
    (personal() && path.startsWith("security/") && path !== "security/status")
  )
    throw Error("Session locked");
  if (path === "import/ocr" && body) return scan(body);
  const bytes = new Uint8Array(await new Response(body).arrayBuffer()),
    id = ++seq;
  const w = engine();
  return new Promise<Response>((done) => {
    const timer = setTimeout(
      () =>
        pending.get(id)?.(
          new Response(
            "Request timed out. Check your session before retrying.",
            { status: 422 },
          ),
        ),
      90000,
    );
    pending.set(id, (r) => {
      clearTimeout(timer);
      pending.delete(id);
      done(r);
    });
    w.postMessage(
      { id, path, bytes, method: body === undefined ? "GET" : "POST" },
      [bytes.buffer],
    );
  });
}
export async function askService<T>(
  path: "prism" | "mayura" | "dictate",
  payload: object,
): Promise<T> {
  if (!active)
    throw Error(
      hostedAI ? "Enable Sarvam AI at the top of the page first." : "Open Optional AI key at the top of the page to connect Sarvam.",
    );
  const res = await sessionFetch(
    path,
    payload instanceof Blob ? payload : JSON.stringify(payload),
  );
  if (!res.ok) throw Error(await res.text());
  return res.json();
}
