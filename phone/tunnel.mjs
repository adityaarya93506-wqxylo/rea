import WebSocket from "ws";
import http from "node:http";

const RELAY = process.env.RELAY_URL; // wss://<worker>/_connect
const KEY = process.env.TUNNEL_KEY;
const PORT = Number(process.env.LOCAL_PORT || 8001);
if (!RELAY || !KEY) {
  console.error("RELAY_URL aur TUNNEL_KEY chahiye");
  process.exit(1);
}
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

function connect() {
  const ws = new WebSocket(RELAY, { headers: { "x-tunnel-key": KEY } });
  const live = new Map();
  let ping;
  const send = (o) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o));
  };

  ws.on("open", () => {
    log("relay connected");
    ping = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, 20000);
  });

  ws.on("message", (data) => {
    const text = data.toString();
    if (text === "pong") return;
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (m.t === "cancel") { live.get(m.id)?.destroy(); live.delete(m.id); return; }
    if (m.t !== "req") return;
    const body = m.body || "";
    const headers = { ...m.headers, host: "127.0.0.1:" + PORT };
    if (body) headers["content-length"] = Buffer.byteLength(body);
    const req = http.request({ host: "127.0.0.1", port: PORT, method: m.method, path: m.path, headers }, (res) => {
      const h = { ...res.headers };
      for (const k of ["transfer-encoding", "connection", "keep-alive", "content-length"]) delete h[k];
      send({ t: "head", id: m.id, status: res.statusCode, headers: h });
      res.on("data", (c) => send({ t: "chunk", id: m.id, d: c.toString("base64") }));
      res.on("end", () => { live.delete(m.id); send({ t: "end", id: m.id }); });
      res.on("error", () => { live.delete(m.id); send({ t: "end", id: m.id }); });
    });
    req.on("error", (e) => {
      live.delete(m.id);
      send({ t: "head", id: m.id, status: 502, headers: { "content-type": "application/json" } });
      send({ t: "chunk", id: m.id, d: Buffer.from(JSON.stringify({ error: "REA server local par nahi chal raha", detail: String(e.message) })).toString("base64") });
      send({ t: "end", id: m.id });
    });
    live.set(m.id, req);
    if (body) req.write(body);
    req.end();
  });

  ws.on("close", (code) => {
    clearInterval(ping);
    for (const r of live.values()) r.destroy();
    log("relay disconnected", code, "- 3s mein phir judega");
    setTimeout(connect, 3000);
  });
  ws.on("error", (e) => log("relay error:", e.message));
}
connect();
