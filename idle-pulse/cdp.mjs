// Minimal raw CDP client over Node's WebSocket (no Playwright: Playwright's
// attach keeps background tabs "visible").
export async function cdpConnect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { ok, fail } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? fail(new Error(JSON.stringify(msg.error))) : ok(msg.result);
    } else for (const l of listeners) l(msg);
  };
  return {
    send(method, params = {}, sessionId) {
      const msgId = ++id;
      ws.send(JSON.stringify({ id: msgId, method, params, ...(sessionId ? { sessionId } : {}) }));
      return new Promise((ok, fail) => pending.set(msgId, { ok, fail }));
    },
    on(fn) { listeners.push(fn); },
    close() { ws.close(); },
  };
}
