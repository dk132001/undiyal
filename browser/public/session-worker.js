// Route both Go WebAssembly and the JS assistants through the same gateway.
// Only a non-secret session flag is supplied to the in-memory engine.
const hosted = new URL(self.location.href).searchParams.get("hosted") === "1";
self.hostedAI = hosted;
if (hosted) {
  const request = self.fetch.bind(self);
  self.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, self.location.href);
    if (url.origin === self.location.origin) return request(input, init);
    if (url.origin !== "https://api.sarvam.ai" || !self.sessionKey || init?.method !== "POST")
      return Promise.reject(new Error("AI request blocked"));
    const headers = new Headers();
    const contentType = new Headers(init.headers).get("content-type");
    if (contentType) headers.set("content-type", contentType);
    return request("/api/ai?route=" + encodeURIComponent(url.pathname), {
      method: "POST", headers, body: init.body, signal: init.signal,
      redirect: "error", cache: "no-store", credentials: "omit", referrerPolicy: "origin",
    });
  };
}
importScripts("./assist.js?v=5");
importScripts("./wasm_exec.js");
self.sessionKey = "";
let changed;
self.ledgerChanged = (raw) => {
  changed = raw;
};
self.finish = (id, status, body) => {
  postMessage({ id, status, body, changed });
  changed = undefined;
};
const go = new Go();
const ready = fetch("./engine.wasm?v=4")
  .then((r) => r.arrayBuffer())
  .then((bytes) => WebAssembly.instantiate(bytes, go.importObject))
  .then(({ instance }) => {
    go.run(instance);
  });
onmessage = async ({ data: d }) => {
  if (d.key !== undefined) {
    self.sessionKey = hosted && d.key ? "hosted" : d.key;
    return;
  }
  if (["prism", "mayura", "dictate"].includes(d.path)) {
    try {
      self.finish(
        d.id,
        200,
        JSON.stringify(await assist(d.path, d.bytes, self.sessionKey)),
      );
    } catch (e) {
      self.finish(d.id, 422, e.message || "Sarvam is unavailable. Try again.");
    }
    return;
  }
  try {
    await ready;
    if (d.path === "vault/init") {
      if (!self.openPersonal(new TextDecoder().decode(d.bytes)))
        throw Error("invalid snapshot");
      self.finish(d.id, 200, "{}");
      return;
    }
    self.dispatch(d.id, d.path, d.bytes, d.method);
  } catch {
    self.finish(
      d.id,
      422,
      "Could not start the private engine. Please reload.",
    );
  }
};
