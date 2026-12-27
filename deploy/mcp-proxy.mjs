// Streamable HTTP front for ONE shared stdio MCP server (saves RAM: all sessions use one child).
import http from "node:http";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

const PORT = Number(process.env.MCP_PORT || 8001);
const PATH = `/${process.env.MCP_SECRET}/mcp`;
const [cmd, ...args] = process.argv.slice(2);
if (!process.env.MCP_SECRET || !cmd) throw new Error("MCP_SECRET and server command required");

let child, ready, seq = 0;
const pending = new Map();

const write = (msg) => child.stdin.write(JSON.stringify(msg) + "\n");

function start() {
  const proc = spawn(cmd, args, { stdio: ["pipe", "pipe", "inherit"] });
  child = proc;
  const gone = (why) => {
    if (child !== proc) return;
    console.error("MCP child stopped:", why);
    child = undefined;
    ready = undefined;
    for (const done of pending.values()) done({ error: { code: -32000, message: "MCP server restarted; retry" } });
    pending.clear();
  };
  proc.on("error", (e) => gone(e.message));
  proc.on("exit", (code, signal) => gone(code ?? signal));
  proc.stdin.on("error", () => {});
  createInterface({ input: proc.stdout }).on("line", (line) => {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.method) {
      if (m.id === undefined) return; // notifications are dropped
      return write(m.method === "ping"
        ? { jsonrpc: "2.0", id: m.id, result: {} }
        : { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Not supported" } });
    }
    pending.get(m.id)?.(m);
    pending.delete(m.id);
  });
}

function call(method, params) {
  if (!child) start();
  const id = ++seq;
  const promise = new Promise((done) => pending.set(id, done));
  write({ jsonrpc: "2.0", id, method, params });
  return { id, promise };
}

function init(params) {
  ready ??= call("initialize", { ...params, capabilities: {} }).promise.then((r) => {
    if (r.error) ready = undefined;
    else write({ jsonrpc: "2.0", method: "notifications/initialized" });
    return r;
  });
  return ready;
}

const running = new Map(); // "session:clientId" -> internal id, for cancellation

async function handle(m, session) {
  if (m.method === undefined) return null;
  if (m.id === undefined) {
    if (m.method === "notifications/cancelled" && child) {
      const id = running.get(`${session}:${m.params?.requestId}`);
      if (id) write({ jsonrpc: "2.0", method: m.method, params: { ...m.params, requestId: id } });
    }
    return null;
  }
  let reply;
  if (m.method === "initialize") reply = await init(m.params);
  else {
    const boot = await init({ protocolVersion: "2025-06-18", clientInfo: { name: "proxy", version: "1" } });
    if (boot.error) reply = boot;
    else {
      const { id, promise } = call(m.method, m.params);
      running.set(`${session}:${m.id}`, id);
      reply = await promise;
      running.delete(`${session}:${m.id}`);
    }
  }
  return { jsonrpc: "2.0", id: m.id, ...(reply.error ? { error: reply.error } : { result: reply.result }) };
}

http.createServer(async (req, res) => {
  const path = req.url.split("?")[0];
  if (path === "/healthz") return res.end("ok");
  if (path !== PATH) return res.writeHead(404).end();
  if (req.method === "DELETE") return res.writeHead(200).end();
  if (req.method !== "POST") return res.writeHead(405, { allow: "POST, DELETE" }).end();
  try {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      if ((size += c.length) > 4e6) return res.writeHead(413).end();
      chunks.push(c);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const list = Array.isArray(body) ? body : [body];
    const session = req.headers["mcp-session-id"] || randomUUID();
    const out = (await Promise.all(list.map((m) => handle(m, session)))).filter(Boolean);
    if (!out.length) return res.writeHead(202).end();
    res.writeHead(200, { "content-type": "application/json", "mcp-session-id": session });
    res.end(JSON.stringify(Array.isArray(body) ? out : out[0]));
  } catch (e) {
    console.error(e.message);
    if (!res.headersSent) res.writeHead(400);
    res.end();
  }
}).listen(PORT, "127.0.0.1", () => console.log("mcp proxy ready"));
