import http from "node:http";
import { createHash } from "node:crypto";

const PORT = process.env.PORT || 10000;
const BASE = `/${process.env.MCP_SECRET}/view`;
const MCP_PORT = 8001;
const CDP = "http://127.0.0.1:9222";
const W = 390, H = 700;
let cur, id = 0;
const waiting = new Map();

async function connect() {
  const list = await (await fetch(`${CDP}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  if (!page) throw new Error("no page");
  if (cur && cur.id === page.id && cur.ws.readyState === 1) return;
  cur?.ws.close();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  };
  cur = { id: page.id, ws };
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: true });
  const v = await (await fetch(`${CDP}/json/version`)).json();
  const major = v.Browser.split("/")[1].split(".")[0];
  await send("Emulation.setUserAgentOverride", { userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36` });
}

function send(method, params = {}) {
  return new Promise((ok, no) => {
    const n = ++id;
    const timer = setTimeout(() => { waiting.delete(n); no(new Error("timeout")); }, 15000);
    waiting.set(n, (m) => { clearTimeout(timer); m.error ? no(new Error(m.error.message)) : ok(m.result); });
    cur.ws.send(JSON.stringify({ id: n, method, params }));
  });
}

const run = (expression) => send("Runtime.evaluate", { expression });

async function act(a) {
  await connect();
  if (a.t === "go") {
    const url = new URL(/^[a-z]+:\/\//i.test(a.url) ? a.url : `https://${a.url}`);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("only http/https");
    await send("Page.navigate", { url: url.href });
  } else if (a.t === "click") {
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", { type, x: a.x, y: a.y, button: "left", clickCount: 1 });
  } else if (a.t === "type") {
    await send("Input.insertText", { text: String(a.text) });
  } else if (a.t === "enter" || a.t === "erase") {
    const k = a.t === "enter"
      ? { key: "Enter", windowsVirtualKeyCode: 13, text: "\r" }
      : { key: "Backspace", windowsVirtualKeyCode: 8 };
    await send("Input.dispatchKeyEvent", { type: "keyDown", ...k });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...k });
  } else if (a.t === "down") await run(`scrollBy(0,${H * 0.8})`);
  else if (a.t === "up") await run(`scrollBy(0,${-H * 0.8})`);
  else if (a.t === "back") await run("history.back()");
}

const HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>REA Browser</title>
<style>body{margin:0 auto;max-width:390px;font:16px sans-serif}div{display:flex;gap:4px;padding:4px}input{flex:1;min-width:0}button,input{padding:8px}img{width:100%;display:block;border:1px solid #888;box-sizing:border-box}</style>
<div><input id="u" placeholder="website.com"><button id="go">Kholo</button></div>
<div><button data-t="back">Back</button><button data-t="up">Upar</button><button data-t="down">Neeche</button></div>
<img id="s" alt="screen">
<div><input id="x" placeholder="pehle box par tap, phir yahan likhein"><button id="ty">Likho</button></div>
<div><button data-t="enter">Enter</button><button data-t="erase">Mitao</button></div>
<script>
const $=(i)=>document.getElementById(i), s=$("s");
const act=async(a)=>{const r=await fetch("view/act",{method:"POST",body:JSON.stringify(a)});if(!r.ok)alert(await r.text())};
let h="";
const shot=async()=>{if(!document.hidden){try{const r=await fetch("view/shot?h="+h);if(r.status===200){const b=await r.blob();h=r.headers.get("x-hash");URL.revokeObjectURL(s.src);s.src=URL.createObjectURL(b)}}catch{}}setTimeout(shot,2000)};
s.onclick=(e)=>{const k=${W}/s.clientWidth;act({t:"click",x:e.offsetX*k,y:e.offsetY*k})};
$("go").onclick=()=>act({t:"go",url:$("u").value.trim()});
$("ty").onclick=()=>{act({t:"type",text:$("x").value});$("x").value=""};
document.querySelectorAll("[data-t]").forEach((b)=>b.onclick=()=>act({t:b.dataset.t}));
shot();
</script>`;

http.createServer(async (req, res) => {
  const path = req.url.split("?")[0];
  if (path !== BASE && !path.startsWith(`${BASE}/`)) {
    const up = http.request({ host: "127.0.0.1", port: MCP_PORT, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    res.on("close", () => up.destroy());
    return req.pipe(up);
  }
  try {
    if (path === BASE) {
      res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store", "referrer-policy": "no-referrer" });
      return res.end(HTML);
    }
    if (path === `${BASE}/shot`) {
      await connect();
      const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 65 });
      const img = Buffer.from(data, "base64");
      const hash = createHash("sha1").update(img).digest("hex");
      if (req.url.endsWith(`?h=${hash}`)) return res.writeHead(204).end();
      res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "no-store", "x-hash": hash });
      return res.end(img);
    }
    if (path === `${BASE}/act` && req.method === "POST") {
      let body = "";
      for await (const c of req) { body += c; if (body.length > 10000) throw new Error("too big"); }
      await act(JSON.parse(body));
      return res.end("ok");
    }
    res.writeHead(404).end();
  } catch (e) {
    if (!res.headersSent) res.writeHead(500);
    res.end(String(e.message || e));
  }
}).listen(PORT, "0.0.0.0", () => console.log("viewer ready"));
