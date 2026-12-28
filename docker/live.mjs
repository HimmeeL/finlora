/* Made from src/server/live.mts: change that file, then "npm run build". */

// src/server/live.mts
import { spawn } from "node:child_process";
import http from "node:http";
import { fileURLToPath } from "node:url";
if (process.getuid?.() === 0) {
  process.setgroups(["www-data"]);
  process.setgid("www-data");
  process.setuid("www-data");
  delete process.env.HOME;
}
var env = process.env;
var PORT = Number(env.PORT || 1e4);
var HOST = env.FINLORA_HOST || void 0;
var SITE = new URL(env.FINLORA_SITE || "http://127.0.0.1:8080");
var PHP = env.FINLORA_PHP || "php";
var ASKS = env.FINLORA_ASKS || fileURLToPath(new URL("../app/live.php", import.meta.url));
var EVERY = 500;
var BEAT = 2e4;
var MOST = 500;
var MOST_OF_ONE = 25;
var log = (what) => console.error("Finlora live: " + what);
var rest = (ms) => new Promise((done) => {
  setTimeout(done, ms).unref();
});
var OWN = /* @__PURE__ */ new Set(["connection", "keep-alive", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "expect"]);
var passed = (raw) => raw.filter((_, i) => !OWN.has(raw[i - i % 2].toLowerCase()));
var agent = new http.Agent({ keepAlive: false, maxSockets: 64 });
function forward(req, res) {
  const up = http.request({ host: SITE.hostname, port: SITE.port, method: req.method, path: req.url, headers: passed(req.rawHeaders), agent, timeout: 18e4 });
  up.on("response", (answer) => {
    res.writeHead(answer.statusCode, answer.statusMessage, passed(answer.rawHeaders));
    answer.on("error", () => res.destroy());
    answer.pipe(res);
  });
  up.on("timeout", () => up.destroy(new Error("no answer")));
  up.on("error", (e) => {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    log(`${req.method} ${req.url?.split("?")[0]}: ${e.message}`);
    res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "5" });
    res.end("Finlora is starting. Try again in a moment.\n");
  });
  res.on("close", () => up.destroy());
  req.on("error", () => up.destroy());
  req.pipe(up);
}
var php = null;
var asked = [];
var fails = 0;
var notBefore = 0;
function start() {
  const its = spawn(PHP, [ASKS], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let rests = "";
  const over = (why) => {
    if (php !== its) return;
    php = null;
    const open2 = asked;
    asked = [];
    if (open2.length) {
      fails += 1;
      notBefore = Date.now() + Math.min(3e4, 500 * 2 ** fails);
      log(`app/live.php ended (${why})`);
    }
    open2.forEach((tell2) => tell2(null));
  };
  its.stdout.setEncoding("utf8").on("data", (text) => {
    const lines2 = (rests + text).split("\n");
    rests = lines2.pop();
    for (const line2 of lines2) if (line2.startsWith("= ")) {
      fails = 0;
      asked.shift()?.(line2.slice(2).trim());
    }
  });
  its.stderr.pipe(process.stderr, { end: false });
  its.stdin.on("error", () => {
  });
  its.on("error", (e) => over(e.message));
  its.on("exit", (code) => over("code " + code));
  return its;
}
function ask(question) {
  if (!php) {
    if (Date.now() < notBefore) return Promise.resolve(null);
    php = start();
  }
  const its = php;
  return new Promise((done) => {
    const late = setTimeout(() => its.kill(), 1e4);
    asked.push((answer) => {
      clearTimeout(late);
      done(answer);
    });
    its.stdin.write(question + "\n");
  });
}
var lines = /* @__PURE__ */ new Map();
var open = 0;
function tell(account, mark) {
  const its = lines.get(account);
  if (!its || its.mark === mark) return;
  its.mark = mark;
  its.pages.forEach((page) => page.write(`data: ${mark}

`));
}
var watching = false;
async function watch() {
  if (watching) return;
  watching = true;
  for (let quiet = 0; quiet < 6e4; ) {
    if (lines.size) {
      quiet = 0;
      const answer = await ask("marks " + [...lines.keys()].join(","));
      answer?.split(",").forEach((one) => {
        const [account, mark] = one.split("-");
        if (mark) tell(account, mark);
      });
    } else {
      quiet += EVERY;
    }
    await rest(EVERY);
  }
  watching = false;
  php?.stdin.end();
  php = null;
}
async function line(req, res) {
  const no = (code) => {
    if (!res.destroyed) res.writeHead(code, { "Cache-Control": "no-store", "Retry-After": "30" }).end();
  };
  const seen = String(req.headers["x-finote-seen"] ?? ""), account = seen.split("-")[0];
  if (!/^\d{1,9}-[0-9a-f]{32}-\d{4}-\d\d-\d\d$/.test(seen)) return no(400);
  if (open >= MOST || (lines.get(account)?.pages.size ?? 0) >= MOST_OF_ONE) return no(503);
  open += 1;
  res.on("close", () => {
    open -= 1;
  });
  const now = await ask("see " + seen);
  if (res.destroyed) return;
  if (now === null) return no(503);
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no", "X-Content-Type-Options": "nosniff" });
  if (now === "no") {
    res.end("data: old\n\n");
    return;
  }
  const mark = now.split("-")[1];
  tell(account, mark);
  if (!lines.has(account)) lines.set(account, { mark, pages: /* @__PURE__ */ new Set() });
  const { pages } = lines.get(account);
  pages.add(res);
  res.on("close", () => {
    pages.delete(res);
    if (!pages.size && lines.get(account)?.pages === pages) lines.delete(account);
  });
  res.write(":\n\n");
  watch();
}
setInterval(() => lines.forEach(({ pages }) => pages.forEach((page) => {
  if (page.writableLength > 4096) page.destroy();
  else page.write(":\n\n");
})), BEAT).unref();
var server = http.createServer({ keepAliveTimeout: 12e4, headersTimeout: 125e3 }, (req, res) => {
  if (req.url === "/live" && req.method === "GET") void line(req, res);
  else forward(req, res);
});
server.on("clientError", (_, socket) => {
  if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
});
server.listen(PORT, HOST, () => log(`on port ${PORT}, the pages come from ${SITE.host}`));
for (const word of ["SIGTERM", "SIGINT"]) process.on(word, () => {
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  lines.forEach(({ pages }) => pages.forEach((page) => page.end()));
  php?.stdin.end();
  setTimeout(() => process.exit(0), 1e4).unref();
});
