/* Made from src/desktop/main.ts: change that file, then "npm run build". */
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/desktop/main.ts
var import_electron = require("electron");
var import_node_child_process = require("node:child_process");
var import_node_crypto = __toESM(require("node:crypto"));
var import_node_fs = __toESM(require("node:fs"));
var import_node_http = __toESM(require("node:http"));
var import_node_path = __toESM(require("node:path"));
var import_node_stream = require("node:stream");
var import_promises = require("node:stream/promises");
var option = (name) => process.argv.find((a) => a.startsWith("--" + name + "="))?.slice(name.length + 3) ?? "";
var LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(option("site"));
var SITE = LOCAL ? option("site") : "https://finlora.onrender.com";
var STORE = !!process.windowsStore || LOCAL && process.argv.includes("--store");
var ID = "Finlora.App";
var PAGE = import_node_path.default.join(__dirname, "page.html");
if (!STORE) import_electron.app.setAppUserModelId(ID);
import_electron.app.enableSandbox();
import_electron.app.userAgentFallback = import_electron.app.userAgentFallback.replace(/ (finlora|electron)\/\S+/gi, "") + " FinoteApp/" + import_electron.app.getVersion();
if (STORE) import_electron.app.setPath("userData", import_electron.app.getPath("userData") + " (Store)");
if (LOCAL) import_electron.app.setPath("userData", option("data") || import_electron.app.getPath("userData") + " (local)");
else for (const door of ["remote-debugging-port", "remote-debugging-pipe"]) import_electron.app.commandLine.removeSwitch(door);
var DATA = (name) => import_node_path.default.join(import_electron.app.getPath("userData"), name);
var ours = (url) => {
  try {
    return new URL(url).origin === SITE;
  } catch {
    return false;
  }
};
var win = null;
var state = {};
if (process.argv.includes("--shortcuts")) import_electron.app.whenReady().then(shortcuts);
else if (!import_electron.app.requestSingleInstanceLock() || process.argv.includes("--quit")) import_electron.app.exit();
else import_electron.app.whenReady().then(open);
import_electron.app.on("second-instance", (_e, argv) => argv.includes("--quit") ? import_electron.app.quit() : front());
import_electron.app.on("window-all-closed", () => import_electron.app.quit());
function shortcuts() {
  const link = { target: process.execPath, description: "Finlora", appUserModelId: ID };
  for (const folder of [import_electron.app.getPath("appData") + "/Microsoft/Windows/Start Menu/Programs", import_electron.app.getPath("desktop")]) {
    import_electron.shell.writeShortcutLink(import_node_path.default.join(folder, "Finlora.lnk"), "create", link);
  }
  import_electron.app.exit();
}
function open() {
  try {
    state = JSON.parse(import_node_fs.default.readFileSync(DATA("window.json"), "utf8"));
  } catch {
  }
  state.lang ??= /^(id|in)\b/i.test(import_electron.app.getLocale()) ? "id" : "en";
  import_electron.nativeTheme.themeSource = state.dark ? "dark" : "light";
  import_electron.session.defaultSession.setPermissionRequestHandler((_wc, what, done) => done(what === "clipboard-sanitized-write"));
  import_electron.session.defaultSession.setPermissionCheckHandler((_wc, what) => what === "clipboard-sanitized-write");
  import_electron.Menu.setApplicationMenu(keys());
  const w = win = new import_electron.BrowserWindow({
    ...place(),
    minWidth: 360,
    minHeight: 480,
    show: false,
    title: "Finlora",
    backgroundColor: color(),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, devTools: LOCAL }
  });
  w.setMenuBarVisibility(false);
  w.setAccentColor(color());
  w.once("ready-to-show", () => {
    if (state.max) w.maximize();
    w.show();
  });
  for (const what of ["resize", "move", "maximize", "unmaximize"]) w.on(what, remember);
  w.on("close", save);
  w.on("app-command", (_e, key) => {
    if (key === "browser-backward") go(-1);
    if (key === "browser-forward") go(1);
  });
  w.on("session-end", () => {
    fresh = "";
  });
  const page = w.webContents;
  const leave = (e) => {
    if (e.isMainFrame && !ours(e.url)) {
      e.preventDefault();
      outside(e.url);
    }
  };
  page.on("will-navigate", (e) => {
    if (inside || !ours(e.url)) leave(e);
    else {
      e.preventDefault();
      knock();
    }
  });
  page.on("will-redirect", leave);
  page.setWindowOpenHandler(({ url }) => {
    if (ours(url)) page.loadURL(url);
    else outside(url);
    return { action: "deny" };
  });
  page.on("did-fail-load", (_e, code, _text, url, main) => {
    if (main && code !== -3 && ours(url)) knock("offline");
  });
  page.on("did-navigate", (_e, url) => {
    if (ours(url) && !inside) page.navigationHistory.clear();
    inside = ours(url);
    if (inside) knocking++;
  });
  page.on("did-finish-load", async () => {
    if (!ours(page.getURL())) return;
    const [lang, met] = await page.executeJavaScript("navigator.serviceWorker.getRegistration().then((r) => [document.documentElement.lang, !!r?.active])");
    Object.assign(state, { lang: lang === "id" ? "id" : "en", met });
    if (new URL(page.getURL()).pathname.startsWith("/pages/")) setTimeout(renew, 15e3);
  });
  page.on("did-change-theme-color", (_e, c) => {
    if (!c) return;
    state.dark = parseInt(c.slice(1, 3), 16) < 128;
    import_electron.nativeTheme.themeSource = state.dark ? "dark" : "light";
    w.setBackgroundColor(color());
    w.setAccentColor(color());
  });
  page.on("render-process-gone", (_e, why) => {
    if (why.reason !== "clean-exit") page.reload();
  });
  page.on("context-menu", (_e, at) => {
    const [cut, copy, paste, all] = state.lang === "id" ? ["Potong", "Salin", "Tempel", "Pilih semua"] : ["Cut", "Copy", "Paste", "Select all"];
    const menu = at.isEditable ? [{ role: "cut", label: cut }, { role: "copy", label: copy }, { role: "paste", label: paste }, { type: "separator" }, { role: "selectAll", label: all }] : at.selectionText.trim() ? [{ role: "copy", label: copy }] : [];
    if (menu.length) import_electron.Menu.buildFromTemplate(menu).popup({ window: w });
  });
  screenOf("start").then(() => state.met ? load("/pages/dashboard.php") : knock());
}
var inside = false;
var color = () => state.dark ? "#0D1411" : "#DCEBE3";
var look = () => ({ lang: state.lang ?? "en", theme: state.dark ? "dark" : "light", site: SITE });
var screenOf = async (kind) => {
  await win?.loadFile(PAGE, { query: { kind, ...look() } });
};
var load = async (where) => {
  try {
    await win?.loadURL(SITE + where);
  } catch {
  }
};
var go = (n) => {
  const h = win?.webContents.navigationHistory;
  if (h?.canGoToOffset(n)) h.goToOffset(n);
};
var knocking = 0;
async function knock(kind = "start") {
  const me = ++knocking;
  if (kind !== "start") screenOf(kind);
  for (let pause = kind === "start" ? 0 : 4e3; ; pause = 4e3) {
    await new Promise((ready) => setTimeout(ready, pause));
    if (me !== knocking) return;
    const now = await import_electron.session.defaultSession.fetch(SITE + "/health.php", { cache: "no-store", signal: AbortSignal.timeout(7e4) }).then(
      (r) => r.status === 502 || r.status === 504 || r.status >= 400 && /hibernat/i.test(r.headers.get("x-render-routing") ?? "") ? "asleep" : "",
      (e) => e.name === "TimeoutError" ? "asleep" : "offline"
    );
    if (me !== knocking) return;
    if (!now) return load("/pages/dashboard.php");
    if (now !== kind) screenOf(kind = now);
  }
}
function front() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.setAlwaysOnTop(true);
  win.setAlwaysOnTop(false);
  win.focus();
}
function place() {
  const at = state.at;
  if (at) {
    const area2 = import_electron.screen.getDisplayMatching(at).workArea;
    const wide = Math.min(at.x + at.width, area2.x + area2.width) - Math.max(at.x, area2.x);
    if (wide > 120 && at.y >= area2.y - 8 && at.y < area2.y + area2.height - 60) return at;
  }
  const area = import_electron.screen.getPrimaryDisplay().workArea;
  return { width: Math.min(1360, area.width), height: Math.min(860, area.height) };
}
var later;
function remember() {
  clearTimeout(later);
  later = setTimeout(save, 600);
}
function save() {
  clearTimeout(later);
  if (win && !win.isMinimized()) Object.assign(state, { at: win.getNormalBounds(), max: win.isMaximized() });
  try {
    import_node_fs.default.writeFileSync(DATA("window.json"), JSON.stringify(state));
  } catch {
  }
}
function keys() {
  return import_electron.Menu.buildFromTemplate([{ label: "Finlora", submenu: [
    { role: "reload" },
    { role: "reload", accelerator: "F5" },
    { role: "zoomIn" },
    { role: "zoomIn", accelerator: "CmdOrCtrl+=" },
    { role: "zoomOut" },
    { role: "resetZoom" },
    { role: "togglefullscreen" },
    { role: "close" },
    { label: "Back", accelerator: "Alt+Left", click: () => go(-1) },
    { label: "Forward", accelerator: "Alt+Right", click: () => go(1) }
  ] }]);
}
var desk = null;
async function outside(url) {
  const to = new URL(url);
  if (to.protocol !== "https:" && to.protocol !== "mailto:" && !(LOCAL && to.protocol === "http:")) return;
  const asked = to.searchParams.get("state") ?? "";
  if (to.searchParams.get("redirect_uri") === SITE + "/auth/google.php" && /^[0-9a-f]{32}$/.test(asked)) {
    to.searchParams.set("state", asked + ".app." + await listen(asked));
    win?.webContents.executeJavaScript("window.dispatchEvent(new Event('finote-in-browser'))");
  }
  import_electron.shell.openExternal(to.href);
}
function listen(asked) {
  if (!desk) {
    const server = import_node_http.default.createServer(answer);
    desk = { server, states: /* @__PURE__ */ new Set(), port: new Promise((ok, no) => {
      server.once("error", no);
      server.listen(0, "127.0.0.1", () => ok(server.address().port));
    }) };
  }
  desk.states.add(asked);
  clearTimeout(desk.end);
  desk.end = setTimeout(quiet, 10 * 6e4);
  return desk.port;
}
function quiet() {
  desk?.server.close();
  desk?.server.closeAllConnections();
  desk = null;
}
function answer(ask, reply) {
  const at = URL.parse(ask.url ?? "", "http://127.0.0.1");
  const asked = ask.method === "GET" && at?.pathname;
  if (at && asked === "/google" && desk?.states.delete(at.searchParams.get("state") ?? "")) {
    reply.writeHead(302, { Location: "/done?" + new URLSearchParams({ kind: "done", ...look() }), "Cache-Control": "no-store" }).end();
    load("/auth/google.php" + at.search);
    front();
    clearTimeout(desk.end);
    desk.end = setTimeout(quiet, 5e3);
  } else if (asked === "/done") {
    reply.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(import_node_fs.default.readFileSync(PAGE));
  } else reply.writeHead(404).end();
}
var newer = (a, b) => a.localeCompare(b, "en", { numeric: true }) > 0;
var fresh = "";
var lately = 0;
async function renew() {
  if (STORE || fresh || Date.now() - lately < 6 * 36e5) return;
  lately = Date.now();
  try {
    const site = import_electron.session.defaultSession, file = DATA("Finlora-Setup.exe");
    const news = await (await site.fetch(SITE + "/download.php?news")).json();
    const tries = state.tried === news.version ? state.tries ?? 0 : 0;
    if (!newer(news.version, import_electron.app.getVersion()) || tries > 4) return import_node_fs.default.rmSync(file, { force: true });
    const key = import_node_crypto.default.createPublicKey({ key: Buffer.from(import_node_fs.default.readFileSync(import_node_path.default.join(__dirname, "key.pub"), "latin1"), "base64"), format: "der", type: "spki" });
    const signed = import_node_crypto.default.verify("sha256", Buffer.from("Finlora " + news.version + " " + news.sha256), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(news.signature, "base64"));
    if (!signed) return;
    const good = async () => {
      const sum = import_node_crypto.default.createHash("sha256");
      await (0, import_promises.pipeline)(import_node_fs.default.createReadStream(file), sum);
      return sum.digest("hex") === news.sha256;
    };
    if (!import_node_fs.default.existsSync(file) || !await good()) {
      const got = await site.fetch(SITE + "/download.php");
      if (!got.ok || !got.body || !/^application\/octet-stream/.test(got.headers.get("content-type") ?? "")) return;
      await (0, import_promises.pipeline)(import_node_stream.Readable.fromWeb(got.body), import_node_fs.default.createWriteStream(file));
      if (!await good()) return import_node_fs.default.rmSync(file, { force: true });
    }
    Object.assign(state, { tried: news.version, tries: tries + 1 });
    fresh = file;
  } catch {
  }
}
import_electron.app.on("quit", () => {
  if (fresh) (0, import_node_child_process.spawn)(fresh, ["/S"], { detached: true, stdio: "ignore" }).unref();
});
