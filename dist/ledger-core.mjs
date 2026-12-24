// packages/core/src/protocol.js
import fs from "node:fs";
import path from "node:path";
var MANIFEST_FILE_V4 = ".ledger-memory.json";
var MANIFEST_FILE_LEGACY = ".dsh-ledger.json";
var MANIFEST_CANDIDATES = [MANIFEST_FILE_V4, MANIFEST_FILE_LEGACY];
var MANIFEST_FILE = MANIFEST_FILE_V4;
var PROTOCOL_V5 = 5;
var PROTOCOL_V4 = 4;
var PROTOCOL_V3 = 3;
var PROTOCOL_V2 = 2;
var CORE_VERSION = "3.3.0";
function findManifestFile(projectRoot) {
  if (!projectRoot || typeof projectRoot !== "string") return null;
  for (const fileName of MANIFEST_CANDIDATES) {
    const absPath = path.join(projectRoot, fileName);
    if (fs.existsSync(absPath)) {
      return { fileName, absPath, isV4File: fileName === MANIFEST_FILE_V4 };
    }
  }
  return null;
}
function hasAnyManifest(projectRoot) {
  return Boolean(findManifestFile(projectRoot));
}
function protocolVersionOf(manifest, manifestFileName = null) {
  if (!manifest || typeof manifest !== "object") return 0;
  if (Number(manifest.protocolVersion) >= PROTOCOL_V4) return Number(manifest.protocolVersion);
  if (manifestFileName === MANIFEST_FILE_V4 || manifest._manifestFile === MANIFEST_FILE_V4) {
    return PROTOCOL_V4;
  }
  if (Number(manifest.protocolVersion) === PROTOCOL_V3 || manifest.memoryRoot) {
    return PROTOCOL_V3;
  }
  return PROTOCOL_V2;
}
function manifestFileNameOf(manifest, projectRoot = null) {
  if (MANIFEST_CANDIDATES.includes(manifest?._manifestFile)) return manifest._manifestFile;
  if (projectRoot) {
    const found = findManifestFile(projectRoot);
    if (found) return found.fileName;
  }
  return MANIFEST_FILE_V4;
}
function fingerprintBrandOf(manifest, projectRoot = null) {
  const fn = manifest?._manifestFile || (projectRoot ? findManifestFile(projectRoot)?.fileName : null);
  if (fn === MANIFEST_FILE_LEGACY) return "v3";
  return protocolVersionOf(manifest, fn) >= PROTOCOL_V4 ? "v4" : "v3";
}

// packages/core/src/utils.js
import fs2 from "node:fs";
import path2 from "node:path";
import os from "node:os";
import crypto from "node:crypto";
function formatLocalTime(date = /* @__PURE__ */ new Date(), withSeconds = false) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return withSeconds ? `${base}:${pad(d.getSeconds())}` : base;
}
function formatTimeAgo(tsMs, nowMs = Date.now()) {
  const diff = Math.max(0, Math.floor((nowMs - tsMs) / 1e3));
  if (diff < 60) return `${diff} \u79D2\u524D`;
  const mins = Math.floor(diff / 60);
  if (mins < 60) return `${mins} \u5206\u949F\u524D`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} \u5C0F\u65F6\u524D`;
  const days = Math.floor(hours / 24);
  return `${days} \u5929\u524D`;
}
function shaHex(text, len = 16) {
  return crypto.createHash("sha256").update(String(text ?? ""), "utf8").digest("hex").slice(0, len);
}
function computeEtag(text) {
  return `W/"${shaHex(text, 16)}"`;
}
function fnv1a(str) {
  let h = 2166136261;
  const s = String(str ?? "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
function isAbsoluteAnywhere(p) {
  if (typeof p !== "string" || !p) return false;
  return path2.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\") || p.startsWith("/");
}
function resolveRealSafe(targetPath) {
  const abs = path2.resolve(targetPath);
  try {
    return fs2.realpathSync(abs);
  } catch {
    const parts = [];
    let cur = abs;
    while (true) {
      const parent = path2.dirname(cur);
      if (parent === cur) return abs;
      parts.unshift(path2.basename(cur));
      cur = parent;
      try {
        const realBase = fs2.realpathSync(cur);
        return path2.join(realBase, ...parts);
      } catch {
      }
    }
  }
}
function isUnderReal(baseDir, targetPath) {
  const realBase = resolveRealSafe(baseDir);
  const realTarget = resolveRealSafe(targetPath);
  const rel = path2.relative(realBase, realTarget);
  if (rel === "") return true;
  return !rel.startsWith("..") && !path2.isAbsolute(rel);
}
function ensureDir(dirPath, { mode } = {}) {
  fs2.mkdirSync(dirPath, mode !== void 0 ? { recursive: true, mode } : { recursive: true });
}
function writeFileAtomic(filePath, content, { mode } = {}) {
  ensureDir(path2.dirname(filePath));
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  try {
    fs2.writeFileSync(tmpPath, content, mode !== void 0 ? { encoding: "utf8", mode } : "utf8");
    try {
      fs2.renameSync(tmpPath, filePath);
    } catch {
      fs2.writeFileSync(filePath, content, mode !== void 0 ? { encoding: "utf8", mode } : "utf8");
      try {
        fs2.unlinkSync(tmpPath);
      } catch {
      }
    }
    if (mode !== void 0 && process.platform !== "win32") {
      try {
        fs2.chmodSync(filePath, mode);
      } catch {
      }
    }
  } catch (err) {
    try {
      if (fs2.existsSync(tmpPath)) fs2.unlinkSync(tmpPath);
    } catch {
    }
    throw err;
  }
}
function readJsonSafe(filePath, fallback = null) {
  try {
    const raw = fs2.readFileSync(filePath, "utf8");
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}
function writeJsonAtomic(filePath, data, opts = {}) {
  writeFileAtomic(filePath, JSON.stringify(data, null, 2) + "\n", opts);
}
function readTextSafe(filePath) {
  try {
    return fs2.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}
function getLedgerMemoryHome() {
  const fromEnv = process.env.LEDGER_MEMORY_HOME || process.env.AGY_LEDGER_DATA_DIR || process.env.PLUGIN_DATA;
  const dir = fromEnv && fromEnv.trim() ? path2.resolve(fromEnv.trim()) : path2.join(os.homedir(), ".ledger-memory");
  ensureDir(dir);
  return dir;
}
function getPluginDataDir() {
  return getLedgerMemoryHome();
}
function getPluginBackupRoot() {
  const dir = path2.join(getLedgerMemoryHome(), "plugin-backups");
  ensureDir(dir);
  return dir;
}
function getRuntimeRoot(platform = "") {
  const base = path2.join(getLedgerMemoryHome(), "runtime");
  const safe = String(platform || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  const dir = safe ? path2.join(base, safe) : base;
  ensureDir(dir);
  return dir;
}
function getLegacyDataDirs() {
  if (process.env.LEDGER_MEMORY_ISOLATE_LEGACY === "1") {
    return [];
  }
  const home = os.homedir();
  const dshHome = process.env.DSH_HOME && process.env.DSH_HOME.trim() ? path2.resolve(process.env.DSH_HOME.trim()) : path2.join(home, ".dsh");
  return [
    {
      platform: "dsh",
      dir: path2.join(dshHome, "plugin-data", "dsh-ledger-memory")
    },
    {
      platform: "antigravity",
      dir: path2.join(home, ".gemini", "config", "plugin-data", "agy-ledger-memory")
    }
  ];
}
function normalizeSessionKey(conversationId, platform = null) {
  const cid = String(conversationId || "default").trim() || "default";
  if (!platform) return cid;
  const p = String(platform).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return p && !cid.startsWith(`${p}:`) ? `${p}:${cid}` : cid;
}
var SLEEP_BUF = typeof SharedArrayBuffer === "function" ? new Int32Array(new SharedArrayBuffer(4)) : null;
function sleepSyncSafe(ms) {
  const clamped = Math.max(1, Math.min(200, Math.floor(ms)));
  if (SLEEP_BUF && typeof Atomics?.wait === "function") {
    Atomics.wait(SLEEP_BUF, 0, 0, clamped);
    return;
  }
  const waitUntil = Date.now() + clamped;
  while (Date.now() < waitUntil) {
  }
}
function tryAcquireLockFile(lockPath, staleMs) {
  try {
    const fd = fs2.openSync(lockPath, "wx");
    try {
      fs2.writeSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now() }));
    } finally {
      fs2.closeSync(fd);
    }
    return { acquired: true, fatal: null };
  } catch (err) {
    if (err?.code !== "EEXIST") {
      return { acquired: false, fatal: err };
    }
    try {
      const stat2 = fs2.statSync(lockPath);
      if (Date.now() - stat2.mtimeMs > staleMs) {
        fs2.unlinkSync(lockPath);
      }
    } catch {
    }
    return { acquired: false, fatal: null };
  }
}
function releaseLockFile(lockPath) {
  try {
    fs2.unlinkSync(lockPath);
  } catch {
  }
}
function withFileLock(lockName, fn, { timeoutMs = 1500, staleMs = 15e3, failOpen = false } = {}) {
  const safeName = String(lockName || "global").replace(/[^a-zA-Z0-9_.-]/g, "_");
  const lockDir = path2.join(getLedgerMemoryHome(), ".locks");
  ensureDir(lockDir);
  const lockPath = path2.join(lockDir, `${safeName}.lock`);
  const deadline = Date.now() + timeoutMs;
  let acquired = false;
  let fatalErr = null;
  while (Date.now() <= deadline) {
    const attempt = tryAcquireLockFile(lockPath, staleMs);
    if (attempt.acquired) {
      acquired = true;
      break;
    }
    if (attempt.fatal) {
      fatalErr = attempt.fatal;
      break;
    }
    const jitter = 8 + Math.floor(Math.random() * 14);
    sleepSyncSafe(jitter);
  }
  if (!acquired && !failOpen) {
    const err = new Error(
      fatalErr ? `\u6587\u4EF6\u9501 [${safeName}] \u83B7\u53D6\u5F02\u5E38\uFF1A${fatalErr.message}` : `\u6587\u4EF6\u9501 [${safeName}] \u83B7\u53D6\u8D85\u65F6\uFF08>${timeoutMs}ms\uFF09\uFF0C\u4E3A\u9632\u591A\u7AEF\u7ADE\u6001\u8986\u76D6\u5DF2\u4E2D\u6B62\u5199\u5165\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002`
    );
    err.code = "LOCK_TIMEOUT";
    throw err;
  }
  try {
    return fn();
  } finally {
    if (acquired) releaseLockFile(lockPath);
  }
}
async function withFileLockAsync(lockName, fn, { timeoutMs = 2e3, staleMs = 15e3, failOpen = false } = {}) {
  const safeName = String(lockName || "global").replace(/[^a-zA-Z0-9_.-]/g, "_");
  const lockDir = path2.join(getLedgerMemoryHome(), ".locks");
  ensureDir(lockDir);
  const lockPath = path2.join(lockDir, `${safeName}.lock`);
  const deadline = Date.now() + timeoutMs;
  let acquired = false;
  let fatalErr = null;
  let delay = 10;
  while (Date.now() <= deadline) {
    const attempt = tryAcquireLockFile(lockPath, staleMs);
    if (attempt.acquired) {
      acquired = true;
      break;
    }
    if (attempt.fatal) {
      fatalErr = attempt.fatal;
      break;
    }
    const jitter = Math.floor(Math.random() * 12);
    await new Promise((resolve) => setTimeout(resolve, Math.min(delay + jitter, 80)));
    delay = Math.min(delay * 2, 60);
  }
  if (!acquired && !failOpen) {
    const err = new Error(
      fatalErr ? `\u5F02\u6B65\u6587\u4EF6\u9501 [${safeName}] \u83B7\u53D6\u5F02\u5E38\uFF1A${fatalErr.message}` : `\u5F02\u6B65\u6587\u4EF6\u9501 [${safeName}] \u83B7\u53D6\u8D85\u65F6\uFF08>${timeoutMs}ms\uFF09\uFF0C\u4E3A\u9632\u591A\u7AEF\u7ADE\u6001\u8986\u76D6\u5DF2\u4E2D\u6B62\u5199\u5165\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002`
    );
    err.code = "LOCK_TIMEOUT";
    throw err;
  }
  try {
    return await fn();
  } finally {
    if (acquired) releaseLockFile(lockPath);
  }
}
function normalizePathKey(p) {
  const resolved = resolveRealSafe(p).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
var activeWriters = /* @__PURE__ */ new Set();
function withProjectWriter(root, fn) {
  const key = `writer-${shaHex(normalizePathKey(root))}`;
  if (activeWriters.has(key)) return fn();
  return withFileLock(key, () => {
    activeWriters.add(key);
    try {
      return fn();
    } finally {
      activeWriters.delete(key);
    }
  }, { timeoutMs: 5e3, staleMs: 12e4 });
}
function countLines(text) {
  if (!text) return 0;
  return text.split(/\r?\n/).length;
}
function getArchiveSubdir(date = /* @__PURE__ */ new Date(), mode = "month") {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  if (mode === "iso") {
    const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((tmp - yearStart) / 864e5 + 1) / 7);
    return `${y}-${m}/week${weekNo}`;
  }
  const weekOfMonth = Math.ceil(date.getDate() / 7);
  return `${y}-${m}/week${weekOfMonth}`;
}

// packages/core/src/fingerprint.js
import fs5 from "node:fs";
import path5 from "node:path";
import crypto3 from "node:crypto";

// packages/core/src/v5-io.js
import fs4 from "node:fs";
import path4 from "node:path";
import { createHash } from "node:crypto";

// packages/core/src/v5-codec.js
import crypto2 from "node:crypto";
var FP_VERSION = 1;
var FP_MARK = "<!-- dsh-ledger-fp:";
var FP_RE = /<!--\s*(?:dsh-ledger-fp|ledger-memory-fp):\s*v=(\d+)\s+kind=([a-z][a-z0-9_-]*)\s+project=([0-9a-f]{16})\s+key=(\S+?)\s+check=([0-9a-f]{8})\s+seal=([0-9a-f]{8})\s*-->/;
var FP_RE_LEGACY = /<!--\s*(?:dsh-ledger-fp|ledger-memory-fp):\s*v=(\d+)\s+kind=([a-z][a-z0-9_-]*)\s+project=([0-9a-f]{16})\s+key=(\S+?)\s+sha8=([0-9a-f]{8})\s*-->/;
function sha8Of(text) {
  return crypto2.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 8);
}
function identityCheck(v, kind, project2, key) {
  return sha8Of(`${v}|${kind}|${project2}|${key}`);
}
var KIND_RE = /^[a-z][a-z0-9_-]*$/;
var PROJ_RE = /^[0-9a-f]{16}$/;
var SHA8_RE = /^[0-9a-f]{8}$/;
function decodeKey(enc) {
  return String(enc ?? "").replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
function keyIsSafe(key) {
  return typeof key === "string" && key !== "" && !/[\s<>]|-->|[\u0000-\u001f\u007f]/.test(key);
}
function renderFingerprintLine(f) {
  const v = Number.isFinite(f?.v) ? f.v : FP_VERSION;
  const kind = String(f?.kind ?? "");
  const project2 = String(f?.project ?? "");
  const key = String(f?.key ?? "-") || "-";
  if (!KIND_RE.test(kind)) throw new Error(`\u6307\u7EB9 kind \u975E\u6CD5: ${kind}`);
  if (!PROJ_RE.test(project2)) throw new Error(`\u6307\u7EB9 project \u975E\u6CD5: ${project2}`);
  if (!keyIsSafe(key)) throw new Error(`\u6307\u7EB9 key \u975E\u6CD5\uFF08\u542B\u7A7A\u767D/\u5C16\u62EC\u53F7/\u63A7\u5236\u5B57\u7B26\uFF09: ${key}`);
  const check2 = identityCheck(v, kind, project2, key);
  const seal = SHA8_RE.test(String(f?.seal ?? "")) ? String(f.seal) : sha8Of("");
  const tag = f?.brand === "v4" ? "ledger-memory-fp" : "dsh-ledger-fp";
  return `<!-- ${tag}: v=${v} kind=${kind} project=${project2} key=${key} check=${check2} seal=${seal} -->`;
}
function isFingerprintLine(line) {
  return typeof line === "string" && (line.includes(FP_MARK) || line.includes("<!-- ledger-memory-fp:"));
}
var INLINE_KEY = "([^\\s<>]+?)";
var INLINE_RE = new RegExp(`<!--(?:dsh-id|ledger-id):([0-9a-f]{16}):${INLINE_KEY}-->`);
var INLINE_MARK = "<!--dsh-id:";
function parseFingerprint(text, headLines = 8) {
  if (typeof text !== "string" || text === "") return { ok: false, reason: "\u7A7A\u6587\u672C" };
  const lines = text.split("\n", headLines);
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(FP_RE);
    if (m !== null) {
      const fp = {
        v: Number(m[1]),
        kind: m[2],
        project: m[3],
        key: m[4],
        check: m[5],
        seal: m[6],
        legacy: false
      };
      const want = identityCheck(fp.v, fp.kind, fp.project, fp.key);
      const checkOk = want === fp.check;
      return {
        ok: true,
        fp,
        checkOk,
        line: i,
        raw: m[0],
        ...checkOk ? {} : { warning: `\u8EAB\u4EFD\u81EA\u8BC1\u4F4D\u4E0D\u7B26\uFF08\u5B58 ${fp.check}\uFF0C\u5B9E\u7B97 ${want}\uFF09\u21D2 \u6307\u7EB9\u88AB\u6539\u574F\u8FC7` }
      };
    }
    const lm = lines[i].match(FP_RE_LEGACY);
    if (lm !== null) {
      const fp = {
        v: Number(lm[1]),
        kind: lm[2],
        project: lm[3],
        key: lm[4],
        check: null,
        seal: lm[5],
        legacy: true
      };
      return {
        ok: true,
        fp,
        checkOk: true,
        line: i,
        raw: lm[0],
        warning: "\u65E7\u683C\u5F0F\u6307\u7EB9\uFF08\u65E0 check \u4F4D\uFF09\uFF0C\u5EFA\u8BAE\u91CD\u5199\u5347\u7EA7"
      };
    }
  }
  return { ok: false, reason: "\u5934\u90E8\u65E0\u6307\u7EB9" };
}
function applyFingerprint(text, id, opts = {}) {
  const src = typeof text === "string" ? text : "";
  const strip = opts.strip === true;
  const hasBom = src.startsWith("\uFEFF");
  const bodyIn = hasBom ? src.slice(1) : src;
  const lines = bodyIn.split("\n");
  const kept = [];
  let removed = 0;
  for (const line2 of lines) {
    if (isFingerprintLine(line2)) {
      removed += 1;
      continue;
    }
    kept.push(line2);
  }
  const body = kept.join("\n");
  if (strip) return { text: hasBom ? `\uFEFF${body}` : body, removed, added: false };
  const seal = sha8Of(body);
  const line = renderFingerprintLine({
    kind: id?.kind,
    project: id?.project,
    key: id?.key,
    seal
  });
  const out = `${line}
${body}`;
  return { text: hasBom ? `\uFEFF${out}` : out, removed, added: true };
}
function verifySeal(text, parsed) {
  const p = parsed !== void 0 ? parsed : (() => {
    const r3 = readFingerprint3(text);
    return r3.ok === true ? r3 : parseFingerprint(text);
  })();
  if (p?.ok !== true) return { ok: false, reason: "\u65E0\u6307\u7EB9\u53EF\u6821\u9A8C" };
  const wantSeal = p?.fp?.seal ?? p?.seal;
  if (typeof wantSeal !== "string" || wantSeal === "") {
    return { ok: false, reason: "\u65E0\u5185\u5BB9\u6821\u9A8C\u4F4D\uFF08\u53EF\u80FD\u662F\u65E7\u683C\u5F0F\u6216\u4EC5\u5269\u884C\u5185\u4FE1\u6807\uFF09" };
  }
  const isLegacySingle = p?.fp !== void 0 && !Array.isArray(p?.sources) || Array.isArray(p?.sources) && p.sources.length === 1 && p.sources[0] === "legacy";
  if (Array.isArray(p?.seals) && p.seals.length >= 2) {
    for (const sItem of p.seals) {
      if (sItem.seal !== wantSeal) {
        return {
          ok: false,
          reason: `\u591A\u8F7D\u4F53\u5185\u5BB9\u6821\u9A8C\u4F4D\u4E0D\u4E00\u81F4\uFF08${p.seals.map((x) => `${x.src}:${x.seal}`).join(" vs ")}\uFF09\u21D2 \u6B63\u6587\u6216\u8F7D\u4F53\u88AB\u90E8\u5206\u6539\u8FC7`
        };
      }
    }
  }
  let stripped;
  if (isLegacySingle) {
    stripped = applyFingerprint(text, void 0, { strip: true }).text;
  } else {
    stripped = applyFingerprint3(text, void 0, { strip: true, forSeal: true }).text;
  }
  const body = stripped.startsWith("\uFEFF") ? stripped.slice(1) : stripped;
  const want = sha8Of(body);
  if (want !== wantSeal) {
    return { ok: false, reason: `\u5185\u5BB9\u6821\u9A8C\u4F4D\u4E0D\u7B26\uFF08\u5B58 ${wantSeal}\uFF0C\u5B9E ${want}\uFF09\u21D2 \u6B63\u6587\u88AB\u6539\u8FC7` };
  }
  return { ok: true };
}
function fpPayload(v, kind, project2, key, check2, seal) {
  return `v=${v} kind=${kind} project=${project2} key=${key} check=${check2} seal=${seal}`;
}
var PAYLOAD_RE = /v=(\d+)\s+kind=([a-z][a-z0-9_-]*)\s+project=([0-9a-f]{16})\s+key=(\S+?)\s+check=([0-9a-f]{8})\s+seal=([0-9a-f]{8})/;
function parsePayload(s) {
  const m = PAYLOAD_RE.exec(s ?? "");
  if (m === null) return null;
  return { v: Number(m[1]), kind: m[2], project: m[3], key: m[4], check: m[5], seal: m[6] };
}
function applyFingerprint3(text, id, opts = {}) {
  const src = typeof text === "string" ? text : "";
  const strip = opts.strip === true;
  const hasBom = src.startsWith("\uFEFF");
  let s = (hasBom ? src.slice(1) : src).replace(/\r\n/g, "\n");
  let removed = 0;
  const fmM = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(s);
  let fmInner = "";
  if (fmM !== null && fmM[1].split("\n").some((l) => {
    const t = l.trimStart();
    return t.startsWith("dsh-fp-front:") || t.startsWith("ledger-fp-front:");
  })) {
    fmInner = fmM[1];
    s = s.slice(fmM[0].length);
    removed += 1;
  }
  {
    const rawLines = s.split("\n");
    const fencedSet = computeFencedLineSetForFp(rawLines);
    const keptLines = [];
    const inlineWithSp = new RegExp(`[ \\t]?${INLINE_RE.source}`, "g");
    for (let idx = 0; idx < rawLines.length; idx += 1) {
      const l = rawLines[idx];
      if (fencedSet.has(idx)) {
        if (/^\s*(`{3,}|~{3,})/.test(l)) {
          keptLines.push(
            l.replace(inlineWithSp, () => {
              removed += 1;
              return "";
            })
          );
        } else {
          keptLines.push(l);
        }
        continue;
      }
      if (/^\[(?:dsh-fp-link|ledger-fp-link)\]:.*$/.test(l)) {
        removed += 1;
        continue;
      }
      if (/^\s*<!--\s*(?:dsh-ledger-fp|ledger-memory-fp):[\s\S]*?-->\s*$/.test(l)) {
        removed += 1;
        continue;
      }
      let nextL = l.replace(inlineWithSp, () => {
        removed += 1;
        return "";
      });
      keptLines.push(nextL);
    }
    s = keptLines.join("\n");
  }
  s = s.replace(/^\n+/, "").replace(/\s+$/, "");
  if (strip) {
    if (opts.forSeal === true) return { text: s, removed, added: false };
    const keep2 = fmInner.split("\n").filter((l) => {
      const t = l.trimStart();
      return l.trim() !== "" && !t.startsWith("dsh-fp-front:") && !t.startsWith("ledger-fp-front:");
    });
    const head = keep2.length > 0 ? `---
${keep2.join("\n")}
---
` : "";
    const out2 = `${head}${s}`;
    return { text: hasBom ? `\uFEFF${out2}` : out2, removed, added: false };
  }
  const v = Number.isFinite(id?.v) ? id.v : FP_VERSION;
  const kind = String(id?.kind ?? "");
  const project2 = String(id?.project ?? "");
  const key = String(id?.key ?? "-") || "-";
  if (!KIND_RE.test(kind)) throw new Error(`\u6307\u7EB9 kind \u975E\u6CD5: ${kind}`);
  if (!PROJ_RE.test(project2)) throw new Error(`\u6307\u7EB9 project \u975E\u6CD5: ${project2}`);
  if (!keyIsSafe(key)) throw new Error(`\u6307\u7EB9 key \u975E\u6CD5\uFF08\u542B\u7A7A\u767D/\u5C16\u62EC\u53F7/\u63A7\u5236\u5B57\u7B26\uFF09: ${key}`);
  const check2 = identityCheck(v, kind, project2, key);
  const seal = sha8Of(s);
  const isV4Brand = opts.brand === "v4";
  const inlineTag = isV4Brand ? "ledger-id" : "dsh-id";
  const frontKey = isV4Brand ? "ledger-fp-front" : "dsh-fp-front";
  const linkKey = isV4Brand ? "ledger-fp-link" : "dsh-fp-link";
  const linkTag = isV4Brand ? "ledger-memory-fp" : "dsh-ledger-fp";
  const payload = fpPayload(v, kind, project2, key, check2, seal);
  const lines = s.split("\n");
  const bodyFencedSet = computeFencedLineSetForFp(lines);
  let placed = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim() === "" || bodyFencedSet.has(i)) continue;
    const mTrail = /[ \t]*$/.exec(lines[i]);
    const trail = mTrail === null ? "" : mTrail[0];
    const content = lines[i].slice(0, lines[i].length - trail.length);
    lines[i] = `${content} <!--${inlineTag}:${project2}:${key}-->${trail}`;
    placed = true;
    break;
  }
  if (!placed) {
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].trim() === "") continue;
      const mTrail = /[ \t]*$/.exec(lines[i]);
      const trail = mTrail === null ? "" : mTrail[0];
      const content = lines[i].slice(0, lines[i].length - trail.length);
      lines[i] = `${content} <!--${inlineTag}:${project2}:${key}-->${trail}`;
      placed = true;
      break;
    }
  }
  let body = lines.join("\n");
  if (!placed) body = `<!--${inlineTag}:${project2}:${key}-->`;
  const keep = fmInner.split("\n").filter((l) => {
    const t = l.trimStart();
    return l.trim() !== "" && !t.startsWith("dsh-fp-front:") && !t.startsWith("ledger-fp-front:");
  });
  const fmLines = [...keep, `${frontKey}: ${payload}`];
  const out = `---
${fmLines.join("\n")}
---
${body}

[${linkKey}]: ${linkTag} ${payload}
`;
  return { text: hasBom ? `\uFEFF${out}` : out, removed, added: true };
}
function computeFencedLineSetForFp(lines) {
  let bodyEnd = lines.length;
  while (bodyEnd > 0) {
    const tail = lines[bodyEnd - 1];
    if (tail.trim() === "" || /^\[(?:dsh-fp-link|ledger-fp-link)\]:\s*(?:dsh-ledger-fp|ledger-memory-fp)\b/.test(tail)) {
      bodyEnd -= 1;
    } else {
      break;
    }
  }
  const fenced = /* @__PURE__ */ new Set();
  let openFence = null;
  for (let i = 0; i < bodyEnd; i += 1) {
    const l = lines[i];
    if (openFence === null) {
      const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(l);
      if (m !== null && (m[1][0] !== "`" || !m[2].includes("`"))) {
        openFence = { ch: m[1][0], len: m[1].length };
        fenced.add(i);
      }
    } else {
      fenced.add(i);
      const closeRe = new RegExp(`^\\s*${openFence.ch}{${openFence.len},}\\s*$`);
      if (closeRe.test(l)) {
        openFence = null;
      }
    }
  }
  return fenced;
}
function stripFencedCodeForFp(s) {
  const lines = s.split("\n");
  const fencedSet = computeFencedLineSetForFp(lines);
  const inlineOnlyRe = new RegExp(INLINE_RE.source);
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    if (fencedSet.has(i)) {
      const mInl = /^\s*(`{3,}|~{3,})/.test(l) ? inlineOnlyRe.exec(l) : null;
      out.push(mInl !== null ? mInl[0] : "");
      continue;
    }
    const stripped = l.replace(/`[^`\n]*`/g, (m) => " ".repeat(m.length));
    out.push(stripped);
  }
  return out.join("\n");
}
function readFingerprint3(text, opts = {}) {
  const t = (typeof text === "string" ? text : "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const found = [];
  const corrupt = [];
  const fmM = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(t);
  let afterFm = t;
  if (fmM !== null) {
    const line = fmM[1].split("\n").find((l) => {
      const s = l.trimStart();
      return s.startsWith("dsh-fp-front:") || s.startsWith("ledger-fp-front:");
    });
    if (line !== void 0) {
      const p = parsePayload(line.slice(line.indexOf(":") + 1));
      if (p !== null) found.push({ src: "frontmatter", id: p });
      else corrupt.push("frontmatter");
      afterFm = t.slice(fmM[0].length);
    }
  }
  const unfenced = stripFencedCodeForFp(afterFm);
  const lm = /^\[(?:dsh-fp-link|ledger-fp-link)\]:\s*(?:dsh-ledger-fp|ledger-memory-fp)(?:\s+(.*))?$/m.exec(unfenced);
  if (lm !== null) {
    const p = parsePayload(lm[1]);
    if (p !== null) found.push({ src: "link", id: p });
    else corrupt.push("link");
  }
  const im = INLINE_RE.exec(unfenced);
  if (im !== null) found.push({ src: "inline", id: { project: im[1], key: im[2] } });
  else if (unfenced.split("\n", 8).some((l) => (l.includes(INLINE_MARK) || l.includes("<!--ledger-id:")) && l.includes("-->"))) corrupt.push("inline");
  const om = FP_RE.exec(unfenced);
  if (om !== null) {
    found.push({ src: "legacy", id: { v: Number(om[1]), kind: om[2], project: om[3], key: om[4], check: om[5], seal: om[6] } });
  } else {
    const oml = FP_RE_LEGACY.exec(unfenced);
    if (oml !== null) {
      found.push({ src: "legacy", id: { v: Number(oml[1]), kind: oml[2], project: oml[3], key: oml[4], check: void 0, seal: oml[5] } });
    } else if (/<!--\s*(?:dsh-ledger-fp|ledger-memory-fp):[\s\S]*?-->/.test(unfenced)) {
      corrupt.push("legacy");
    }
  }
  if (corrupt.length > 0) {
    return {
      ok: false,
      reason: `\u8F7D\u4F53\u683C\u5F0F\u635F\u574F\u6216\u8EAB\u4EFD\u81EA\u8BC1\u4F4D\u4E0D\u7B26\uFF08${corrupt.join(" / ")}\uFF09\u21D2 \u6307\u7EB9\u88AB\u5916\u90E8\u6539\u574F\uFF0C\u62D2\u7EDD\u636E\u6B64\u8BA4\u8EAB\u4EFD`,
      corrupt,
      all: found
    };
  }
  if (found.length === 0) return { ok: false, reason: "\u4E09\u5904\u8F7D\u4F53\u90FD\u6CA1\u6709" };
  const full = found.filter((x) => x.id.kind !== void 0);
  if (full.length >= 2) {
    const ref2 = full[0].id;
    for (const x of full.slice(1)) {
      if (x.id.kind !== ref2.kind || x.id.project !== ref2.project || x.id.key !== ref2.key) {
        return {
          ok: false,
          reason: `\u591A\u8F7D\u4F53\u8EAB\u4EFD\u4E0D\u4E00\u81F4\uFF08${full.map((y) => `${y.src}:${y.id.kind}/${y.id.key}`).join(" vs ")}\uFF09`,
          all: found
        };
      }
    }
  }
  const inl = found.find((x) => x.src === "inline");
  const ref = full[0]?.id;
  if (inl !== void 0 && ref !== void 0 && (inl.id.project !== ref.project || inl.id.key !== ref.key)) {
    return {
      ok: false,
      reason: `\u884C\u5185\u4FE1\u6807\u4E0E\u5176\u5B83\u8F7D\u4F53\u4E0D\u4E00\u81F4\uFF08inline:${inl.id.key} vs ${ref.kind}/${ref.key}\uFF09`,
      all: found
    };
  }
  if (opts?.verifyCheck !== false) for (const x of found) {
    if (typeof x.id.check !== "string") continue;
    const want = identityCheck(x.id.v, x.id.kind, x.id.project, x.id.key);
    if (want !== x.id.check) {
      return {
        ok: false,
        reason: `\u8EAB\u4EFD\u81EA\u8BC1\u4F4D\u4E0D\u7B26\uFF08${x.src} \u5B58 ${x.id.check}\uFF0C\u5B9E\u7B97 ${want}\uFF09\u21D2 \u6307\u7EB9\u88AB\u5916\u90E8\u6539\u8FC7\uFF0C\u62D2\u7EDD\u636E\u6B64\u8BA4\u8EAB\u4EFD`,
        all: found
      };
    }
  }
  return {
    ok: true,
    id: ref ?? inl.id,
    sources: found.map((x) => x.src),
    seal: ref?.seal,
    seals: full.map((x) => ({ src: x.src, seal: x.id.seal })).filter((x) => typeof x.seal === "string")
  };
}

// packages/core/src/backup.js
import fs3 from "node:fs";
import path3 from "node:path";
var BACKUP_DIR = "_backup";
var HOT_FILES = /* @__PURE__ */ new Set(["LEDGER.md", "JOURNAL.md", "PRINCIPLES.md"]);
function isHotFile(filePath) {
  return HOT_FILES.has(path3.basename(String(filePath || "")));
}
function backupPathOf(memoryRoot, targetFilePath, kindLabel = "") {
  const baseName = path3.basename(String(targetFilePath || ""));
  const bakName = isHotFile(baseName) ? `${baseName}.bak` : `${kindLabel ? `${kindLabel}-` : ""}${baseName}.bak`;
  const dir = path3.join(memoryRoot, BACKUP_DIR);
  const abs = path3.join(dir, bakName);
  if (!isUnderReal(memoryRoot, abs)) {
    throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1A\u5907\u4EFD\u8DEF\u5F84\u8D8A\u754C (${abs})`);
  }
  return abs;
}
function backupBeforeWrite(memoryRoot, targetFilePath, kindLabel = "") {
  try {
    if (!targetFilePath || !fs3.existsSync(targetFilePath)) {
      return { ok: true, skipped: true };
    }
    const prev = fs3.readFileSync(targetFilePath, "utf8");
    const bakPath = backupPathOf(memoryRoot, targetFilePath, kindLabel);
    ensureDir(path3.dirname(bakPath));
    writeFileAtomic(bakPath, prev);
    return { ok: true, skipped: false, backupPath: bakPath };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}
function readBackup(memoryRoot, targetFilePath, kindLabel = "") {
  const bakPath = backupPathOf(memoryRoot, targetFilePath, kindLabel);
  return readTextSafe(bakPath);
}

// packages/core/src/v5-io.js
var toGitRel = (root, file) => path4.relative(root, file).split(path4.sep).join("/");
var isUnder = (base, target) => {
  const rel = path4.relative(path4.resolve(base), path4.resolve(target));
  return rel === "" || !rel.startsWith("..") && !path4.isAbsolute(rel);
};
var isUnderReal2 = (base, file) => ({ ok: isUnderReal(base, file) });
var readTextSafe2 = (file) => readTextSafe(file) ?? void 0;
function countLines2(text) {
  if (typeof text !== "string" || text === "") return 0;
  return text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").length;
}
function memoryBaseOf(info, fallback) {
  const b = info?.memoryBase;
  if (typeof b === "string" && b !== "") return b;
  if (typeof fallback === "string" && fallback !== "") return fallback;
  return typeof info?.projectRoot === "string" ? info.projectRoot : "";
}
function stampSec(now = /* @__PURE__ */ new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${formatLocalTime(now, false)}:${pad(now.getSeconds())}`;
}
function readLocalCard(file, info, kind) {
  try {
    if (!fs4.lstatSync(file).isFile()) return;
    const text = readTextSafe2(file);
    if (!text) return;
    const fp = readFingerprint3(text);
    if (!fp.ok) return fp.corrupt || fp.all ? void 0 : text;
    if (info?.manifest?.projectId && fp.id.project !== info.manifest.projectId) return;
    if (fp.id.kind && fp.id.kind !== kind) return;
    if (decodeKey(fp.id.key) !== path4.basename(file, ".md")) return;
    if (fp.seal && !verifySeal2(text, fp).ok) return;
    return text;
  } catch {
    return void 0;
  }
}
function projectOf(root) {
  const file = findManifestFile(root);
  return file && isUnderReal(root, file.absPath) ? readJsonSafe(file.absPath)?.projectId : void 0;
}
function isSafeCardKey(key) {
  if (typeof key !== "string") return false;
  const k = key.trim();
  if (k === "" || k === "." || k === "..") return false;
  if (!/^[A-Za-z0-9._-]+$/.test(k)) return false;
  if (k.startsWith("..") || /\.md$/i.test(k) || /^(?:INDEX|README|SECURITY)$/i.test(k)) return false;
  return true;
}
function cardModeOf(info, kind) {
  if (kind !== "decisions" && kind !== "lessons" && kind !== "goals") {
    const map = { active: info?.activeRel || info?.manifest?.active, journal: info?.journalRel || info?.manifest?.journal, principles: info?.principlesRel || info?.manifest?.principles };
    return { card: false, fileRel: map[kind] };
  }
  const dirRel = kind === "decisions" ? info?.decisionsDir ?? info?.manifest?.decisionsDir : kind === "lessons" ? info?.lessonsDir ?? info?.manifest?.lessonsDir : info?.goalsDir ?? info?.manifest?.goalsDir;
  if (typeof dirRel === "string" && dirRel !== "") return { card: true, dirRel };
  const fileRel = kind === "decisions" ? info?.decisionsRel ?? info?.manifest?.decisions : kind === "lessons" ? info?.lessonsRel ?? info?.manifest?.lessons : info?.goalsRel ?? info?.manifest?.goals;
  return { card: false, fileRel };
}
function cardFileAbs(root, dirRel, key) {
  if (!isSafeCardKey(key) || typeof root !== "string" || typeof dirRel !== "string" || !dirRel.trim()) return void 0;
  const dir = path4.resolve(root, dirRel);
  const abs = path4.resolve(dir, `${key.trim()}.md`);
  if (!isUnderReal(dir, abs)) return void 0;
  return abs;
}
var CHANGE_REGISTER_HEADING = "## \u53D8\u66F4\u767B\u8BB0\uFF08\u63D2\u4EF6\u81EA\u52A8\u7EF4\u62A4\uFF09";
var MAX_READ_CHARS = 24e3;
function numOf(_key, fallback) {
  return fallback;
}
function splitChangeRegister(text) {
  const s = String(text ?? "");
  const idx = s.indexOf(CHANGE_REGISTER_HEADING);
  if (idx < 0) return { body: s.trimEnd(), register: "" };
  return { body: s.slice(0, idx).trimEnd(), register: s.slice(idx).trimEnd() };
}
function signalId(data) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}
function verifySeal2(text, parsed = readFingerprint3(text)) {
  const result = verifySeal(text, parsed);
  if (result.ok || !parsed.ok || !parsed.seal || parsed.seals?.some((s) => s.seal !== parsed.seal)) return result;
  const body = applyFingerprint3(text, void 0, { strip: true }).text;
  return sha8Of(body + "\n") === parsed.seal ? { ok: true, legacyNewline: true } : result;
}
function writeFileAtomic2(file, text) {
  try {
    try {
      if (!fs4.lstatSync(file).isFile()) throw Error("Not a regular memory file");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    writeFileAtomic(file, text);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}
function backupBeforeWrite2({ memBase, rel, prevText }) {
  const src = path4.resolve(memBase, rel);
  const file = backupPathOf(memBase, src, path4.basename(path4.dirname(src)));
  if (!isUnderReal(memBase, src) || readTextSafe2(src) !== prevText) return { ok: false, reason: "\u5361\u7247\u5DF2\u53D8\u66F4" };
  return { ...writeFileAtomic2(file, prevText), rel: toGitRel(memBase, file) };
}

// packages/core/src/fingerprint.js
var FP_VERSION2 = 1;
var FP_MARK_V4 = "<!-- ledger-memory-fp:";
var FP_MARK_V3 = "<!-- dsh-ledger-fp:";
var FP_MARK2 = FP_MARK_V4;
var KIND_RE2 = /^[a-z][a-z0-9_-]*$/;
var PROJ_RE2 = /^[0-9a-f]{16}$/;
var SHA8_RE2 = /^[0-9a-f]{8}$/;
var FP_FIELDS_PATTERN = "v=(\\d+)\\s+kind=([a-z][a-z0-9_-]*)\\s+project=([0-9a-f]{16})\\s+key=(\\S+?)\\s+check=([0-9a-f]{8})\\s+seal=([0-9a-f]{8})";
var FP_COMMENT_RE = new RegExp(`<!--\\s*(ledger-memory-fp|dsh-ledger-fp):\\s*${FP_FIELDS_PATTERN}\\s*-->`);
var FP_FRONT_RE = new RegExp(`^(ledger-fp-front|dsh-fp-front):\\s*${FP_FIELDS_PATTERN}\\s*$`, "m");
var FP_LINK_RE = new RegExp(
  `^\\s*\\[(ledger-fp-link|dsh-fp-link)\\]:\\s*(ledger-memory-fp|dsh-ledger-fp)\\s+${FP_FIELDS_PATTERN}\\s*$`,
  "m"
);
var FP_LEGACY_RE = /<!--\s*(?:ledger-memory-fp|dsh-ledger-fp):\s*v=(\d+)\s+kind=([a-z][a-z0-9_-]*)\s+project=([0-9a-f]{16})\s+key=(\S+?)\s+sha8=([0-9a-f]{8})\s*-->/;
var INLINE_RE2 = /<!--(ledger-id|dsh-id):([0-9a-f]{16}):([^\s<>]+?)-->/;
function newProjectId() {
  return crypto3.randomBytes(8).toString("hex");
}
function sha8Of2(text) {
  return crypto3.createHash("sha256").update(String(text ?? ""), "utf8").digest("hex").slice(0, 8);
}
function identityCheck2(v, kind, project2, key) {
  return sha8Of2(`${v}|${kind}|${project2}|${key}`);
}
function encodeKey2(raw) {
  let s = String(raw ?? "");
  s = s.replace(/%/g, "%25");
  s = s.replace(/ /g, "%20").replace(/</g, "%3C").replace(/>/g, "%3E");
  s = s.replace(/[\u0000-\u001f\u007f]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"));
  return s;
}
function decodeKey2(enc) {
  return String(enc ?? "").replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
function keyIsSafe2(key) {
  return typeof key === "string" && key !== "" && !/[\s<>]|-->|[\u0000-\u001f\u007f]/.test(key);
}
function resolveBrand(brand) {
  return brand === "v3" || brand === "dsh" ? "v3" : "v4";
}
function isFingerprintLine2(line) {
  if (typeof line !== "string") return false;
  return line.includes(FP_MARK_V4) || line.includes(FP_MARK_V3) || /^\s*(?:ledger-fp-front|dsh-fp-front):\s*v=\d+/.test(line) || /^\s*\[(?:ledger-fp-link|dsh-fp-link)\]:\s*(?:ledger-memory-fp|dsh-ledger-fp)\s/.test(line);
}
function isFingerprintLinkLine(line) {
  return typeof line === "string" && /^\s*\[(?:ledger-fp-link|dsh-fp-link)\]:\s*(?:ledger-memory-fp|dsh-ledger-fp)\s/.test(line);
}
function isInlineBeaconIn(line) {
  return typeof line === "string" && (line.includes("<!--ledger-id:") || line.includes("<!--dsh-id:"));
}
function stripFingerprints(rawText) {
  const src = String(rawText ?? "").replace(/^\uFEFF/, "");
  const body = applyFingerprint3(src, void 0, { strip: true }).text;
  return body && src.endsWith("\n") ? body + "\n" : body;
}
function renderFingerprintLine2(f) {
  const v = Number.isFinite(f?.v) ? f.v : FP_VERSION2;
  const kind = String(f?.kind ?? "");
  const project2 = String(f?.project ?? "");
  const key = String(f?.key ?? "-") || "-";
  const brand = resolveBrand(f?.brand);
  if (!KIND_RE2.test(kind)) throw new Error(`\u6307\u7EB9 kind \u975E\u6CD5: ${kind}`);
  if (!PROJ_RE2.test(project2)) throw new Error(`\u6307\u7EB9 project \u975E\u6CD5: ${project2}`);
  if (!keyIsSafe2(key)) throw new Error(`\u6307\u7EB9 key \u975E\u6CD5: ${key}`);
  const check2 = identityCheck2(v, kind, project2, key);
  const seal = SHA8_RE2.test(String(f?.seal ?? "")) ? String(f.seal) : sha8Of2("");
  const tag = brand === "v3" ? "dsh-ledger-fp" : "ledger-memory-fp";
  return `<!-- ${tag}: v=${v} kind=${kind} project=${project2} key=${key} check=${check2} seal=${seal} -->`;
}
function stampFingerprint(rawText, meta) {
  const v = Number.isFinite(meta?.v) ? meta.v : FP_VERSION2;
  const kind = String(meta?.kind ?? "");
  const project2 = String(meta?.project ?? "");
  const encodedKey = encodeKey2(meta?.key ?? "-");
  const brand = resolveBrand(meta?.brand);
  if (!KIND_RE2.test(kind)) throw new Error(`\u6307\u7EB9 kind \u975E\u6CD5: ${kind}`);
  if (!PROJ_RE2.test(project2)) throw new Error(`\u6307\u7EB9 project \u975E\u6CD5: ${project2}`);
  if (!keyIsSafe2(encodedKey)) throw new Error(`\u6307\u7EB9 key \u975E\u6CD5: ${encodedKey}`);
  const clean = stripFingerprints(rawText);
  const yaml = clean.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  const body = yaml ? clean.slice(yaml[0].length) : clean;
  const sealed = applyFingerprint3(body, { v, kind, project: project2, key: encodedKey }, { brand }).text;
  return yaml ? `---
${yaml[1]}
${sealed.slice(4)}` : sealed;
}
function parseMatchedFields(m, offset, source, brandToken) {
  const v = Number(m[offset]);
  const kind = m[offset + 1];
  const project2 = m[offset + 2];
  const encodedKey = m[offset + 3];
  const check2 = m[offset + 4];
  const seal = m[offset + 5];
  const expectedCheck = identityCheck2(v, kind, project2, encodedKey);
  const brand = String(brandToken || "").startsWith("dsh") ? "v3" : "v4";
  return {
    v,
    kind,
    project: project2,
    key: decodeKey2(encodedKey),
    encodedKey,
    check: check2,
    seal,
    brand,
    valid: check2 === expectedCheck,
    source
  };
}
function extractFingerprint(rawText) {
  const text = String(rawText ?? "");
  const body = stripFingerprints(text);
  const actualSeal = sha8Of2(body);
  const candidates = [];
  const fmMatch = text.match(FP_FRONT_RE);
  if (fmMatch) candidates.push(parseMatchedFields(fmMatch, 2, "frontmatter", fmMatch[1]));
  const linkMatch = text.match(FP_LINK_RE);
  if (linkMatch) candidates.push(parseMatchedFields(linkMatch, 3, "link", linkMatch[1]));
  const commentMatch = text.match(FP_COMMENT_RE);
  if (commentMatch) candidates.push(parseMatchedFields(commentMatch, 2, "comment", commentMatch[1]));
  const validFull = candidates.find((c) => c.valid);
  if (validFull) {
    const parsed = readFingerprint3(text);
    if (!parsed.ok) return { ...validFull, valid: false, tampered: true, sealMatches: false, carriersFound: candidates.length };
    return {
      ...validFull,
      sealMatches: verifySeal2(text, parsed).ok,
      carriersFound: candidates.length + (INLINE_RE2.test(text) ? 1 : 0)
    };
  }
  if (candidates.length > 0) {
    return {
      ...candidates[0],
      valid: false,
      tampered: true,
      sealMatches: false,
      carriersFound: candidates.length
    };
  }
  const legacyMatch = text.match(FP_LEGACY_RE);
  if (legacyMatch) {
    return {
      v: Number(legacyMatch[1]),
      kind: legacyMatch[2],
      project: legacyMatch[3],
      key: decodeKey2(legacyMatch[4]),
      encodedKey: legacyMatch[4],
      check: null,
      seal: legacyMatch[5],
      brand: text.includes("ledger-memory-fp") ? "v4" : "v3",
      valid: true,
      legacy: true,
      sealMatches: legacyMatch[5] === actualSeal,
      source: "legacy-comment",
      carriersFound: 1
    };
  }
  const inlineMatch = text.match(INLINE_RE2);
  if (inlineMatch) {
    return {
      v: FP_VERSION2,
      kind: "unknown",
      project: inlineMatch[2],
      key: decodeKey2(inlineMatch[3]),
      encodedKey: inlineMatch[3],
      check: null,
      seal: null,
      brand: inlineMatch[1] === "dsh-id" ? "v3" : "v4",
      valid: true,
      partial: true,
      sealMatches: null,
      source: "inline-beacon",
      carriersFound: 1
    };
  }
  return null;
}
function scanFingerprints(scanRoot, expectedProjectId = null) {
  const results = [];
  const rejected = [];
  function walk(dir) {
    let entries;
    try {
      entries = fs5.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === ".git" || ent.name === "node_modules") continue;
      const full = path5.join(dir, ent.name);
      if (!isUnderReal(scanRoot, full)) continue;
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        try {
          const stat2 = fs5.statSync(full);
          if (stat2.size > 2 * 1024 * 1024) continue;
          const text = fs5.readFileSync(full, "utf8");
          const fp = extractFingerprint(text);
          if (!fp) continue;
          const rel = path5.relative(scanRoot, full).replace(/\\/g, "/");
          if (!fp.valid) {
            rejected.push({ path: rel, reason: "check_mismatch", fp });
            continue;
          }
          if (expectedProjectId && fp.project !== expectedProjectId) {
            rejected.push({ path: rel, reason: "project_mismatch", fp });
            continue;
          }
          results.push({ path: rel, absPath: full, fp });
        } catch {
        }
      }
    }
  }
  walk(scanRoot);
  return { found: results, rejected };
}
function stampFileIfInMemoryRoot(memoryRoot, filePath, meta) {
  if (!isUnderReal(memoryRoot, filePath)) {
    throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1A\u76EE\u6807\u6587\u4EF6\u4E0D\u5728\u8BB0\u5FC6\u76EE\u5F55\u5185 (${filePath})`);
  }
  const raw = fs5.existsSync(filePath) ? fs5.readFileSync(filePath, "utf8") : "";
  const stamped = stampFingerprint(raw, meta);
  writeFileAtomic(filePath, stamped);
  return stamped;
}

// packages/core/src/manifest-mirror.js
import fs6 from "node:fs";
import path6 from "node:path";
var MANIFEST_MIRROR_NAME = MANIFEST_FILE_V4;
function cleanManifestForDisk(manifest) {
  const copy = { ...manifest };
  delete copy._manifestFile;
  return copy;
}
function manifestMirrorPath(projectRoot, manifest) {
  if (!manifest?.memoryRoot) return null;
  const root = resolveRealSafe(projectRoot);
  const memDir = path6.join(root, manifest.memoryRoot);
  if (!isUnderReal(root, memDir)) return null;
  const fileName = manifestFileNameOf(manifest, root);
  const mirrorAbs = path6.join(memDir, fileName);
  if (!isUnderReal(memDir, mirrorAbs)) return null;
  return mirrorAbs;
}
function writeManifestSynced(projectRoot, manifest) {
  const root = resolveRealSafe(projectRoot);
  const fileName = manifestFileNameOf(manifest, root);
  const rootPath = path6.join(root, fileName);
  const serialized = JSON.stringify(cleanManifestForDisk(manifest), null, 2) + "\n";
  writeFileAtomic(rootPath, serialized);
  const mirrorPath = manifestMirrorPath(root, { ...manifest, _manifestFile: fileName });
  if (!mirrorPath || mirrorPath === rootPath) {
    return { ok: true, fileName, rootPath, mirrorPath: null, mirrorSynced: false, mirrorSkipped: true };
  }
  try {
    ensureDir(path6.dirname(mirrorPath));
    writeFileAtomic(mirrorPath, serialized);
    return { ok: true, fileName, rootPath, mirrorPath, mirrorSynced: true, mirrorFailed: false };
  } catch (err) {
    return {
      ok: true,
      fileName,
      rootPath,
      mirrorPath,
      mirrorSynced: false,
      mirrorFailed: true,
      mirrorError: String(err?.message || err)
    };
  }
}
function verifyManifestMirror(projectRoot, manifest) {
  const root = resolveRealSafe(projectRoot);
  const fileName = manifestFileNameOf(manifest, root);
  const rootPath = path6.join(root, fileName);
  const mirrorPath = manifestMirrorPath(root, { ...manifest, _manifestFile: fileName });
  if (!mirrorPath) return { applicable: false, inSync: true, fileName };
  const rootText = readTextSafe(rootPath);
  const mirrorText = readTextSafe(mirrorPath);
  if (mirrorText === null) {
    return { applicable: true, inSync: false, reason: "missing_mirror", fileName, mirrorPath };
  }
  const inSync = rootText === mirrorText;
  return {
    applicable: true,
    inSync,
    reason: inSync ? null : "content_drift",
    fileName,
    mirrorPath
  };
}
function syncManifestMirror(projectRoot, manifest) {
  const root = resolveRealSafe(projectRoot);
  const fileName = manifestFileNameOf(manifest, root);
  const rootPath = path6.join(root, fileName);
  const mirrorPath = manifestMirrorPath(root, { ...manifest, _manifestFile: fileName });
  if (!mirrorPath || !fs6.existsSync(rootPath)) {
    return { ok: false, skipped: true };
  }
  const rootText = fs6.readFileSync(rootPath, "utf8");
  ensureDir(path6.dirname(mirrorPath));
  writeFileAtomic(mirrorPath, rootText);
  return { ok: true, fileName, mirrorPath };
}

// packages/core/src/memory-role-guard.js
import fs7 from "node:fs";
import path7 from "node:path";
var CORE_ROLES = ["active", "decisions", "journal", "goals", "lessons", "principles"];
function roleTargetsOf(memoryRoot, manifest) {
  return {
    active: { file: manifest?.active || "LEDGER.md", dir: null },
    journal: { file: manifest?.journal || "JOURNAL.md", dir: null },
    principles: { file: manifest?.principles || "PRINCIPLES.md", dir: null },
    decisions: { file: manifest?.decisions || null, dir: manifest?.decisionsDir || "decisions" },
    goals: { file: manifest?.goals || null, dir: manifest?.goalsDir || "goals" },
    lessons: { file: manifest?.lessons || null, dir: manifest?.lessonsDir || "lessons" }
  };
}
function refuseMemoryRoleCollision(memoryRoot, manifest, targetKind, targetAbs, { writing = false } = {}) {
  if (!isUnderReal(memoryRoot, targetAbs)) {
    return { ok: false, status: 403, reason: "\u5B89\u5168\u62D2\u7EDD\uFF1A\u76EE\u6807\u8D85\u51FA\u8BB0\u5FC6\u76EE\u5F55\u8FB9\u754C\u3002" };
  }
  try {
    if (fs7.lstatSync(targetAbs).isSymbolicLink()) {
      return { ok: false, status: 403, reason: "\u5B89\u5168\u62D2\u7EDD\uFF1A\u4E0D\u5141\u8BB8\u901A\u8FC7\u7B26\u53F7\u94FE\u63A5\u8BFB\u5199\u8BB0\u5FC6\u6587\u4EF6\u3002" };
    }
  } catch (err) {
    if (err?.code !== "ENOENT") {
      return { ok: false, status: 403, reason: `\u5B89\u5168\u62D2\u7EDD\uFF1A\u65E0\u6CD5\u6821\u9A8C\u76EE\u6807\u8DEF\u5F84\u7C7B\u578B\uFF08${err?.code || "ERR"}\uFF09\u3002` };
    }
  }
  const targetKey = normalizePathKey(targetAbs);
  const targets = roleTargetsOf(memoryRoot, manifest);
  for (const role of CORE_ROLES) {
    if (role === targetKind) continue;
    const spec = targets[role];
    if (spec.dir) {
      const otherDirAbs = resolveRealSafe(path7.join(memoryRoot, spec.dir));
      if (isUnderReal(otherDirAbs, targetAbs) && normalizePathKey(otherDirAbs) !== normalizePathKey(memoryRoot)) {
        return {
          ok: false,
          status: 409,
          reason: `\u89D2\u8272\u9632\u6DF7\u7528\u62D2\u7EDD\uFF1A\u76EE\u6807\u843D\u5165\u53E6\u4E00\u8BB0\u5FC6\u7C7B\u522B ${role} \u7684\u5361\u7247\u76EE\u5F55 (${spec.dir})\u3002`
        };
      }
    }
    if (spec.file) {
      const otherFileAbs = resolveRealSafe(path7.join(memoryRoot, spec.file));
      if (normalizePathKey(otherFileAbs) === targetKey) {
        return {
          ok: false,
          status: 409,
          reason: `\u89D2\u8272\u9632\u6DF7\u7528\u62D2\u7EDD\uFF1A\u76EE\u6807\u6587\u4EF6\u540C\u65F6\u767B\u8BB0\u4E3A ${targetKind} \u4E0E ${role}\u3002`
        };
      }
    }
  }
  const conventionalPrinciples = path7.join(memoryRoot, "PRINCIPLES.md");
  let principlesPresent = false;
  try {
    fs7.lstatSync(conventionalPrinciples);
    principlesPresent = true;
  } catch {
    principlesPresent = false;
  }
  if (targetKind !== "principles" && (principlesPresent || writing) && normalizePathKey(conventionalPrinciples) === targetKey) {
    return { ok: false, status: 403, reason: "\u5B89\u5168\u62D2\u7EDD\uFF1A\u6839\u672C\u539F\u5219\u6587\u4EF6 PRINCIPLES.md \u4E0D\u80FD\u4F5C\u4E3A\u666E\u901A\u8BB0\u5FC6\u7F16\u8F91\u3002" };
  }
  if (writing && targetKind === "principles") {
    return { ok: false, status: 403, reason: "\u4FDD\u62A4\u8FB9\u754C\uFF1A\u6839\u672C\u539F\u5219\u5728\u901A\u7528\u7F16\u8F91\u8DEF\u5F84\u4E2D\u53EA\u8BFB\uFF0C\u8BF7\u8D70\u63D0\u6848\u5BA1\u6279\u6216\u9650\u65F6\u6388\u6743\u6D41\u7A0B\u3002" };
  }
  return { ok: true };
}

// packages/core/src/principle-guard.js
import path11 from "node:path";

// packages/core/src/project.js
import fs9 from "node:fs";
import path10 from "node:path";
import os3 from "node:os";

// packages/core/src/settings.js
import path8 from "node:path";
var PRECEDENCE_PANEL = "panel";
var PRECEDENCE_PROJECT = "project";
var MODE_SURGICAL = "surgical";
var PLATFORM_SETTING_PROFILES = {
  dsh: {
    id: "dsh",
    name: "DeepSeek Harness (DSH)",
    badge: "\u8FDB\u7A0B\u5185\u6DF1\u5EA6 Cordis \u6539\u9020",
    mechanism: "\u901A\u8FC7 Cordis \u5185\u6838\u4E8B\u4EF6\u6DF1\u5EA6\u63A5\u5165\uFF1A\u652F\u6301\u539F\u751F\u5206\u6BB5\u589E\u91CF\u538B\u7F29\u3001\u957F\u56DE\u5408\u4E2D\u9014\u538B\u7F29\u3001\u56DE\u5408\u672B\u62BD\u8D77\u4E0E\u4EA4\u4E92\u5361\u7247\uFF0C\u65E0\u9700\u9ED1\u76D2\u538B\u540E\u9632\u5931\u5FC6\u8865\u4E01\u3002"
  },
  antigravity: {
    id: "antigravity",
    name: "Antigravity (\u53CD\u91CD\u529B)",
    badge: "5 \u5927 Lifecycle Hooks + \u5916\u90E8\u538B\u7F29\u5668",
    mechanism: "\u901A\u8FC7\u5B98\u65B9 Lifecycle Hooks\uFF08SessionStart / PreInvocation / PreToolUse / PostToolUse / Stop\uFF09\u4E0E MCP \u6CE8\u5165\u4E0A\u4E0B\u6587\u3001\u62E6\u622A\u539F\u5219\u5E76\u914D\u5408\u5916\u90E8\u9AD8\u4FDD\u771F\u538B\u7F29\u5668\u4E0E\u672B\u5C3E\u7126\u70B9\u4FDD\u62A4\u3002"
  },
  codex: {
    id: "codex",
    name: "OpenAI Codex CLI",
    badge: "MCP \u6865\u63A5 + hooks.json \u538B\u7F29\u4E0E\u963B\u65AD",
    mechanism: "\u901A\u8FC7 config.toml \u6302\u8F7D\u672C\u5730 MCP \u4E0E hooks.json \u751F\u547D\u5468\u671F\u94A9\u5B50\u3002PreToolUse \u9000\u51FA\u7801 2 \u963B\u65AD\u5199\u539F\u5219\uFF0C\u538B\u524D\u56FA\u5316\uFF0C\u538B\u540E\u5728\u4E0B\u4E00\u4E2A\u53EF\u6CE8\u5165\u4E8B\u4EF6\u6062\u590D\u3002"
  },
  pi: {
    id: "pi",
    name: "Pi Coding Agent",
    badge: "\u539F\u751F TypeScript Extension",
    mechanism: "\u901A\u8FC7\u8FDB\u7A0B\u5185 TypeScript \u6269\u5C55\u6CE8\u518C 23 \u4E2A\u53F0\u8D26\u5DE5\u5177\u4E0E /ledger \u547D\u4EE4\uFF0C\u4F7F\u7528\u539F\u751F\u6D88\u606F\u3001\u538B\u7F29\u4E8B\u4EF6\u548C\u6536\u5C3E\u4E8B\u4EF6\u6062\u590D\u8BB0\u5FC6\uFF0C\u62E6\u622A\u8BEF\u6539\u539F\u5219\u3002"
  },
  opencode: {
    id: "opencode",
    name: "OpenCode",
    badge: "\u539F\u751F JS \u63D2\u4EF6\u94A9\u5B50 + 25 \u5DE5\u5177 MCP",
    mechanism: "\u901A\u8FC7 opencode.json \u6302\u8F7D\u672C\u5730 MCP \u6865\uFF0825 \u5DE5\u5177\uFF09\u4E0E .config/opencode/plugins JS \u94A9\u5B50\uFF08tool.execute.before \u539F\u5219\u7269\u7406\u9632\u7EBF\u3001tool.execute.after\u3001system.transform\u3001session.compacting \u4E0E session \u4E8B\u4EF6\uFF09\u3002"
  },
  daemon: {
    id: "daemon",
    name: "\u8BB0\u5FC6\u67A2\u7EBD \xB7 \u672C\u5730 Daemon",
    badge: "\u672C\u5730\u516C\u5171\u57FA\u7840\u8BBE\u65BD",
    mechanism: "\u4EC5\u63A7\u5236\u672C\u5730 Daemon \u76D1\u542C\u7AEF\u53E3\u4E0E\u7A7A\u95F2\u9000\u51FA\u7B56\u7565\uFF0C\u4E0D\u5F71\u54CD\u5404 Coding Agent \u5E73\u53F0\u81EA\u8EAB\u7684\u53F0\u8D26\u8BB0\u5FC6\u53C2\u6570\u3002"
  }
};
var DSH_44_KEYS = [
  "settingPrecedence",
  "mode",
  "highFidelityCompact",
  "requireFlushBeforeCompact",
  "triageKeepMax",
  "triageOwedMaxAgeMs",
  "capsuleMaxChars",
  "recallMaxChars",
  "incrementalCompact",
  "autoCompact",
  "hardMaintenanceGate",
  "deltaTriggerPoints",
  "deltaRemovePoints",
  "minCompressPoints",
  "triageKeepTotalMax",
  "highFidelityCompactRatio",
  "nudgeMinRatio",
  "blockInjection",
  "fileAnchor",
  "epilogueHook",
  "weightMustInject",
  "weightPrincipleScore",
  "weightDoneCap",
  "shadowedIndexMax",
  "maxReadChars",
  "maxActiveLines",
  "changeRegisterMax",
  "maxArchiveList",
  "turnEndOffer",
  "logLevels",
  "logDefaultLimit",
  "logBriefChars",
  "userMsgMaxChars",
  "capsuleUserMsgMax",
  "capsuleUserMsgChars",
  "capsuleErrorMax",
  "capsuleErrorChars",
  "capsuleArtifactMax",
  "capsuleStoreSessions",
  "blockHistoryMax",
  "pressureTiers",
  "turnEndPull",
  "midTurnCompact",
  "diagFile"
];
var LEGACY_KEY_ALIASES = {
  compactThresholdRatio: "highFidelityCompactRatio",
  capsuleMaxUserQuotes: "capsuleUserMsgMax",
  capsuleMaxErrors: "capsuleErrorMax",
  triageKeepCumulativeMax: "triageKeepTotalMax",
  enableDeltaCompact: "incrementalCompact"
};
var PROJECT_SCOPED_KEYS = /* @__PURE__ */ new Set([
  "mode",
  "blockInjection",
  "fileAnchor",
  "maxActiveLines",
  "changeRegisterMax",
  "logLevels"
]);
var ALL_AGENT_PLATFORMS = ["dsh", "antigravity", "codex", "pi", "opencode"];
var PLATFORM_DEFAULT_OVERRIDES = {
  antigravity: {
    highFidelityCompactRatio: 0.9,
    pressureTiers: [0.3, 0.5, 0.9]
  }
};
var SETTING_SPECS = [
  // ══════════════════════════════════════════════════════════════════════
  // 一、跨平台通用核心项（默认值 100% 对齐 DSH settingDefaults()）
  // ══════════════════════════════════════════════════════════════════════
  {
    key: "settingPrecedence",
    page: "general",
    group: "priority",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "choice",
    label: "\u914D\u7F6E\u6765\u6E90\u7684\u4F18\u5148\u7EA7",
    default: PRECEDENCE_PANEL,
    options: [
      { value: PRECEDENCE_PANEL, label: "\u4EE5\u8BBE\u7F6E\u9762\u677F\u4E3A\u51C6\uFF08\u9ED8\u8BA4\uFF09" },
      { value: PRECEDENCE_PROJECT, label: "\u4EE5\u9879\u76EE\u6E05\u5355\u4E3A\u51C6" }
    ],
    hint: "\u4EC5\u5F71\u54CD 6 \u9879\uFF08\u538B\u7F29\u65B9\u5F0F\u3001\u533A\u5757\u7EA7\u6CE8\u5165\u3001\u6587\u4EF6\u951A\u5B9A\u3001\u6D3B\u8DC3\u53F0\u8D26\u884C\u6570\u4E0A\u9650\u3001\u53D8\u66F4\u767B\u8BB0\u6761\u6570\u3001\u65E5\u5FD7\u5404\u6863\uFF09\uFF1B\u5176\u4F59\u9879\u6052\u4EE5\u9762\u677F\u4E3A\u51C6\u3002"
  },
  {
    key: "mode",
    page: "general",
    group: "compact",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "choice",
    label: "\u538B\u7F29\u65B9\u5F0F",
    default: MODE_SURGICAL,
    options: [
      { value: MODE_SURGICAL, label: "\u5206\u6D41\u540E\u538B\u7F29\uFF08\u552F\u4E00\u65B9\u5F0F\uFF09" },
      { value: "steady", label: "\u7A33\u6001\u517C\u5BB9\u503C (steady)" }
    ],
    hint: "\u5206\u6D41\u4E3A\u6BCF\u6B21\u538B\u7F29\u7684\u6807\u51C6\u6B65\u9AA4\uFF1B\u4FDD\u7559 steady \u517C\u5BB9\u65E2\u6709 DSH \u9879\u76EE\u6E05\u5355\u3002"
  },
  {
    key: "highFidelityCompact",
    page: "general",
    group: "compact",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u9AD8\u4FDD\u771F\u538B\u7F29\u4E0E\u9010\u5B57\u80F6\u56CA",
    default: true,
    hint: "DSH \u9ED8\u8BA4\u5F00\u542F\uFF1A\u5728\u538B\u7F29\u524D\u56FA\u5316\u9010\u5B57\u80F6\u56CA\u6210\u54C1\uFF08\u7528\u6237\u539F\u8BDD/\u62A5\u9519/\u53D8\u66F4\u6587\u4EF6\uFF09\uFF0C\u538B\u7F29\u6216\u65B0\u4F1A\u8BDD\u65F6\u6CE8\u56DE\u3002"
  },
  {
    key: "requireFlushBeforeCompact",
    page: "general",
    group: "compact",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u538B\u7F29\u524D\u5FC5\u987B\u5148\u8BB0\u53F0\u8D26",
    default: true,
    hint: "DSH \u9ED8\u8BA4\u5F00\u542F\uFF1A\u94C1\u5F8B\u300C\u5148\u8BB0\u53F0\u8D26\u518D\u538B\u7F29\u300D\uFF0C\u9632\u6B62\u672A\u843D\u76D8\u8FDB\u5C55\u4E22\u5931\u3002"
  },
  {
    key: "hardMaintenanceGate",
    page: "general",
    group: "compact",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u6536\u5C3E\u7EF4\u62A4\u786C\u95E8\uFF08\u4E0D\u843D\u76D8\u5219\u4E0D\u538B\u7F29\uFF09",
    default: true,
    hint: "DSH \u9ED8\u8BA4\u5F00\u542F\uFF1A\u672A\u5B8C\u6210\u53F0\u8D26\u843D\u76D8\u4E0E\u5206\u6D41\u65F6\u62D2\u7EDD\u6267\u884C\u9AD8\u4FDD\u771F\u538B\u7F29\u3002"
  },
  {
    key: "autoCompact",
    page: "general",
    group: "compact",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u5141\u8BB8\u63D2\u4EF6\u81EA\u52A8\u538B\u7F29 / \u6C34\u4F4D\u8FBE\u6807\u9884\u56FA\u5316",
    default: true,
    hint: "DSH \u9ED8\u8BA4\u5F00\u542F\uFF1ADSH \u4E0B\u81EA\u52A8\u6392\u961F\u9AD8\u4FDD\u771F\u538B\u7F29\uFF1BHook \u5E73\u53F0\u4E0B\u5728\u8FBE\u8B66\u6212\u6C34\u4F4D\u65F6\u63D0\u9192\u843D\u76D8\u5E76\u9884\u56FA\u5316\u4FDD\u9669\u80F6\u56CA\u3002"
  },
  {
    key: "highFidelityCompactRatio",
    page: "general",
    group: "compact",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u5168\u91CF\u538B\u7F29\u89E6\u53D1 / \u8B66\u6212\u6C34\u4F4D",
    default: 0.7,
    min: 0.2,
    max: 0.98,
    step: 0.05,
    hint: "DSH \u9ED8\u8BA4 0.70\uFF0870%\uFF09\u3002\u5404\u5E73\u53F0\u53EF\u6309\u81EA\u8EAB\u6A21\u578B\u7A97\u53E3\u72EC\u7ACB\u8C03\u6574\uFF08\u5982 Antigravity \u53EF\u6309\u9700\u8C03\u9AD8\u5230 0.90\uFF09\u3002"
  },
  {
    key: "nudgeMinRatio",
    page: "general",
    group: "compact",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u6C34\u4F4D\u8F7B\u63A8\u63D0\u9192\u6700\u4F4E\u95E8\u69DB",
    default: 0.7,
    min: 0.05,
    max: 0.9,
    step: 0.05,
    hint: "\u5F53\u524D\u73B0\u884C\u9ED8\u8BA4 0.70\uFF0870%\uFF09\uFF1A\u4E0A\u4E0B\u6587\u6C34\u4F4D\u4F4E\u4E8E\u8BE5\u6BD4\u4F8B\u65F6\u4E0D\u89E6\u53D1\u4EFB\u4F55\u6C34\u4F4D\u8F7B\u63A8\u63D0\u9192\u3002"
  },
  {
    key: "pressureTiers",
    page: "general",
    group: "compact",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "tiers",
    label: "\u6C34\u4F4D\u63D0\u9192\u6863\u4F4D",
    default: [0.3, 0.5, 0.7],
    hint: "DSH \u9ED8\u8BA4 0.3, 0.5, 0.7\uFF0830% / 50% / 70%\uFF09\u3002\u9017\u53F7\u5206\u9694\u5C0F\u6570\u6216\u767E\u5206\u6570\u3002"
  },
  {
    key: "triageKeepMax",
    page: "general",
    group: "triage",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u5355\u6B21\u5206\u6D41\u4FDD\u7559\u4E0A\u9650",
    default: 12,
    min: 1,
    max: 100,
    step: 1,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 12 \u6761\uFF1A\u5355\u6B21 ledger_triage \u7684 keep \u6E05\u5355\u6761\u76EE\u4E0A\u9650\uFF0C\u8D85\u51FA\u5F3A\u5236\u622A\u65AD\u3002"
  },
  {
    key: "triageKeepTotalMax",
    page: "general",
    group: "triage",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u5206\u6D41\u4FDD\u7559\u7D2F\u79EF\u4E0A\u9650",
    default: 40,
    min: 5,
    max: 200,
    step: 5,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 40 \u6761\uFF1A\u8DE8\u591A\u8F6E\u7D2F\u79EF\u4FDD\u7559\u5728\u5185\u5B58\u91CC\u7684\u5206\u6D41\u6761\u76EE\u603B\u4E0A\u9650\u3002"
  },
  {
    key: "triageOwedMaxAgeMs",
    page: "general",
    group: "triage",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u5206\u6D41\u4E49\u52A1\u6709\u6548\u671F",
    default: 12e5,
    min: 6e4,
    max: 864e5,
    step: 6e4,
    unit: "\u6BEB\u79D2",
    hint: "DSH \u9ED8\u8BA4 1200000ms\uFF0820 \u5206\u949F\uFF09\uFF1A\u8D85\u51FA\u6709\u6548\u671F\u540E\u9648\u65E7\u6536\u5C3E\u63D0\u9192\u81EA\u52A8\u8FC7\u671F\u3002"
  },
  {
    key: "maxActiveLines",
    page: "general",
    group: "ledger",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u6D3B\u8DC3\u53F0\u8D26\u884C\u6570\u4E0A\u9650",
    default: 400,
    min: 80,
    max: 1500,
    step: 10,
    unit: "\u884C",
    hint: "\u5F53\u524D\u73B0\u884C\u9ED8\u8BA4 400 \u884C\uFF1A\u8D85\u8FC7\u8BE5\u884C\u6570\u65F6\u63D0\u9192\u5F52\u6863\u65E7\u6761\u76EE\u4EE5\u4FDD\u6301\u6D3B\u8DC3\u53F0\u8D26\u7CBE\u70BC\u3002"
  },
  {
    key: "changeRegisterMax",
    page: "general",
    group: "ledger",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u53D8\u66F4\u767B\u8BB0\u4FDD\u7559\u6761\u6570",
    default: 12,
    min: 3,
    max: 100,
    step: 1,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 12 \u6761\uFF1A\u6D3B\u8DC3\u53F0\u8D26\u5C3E\u90E8\u53D8\u66F4\u767B\u8BB0\u533A\u4FDD\u7559\u7684\u6700\u8FD1\u6761\u76EE\u6570\u3002"
  },
  {
    key: "maxArchiveList",
    page: "general",
    group: "ledger",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u5F52\u6863\u5217\u8868\u6761\u76EE\u4E0A\u9650",
    default: 200,
    min: 10,
    max: 2e3,
    step: 10,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 200 \u6761\uFF1A\u5F52\u6863\u6D4F\u89C8\u5217\u8868\u8FD4\u56DE\u7684\u6700\u5927\u6761\u76EE\u6570\u3002"
  },
  {
    key: "autoGitAdd",
    page: "general",
    group: "ledger",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u81EA\u52A8 git add \u8BB0\u5FC6\u53D8\u66F4",
    default: false,
    hint: "\u9ED8\u8BA4\u5173\u95ED\uFF08V3/V4 \u8BB0\u5FC6\u76EE\u5F55\u9694\u79BB\u4E0D\u5165\u516C\u5F00\u4EE3\u7801\u5E93\uFF09\u3002"
  },
  {
    key: "autoStampFingerprint",
    page: "general",
    group: "ledger",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u81EA\u52A8\u5199\u5165\u4E09\u5904\u6587\u4EF6\u6307\u7EB9",
    default: true,
    hint: "\u5F00\u542F\u540E\u5199\u5165\u8BB0\u5FC6\u76EE\u5F55\u6587\u4EF6\u65F6\u81EA\u52A8\u7B7E\u540D\u4E09\u5904\u9632\u4E22\u5931\u6307\u7EB9\uFF08V4 ledger-fp-* / V3 dsh-fp-*\uFF09\u3002"
  },
  {
    key: "principleAuthWindowMinutes",
    page: "general",
    group: "security",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u539F\u5219\u4FEE\u6539\u9650\u65F6\u6388\u6743\u7A97\u53E3",
    default: 10,
    min: 1,
    max: 60,
    step: 1,
    unit: "\u5206\u949F",
    hint: "\u4F7F\u7528\u8005\u4EB2\u81EA\u5F00\u542F\u539F\u5219\u6388\u6743\u7A97\u53E3\u540E\u7684\u9ED8\u8BA4\u6709\u6548\u65F6\u957F\u3002"
  },
  // ── 注入与权重（默认值 100% 对齐 DSH） ─────────────────────────────
  {
    key: "blockInjection",
    page: "injection",
    group: "inject",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u533A\u5757\u7EA7\u6CE8\u5165\uFF08\u5FC5\u6CE8\u6B63\u6587 + \u76EE\u5F55\uFF09",
    default: true,
    hint: "\u5F53\u524D\u73B0\u884C\u9ED8\u8BA4\u5F00\u542F\uFF1A\u6309 0\u2013100 \u533A\u5757\u7EDD\u5BF9\u5206\u6570\u6A21\u578B\u8F93\u51FA\u9AD8\u5206\u6B63\u6587\u4E0E\u6298\u53E0 TOC\u3002"
  },
  {
    key: "fileAnchor",
    page: "injection",
    group: "inject",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u6587\u4EF6\u951A\u5B9A\uFF08\u8BB0\u5FC6\u9762\u6750\u6599\u5730\u56FE\u4E0E\u9605\u8BFB\u987A\u5E8F\uFF09",
    default: true,
    hint: "\u5F53\u524D\u73B0\u884C\u9ED8\u8BA4\u5F00\u542F\uFF1A\u4EE5\u516D\u7EF4\u76F8\u5BF9\u79E9\u8F93\u51FA\u8BB0\u5FC6\u9762\u6750\u6599\u5730\u56FE\u4E0E\u63A8\u8350\u9605\u8BFB\u987A\u5E8F\u3002"
  },
  {
    key: "epilogueHook",
    page: "injection",
    group: "inject",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u5C3E\u7F6E\u81EA\u68C0\u94A9\u5B50\uFF08\u4EC5\u547D\u4E2D\u9AD8\u5371\u56DE\u5408\u51FA\u73B0\uFF09",
    default: true,
    hint: "DSH \u9ED8\u8BA4\u5F00\u542F\uFF1A\u76D1\u542C\u8D28\u7591/\u67E5\u5386\u53F2/\u6539\u67B6\u6784/\u6536\u5C3E\u4FE1\u53F7\uFF0C\u672C\u56DE\u5408\u672A\u67E5\u8FC7\u8BB0\u5FC6\u624D\u5C3E\u7F6E <=420 \u5B57\u63D0\u9192\u3002"
  },
  {
    key: "weightMustInject",
    page: "injection",
    group: "weight",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u5FC5\u6CE8\u5206\u9608\u503C",
    default: 50,
    min: 0,
    max: 100,
    step: 5,
    unit: "\u5206",
    hint: "DSH \u9ED8\u8BA4 50 \u5206\uFF1A\u533A\u5757\u5F97\u5206\u8FBE\u5230\u8BE5\u9608\u503C\u65F6\u76F4\u63A5\u6CE8\u5165\u6B63\u6587\uFF0C\u4F4E\u4E8E\u5219\u6298\u53E0\u8FDB\u76EE\u5F55\u3002"
  },
  {
    key: "weightPrincipleScore",
    page: "injection",
    group: "weight",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u539F\u5219\u4E0E\u5E95\u7EBF\u7684\u4FDD\u5E95\u5206",
    default: 95,
    min: 50,
    max: 100,
    step: 5,
    unit: "\u5206",
    hint: "DSH \u9ED8\u8BA4 95 \u5206\uFF1A\u603B\u7EB2/\u7EA2\u7EBF/\u539F\u5219\u533A\u5757\u7684\u6700\u4F4E\u4FDD\u5E95\u6743\u91CD\u3002"
  },
  {
    key: "weightDoneCap",
    page: "injection",
    group: "weight",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u5DF2\u5B8C\u6210\u6761\u76EE\u7684\u5C01\u9876\u5206",
    default: 20,
    min: 0,
    max: 80,
    step: 5,
    unit: "\u5206",
    hint: "DSH \u9ED8\u8BA4 20 \u5206\uFF1A\u5DF2\u52FE\u9009\u5B8C\u6210\u533A\u5757\u7684\u5F97\u5206\u4E0A\u9650\uFF0C\u9632\u6B62\u6324\u5360\u5F53\u524D\u8FDB\u884C\u4E2D\u5DE5\u4F5C\u3002"
  },
  {
    key: "shadowedIndexMax",
    page: "injection",
    group: "inject",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u88AB\u538B\u7F29\u6BB5\u7D22\u5F15\u6761\u76EE\u4E0A\u9650",
    default: 60,
    min: 3,
    max: 200,
    step: 5,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 60 \u6761\uFF1A\u5B58\u50A8\u4FA7\u6C38\u4E45\u53EA\u8FFD\u52A0\uFF0C\u6CE8\u5165\u4FA7\u6709\u754C\u6E32\u67D3\u5E76\u5982\u5B9E\u62A5\u544A\u6298\u53E0\u6BB5\u6570\u3002"
  },
  {
    key: "maxReadChars",
    page: "injection",
    group: "inject",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u5355\u6B21\u6CE8\u5165\u53F0\u8D26\u5B57\u7B26\u4E0A\u9650",
    default: 6e4,
    min: 4e3,
    max: 2e5,
    step: 2e3,
    unit: "\u5B57\u7B26",
    hint: "DSH \u9ED8\u8BA4 60000 \u5B57\u7B26\uFF1A\u9632\u6B62\u6781\u7AEF\u8D85\u5927\u53F0\u8D26\u6491\u7206\u5355\u6B21\u4E0A\u4E0B\u6587\u6CE8\u5165\u3002"
  },
  {
    key: "blockHistoryMax",
    page: "injection",
    group: "weight",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u533A\u5757\u53D8\u66F4\u53F2\u6761\u76EE\u4E0A\u9650",
    default: 2e3,
    min: 50,
    max: 1e4,
    step: 50,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 2000 \u6761\uFF1A\u7528\u4E8E\u533A\u5757\u6D3B\u8DC3\u5EA6\u4E0E\u9891\u6B21\u6253\u5206\u7684\u5386\u53F2\u53D8\u66F4\u7A97\u53E3\u3002"
  },
  {
    key: "injectRecentWorkOnCompact",
    page: "injection",
    group: "inject",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u538B\u7F29/\u5F00\u5C40\u81EA\u52A8\u6CE8\u5165\u300C\u6700\u8FD1\u7684\u5DE5\u4F5C\u300D",
    default: true,
    hint: "\u4ECE L1 \u56DE\u5408\u5C0F\u7ED3\u62BD\u53D6\u6700\u8FD1\u5DE5\u4F5C\u8FDB\u5C55\u968F\u5F00\u5C40\u4E0E\u538B\u540E\u91CD\u6CE8\u63A8\u884C\u7ED9\u6A21\u578B\u3002"
  },
  {
    key: "recentWorkMaxItems",
    page: "injection",
    group: "inject",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u300C\u6700\u8FD1\u7684\u5DE5\u4F5C\u300D\u6CE8\u5165\u6761\u6570",
    default: 6,
    min: 1,
    max: 30,
    step: 1,
    unit: "\u6761",
    hint: "\u5F00\u5C40\u6216\u538B\u540E\u91CD\u6CE8\u65F6\u62BD\u53D6\u7684\u6700\u8FD1 L1 \u6761\u6570\u3002"
  },
  {
    key: "injectSettingsSnapshot",
    page: "injection",
    group: "inject",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u6CE8\u5165\u5F53\u524D\u751F\u6548\u8BBE\u7F6E\u5FEB\u7167\uFF08D208\uFF09",
    default: true,
    hint: "\u5728\u5F00\u5C40\u548C\u538B\u540E\u91CD\u6CE8\u5C3E\u90E8\u9644\u5E26\u4E00\u884C\u751F\u6548\u8BBE\u7F6E\u6458\u8981\uFF0C\u907F\u514D\u6A21\u578B\u6309\u8FC7\u65F6\u9ED8\u8BA4\u503C\u8BEF\u5224\u3002"
  },
  // ── 日志与胶囊（默认值 100% 对齐 DSH） ─────────────────────────────
  {
    key: "enableExtensions",
    page: "extensions",
    group: "extensions",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u542F\u7528\u81EA\u5B9A\u4E49\u6269\u5C55\u8BB0\u5FC6\uFF086 \u79CD\u6A21\u5F0F\uFF09",
    default: true,
    hint: "\u5F00\u542F\u540E\u652F\u6301 ledger_extension \u6302\u8F7D\u81EA\u5B9A\u4E49\u9879\u76EE\u8BB0\u5FC6\u5E76\u7EB3\u5165\u5168\u8BB0\u5FC6\u9762\u68C0\u7D22\u3002"
  },
  {
    key: "logLevels",
    page: "extensions",
    group: "logs",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "logLevels",
    label: "\u6D3B\u52A8\u65E5\u5FD7\u5404\u6863\u5F00\u5173\uFF08L0\u2013L4\uFF09",
    default: { L0: true, L1: true, L2: true, L3: false, L4: true },
    hint: "DSH \u9ED8\u8BA4 L0/L1/L2/L4 \u5F00\u3001L3 \u5173\u3002\u65E5\u5FD7\u53EA\u8FFD\u52A0\u6C38\u4E0D\u81EA\u52A8\u6CE8\u5165\u4E0A\u4E0B\u6587\u3002"
  },
  {
    key: "logDefaultLimit",
    page: "extensions",
    group: "logs",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u65E5\u5FD7\u67E5\u8BE2\u9ED8\u8BA4\u6761\u6570",
    default: 200,
    min: 10,
    max: 500,
    step: 10,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 200 \u6761\uFF1Aledger_log \u672A\u663E\u5F0F\u4F20 limit \u65F6\u7684\u9ED8\u8BA4\u8FD4\u56DE\u6761\u6570\u3002"
  },
  {
    key: "logBriefChars",
    page: "extensions",
    group: "logs",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u65E5\u5FD7\u6458\u8981\u5355\u884C\u622A\u65AD\u957F\u5EA6",
    default: 50,
    min: 30,
    max: 500,
    step: 10,
    unit: "\u5B57\u7B26",
    hint: "DSH \u9ED8\u8BA4 50 \u5B57\u7B26\uFF1A\u65E5\u5FD7\u5355\u884C\u6458\u8981\u7684\u622A\u65AD\u9608\u503C\u3002"
  },
  {
    key: "userMsgMaxChars",
    page: "extensions",
    group: "logs",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "L4 \u5355\u6761\u7528\u6237\u539F\u8BDD\u4E0A\u9650",
    default: 2e4,
    min: 200,
    max: 5e4,
    step: 500,
    unit: "\u5B57\u7B26",
    hint: "DSH \u9ED8\u8BA4 20000 \u5B57\u7B26\uFF1AL4 \u9010\u5B57\u539F\u8BDD\u5B58\u6863\u7684\u5355\u6761\u6700\u5927\u957F\u5EA6\u3002"
  },
  {
    key: "capsuleMaxChars",
    page: "extensions",
    group: "capsule",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u9010\u5B57\u80F6\u56CA\u957F\u5EA6\u4E0A\u9650",
    default: 16e3,
    min: 2e3,
    max: 6e4,
    step: 1e3,
    unit: "\u5B57\u7B26",
    hint: "DSH \u9ED8\u8BA4 16000 \u5B57\u7B26\uFF1A\u538B\u540E\u6CE8\u56DE\u7684\u9AD8\u4FDD\u771F\u80F6\u56CA\u6E32\u67D3\u5B57\u7B26\u4E0A\u9650\u3002"
  },
  {
    key: "recallMaxChars",
    page: "extensions",
    group: "capsule",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u56DE\u8BFB\u539F\u6587\u5355\u6B21\u4E0A\u9650",
    default: 24e3,
    min: 2e3,
    max: 8e4,
    step: 1e3,
    unit: "\u5B57\u7B26",
    hint: "DSH \u9ED8\u8BA4 24000 \u5B57\u7B26\uFF1Aledger_recall \u4E24\u6BB5\u5F0F\u56DE\u8BFB\u539F\u6587\u7684\u6700\u5927\u8FD4\u56DE\u5B57\u7B26\u6570\u3002"
  },
  {
    key: "capsuleUserMsgMax",
    page: "extensions",
    group: "capsule",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u80F6\u56CA\uFF1A\u7528\u6237\u539F\u8BDD\u6761\u6570",
    default: 40,
    min: 5,
    max: 120,
    step: 5,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 40 \u6761\u3002"
  },
  {
    key: "capsuleUserMsgChars",
    page: "extensions",
    group: "capsule",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u80F6\u56CA\uFF1A\u5355\u6761\u539F\u8BDD\u622A\u65AD\u957F\u5EA6",
    default: 1200,
    min: 120,
    max: 4e3,
    step: 100,
    unit: "\u5B57\u7B26",
    hint: "DSH \u9ED8\u8BA4 1200 \u5B57\u7B26\u3002"
  },
  {
    key: "capsuleErrorMax",
    page: "extensions",
    group: "capsule",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u80F6\u56CA\uFF1A\u62A5\u9519\u6761\u6570",
    default: 20,
    min: 3,
    max: 80,
    step: 2,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 20 \u6761\u3002"
  },
  {
    key: "capsuleErrorChars",
    page: "extensions",
    group: "capsule",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u80F6\u56CA\uFF1A\u5355\u6761\u62A5\u9519\u622A\u65AD\u957F\u5EA6",
    default: 300,
    min: 100,
    max: 2e3,
    step: 50,
    unit: "\u5B57\u7B26",
    hint: "DSH \u9ED8\u8BA4 300 \u5B57\u7B26\u3002"
  },
  {
    key: "capsuleArtifactMax",
    page: "extensions",
    group: "capsule",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u80F6\u56CA\uFF1A\u5668\u7269/\u53D8\u66F4\u6587\u4EF6\u6761\u6570",
    default: 60,
    min: 5,
    max: 200,
    step: 5,
    unit: "\u6761",
    hint: "DSH \u9ED8\u8BA4 60 \u6761\u3002"
  },
  {
    key: "capsuleStoreSessions",
    page: "extensions",
    group: "capsule",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "number",
    label: "\u80F6\u56CA\u843D\u76D8\u4FDD\u7559\u4F1A\u8BDD\u6570",
    default: 60,
    min: 5,
    max: 200,
    step: 5,
    unit: "\u4E2A",
    hint: "DSH \u9ED8\u8BA4 60 \u4E2A\u4F1A\u8BDD\u3002"
  },
  {
    key: "diagFile",
    page: "advanced",
    group: "diag",
    platforms: ALL_AGENT_PLATFORMS,
    kind: "boolean",
    label: "\u8F93\u51FA\u8BCA\u65AD\u65E5\u5FD7\uFF08\u6392\u67E5\u7528\uFF09",
    default: true,
    hint: "\u5F53\u524D\u73B0\u884C\u9ED8\u8BA4\u5F00\u542F\uFF1A\u8BB0\u5F55\u538B\u7F29/\u94A9\u5B50\u5224\u5B9A\u8FC7\u7A0B\u4F9B\u6392\u67E5\u3002"
  },
  // ══════════════════════════════════════════════════════════════════════
  // 二、DSH 深度 Cordis 改造专属项（仅 DSH 平台可见并生效）
  // ══════════════════════════════════════════════════════════════════════
  {
    key: "incrementalCompact",
    page: "exclusive",
    group: "dsh-compact",
    platforms: ["dsh"],
    exclusive: true,
    kind: "boolean",
    label: "\u589E\u91CF\uFF08\u5206\u6BB5\uFF09\u538B\u7F29",
    default: false,
    hint: "\u3010DSH \u4E13\u5C5E\u3011Cordis \u8FDB\u7A0B\u5185\u5206\u6BB5\u589E\u91CF\u538B\u7F29\uFF0C\u6BCF\u4E0A\u6DA8\u82E5\u5E72\u70B9\u5206\u5C42\u7B5B\u9664\u65E7\u6D88\u606F\uFF081M \u7528\u51FA 2M\uFF09\u3002"
  },
  {
    key: "deltaTriggerPoints",
    page: "exclusive",
    group: "dsh-compact",
    platforms: ["dsh"],
    exclusive: true,
    kind: "number",
    label: "\u8F7B\u63A8\uFF1A\u4E0A\u6DA8\u591A\u5C11\u70B9\u63D0\u9192\u4E00\u6B21",
    default: 20,
    min: 5,
    max: 50,
    step: 1,
    unit: "\u70B9",
    hint: "\u3010DSH \u4E13\u5C5E\u3011DSH \u9ED8\u8BA4 20 \u70B9\u3002"
  },
  {
    key: "deltaRemovePoints",
    page: "exclusive",
    group: "dsh-compact",
    platforms: ["dsh"],
    exclusive: true,
    kind: "number",
    label: "\u5355\u6B21\u53EF\u538B\u7F29\u7684\u70B9\u6570\u4E0A\u9650",
    default: 30,
    min: 5,
    max: 60,
    step: 1,
    unit: "\u70B9",
    hint: "\u3010DSH \u4E13\u5C5E\u3011DSH \u9ED8\u8BA4 30 \u70B9\u3002"
  },
  {
    key: "minCompressPoints",
    page: "exclusive",
    group: "dsh-compact",
    platforms: ["dsh"],
    exclusive: true,
    kind: "number",
    label: "\u538B\u7F29\u7684\u6700\u5C0F\u4F53\u91CF\u95E8\u69DB",
    default: 1,
    min: 1,
    max: 30,
    step: 1,
    unit: "\u70B9",
    hint: "\u3010DSH \u4E13\u5C5E\u3011DSH \u9ED8\u8BA4 1 \u70B9\u3002"
  },
  {
    key: "midTurnCompact",
    page: "exclusive",
    group: "dsh-compact",
    platforms: ["dsh"],
    exclusive: true,
    kind: "boolean",
    label: "\u957F\u56DE\u5408\u4E2D\u9014\u81EA\u52A8\u538B\u7F29\uFF08\u56DE\u5408\u5185\uFF09",
    default: true,
    hint: "\u3010DSH \u4E13\u5C5E\u3011\u5F53\u524D\u73B0\u884C\u9ED8\u8BA4\u5F00\u542F\uFF1A\u957F\u56DE\u5408\u4E2D\u9014\u65E0\u9700\u7B49\u5F85\u56DE\u5408\u7ED3\u675F\u5373\u53EF\u539F\u5730\u89E6\u53D1 Cordis \u538B\u7F29\u3002"
  },
  {
    key: "turnEndOffer",
    page: "exclusive",
    group: "dsh-ui",
    platforms: ["dsh"],
    exclusive: true,
    kind: "boolean",
    label: "\u56DE\u5408\u672B\u5F39\u51FA\u56DB\u9009\u4E00\u4EA4\u4E92\u5361\u7247",
    default: false,
    hint: "\u3010DSH \u4E13\u5C5E\u3011DSH \u9ED8\u8BA4\u5173\u95ED\uFF1A\u901A\u8FC7 Cordis \u4EA4\u4E92\u5361\u7247\u5728\u56DE\u5408\u672B\u5F39\u51FA\u8BB0\u53F0\u8D26/\u538B\u7F29/\u4EA4\u63A5\u9009\u9879\u3002"
  },
  {
    key: "turnEndPull",
    page: "exclusive",
    group: "dsh-ui",
    platforms: ["dsh"],
    exclusive: true,
    kind: "number",
    label: "\u56DE\u5408\u672B\u4E49\u52A1\u68C0\u67E5\u5524\u9192\u6B21\u6570 (steer)",
    default: 1,
    min: 0,
    max: 5,
    step: 1,
    unit: "\u6B21",
    hint: "\u3010DSH \u4E13\u5C5E\u3011DSH \u9ED8\u8BA4 1 \u6B21\uFF080 = \u4E0D\u5524\u9192\uFF09\uFF1A\u901A\u8FC7 Cordis steer \u5728\u56DE\u5408\u672B\u8FFD\u56DE\u6F0F\u843D\u76D8\u53F0\u8D26\u3002"
  },
  {
    key: "dshDaemonBridgeSync",
    page: "exclusive",
    group: "dsh-daemon",
    platforms: ["dsh"],
    exclusive: true,
    kind: "boolean",
    label: "\u5F02\u6B65\u540C\u6B65\u6D3B\u8DC3\u9879\u76EE\u81F3\u672C\u5730 Daemon",
    default: true,
    hint: "\u3010DSH \u4E13\u5C5E\u3011\u8282\u6D41\uFF08>=3s\uFF09\u5F02\u6B65\u540C\u6B65\u9879\u76EE\u6CE8\u518C\u8868\u7ED9\u8BB0\u5FC6\u67A2\u7EBD\uFF0C\u79BB\u7EBF\u9759\u9ED8\u964D\u7EA7\u3001\u96F6\u963B\u585E\u3002"
  },
  // ══════════════════════════════════════════════════════════════════════
  // 三、Antigravity（Hook 注入 + 外部压缩器）专属项
  // ══════════════════════════════════════════════════════════════════════
  {
    key: "compactionLimitTokens",
    page: "exclusive",
    group: "agy-hook",
    platforms: ["antigravity"],
    exclusive: true,
    kind: "number",
    label: "\u5BA2\u6237\u7AEF\u5B98\u65B9\u538B\u7F29\u7EBF Token \u4E0A\u9650\uFF080 = \u81EA\u52A8\u63A2\u6D4B\uFF09",
    default: 0,
    min: 0,
    max: 2e6,
    step: 1e4,
    unit: "tok",
    hint: "\u3010Antigravity \u4E13\u5C5E\u30110 \u8868\u793A\u81EA\u52A8\u4ECE transcript \u5B9E\u6D4B\u538B\u7F29\u7EBF\u4E0E\u8865\u4E01\u6E05\u5355\u52A8\u6001\u63A2\u6D4B\uFF1B\u4E5F\u53EF\u624B\u52A8\u586B\u56FA\u5B9A\u503C\u3002"
  },
  {
    key: "estimatedContextChars",
    page: "exclusive",
    group: "agy-hook",
    platforms: ["antigravity"],
    exclusive: true,
    kind: "number",
    label: "\u515C\u5E95\u4E0A\u4E0B\u6587\u4F30\u7B97\u5B57\u7B26\u57FA\u7EBF",
    default: 4e5,
    min: 5e4,
    max: 4e6,
    step: 5e4,
    unit: "\u5B57\u7B26",
    hint: "\u3010Antigravity \u4E13\u5C5E\u3011\u5F53\u4F1A\u8BDD\u65E5\u5FD7\u5C1A\u65E0\u7CBE\u786E Token \u7528\u91CF\u65F6\uFF0C\u7528\u4E8E\u4F30\u7B97\u6C34\u4F4D\u7684\u5B57\u7B26\u57FA\u7EBF\u3002"
  },
  {
    key: "reinjectMaxChars",
    page: "exclusive",
    group: "agy-hook",
    platforms: ["antigravity"],
    exclusive: true,
    kind: "number",
    label: "\u538B\u7F29\u540E\u91CD\u6CE8\u603B\u5B57\u7B26\u4E0A\u9650\uFF080 = \u6309\u7A97\u53E3\u81EA\u9002\u5E94\uFF09",
    default: 0,
    min: 0,
    max: 6e4,
    step: 1e3,
    unit: "\u5B57\u7B26",
    hint: "\u3010Antigravity \u4E13\u5C5E\u30110 \u65F6\u6309\u538B\u7F29\u7EBF\u81EA\u9002\u5E94\uFF08256k \u9650 6k\u3001512k \u9650 10k\u3001734k \u9650 14k\uFF09\u3002"
  },
  {
    key: "stopRecoveryGate",
    page: "exclusive",
    group: "agy-hook",
    platforms: ["antigravity", "codex", "pi", "opencode"],
    exclusive: true,
    kind: "boolean",
    label: "\u56DE\u5408\u6536\u5C3E\u9632\u6F0F\u8FFD\u56DE",
    default: true,
    hint: "\u672C\u56DE\u5408\u6539\u8FC7\u4EE3\u7801\u6587\u4EF6\u5374\u672A\u843D\u76D8\u53F0\u8D26\u65F6\uFF0C\u4F7F\u7528\u5BBF\u4E3B\u7684 Stop \u6216 Pi \u6536\u5C3E\u4E8B\u4EF6\u63D0\u9192\u8865\u8BB0\u3002"
  },
  {
    key: "enableTailFocus",
    page: "exclusive",
    group: "tail-focus",
    platforms: ["antigravity", "codex", "pi", "opencode"],
    exclusive: true,
    kind: "choice",
    label: "\u538B\u540E\u672B\u5C3E\u7126\u70B9\u9632\u5931\u5FC6\u5DE5\u5177\u7BB1\uFF08tail-focus\uFF09",
    default: "on",
    options: [
      { value: "on", label: "\u5F00\u542F\uFF08\u672B\u5C3E 16% / 48% \u9EC4\u91D1\u9884\u7559 + \u56DB\u95EE\u4E0D\u6253\u65AD\uFF09" },
      { value: "auto", label: "\u6309\u5E73\u53F0\u81EA\u52A8" },
      { value: "off", label: "\u5173\u95ED" }
    ],
    hint: "\u3010\u9ED1\u76D2\u538B\u7F29\u5BBF\u4E3B\u4E13\u5C5E\u3011\u4E13\u6CBB\u5BBF\u4E3B\u9ED1\u76D2\u6458\u8981\u5BFC\u81F4\u7684\u538B\u540E\u7126\u70B9\u504F\u79FB\u4E0E\u5931\u5FC6\uFF1BDSH \u539F\u751F\u4E0D\u9700\u8981\u6B64\u9879\u3002"
  },
  {
    key: "agyExternalCompactor",
    page: "exclusive",
    group: "agy-hook",
    platforms: ["antigravity"],
    exclusive: true,
    kind: "boolean",
    label: "\u542F\u7528\u5916\u90E8\u9AD8\u4FDD\u771F\u63A5\u529B\u538B\u7F29\u5668",
    default: true,
    hint: "\u3010Antigravity \u4E13\u5C5E\u3011\u652F\u6301\u901A\u8FC7\u5B98\u65B9 ConversationService \u8DE8\u4F1A\u8BDD\u65E0\u635F\u63A5\u529B\u6216 /compact \u4F34\u751F\u805A\u7126\u3002"
  },
  // ══════════════════════════════════════════════════════════════════════
  // 四、Codex CLI 专属项
  // ══════════════════════════════════════════════════════════════════════
  {
    key: "codexBlockPrinciplesExit2",
    page: "exclusive",
    group: "codex-hook",
    platforms: ["codex"],
    exclusive: true,
    kind: "boolean",
    label: "PreToolUse \u7269\u7406\u963B\u65AD\u5199 PRINCIPLES.md (exit code 2)",
    default: true,
    hint: "\u3010Codex \u4E13\u5C5E\u3011\u68C0\u6D4B\u5230\u6539\u5199 PRINCIPLES.md \u65F6\u8F93\u51FA stderr \u5E76\u4EE5\u9000\u51FA\u7801 2 \u5F3A\u5236\u963B\u65AD\u3002"
  },
  {
    key: "codexPreCompactSolidify",
    page: "exclusive",
    group: "codex-hook",
    platforms: ["codex"],
    exclusive: true,
    kind: "boolean",
    label: "PreCompact \u538B\u7F29\u524D\u81EA\u52A8\u56FA\u5316\u9010\u5B57\u80F6\u56CA",
    default: true,
    hint: "\u3010Codex \u4E13\u5C5E\u3011\u5728 Codex \u89E6\u53D1\u538B\u7F29\u524D\u9884\u5B58\u9010\u5B57\u80F6\u56CA\uFF1B\u53EA\u6709\u786E\u8BA4\u538B\u7F29\u5B8C\u6210\u540E\u624D\u63A8\u8FDB\u5468\u671F\u3002"
  },
  {
    key: "codexPostCompactReinject",
    page: "exclusive",
    group: "codex-hook",
    platforms: ["codex"],
    exclusive: true,
    kind: "boolean",
    label: "PostCompact \u538B\u7F29\u540E\u81EA\u52A8\u9AD8\u4FDD\u771F\u91CD\u6CE8",
    default: true,
    hint: "\u3010Codex \u4E13\u5C5E\u3011PostCompact \u53EA\u767B\u8BB0\u5F85\u6062\u590D\uFF1B\u5728 SessionStart(compact) \u6216\u540E\u7EED\u53EF\u6CE8\u5165\u4E8B\u4EF6\u91CD\u6CE8\u53F0\u8D26\u4E0E\u53EF\u7528\u80F6\u56CA\u3002"
  },
  // ══════════════════════════════════════════════════════════════════════
  // 五、Pi Coding Agent 专属项
  // ══════════════════════════════════════════════════════════════════════
  {
    key: "piBlockPrinciplesToolCall",
    page: "exclusive",
    group: "pi-ext",
    platforms: ["pi"],
    exclusive: true,
    kind: "boolean",
    label: "tool_call \u7269\u7406\u963B\u65AD\u5199 PRINCIPLES.md",
    default: true,
    hint: "\u3010Pi \u4E13\u5C5E\u3011\u5728 Pi \u8FDB\u7A0B\u5185\u6269\u5C55\u62E6\u622A write/edit/ledger_write \u7BE1\u6539\u6839\u672C\u539F\u5219\u3002"
  },
  {
    key: "piSyncSessionOnStart",
    page: "exclusive",
    group: "pi-ext",
    platforms: ["pi"],
    exclusive: true,
    kind: "boolean",
    label: "session_start \u81EA\u52A8\u540C\u6B65\u9879\u76EE\u5230\u8BB0\u5FC6\u67A2\u7EBD",
    default: true,
    hint: "\u3010Pi \u4E13\u5C5E\u3011\u5F00\u5C40\u81EA\u52A8\u540C\u6B65\u5F53\u524D\u9879\u76EE\u76EE\u5F55\u5230 ~/.ledger-memory/ \u5E76\u901A\u77E5\u672C\u5730 Daemon\u3002"
  },
  {
    key: "piRegisterSlashLedger",
    page: "exclusive",
    group: "pi-ext",
    platforms: ["pi"],
    exclusive: true,
    kind: "boolean",
    label: "\u6CE8\u518C\u539F\u751F /ledger \u659C\u6760\u547D\u4EE4",
    default: true,
    hint: "\u3010Pi \u4E13\u5C5E\u3011\u5728 Pi TUI \u4E2D\u63D0\u4F9B /ledger \u72B6\u6001\u901F\u89C8\u4E0E\u8BB0\u5FC6\u67A2\u7EBD\u5F15\u5BFC\u547D\u4EE4\u3002"
  },
  // ══════════════════════════════════════════════════════════════════════
  // 六、OpenCode 专属项（Phase 2 预留）
  // ══════════════════════════════════════════════════════════════════════
  {
    key: "opencodeToolExecuteGuard",
    page: "exclusive",
    group: "opencode-ext",
    platforms: ["opencode"],
    exclusive: true,
    kind: "boolean",
    label: "tool.execute.before \u539F\u5219\u7269\u7406\u9632\u7EBF",
    default: true,
    hint: "\u3010OpenCode \u4E13\u5C5E\u3011\u5728 JS \u63D2\u4EF6\u94A9\u5B50\u4E2D\u62E6\u622A\u5199 PRINCIPLES.md\u3002"
  },
  // ══════════════════════════════════════════════════════════════════════
  // 七、记忆枢纽 · 本地 Daemon 公共基础设施项
  // ══════════════════════════════════════════════════════════════════════
  {
    key: "daemonPort",
    page: "exclusive",
    group: "daemon",
    platforms: ["daemon"],
    exclusive: true,
    kind: "number",
    label: "\u672C\u5730 Daemon \u4F18\u5148\u76D1\u542C\u7AEF\u53E3",
    default: 39471,
    min: 1024,
    max: 65500,
    step: 1,
    hint: "\u4EC5\u7ED1\u5B9A 127.0.0.1\uFF0C\u51B2\u7A81\u81EA\u52A8\u987A\u5EF6\u5E76\u5199\u5165 ~/.ledger-memory/daemon.json\u3002"
  },
  {
    key: "daemonIdleExitMinutes",
    page: "exclusive",
    group: "daemon",
    platforms: ["daemon"],
    exclusive: true,
    kind: "number",
    label: "Daemon \u7A7A\u95F2\u81EA\u52A8\u9000\u51FA\u65F6\u957F",
    default: 0,
    min: 0,
    max: 1440,
    step: 5,
    unit: "\u5206\u949F",
    hint: "0 \u8868\u793A\u540E\u53F0\u5E38\u9A7B\u4E0D\u81EA\u52A8\u9000\u51FA\uFF1B\u5927\u4E8E 0 \u65F6\u65E0\u8BF7\u6C42\u6EE1\u6307\u5B9A\u5206\u949F\u81EA\u52A8\u9000\u51FA\u3002"
  }
];
function settingsDirPath() {
  const dir = path8.join(getPluginDataDir(), "settings");
  ensureDir(dir);
  return dir;
}
function legacyGlobalSettingsPath() {
  return path8.join(getPluginDataDir(), "panel-settings.json");
}
function platformSettingsFilePath(platform = "antigravity") {
  const safe = String(platform || "antigravity").toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return path8.join(settingsDirPath(), `${safe || "antigravity"}.json`);
}
function getBroadcastPath(platform = null) {
  if (!platform) return path8.join(getPluginDataDir(), "settings-broadcast.json");
  const safe = String(platform).toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return path8.join(settingsDirPath(), `broadcast-${safe}.json`);
}
function getSettingSpecsForPlatform(platform = "dsh") {
  const p = String(platform || "dsh").toLowerCase();
  return SETTING_SPECS.filter((s) => Array.isArray(s.platforms) && s.platforms.includes(p));
}
function normalizePressureTiers(rawVal, fallback = [0.3, 0.5, 0.7]) {
  let list = [];
  if (Array.isArray(rawVal)) {
    list = rawVal.map((x) => Number(x));
  } else if (typeof rawVal === "string") {
    list = rawVal.split(/[,，\s/]+/).map((s) => s.trim()).filter(Boolean).map((s) => s.endsWith("%") ? Number(s.slice(0, -1)) / 100 : Number(s));
  } else {
    return [...fallback];
  }
  const clean = Array.from(
    new Set(
      list.filter((n) => Number.isFinite(n) && n > 0 && n <= 0.98).map((n) => n > 1 && n <= 98 ? Number((n / 100).toFixed(2)) : Number(n.toFixed(2)))
    )
  ).sort((a, b) => a - b);
  return clean.length > 0 ? clean.slice(0, 6) : [...fallback];
}
function defaultValueOf(spec, platform = null) {
  const p = platform ? String(platform).toLowerCase() : null;
  const ov = p && PLATFORM_DEFAULT_OVERRIDES[p] && spec.key in PLATFORM_DEFAULT_OVERRIDES[p] ? PLATFORM_DEFAULT_OVERRIDES[p][spec.key] : spec.default;
  if (Array.isArray(ov)) return [...ov];
  if (typeof ov === "object" && ov !== null) return { ...ov };
  return ov;
}
function getDefaultSettings(platform = null) {
  const specs = platform ? getSettingSpecsForPlatform(platform) : SETTING_SPECS;
  const out = {};
  for (const spec of specs) {
    out[spec.key] = defaultValueOf(spec, platform);
  }
  return out;
}
function migrateLegacySettingsInput(raw = {}) {
  const src = raw && typeof raw === "object" ? { ...raw } : {};
  for (const [oldKey, newKey] of Object.entries(LEGACY_KEY_ALIASES)) {
    if (oldKey in src && !(newKey in src)) {
      src[newKey] = src[oldKey];
    }
  }
  if (!("pressureTiers" in src) && ("pressureTier1" in src || "pressureTier2" in src || "pressureTier3" in src)) {
    const arr = [src.pressureTier1, src.pressureTier2, src.pressureTier3].filter((v) => v !== void 0 && v !== null);
    if (arr.length > 0) src.pressureTiers = arr;
  }
  if (typeof src.turnEndPull === "boolean") {
    src.turnEndPull = src.turnEndPull ? 1 : 0;
  }
  return src;
}
function normalizeSettings(raw = {}, platform = null) {
  const specs = platform ? getSettingSpecsForPlatform(platform) : SETTING_SPECS;
  const src = migrateLegacySettingsInput(raw);
  const out = {};
  for (const spec of specs) {
    const val = src[spec.key];
    const defVal = defaultValueOf(spec, platform);
    if (val === void 0 || val === null) {
      out[spec.key] = defVal;
      continue;
    }
    if (spec.kind === "boolean") {
      out[spec.key] = Boolean(val);
    } else if (spec.kind === "number") {
      const n = Number(val);
      if (!Number.isFinite(n)) {
        out[spec.key] = defVal;
      } else {
        const min = Number.isFinite(spec.min) ? spec.min : -Infinity;
        const max = Number.isFinite(spec.max) ? spec.max : Infinity;
        out[spec.key] = Math.min(max, Math.max(min, n));
      }
    } else if (spec.kind === "choice") {
      const allowed = (spec.options || []).map((o) => o.value);
      out[spec.key] = allowed.includes(val) ? val : defVal;
    } else if (spec.kind === "tiers") {
      out[spec.key] = normalizePressureTiers(val, defVal);
    } else if (spec.kind === "logLevels") {
      const base = { ...defVal };
      if (val && typeof val === "object") {
        for (const lv of ["L0", "L1", "L2", "L3", "L4"]) {
          if (lv in val) base[lv] = Boolean(val[lv]);
        }
      }
      out[spec.key] = base;
    } else {
      out[spec.key] = val;
    }
  }
  return out;
}
function formatSettingValue(spec, value) {
  if (spec.kind === "boolean") return value ? "\u5F00\u542F" : "\u5173\u95ED";
  if (spec.kind === "choice" && Array.isArray(spec.options)) {
    return spec.options.find((o) => o.value === value)?.label || String(value);
  }
  if (spec.kind === "logLevels" && value && typeof value === "object") {
    return Object.entries(value).filter(([, on]) => Boolean(on)).map(([k]) => k).join("/") || "\u5168\u5173";
  }
  if (spec.kind === "tiers" && Array.isArray(value)) {
    return value.map((v) => `${Math.round(Number(v) * 100)}%`).join(" / ");
  }
  return spec.unit ? `${value}${spec.unit}` : String(value);
}
function diffSettings(prev, next, platform = null) {
  const specs = platform ? getSettingSpecsForPlatform(platform) : SETTING_SPECS;
  const changes = [];
  for (const spec of specs) {
    const a = prev?.[spec.key];
    const b = next?.[spec.key];
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      changes.push({
        key: spec.key,
        label: spec.label,
        from: formatSettingValue(spec, a),
        to: formatSettingValue(spec, b)
      });
    }
  }
  return changes;
}
function getSettingsBroadcast(platform = null) {
  return readJsonSafe(getBroadcastPath(platform), {
    seq: 0,
    platform: platform || "global",
    updatedAt: null,
    changes: [],
    forced: false
  });
}
function broadcastSettingsToAll(changes = [], forced = true, platform = null) {
  const cur = getSettingsBroadcast(platform);
  const next = {
    seq: (Number(cur.seq) || 0) + 1,
    platform: platform || "global",
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    changes: Array.isArray(changes) ? changes : [],
    forced: Boolean(forced)
  };
  writeJsonAtomic(getBroadcastPath(platform), next);
  return next;
}
function loadPlatformSettings(platform = "antigravity") {
  const p = String(platform || "antigravity").toLowerCase();
  const perFile = platformSettingsFilePath(p);
  const saved = readJsonSafe(perFile, null);
  if (saved) return normalizeSettings(saved, p);
  const legacy = readJsonSafe(legacyGlobalSettingsPath(), {});
  return normalizeSettings(legacy, p);
}
function savePlatformSettings(platform = "antigravity", patch = {}) {
  const p = String(platform || "antigravity").toLowerCase();
  const current = loadPlatformSettings(p);
  const migratedPatch = migrateLegacySettingsInput(patch);
  const merged = normalizeSettings({ ...current, ...migratedPatch }, p);
  const changes = diffSettings(current, merged, p);
  writeJsonAtomic(platformSettingsFilePath(p), {
    ...merged,
    _platform: p,
    _updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  if (changes.length > 0) {
    broadcastSettingsToAll(changes, false, p);
  }
  return merged;
}
function resetPlatformSettings(platform = "antigravity") {
  const p = String(platform || "antigravity").toLowerCase();
  const defaults = getDefaultSettings(p);
  writeJsonAtomic(platformSettingsFilePath(p), {
    ...defaults,
    _platform: p,
    _updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  broadcastSettingsToAll([], true, p);
  return defaults;
}
function loadPanelSettings(platform = null) {
  if (platform) return loadPlatformSettings(platform);
  const daemonSaved = readJsonSafe(platformSettingsFilePath("daemon"), {});
  const agySaved = readJsonSafe(platformSettingsFilePath("antigravity"), null);
  const legacy = readJsonSafe(legacyGlobalSettingsPath(), {});
  return normalizeSettings({ ...legacy, ...agySaved || {}, ...daemonSaved });
}
function savePanelSettings(patch = {}, platform = null) {
  if (platform) return savePlatformSettings(platform, patch);
  const current = loadPanelSettings();
  const migratedPatch = migrateLegacySettingsInput(patch);
  const merged = normalizeSettings({ ...current, ...migratedPatch });
  const changes = diffSettings(current, merged);
  writeJsonAtomic(legacyGlobalSettingsPath(), {
    ...merged,
    _updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  if (changes.length > 0) {
    broadcastSettingsToAll(changes, false);
  }
  return merged;
}
function resolveEffectiveSettings(manifest = null, panelSettings = null, platform = null) {
  const panel = panelSettings ? normalizeSettings(panelSettings, platform) : platform ? loadPlatformSettings(platform) : loadPanelSettings();
  if (!manifest || panel.settingPrecedence === PRECEDENCE_PANEL) {
    return panel;
  }
  const effective = { ...panel };
  for (const key of PROJECT_SCOPED_KEYS) {
    if (key in manifest && manifest[key] !== void 0) {
      effective[key] = manifest[key];
    }
  }
  return normalizeSettings(effective, platform);
}

// packages/core/src/logs-capsule.js
import fs8 from "node:fs";
import os2 from "node:os";
import path9 from "node:path";
var LOG_LEVELS = ["L0", "L1", "L2", "L3", "L4"];
var LOG_LEVEL_FILES = {
  L0: "L0-milestones.md",
  L0_AUDIT: "L0-ledger-changes.md",
  L1: "L1-turns.md",
  L2: "L2-files.md",
  L3: "L3-tools.md",
  L4: "L4-user-messages.md"
};
var LOG_VIEWS = {
  audit: { level: "L0", filePrefix: "L0-ledger-changes" },
  milestones: { level: "L0", filePrefix: "L0-milestones" },
  turns: { level: "L1", filePrefix: "L1-turns" },
  files: { level: "L2", filePrefix: "L2-files" },
  tools: { level: "L3", filePrefix: "L3-tools" },
  users: { level: "L4", filePrefix: "L4-user-messages" }
};
var LOG_HEADERS = {
  L0: "# L0 \u91CC\u7A0B\u7891\u4E0E\u80F6\u56CA\u4E8B\u4EF6 \xB7 _ledger-log\n",
  L0_AUDIT: "# L0 \u53F0\u8D26\u53D8\u66F4\u5BA1\u8BA1 \xB7 _ledger-log\n",
  L1: "# L1 \u56DE\u5408\u6458\u8981 \xB7 _ledger-log\n",
  L2: "# L2 \u6587\u4EF6\u6D41\u5411 \xB7 _ledger-log\n",
  L3: "# L3 \u5DE5\u5177\u8C03\u7528\u6D41\u6C34 \xB7 _ledger-log\n",
  L4: "# L4 \u4F7F\u7528\u8005\u539F\u8BDD \xB7 _ledger-log\n"
};
var LOG_SHARD_MAX_BYTES = 128 * 1024;
var LOG_SHARD_MAX_COUNT = 99;
var LOG_ENTRY_RE = /^-\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\s+(?:\(([^)]*)\)\s*)?(.*)$/;
function shardFileName(base, n) {
  if (n <= 1) return base;
  const idx = base.lastIndexOf(".");
  const pad = String(n).padStart(3, "0");
  return idx === -1 ? `${base}-${pad}` : `${base.slice(0, idx)}-${pad}${base.slice(idx)}`;
}
function flattenOneLine(text, maxChars = 0) {
  const flat = String(text ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n/g, "\\n").trim();
  if (maxChars > 0 && flat.length > maxChars) {
    return flat.slice(0, maxChars - 1) + "\u2026";
  }
  return flat;
}
function resolveLogTargetFile(logDir, fileKey, now, weekMode = "month") {
  const period = getArchiveSubdir(now, weekMode);
  const periodDir = path9.join(logDir, period);
  ensureDir(periodDir);
  const base = LOG_LEVEL_FILES[fileKey] || LOG_LEVEL_FILES.L0;
  for (let n = 1; n <= LOG_SHARD_MAX_COUNT; n++) {
    const abs = path9.join(periodDir, shardFileName(base, n));
    let size = 0;
    try {
      size = fs8.statSync(abs).size;
    } catch {
      size = 0;
    }
    if (size < LOG_SHARD_MAX_BYTES) return abs;
  }
  return path9.join(periodDir, shardFileName(base, LOG_SHARD_MAX_COUNT));
}
function formatDshLogLine(level, timeStr, record = {}, settings = {}) {
  const shortSid = String(record.conversationId || "").replace(/^(antigravity|codex|pi|opencode|dsh):/, "").slice(0, 8);
  const platform = String(record.platform || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  const eventTag = (kind) => [kind, platform, shortSid].filter(Boolean).join(":");
  const briefMax = Number(settings?.logBriefChars) || 160;
  const userMax = Number(settings?.userMsgMaxChars) || 2e3;
  if (level === "L1") {
    const parts = [flattenOneLine(record.summary || "")];
    if (Array.isArray(record.files) && record.files.length > 0) {
      parts.push(`\u6539\u4E86\uFF1A${record.files.map((f) => flattenOneLine(f)).join(" \xB7 ")}`);
    }
    if (record.nextStep) parts.push(`\u4E0B\u4E00\u6B65\uFF1A${flattenOneLine(record.nextStep)}`);
    const kindTag = shortSid ? `L1:${shortSid}` : "L1";
    return `- ${timeStr} (${kindTag}) ${parts.filter(Boolean).join(" \uFF5C ")}`;
  }
  if (level === "L4") {
    const tag2 = eventTag("user");
    return `- ${timeStr} (${tag2}) ${flattenOneLine(record.userInput || record.text || "", userMax)}`;
  }
  if (level === "L2") {
    const op = record.op || "access";
    const tag2 = eventTag(op);
    return `- ${timeStr} (${tag2}) ${flattenOneLine(`${record.file || ""} [${record.tool || ""}]`, briefMax)}`;
  }
  if (level === "L3") {
    const tag2 = eventTag("tool");
    const errPart = record.error ? ` [ERR: ${record.error}]` : "";
    return `- ${timeStr} (${tag2}) ${flattenOneLine(`${record.tool || ""}${errPart}`, briefMax)}`;
  }
  const act = record.action || "L0";
  const tag = shortSid ? `${act}:${shortSid}` : act;
  const body = record.summary ? `${flattenOneLine(record.summary)}${record.revision ? ` (rev ${record.revision})` : ""}` : flattenOneLine(JSON.stringify(record));
  return `- ${timeStr} (${tag}) ${body}`;
}
function parseDshLogLine(level, rawLine, sourceFile = "") {
  const m = LOG_ENTRY_RE.exec(rawLine);
  if (!m) return null;
  const time = m[1];
  const kind = (m[2] || "").trim();
  const text = (m[3] || "").trim();
  const ts = Date.parse(time.replace(" ", "T")) || 0;
  const sidMatch = kind.match(/:([A-Za-z0-9_-]+)$/);
  const conversationId = sidMatch ? sidMatch[1] : void 0;
  const platform = kind.match(/:(antigravity|codex|pi|opencode|dsh):[^:]+$/)?.[1];
  let summary = text;
  let nextStep = "";
  if (level === "L1") {
    const nextMatch = text.match(/[｜|]\s*下一步[：:]\s*([^｜|]+)$/);
    if (nextMatch) {
      nextStep = nextMatch[1].trim();
      summary = text.slice(0, nextMatch.index).trim();
    }
  }
  const subKind = sourceFile.toLowerCase().includes("ledger-changes") ? "audit" : level === "L0" ? "milestone" : void 0;
  return { ts, time, level, subKind, kind, conversationId, platform, text, summary, nextStep, raw: rawLine };
}
function isAuditL0Action(record = {}) {
  if (record.audit === true) return true;
  const act = String(record.action || "").toLowerCase();
  return act.startsWith("ledger_write") || act.startsWith("ledger_archive") || act.startsWith("ledger_handoff") || act.startsWith("ledger_triage") || act.startsWith("principles_") || act.startsWith("card_");
}
function appendActivityLog(projectRoot, level, record = {}) {
  try {
    if (!LOG_LEVELS.includes(level)) return { ok: false, skipped: "invalid_level" };
    const manifest = readManifest(projectRoot);
    if (!manifest) return { ok: false, skipped: "no_manifest" };
    const settings = resolveEffectiveSettings(manifest, null, record.platform);
    if (!settings.logLevels?.[level]) return { ok: true, skipped: "level_disabled" };
    const paths = resolveProjectPaths(projectRoot, manifest);
    ensureDir(paths.logDir);
    const now = /* @__PURE__ */ new Date();
    const timeStr = formatLocalTime(now, true);
    const fileKey = level === "L0" && isAuditL0Action(record) ? "L0_AUDIT" : level;
    const filePath = resolveLogTargetFile(paths.logDir, fileKey, now, manifest.archiveWeekMode || "month");
    const line = formatDshLogLine(level, timeStr, record, settings);
    const needsHeader = !fs8.existsSync(filePath) || fs8.statSync(filePath).size === 0;
    const prefix = needsHeader ? LOG_HEADERS[fileKey] || "" : "";
    fs8.appendFileSync(filePath, `${prefix}${line}
`, "utf8");
    const entry = {
      ts: now.getTime(),
      time: timeStr,
      level,
      subKind: fileKey === "L0_AUDIT" ? "audit" : void 0,
      ...record,
      line
    };
    return { ok: true, filePath, entry };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}
function appendAuditLog(projectRoot, record = {}) {
  return appendActivityLog(projectRoot, "L0", { ...record, audit: true });
}
function collectLogFilesRecursive(dir, targetLevels, filePrefixFilter = null) {
  const out = [];
  function walk(d) {
    let entries;
    try {
      entries = fs8.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path9.join(d, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "capsules") continue;
        walk(full);
      } else if (ent.isFile()) {
        const m = /^(L[0-4])-.*\.(md|jsonl)$/i.exec(ent.name);
        if (m && targetLevels.includes(m[1].toUpperCase())) {
          if (filePrefixFilter && !ent.name.toLowerCase().startsWith(filePrefixFilter.toLowerCase())) {
            continue;
          }
          out.push({ abs: full, name: ent.name, level: m[1].toUpperCase(), ext: m[2].toLowerCase() });
        }
      }
    }
  }
  walk(dir);
  out.sort((a, b) => b.abs.localeCompare(a.abs));
  return out;
}
function queryActivityLogs(projectRoot, { level = "all", view = null, limit = null, cursor = 0, query = "", conversationId = null } = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return { ok: false, items: [], error: "\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002" };
  const paths = resolveProjectPaths(projectRoot, manifest);
  const settings = resolveEffectiveSettings(manifest);
  if (!fs8.existsSync(paths.logDir)) {
    return { ok: true, count: 0, totalMatched: 0, items: [], nextCursor: null, hasMore: false };
  }
  let targetLevels = level === "all" ? LOG_LEVELS : [String(level).toUpperCase()];
  let filePrefixFilter = null;
  if (view && LOG_VIEWS[view]) {
    targetLevels = [LOG_VIEWS[view].level];
    filePrefixFilter = LOG_VIEWS[view].filePrefix;
  }
  const files = collectLogFilesRecursive(paths.logDir, targetLevels, filePrefixFilter);
  const items = [];
  const q = String(query || "").trim().toLowerCase();
  const platform = String(conversationId || "").match(/^(antigravity|codex|pi|opencode|dsh):/)?.[1];
  const shortCid = conversationId ? String(conversationId).slice(platform ? platform.length + 1 : 0).slice(0, 8) : null;
  const defaultLimit = Number(settings.logDefaultLimit) || 30;
  const pageSize = Math.max(1, Math.min(200, Number(limit) || defaultLimit));
  const offset = Math.max(0, Number(cursor) || 0);
  const scanCap = Math.min(4e3, offset + pageSize * 3 + 200);
  for (const file of files) {
    const lines = fs8.readFileSync(file.abs, "utf8").split(/\r?\n/).filter(Boolean).reverse();
    for (const line of lines) {
      let obj = null;
      if (file.ext === "jsonl") {
        try {
          obj = JSON.parse(line);
        } catch {
          continue;
        }
      } else {
        if (!line.startsWith("- ")) continue;
        obj = parseDshLogLine(file.level, line, file.name);
      }
      if (!obj) continue;
      if (platform && obj.platform && platform !== obj.platform) continue;
      if (conversationId && obj.conversationId) {
        if (obj.conversationId !== conversationId && obj.conversationId !== shortCid) continue;
      }
      if (q && !JSON.stringify(obj).toLowerCase().includes(q)) continue;
      items.push(obj);
      if (items.length >= scanCap) break;
    }
    if (items.length >= scanCap) break;
  }
  items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const sliced = items.slice(offset, offset + pageSize);
  const hasMore = offset + sliced.length < items.length;
  const nextCursor = hasMore ? offset + sliced.length : null;
  return {
    ok: true,
    view: view || null,
    level: view ? LOG_VIEWS[view]?.level : level,
    count: sliced.length,
    totalMatched: items.length,
    cursor: offset,
    nextCursor,
    hasMore,
    items: sliced
  };
}
function writeTurnSummaryL1(projectRoot, { summary, nextStep = "", conversationId = "unknown", files = [] }) {
  return appendActivityLog(projectRoot, "L1", {
    conversationId,
    summary: String(summary || "").trim(),
    nextStep: String(nextStep || "").trim(),
    files: Array.isArray(files) ? files : []
  });
}
function renderRecentWorkSection(projectRoot, maxItems = 6) {
  const res = queryActivityLogs(projectRoot, { level: "L1", limit: maxItems });
  if (!res.ok || res.items.length === 0) return "";
  const now = Date.now();
  const lines = [
    "### \u6700\u8FD1\u7684\u5DE5\u4F5C\uFF08\u5DF2\u7ECF\u505A\u8FC7\u4E86\uFF0C\u4E0D\u8981\u91CD\u505A\uFF09",
    '> \u53D6\u81EA L1 \u56DE\u5408\u5C0F\u7ED3\uFF08\u5012\u5E8F\uFF0C\u6700\u8FD1\u5728\u6700\u4E0A\uFF09\uFF1B\u5982\u9700\u66F4\u65E9\u8BB0\u5F55\u8BF7\u8C03\u7528 `ledger_log({view:"turns"})`\u3002'
  ];
  for (const item of res.items.slice(0, maxItems)) {
    const ago = item.ts ? formatTimeAgo(item.ts, now) : "";
    const nextPart = item.nextStep ? ` \u2192 \u4E0B\u4E00\u6B65\uFF1A${item.nextStep}` : "";
    lines.push(`- **${item.time || ""}\uFF08${ago}\uFF09**\uFF1A${item.summary || ""}${nextPart}`);
  }
  return lines.join("\n");
}
function getLatestActivityTimestampMs(projectRoot) {
  try {
    const res = queryActivityLogs(projectRoot, { level: "L1", limit: 1 });
    return res?.ok && res.items?.[0]?.ts ? Number(res.items[0].ts) || 0 : 0;
  } catch {
    return 0;
  }
}
function capsuleDir() {
  const dir = path9.join(getPluginDataDir(), "capsules");
  ensureDir(dir);
  return dir;
}
function capsuleFilePath(conversationId) {
  const safeId = String(conversationId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return path9.join(capsuleDir(), `${safeId}.json`);
}
function pruneCapsuleStoreSessions(maxSessions = 40) {
  const limit = Math.max(1, Number(maxSessions) || 40);
  try {
    const dir = capsuleDir();
    const files = fs8.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".json")).map((e) => {
      const abs = path9.join(dir, e.name);
      return { abs, mtimeMs: fs8.statSync(abs).mtimeMs };
    }).sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (files.length > limit) {
      for (const stale of files.slice(limit)) {
        try {
          fs8.unlinkSync(stale.abs);
        } catch {
        }
      }
    }
  } catch {
  }
}
function loadCapsule(conversationId) {
  return readJsonSafe(capsuleFilePath(conversationId), {
    conversationId,
    userQuotes: [],
    errors: [],
    changedFiles: [],
    transcriptPath: null,
    lastSeq: 0,
    updatedAt: null
  });
}
function recordCapsuleMatter(conversationId, { userQuote, errorText, changedFile, transcriptPath, seq } = {}, settings = null) {
  if (!conversationId) return null;
  const cap = loadCapsule(conversationId);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
  const maxUserChars = Number(settings?.capsuleUserMsgChars) || 1200;
  const maxErrChars = Number(settings?.capsuleErrorChars) || 1200;
  const maxArtifacts = Math.max(20, Number(settings?.capsuleArtifactMax) || 100);
  const maxQuotesStore = Math.max(60, (Number(settings?.capsuleUserMsgMax) || 12) * 3);
  const maxErrorsStore = Math.max(40, (Number(settings?.capsuleErrorMax) || 8) * 3);
  if (transcriptPath) cap.transcriptPath = transcriptPath;
  if (Number.isFinite(seq) && seq > (cap.lastSeq || 0)) cap.lastSeq = seq;
  if (userQuote && String(userQuote).trim()) {
    const text = String(userQuote).trim();
    const last = cap.userQuotes[cap.userQuotes.length - 1];
    if (!last || last.text !== text.slice(0, maxUserChars)) {
      cap.userQuotes.push({ time: now, seq: seq ?? cap.lastSeq, text: text.slice(0, maxUserChars) });
      if (cap.userQuotes.length > maxQuotesStore) cap.userQuotes = cap.userQuotes.slice(-maxQuotesStore);
    }
  }
  if (errorText && String(errorText).trim()) {
    const text = String(errorText).trim();
    cap.errors.push({ time: now, seq: seq ?? cap.lastSeq, text: text.slice(0, maxErrChars) });
    if (cap.errors.length > maxErrorsStore) cap.errors = cap.errors.slice(-maxErrorsStore);
  }
  if (changedFile && String(changedFile).trim()) {
    const fp = String(changedFile).trim();
    if (!cap.changedFiles.includes(fp)) {
      cap.changedFiles.push(fp);
      if (cap.changedFiles.length > maxArtifacts) cap.changedFiles = cap.changedFiles.slice(-maxArtifacts);
    }
  }
  cap.updatedAt = now;
  writeJsonAtomic(capsuleFilePath(conversationId), cap);
  if (settings?.capsuleStoreSessions) {
    pruneCapsuleStoreSessions(settings.capsuleStoreSessions);
  }
  return cap;
}
function renderCapsuleText(conversationId, settings, { nowMs = Date.now(), cycleCutoffMs = 0 } = {}) {
  const cap = loadCapsule(conversationId);
  const maxQuotes = Number(settings?.capsuleUserMsgMax ?? settings?.capsuleMaxUserQuotes) || 12;
  const maxUserChars = Number(settings?.capsuleUserMsgChars) || 600;
  const maxErrors = Number(settings?.capsuleErrorMax ?? settings?.capsuleMaxErrors) || 8;
  const maxErrChars = Number(settings?.capsuleErrorChars) || 600;
  const maxArtifacts = Number(settings?.capsuleArtifactMax) || 20;
  const maxChars = Number(settings?.capsuleMaxChars) || 12e3;
  const parseTs = (t) => {
    const ms = Date.parse(String(t || "").replace(" ", "T"));
    return Number.isFinite(ms) ? ms : 0;
  };
  const lines = ["### \u9AD8\u4FDD\u771F\u9010\u5B57\u80F6\u56CA\uFF08\u538B\u7F29/\u63A5\u529B\u4FDD\u5E95\u6307\u9488 \xB7 \u5168\u5E26\u771F\u5B9E\u65F6\u95F4\u6233\uFF09"];
  if (cap.transcriptPath) {
    lines.push(`- \u539F\u59CB\u8F68\u8FF9\u91CD\u8BFB\u5165\u53E3\uFF1A\`ledger_recall\`\uFF08\u5DF2\u8BB0\u5F55\u81F3 seq ${cap.lastSeq || 0}\uFF1B\u5168\u91CF\u539F\u8BDD\u89C1 L4 \u4E0E\u672C\u4F1A\u8BDD\u78C1\u76D8\u80F6\u56CA\u539F\u4EF6\uFF09`);
  }
  if (cap.changedFiles.length > 0) {
    lines.push(`- \u672C\u4F1A\u8BDD\u53D8\u66F4\u6587\u4EF6\uFF08${cap.changedFiles.length}\uFF09\uFF1A${cap.changedFiles.slice(-maxArtifacts).join(" \xB7 ")}`);
  }
  const quotes = cap.userQuotes.slice(-maxQuotes);
  if (quotes.length > 0) {
    lines.push("- **\u7528\u6237\u539F\u8BDD\u6458\u5F55**\uFF08\u4FDD\u7559\u8DE8\u5929\u4E0A\u4E0B\u6587\uFF1B\u65F6\u95F4\u8D8A\u8FD1\u6743\u91CD\u8D8A\u9AD8\uFF0C\u5386\u53F2\u8BDD\u8BED\u4E0D\u8986\u76D6\u5F53\u524D\u6307\u4EE4\uFF09\uFF1A");
    for (const q of [...quotes].reverse()) {
      const txt = String(q.text || "").replace(/\r?\n/g, " ");
      const clipped = txt.length > maxUserChars ? txt.slice(0, maxUserChars - 1) + "\u2026" : txt;
      const qTs = parseTs(q.time);
      const age = qTs ? formatTimeAgo(qTs, nowMs) : "";
      const isOlder = cycleCutoffMs > 0 && qTs > 0 && qTs < cycleCutoffMs;
      const prefix = isOlder ? "\u{1F570}\uFE0F \u8F83\u65E9" : "\u{1F525} \u8FD1\u671F";
      lines.push(`  - [${prefix} \xB7 ${q.time}${age ? `\uFF08${age}\uFF09` : ""} #${q.seq}] ${clipped}`);
    }
  }
  const errs = cap.errors.slice(-maxErrors);
  if (errs.length > 0) {
    lines.push("- **\u62A5\u9519\u539F\u6587\u6458\u5F55**\uFF08\u5E26\u65F6\u95F4\u6233\uFF1B\u8F83\u65E9\u62A5\u9519\u8BF7\u5148\u6838\u5B9E\u662F\u5426\u5DF2\u4FEE\u901A\uFF0C\u52FF\u8BEF\u5F53\u73B0\u884C\u963B\u585E\uFF09\uFF1A");
    for (const e of [...errs].reverse()) {
      const txt = String(e.text || "").replace(/\r?\n/g, " ");
      const clipped = txt.length > maxErrChars ? txt.slice(0, maxErrChars - 1) + "\u2026" : txt;
      const eTs = parseTs(e.time);
      const age = eTs ? formatTimeAgo(eTs, nowMs) : "";
      const isOldErr = cycleCutoffMs > 0 && eTs > 0 && eTs < cycleCutoffMs;
      const errTag = isOldErr ? "\u26A0\uFE0F \u4E0A\u5468\u671F\u8F83\u65E9\u62A5\u9519 \xB7 \u8BF7\u5148\u6838\u5B9E" : "\u672C\u5468\u671F\u62A5\u9519";
      lines.push(`  - [${errTag} \xB7 ${e.time}${age ? `\uFF08${age}\uFF09` : ""} #${e.seq}] ${clipped}`);
    }
  }
  let out = lines.join("\n");
  if (out.length > maxChars) {
    out = out.slice(0, maxChars - 36) + "\n\u2026\uFF08\u5DF2\u6309\u9884\u7B97\u622A\u65AD\uFF1B\u5B8C\u6574\u539F\u4EF6\u5728 L4/\u80F6\u56CA\u6587\u4EF6\uFF09";
  }
  return out;
}
function isPrecededByManualCompact(parsedEvents, idx) {
  const start = Math.max(0, idx - 5);
  for (let j = idx - 1; j >= start; j--) {
    const ev = parsedEvents[j];
    if (!ev) continue;
    const src = String(ev.source || "").toUpperCase();
    const t = String(ev.type || "").toUpperCase();
    if (t === "CHECKPOINT" || t === "PLANNER_RESPONSE") return false;
    if (src === "USER_EXPLICIT" || t === "USER_INPUT") {
      const body = String(ev.content || "");
      const m = body.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
      const userLine = (m ? m[1] : body).trim();
      return /^\/compact\b/i.test(userLine);
    }
  }
  return false;
}
function resolveTranscriptPath(conversationId = null, explicitPath = null) {
  if (explicitPath) return fs8.existsSync(explicitPath) ? explicitPath : null;
  if (conversationId) {
    const cap = loadCapsule(conversationId);
    if (cap?.transcriptPath && fs8.existsSync(cap.transcriptPath)) {
      return cap.transcriptPath;
    }
    const rawId = String(conversationId).replace(/^antigravity:/, "");
    if (!/^[a-z0-9_-]+$/i.test(rawId) || process.env.LEDGER_MEMORY_ISOLATE_LEGACY === "1") return null;
    const candidate = path9.join(
      os2.homedir(),
      ".gemini",
      "antigravity",
      "brain",
      rawId,
      ".system_generated",
      "logs",
      "transcript.jsonl"
    );
    if (fs8.existsSync(candidate)) return candidate;
  }
  return null;
}
function detectActualCompactionLimit({ modelWindowTokens = 1e6 } = {}) {
  if (process.env.LEDGER_MEMORY_ISOLATE_LEGACY === "1") {
    return { limitTokens: modelWindowTokens, source: "model-window-default", maxObservedTokens: 0 };
  }
  const brainDir = path9.join(os2.homedir(), ".gemini", "antigravity", "brain");
  let binaryMtime = 0;
  let binarySize = 0;
  try {
    const lsPath = path9.join(
      process.env.LOCALAPPDATA || path9.join(os2.homedir(), "AppData", "Local"),
      "Programs",
      "antigravity",
      "resources",
      "bin",
      "language_server.exe"
    );
    if (fs8.existsSync(lsPath)) {
      const st = fs8.statSync(lsPath);
      binaryMtime = st.mtimeMs;
      binarySize = st.size;
    }
  } catch {
  }
  let patchManifestLimit = 0;
  try {
    const patchesDir = path9.join(os2.homedir(), ".gemini", "agy-patches");
    if (binarySize > 0 && fs8.existsSync(patchesDir)) {
      const files = fs8.readdirSync(patchesDir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".json") && e.name.toLowerCase().includes("language_server")).map((e) => {
        const full = path9.join(patchesDir, e.name);
        return { full, mtime: fs8.statSync(full).mtimeMs };
      }).sort((a, b) => b.mtime - a.mtime);
      for (const f of files) {
        const m = readJsonSafe(f.full, null);
        const lim = Number(m?.context_limit);
        const pSize = Number(m?.patched_size);
        if (Number.isFinite(lim) && lim > 0 && pSize === binarySize) {
          patchManifestLimit = lim;
          break;
        }
      }
    }
  } catch {
  }
  let observedAutoCheckpointLimit = 0;
  let maxObservedTokens = 0;
  if (fs8.existsSync(brainDir)) {
    try {
      for (const ent of fs8.readdirSync(brainDir, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const p = path9.join(brainDir, ent.name, ".system_generated", "logs", "transcript.jsonl");
        if (!fs8.existsSync(p)) continue;
        const stat2 = fs8.statSync(p);
        if (binaryMtime > 0 && stat2.mtimeMs < binaryMtime) continue;
        const parsed = [];
        for (const line of fs8.readFileSync(p, "utf8").split(/\r?\n/)) {
          if (!line) continue;
          try {
            parsed.push(JSON.parse(line));
          } catch {
          }
        }
        let lastCtx = 0;
        for (let i = 0; i < parsed.length; i++) {
          const obj = parsed[i];
          const inTok = Number(obj.input_tokens) || 0;
          const cacheTok = Number(obj.cache_read_tokens) || 0;
          const typeStr = String(obj.type || "").toLowerCase();
          const isCp = typeStr.includes("compact") || typeStr === "checkpoint" || obj.source === "SYSTEM" && String(obj.content || "").includes("Conversation compacted");
          if (!isCp && (inTok > 0 || cacheTok > 0)) {
            lastCtx = inTok + cacheTok;
            if (lastCtx > maxObservedTokens) maxObservedTokens = lastCtx;
          }
          if (isCp) {
            const isManual = isPrecededByManualCompact(parsed, i);
            const isBrowserSubagentCp = String(obj.content || "").startsWith("# Browser Session Checkpoint");
            const cpTok = inTok + cacheTok || lastCtx;
            if (!isManual && !isBrowserSubagentCp && cpTok > 0) {
              observedAutoCheckpointLimit = Math.max(observedAutoCheckpointLimit, cpTok);
            }
          }
        }
      }
    } catch {
    }
  }
  if (patchManifestLimit > 0) {
    return {
      limitTokens: patchManifestLimit,
      source: "patch-manifest",
      maxObservedTokens
    };
  }
  if (observedAutoCheckpointLimit > 0) {
    return {
      limitTokens: observedAutoCheckpointLimit,
      source: "measured-checkpoint",
      maxObservedTokens
    };
  }
  return {
    limitTokens: Math.max(modelWindowTokens, maxObservedTokens),
    source: maxObservedTokens > 0 ? "model-window-unclamped" : "model-window-default",
    maxObservedTokens
  };
}
function estimateTranscriptPressure(transcriptPath, estimatedContextChars = 4e5, { compactionLimitTokens = null, modelWindowTokens = 1e6 } = {}) {
  if (!transcriptPath || !fs8.existsSync(transcriptPath)) {
    return { available: false, totalChars: 0, stepCount: 0, ratio: 0 };
  }
  try {
    const stat2 = fs8.statSync(transcriptPath);
    const raw = fs8.readFileSync(transcriptPath, "utf8");
    const lines = raw.split(/\r?\n/).filter(Boolean);
    const parsed = [];
    for (const line of lines) {
      try {
        parsed.push(JSON.parse(line));
      } catch {
      }
    }
    let compactDetected = false;
    let compactCount = 0;
    let manualCompactCount = 0;
    let autoCompactCount = 0;
    let lastCompactKind = null;
    let lastCompactStepIndex = null;
    let lastStepIdx = 0;
    let lastModel = null;
    let lastInputTokens = 0;
    let lastCacheReadTokens = 0;
    let lastOutputTokens = 0;
    let lastTurnStepIndex = null;
    let cumulativeInputTokens = 0;
    let cumulativeOutputTokens = 0;
    let hasOutputUsage = false;
    let cumulativeCacheReadTokens = 0;
    let hasTokenMetrics = false;
    for (let i = 0; i < parsed.length; i++) {
      const obj = parsed[i];
      if (!obj || typeof obj !== "object") continue;
      lastStepIdx = Math.max(lastStepIdx, Number.isFinite(obj.step_index) ? obj.step_index : i);
      const typeStr = String(obj.type || "").toLowerCase();
      const isCp = !String(obj.content || "").startsWith("# Browser Session Checkpoint") && (/^(?:compact|compacted|compaction|checkpoint|context_compacted)$/.test(typeStr) || obj.source === "SYSTEM" && String(obj.content || "").includes("Conversation compacted"));
      if (isCp) {
        compactDetected = true;
        compactCount += 1;
        const isManual = isPrecededByManualCompact(parsed, i);
        if (isManual) {
          manualCompactCount += 1;
          lastCompactKind = "manual";
        } else {
          autoCompactCount += 1;
          lastCompactKind = "auto";
        }
        lastCompactStepIndex = Number.isFinite(obj.step_index) ? obj.step_index : lastStepIdx;
      }
      const inTok = Number(obj.input_tokens);
      const cacheTok = Number(obj.cache_read_tokens);
      const outTok = Number.isSafeInteger(obj.output_tokens) && obj.output_tokens >= 0 ? obj.output_tokens : NaN;
      if (Number.isFinite(outTok)) hasOutputUsage = true;
      if (Number.isFinite(inTok) || Number.isFinite(cacheTok) || Number.isFinite(outTok)) {
        hasTokenMetrics = true;
        const validIn = Number.isFinite(inTok) ? inTok : 0;
        const validCache = Number.isFinite(cacheTok) ? cacheTok : 0;
        const validOut = Number.isFinite(outTok) ? outTok : 0;
        cumulativeInputTokens += validIn;
        cumulativeOutputTokens += validOut;
        cumulativeCacheReadTokens += validCache;
        if (!isCp && (validIn > 0 || validCache > 0)) {
          lastInputTokens = validIn;
          lastCacheReadTokens = validCache;
          lastOutputTokens = validOut;
          lastTurnStepIndex = Number.isFinite(obj.step_index) ? obj.step_index : lastStepIdx;
          if (obj.model) lastModel = String(obj.model);
        }
      }
    }
    const totalChars = stat2.size;
    const activeContextTokens = lastCacheReadTokens + lastInputTokens;
    const nextTurnEstimatedTokens = activeContextTokens + lastOutputTokens;
    if (hasTokenMetrics && activeContextTokens > 0) {
      const win = Math.max(5e4, Number(modelWindowTokens) || 1e6);
      const detected = Number.isFinite(Number(compactionLimitTokens)) && Number(compactionLimitTokens) > 0 ? { limitTokens: Number(compactionLimitTokens), source: "configured", maxObservedTokens: activeContextTokens } : detectActualCompactionLimit({ modelWindowTokens: win });
      const limit = Math.max(activeContextTokens, Math.max(5e4, detected.limitTokens));
      const ratio2 = Math.min(1, activeContextTokens / limit);
      const cacheHitRate = Number((lastCacheReadTokens / activeContextTokens).toFixed(4));
      return {
        available: true,
        mode: "tokens",
        transcriptPath,
        model: lastModel,
        totalChars,
        stepCount: lines.length,
        lastStepIdx,
        lastTurnStepIndex,
        activeContextTokens,
        nextTurnEstimatedTokens,
        inputTokens: lastInputTokens,
        cacheReadTokens: lastCacheReadTokens,
        outputTokens: lastOutputTokens,
        cacheHitRate,
        cacheHitPercent: Math.round(cacheHitRate * 100),
        compactionLimitTokens: limit,
        compactionLimitSource: detected.source,
        maxObservedTokens: detected.maxObservedTokens || activeContextTokens,
        remainingToCompactionTokens: Math.max(0, limit - activeContextTokens),
        modelWindowTokens: win,
        modelWindowPercent: Number((activeContextTokens / win * 100).toFixed(1)),
        cumulativeInputTokens,
        cumulativeOutputTokens: hasOutputUsage ? cumulativeOutputTokens : null,
        cumulativeCacheReadTokens,
        ratio: Number(ratio2.toFixed(4)),
        percent: Math.round(ratio2 * 100),
        compactDetected,
        compactCount,
        manualCompactCount,
        autoCompactCount,
        lastCompactKind,
        lastCompactStepIndex
      };
    }
    const ratio = Math.min(1, totalChars / Math.max(5e4, estimatedContextChars));
    return {
      available: true,
      mode: "chars",
      cumulativeOutputTokens: hasOutputUsage ? cumulativeOutputTokens : null,
      transcriptPath,
      model: lastModel,
      totalChars,
      stepCount: lines.length,
      lastStepIdx,
      ratio: Number(ratio.toFixed(4)),
      percent: Math.round(ratio * 100),
      compactDetected,
      compactCount,
      manualCompactCount,
      autoCompactCount,
      lastCompactKind,
      lastCompactStepIndex
    };
  } catch {
    return { available: false, totalChars: 0, stepCount: 0, ratio: 0 };
  }
}
function recallTranscript(conversationId, {
  transcriptPath = null,
  mode = "range",
  seqs = [],
  fromSeq = 0,
  toSeq = Infinity,
  maxChars = 24e3
} = {}) {
  const cap = loadCapsule(conversationId);
  const targetPath = transcriptPath || cap.transcriptPath;
  if (!targetPath || !fs8.existsSync(targetPath)) {
    return {
      ok: false,
      error: "\u672A\u627E\u5230\u5F53\u524D\u4F1A\u8BDD\u7684 transcript.jsonl \u8F68\u8FF9\u6587\u4EF6\uFF0C\u65E0\u6CD5\u6267\u884C\u9010\u5B57\u56DE\u67E5\u3002",
      capsuleFallback: cap
    };
  }
  const lines = fs8.readFileSync(targetPath, "utf8").split(/\r?\n/).filter(Boolean);
  const events2 = [];
  for (let i = 0; i < lines.length; i++) {
    try {
      const obj = JSON.parse(lines[i]);
      const seq = Number.isFinite(obj.step_index) ? obj.step_index : i;
      events2.push({ seq, ...obj });
    } catch {
    }
  }
  if (mode === "index") {
    const index = events2.filter((e) => e.seq >= fromSeq && e.seq <= toSeq).map((e) => {
      const text = String(e.content || "");
      return {
        seq: e.seq,
        type: e.type || e.source || "step",
        time: e.created_at || "",
        chars: text.length + String(e.thinking || "").length,
        summary: text.replace(/\r?\n/g, " ").slice(0, 120)
      };
    });
    return { ok: true, mode: "index", totalEvents: events2.length, items: index };
  }
  const selected = mode === "events" && Array.isArray(seqs) && seqs.length > 0 ? events2.filter((e) => seqs.includes(e.seq)) : events2.filter((e) => e.seq >= fromSeq && e.seq <= toSeq);
  const out = [];
  let usedChars = 0;
  let truncated = false;
  for (const e of selected) {
    const block = {
      seq: e.seq,
      type: e.type || e.source || "step",
      time: e.created_at || "",
      content: e.content || "",
      thinking: e.thinking || void 0,
      toolCalls: e.tool_calls || void 0
    };
    const size = JSON.stringify(block).length;
    if (usedChars + size > maxChars && out.length > 0) {
      truncated = true;
      break;
    }
    out.push(block);
    usedChars += size;
  }
  return {
    ok: true,
    mode,
    returnedCount: out.length,
    totalMatched: selected.length,
    truncated,
    events: out
  };
}

// packages/core/src/project.js
var CORE_RESERVED_NAMES = /* @__PURE__ */ new Set([
  "ledger",
  "decisions",
  "journal",
  "goals",
  "lessons",
  "principles"
]);
function locksFilePath() {
  return path10.join(getPluginDataDir(), "locks.json");
}
function registryFilePath() {
  return path10.join(getPluginDataDir(), "projects.json");
}
function sessionContextFilePath() {
  return path10.join(getPluginDataDir(), "session-context.json");
}
function isPluginInstallDir(dirPath) {
  if (!dirPath) return false;
  try {
    const norm = normalizePathKey(dirPath);
    const defaultInstall = normalizePathKey(
      path10.join(os3.homedir(), ".gemini", "config", "plugins", "agy-ledger-memory")
    );
    if (norm === defaultInstall) return true;
    const pj = path10.join(dirPath, "plugin.json");
    if (fs9.existsSync(pj)) {
      const m = readJsonSafe(pj, null);
      if (m?.name === "agy-ledger-memory") return true;
    }
  } catch {
  }
  return false;
}
function recordSessionContext(conversationId, { cwd = null, workspacePaths = [], transcriptPath = null, platform = null } = {}) {
  try {
    return withFileLock("session-context", () => {
      const store2 = readJsonSafe(sessionContextFilePath(), { sessions: {}, lastActive: null });
      const cleanWs = (Array.isArray(workspacePaths) ? workspacePaths : []).filter((p) => typeof p === "string" && p.trim() && !isPluginInstallDir(p) && fs9.existsSync(p)).map((p) => resolveRealSafe(p));
      const cleanCwd = cwd && !isPluginInstallDir(cwd) && fs9.existsSync(cwd) ? resolveRealSafe(cwd) : cleanWs[0] || null;
      const now = Date.now();
      const rawCid = conversationId || "default";
      const key = normalizeSessionKey(rawCid, platform);
      const prev = store2.sessions?.[key] || {};
      const entry = {
        conversationId: rawCid,
        sessionKey: key,
        platform: platform || prev.platform || null,
        cwd: cleanCwd || prev.cwd || null,
        workspacePaths: cleanWs.length > 0 ? cleanWs : prev.workspacePaths || [],
        transcriptPath: transcriptPath || prev.transcriptPath || null,
        updatedAt: now
      };
      store2.sessions = store2.sessions || {};
      store2.sessions[key] = entry;
      const entries = Object.entries(store2.sessions).sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0)).slice(0, 80);
      store2.sessions = Object.fromEntries(entries);
      if (entry.cwd || entry.workspacePaths.length > 0) {
        store2.lastActive = entry;
      }
      writeJsonAtomic(sessionContextFilePath(), store2);
      return entry;
    });
  } catch {
    return null;
  }
}
function getSessionContext(conversationId = null, platform = null) {
  const store2 = readJsonSafe(sessionContextFilePath(), { sessions: {}, lastActive: null });
  if (conversationId) {
    const key = normalizeSessionKey(conversationId, platform);
    return store2.sessions?.[key] || null;
  }
  return store2.lastActive || null;
}
function getKnownWorkspacePaths() {
  const store2 = readJsonSafe(sessionContextFilePath(), { sessions: {}, lastActive: null });
  const set = /* @__PURE__ */ new Set();
  const add = (p) => {
    if (p && !isPluginInstallDir(p) && fs9.existsSync(p)) set.add(resolveRealSafe(p));
  };
  if (store2.lastActive) {
    add(store2.lastActive.cwd);
    for (const w of store2.lastActive.workspacePaths || []) add(w);
  }
  for (const s of Object.values(store2.sessions || {})) {
    add(s?.cwd);
    for (const w of s?.workspacePaths || []) add(w);
  }
  return Array.from(set);
}
function loadLocks() {
  return readJsonSafe(locksFilePath(), {});
}
function getSessionLock(conversationId) {
  if (!conversationId) return null;
  const locks = loadLocks();
  const entry = locks[conversationId];
  if (!entry || !entry.projectRoot) return null;
  if (!fs9.existsSync(entry.projectRoot)) {
    delete locks[conversationId];
    writeJsonAtomic(locksFilePath(), locks);
    return null;
  }
  return entry;
}
function setSessionLock(conversationId, targetPath, cwd = process.cwd()) {
  if (!conversationId) {
    throw new Error("\u7F3A\u5C11 conversationId\uFF0C\u65E0\u6CD5\u8BB0\u5F55\u4F1A\u8BDD\u9501\u3002");
  }
  const locks = loadLocks();
  if (!targetPath || targetPath === "off" || targetPath === "unlock") {
    const prev = locks[conversationId] || null;
    delete locks[conversationId];
    writeJsonAtomic(locksFilePath(), locks);
    return { locked: false, previous: prev };
  }
  const resolved = isAbsoluteAnywhere(targetPath) ? resolveRealSafe(targetPath) : resolveRealSafe(path10.join(cwd, targetPath));
  if (!fs9.existsSync(resolved) || !fs9.statSync(resolved).isDirectory()) {
    throw new Error(`\u9501\u5B9A\u76EE\u6807\u76EE\u5F55\u4E0D\u5B58\u5728\u6216\u4E0D\u662F\u6587\u4EF6\u5939: ${resolved}`);
  }
  const entry = {
    projectRoot: resolved,
    lockedAt: formatLocalTime(/* @__PURE__ */ new Date(), true)
  };
  locks[conversationId] = entry;
  writeJsonAtomic(locksFilePath(), locks);
  registerKnownProject(resolved);
  return { locked: true, ...entry };
}
function registerKnownProject(projectRoot) {
  if (!projectRoot || !fs9.existsSync(projectRoot)) return;
  const realRoot = resolveRealSafe(projectRoot);
  const found = findManifestFile(realRoot);
  if (!found) return;
  const manifest = readJsonSafe(found.absPath, null);
  withFileLock("projects", () => {
    const list = readJsonSafe(registryFilePath(), []);
    const key = normalizePathKey(realRoot);
    const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
    const item = {
      projectRoot: realRoot,
      name: path10.basename(realRoot),
      projectId: manifest?.projectId || null,
      protocolVersion: protocolVersionOf(manifest, found.fileName),
      manifestFile: found.fileName,
      lastSeenAt: now
    };
    const next = list.filter((p) => normalizePathKey(p.projectRoot) !== key);
    next.unshift(item);
    writeJsonAtomic(registryFilePath(), next.slice(0, 120));
  });
}
function collectLegacyKnownProjectRoots() {
  const roots = [];
  for (const leg of getLegacyDataDirs()) {
    if (!fs9.existsSync(leg.dir)) continue;
    const dshRoots = readJsonSafe(path10.join(leg.dir, "board-roots.json"), null);
    if (dshRoots && typeof dshRoots === "object") {
      if (Array.isArray(dshRoots.roots)) {
        for (const r of dshRoots.roots) {
          if (typeof r === "string") roots.push(r);
          else if (typeof r?.root === "string") roots.push(r.root);
        }
      }
      if (dshRoots.sessions && typeof dshRoots.sessions === "object") {
        for (const v of Object.values(dshRoots.sessions)) {
          if (typeof v === "string") roots.push(v);
          else if (typeof v?.root === "string") roots.push(v.root);
        }
      }
    }
    const agyProjects = readJsonSafe(path10.join(leg.dir, "projects.json"), null);
    if (Array.isArray(agyProjects)) {
      for (const p of agyProjects) {
        if (typeof p?.projectRoot === "string") roots.push(p.projectRoot);
      }
    }
  }
  return roots;
}
function listKnownProjects(extraWorkspaceRoots = []) {
  const saved = readJsonSafe(registryFilePath(), []);
  const byKey = /* @__PURE__ */ new Map();
  const tryAddRoot = (rawDir, fallbackLastSeen = "") => {
    if (!rawDir || isPluginInstallDir(rawDir) || !fs9.existsSync(rawDir)) return;
    const found = findManifestFile(rawDir);
    if (!found) return;
    const realRoot = resolveRealSafe(rawDir);
    const key = normalizePathKey(realRoot);
    if (byKey.has(key)) return;
    const m = readJsonSafe(found.absPath, {});
    byKey.set(key, {
      projectRoot: realRoot,
      name: path10.basename(realRoot),
      projectId: m.projectId || null,
      protocolVersion: protocolVersionOf(m, found.fileName),
      manifestFile: found.fileName,
      lastSeenAt: fallbackLastSeen || m.updatedAt || ""
    });
  };
  for (const item of saved) {
    if (item?.projectRoot) tryAddRoot(item.projectRoot, item.lastSeenAt || "");
  }
  for (const legRoot of collectLegacyKnownProjectRoots()) {
    tryAddRoot(legRoot);
  }
  const allRoots = [
    ...(Array.isArray(extraWorkspaceRoots) ? extraWorkspaceRoots : []).filter((p) => !isPluginInstallDir(p)),
    ...getKnownWorkspacePaths()
  ];
  for (const ws of allRoots) {
    if (!ws || !fs9.existsSync(ws)) continue;
    const candidates = [ws];
    try {
      for (const ent of fs9.readdirSync(ws, { withFileTypes: true })) {
        if (ent.isDirectory() && !ent.name.startsWith(".") && ent.name !== "node_modules") {
          candidates.push(path10.join(ws, ent.name));
        }
      }
    } catch {
    }
    for (const dir of candidates) {
      tryAddRoot(dir);
    }
  }
  return Array.from(byKey.values());
}
function resolveProjectRoot({ projectRoot, cwd, conversationId, platform } = {}) {
  const ctx = getSessionContext(conversationId, platform);
  const rawCwd = cwd || process.cwd();
  const effectiveCwd = isPluginInstallDir(rawCwd) ? ctx?.cwd || ctx?.workspacePaths?.[0] || rawCwd : rawCwd;
  if (projectRoot) {
    const abs = isAbsoluteAnywhere(projectRoot) ? resolveRealSafe(projectRoot) : resolveRealSafe(path10.join(effectiveCwd, projectRoot));
    return { projectRoot: abs, source: "explicit" };
  }
  const baseCwd = resolveRealSafe(effectiveCwd);
  if (!isPluginInstallDir(baseCwd) && hasAnyManifest(baseCwd)) {
    return { projectRoot: baseCwd, source: "cwd" };
  }
  const targetCid = conversationId || ctx?.conversationId;
  if (targetCid) {
    const lock = getSessionLock(normalizeSessionKey(targetCid, platform));
    if (lock?.projectRoot) {
      return { projectRoot: resolveRealSafe(lock.projectRoot), source: "lock" };
    }
  }
  if (ctx?.cwd && !isPluginInstallDir(ctx.cwd)) {
    const ctxRoot = resolveRealSafe(ctx.cwd);
    if (hasAnyManifest(ctxRoot)) {
      return { projectRoot: ctxRoot, source: "hook-context" };
    }
    return { projectRoot: ctxRoot, source: "hook-context-uninitialized" };
  }
  return { projectRoot: baseCwd, source: "cwd-uninitialized" };
}
function readManifest(projectRoot) {
  const found = findManifestFile(projectRoot);
  if (!found) return null;
  const manifest = readJsonSafe(found.absPath, null);
  if (!manifest) return null;
  Object.defineProperty(manifest, "_manifestFile", {
    value: found.fileName,
    enumerable: false,
    configurable: true,
    writable: true
  });
  registerKnownProject(projectRoot);
  return manifest;
}
function writeManifest(projectRoot, manifest) {
  const fileName = manifestFileNameOf(manifest, projectRoot);
  const next = {
    ...manifest,
    updatedAt: formatLocalTime(/* @__PURE__ */ new Date(), false)
  };
  Object.defineProperty(next, "_manifestFile", {
    value: fileName,
    enumerable: false,
    configurable: true,
    writable: true
  });
  const syncResult = writeManifestSynced(projectRoot, next);
  registerKnownProject(projectRoot);
  if (syncResult.mirrorFailed) {
    next._lastMirrorError = syncResult.mirrorError;
  }
  return next;
}
function resolveProjectPaths(projectRoot, manifest) {
  const root = resolveRealSafe(projectRoot);
  const isV3 = Boolean(manifest?.memoryRoot);
  const memoryRoot = isV3 ? path10.join(root, manifest.memoryRoot) : root;
  if (!isUnderReal(root, memoryRoot)) {
    throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1AmemoryRoot \u8D8A\u754C (${manifest.memoryRoot})`);
  }
  const safeJoin = (rel) => {
    if (!rel) return null;
    if (isAbsoluteAnywhere(rel)) {
      throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1A\u6E05\u5355\u4E2D\u4E0D\u5141\u8BB8\u7EDD\u5BF9\u8DEF\u5F84 (${rel})`);
    }
    const target = path10.join(memoryRoot, rel);
    if (!isUnderReal(memoryRoot, target)) {
      throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1A\u8BB0\u5FC6\u8DEF\u5F84\u8D8A\u754C (${rel})`);
    }
    return target;
  };
  const manifestFile = manifestFileNameOf(manifest, root);
  const protoVer = protocolVersionOf(manifest, manifestFile);
  return {
    projectRoot: root,
    manifestFile,
    manifestPath: path10.join(root, manifestFile),
    memoryRoot,
    isV3,
    isV4: protoVer >= PROTOCOL_V4,
    protocolVersion: protoVer,
    activePath: safeJoin(manifest?.active || "LEDGER.md"),
    journalPath: safeJoin(manifest?.journal || "JOURNAL.md"),
    principlesPath: safeJoin(manifest?.principles || "PRINCIPLES.md"),
    decisionsDir: manifest?.decisionsDir ? safeJoin(manifest.decisionsDir) : null,
    decisionsFile: manifest?.decisions ? safeJoin(manifest.decisions) : null,
    goalsDir: manifest?.goalsDir ? safeJoin(manifest.goalsDir) : null,
    lessonsDir: manifest?.lessonsDir ? safeJoin(manifest.lessonsDir) : null,
    archiveDir: safeJoin(manifest?.archiveDir || "_ledger-archive"),
    logDir: manifest?.logDir ? safeJoin(manifest.logDir) : safeJoin("_ledger-log"),
    stashDir: safeJoin(manifest?.stashDir || "_stash"),
    handoffDir: safeJoin(manifest?.handoffDir || "_handoff"),
    extensionsDir: safeJoin("extensions"),
    backupDir: safeJoin("_backup"),
    securityPath: safeJoin("SECURITY.md")
  };
}
function discoverSubprojects(workspaceRoot) {
  const found = [];
  try {
    for (const ent of fs9.readdirSync(workspaceRoot, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith(".") || ent.name === "node_modules") continue;
      const full = path10.join(workspaceRoot, ent.name);
      if (hasAnyManifest(full)) {
        found.push({ name: ent.name, path: full });
      }
    }
  } catch {
  }
  return found;
}
function initProjectLedger(projectRoot, options = {}) {
  const root = resolveRealSafe(projectRoot);
  ensureDir(root);
  const existing = readManifest(root);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), false);
  const projectName = path10.basename(root);
  const isBrandNew = !existing;
  const wantFlat = options.layout === "flat";
  const wantV3 = options.protocol === "v3" || Number(options.protocolVersion) === 3;
  const memoryRootRel = existing ? existing.memoryRoot : wantFlat ? void 0 : options.memoryRoot || `${projectName}-ledger-memory`;
  const targetProtocol = existing ? protocolVersionOf(existing) : wantFlat ? 2 : wantV3 ? 3 : PROTOCOL_V4;
  const manifestFile = existing ? manifestFileNameOf(existing, root) : targetProtocol >= PROTOCOL_V4 ? MANIFEST_FILE_V4 : MANIFEST_FILE_LEGACY;
  const manifest = {
    ...existing,
    version: existing?.version || 1,
    protocolVersion: targetProtocol,
    projectId: existing?.projectId || newProjectId(),
    active: options.active || existing?.active || "LEDGER.md",
    archiveDir: options.archiveDir || existing?.archiveDir || "_ledger-archive",
    maxActiveLines: Number(options.maxActiveLines) || existing?.maxActiveLines || 350,
    autoGitAdd: existing?.autoGitAdd ?? false,
    archiveWeekMode: options.archiveWeekMode || existing?.archiveWeekMode || "month",
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    logDir: options.logDir || existing?.logDir || "_ledger-log",
    logLevels: options.logLevels || existing?.logLevels || {
      L0: true,
      L1: true,
      L2: true,
      L3: false,
      L4: true
    },
    revision: existing?.revision || 1,
    journal: options.journal || existing?.journal || "JOURNAL.md",
    principles: options.principles || existing?.principles || "PRINCIPLES.md",
    changeRegisterMax: Number(options.changeRegisterMax) || existing?.changeRegisterMax || 12,
    decisionsDir: options.decisionsDir || existing?.decisionsDir || "decisions",
    lessonsDir: options.lessonsDir || existing?.lessonsDir || "lessons",
    goalsDir: options.goalsDir || existing?.goalsDir || "goals",
    ...memoryRootRel ? { memoryRoot: memoryRootRel } : {}
  };
  Object.defineProperty(manifest, "_manifestFile", {
    value: manifestFile,
    enumerable: false,
    configurable: true,
    writable: true
  });
  const paths = resolveProjectPaths(root, manifest);
  ensureDir(paths.memoryRoot);
  ensureDir(paths.archiveDir);
  ensureDir(paths.logDir);
  ensureDir(paths.stashDir);
  ensureDir(paths.handoffDir);
  if (paths.decisionsDir) ensureDir(paths.decisionsDir);
  if (paths.lessonsDir) ensureDir(paths.lessonsDir);
  if (paths.goalsDir) ensureDir(paths.goalsDir);
  const created = [];
  const settings = resolveEffectiveSettings(manifest);
  const fpBrand = fingerprintBrandOf(manifest);
  const maybeStamp = (content, kind, key) => settings.autoStampFingerprint ? stampFingerprint(content, { kind, project: manifest.projectId, key, brand: fpBrand }) : content;
  if (!fs9.existsSync(paths.activePath)) {
    const initialActive = options.initialActiveContent || `# ${projectName} \xB7 \u9879\u76EE\u53F0\u8D26

## \u4E00\u3001\u9879\u76EE\u6982\u89C8\u4E0E\u5F53\u524D\u72B6\u6001
- \u521D\u59CB\u5316\u65F6\u95F4\uFF1A${now}
- \u534F\u8BAE\u7248\u672C\uFF1AV${manifest.protocolVersion}

## \u4E8C\u3001\u5F53\u524D\u8FDB\u5C55\u4E0E\u4E0B\u4E00\u6B65
- [ ] \u5F85\u8865\u5145\u9879\u76EE\u76EE\u6807\u4E0E\u4EFB\u52A1\u6E05\u5355

## \u4E09\u3001\u53D8\u66F4\u767B\u8BB0
- ${now} [init] \u521D\u59CB\u5316\u9879\u76EE\u53F0\u8D26\uFF08rev 1\uFF09
`;
    writeFileAtomic(paths.activePath, maybeStamp(initialActive, "active", "LEDGER.md"));
    created.push(path10.relative(root, paths.activePath));
  }
  if (!fs9.existsSync(paths.journalPath)) {
    const initialJournal = `# \u56DE\u5408\u6D41\u6C34\uFF08JOURNAL\uFF09

## ${now.slice(0, 10)}
- [${now.slice(11)}] \u521D\u59CB\u5316\u9879\u76EE\u53F0\u8D26\u3002
`;
    writeFileAtomic(paths.journalPath, maybeStamp(initialJournal, "journal", "JOURNAL.md"));
    created.push(path10.relative(root, paths.journalPath));
  }
  if (!fs9.existsSync(paths.principlesPath)) {
    const initialPrinciples = `# \u6839\u672C\u539F\u5219\uFF08PRINCIPLES\uFF09

> \u672C\u6587\u4EF6\u4EC5\u9650\u4F7F\u7528\u8005\u672C\u4EBA\u4FEE\u6539\u6216\u6279\u51C6\u63D0\u6848\uFF0C\u6A21\u578B\u4E25\u7981\u64C5\u81EA\u8986\u76D6\u3002
`;
    writeFileAtomic(paths.principlesPath, maybeStamp(initialPrinciples, "principles", "PRINCIPLES.md"));
    created.push(path10.relative(root, paths.principlesPath));
  }
  if (paths.isV3 && !fs9.existsSync(paths.securityPath)) {
    const secDoc = `# \u5B89\u5168\u4E0E\u9694\u79BB\u8BF4\u660E\uFF08SECURITY\uFF09

\u672C\u76EE\u5F55\u4E3A V${manifest.protocolVersion} \u8BB0\u5FC6\u9694\u79BB\u76EE\u5F55\uFF08\`${manifest.memoryRoot}/\`\uFF09\uFF0C\u7531 \`.gitignore\` \u4E0E\u8DEF\u5F84\u8FB9\u754C\u5B88\u536B\u5171\u540C\u9694\u79BB\u3002
\u6A21\u578B\u4E25\u7981\u5C06\u672C\u76EE\u5F55\u5185\u7684\u4E2A\u4EBA\u8BB0\u5FC6\u3001\u6D3B\u52A8\u65E5\u5FD7\u6216\u9010\u5B57\u539F\u8BDD\u6682\u5B58\u5E76\u63A8\u9001\u5230\u516C\u5F00\u4EE3\u7801\u4ED3\u5E93\u3002
`;
    writeFileAtomic(paths.securityPath, maybeStamp(secDoc, "security", "SECURITY.md"));
    created.push(path10.relative(root, paths.securityPath));
  }
  if (paths.isV3) {
    const giPath = path10.join(root, ".gitignore");
    const giRule = `${manifest.memoryRoot}/`;
    const giExisting = readTextSafe(giPath) || "";
    const giLines = giExisting.split(/\r?\n/).map((l) => l.trim());
    if (!giLines.includes(giRule) && !giLines.includes(`/${giRule}`)) {
      const appended = (giExisting.endsWith("\n") || giExisting === "" ? giExisting : giExisting + "\n") + `
# \u9879\u76EE\u53F0\u8D26 V${manifest.protocolVersion} \u8BB0\u5FC6\u76EE\u5F55\u9694\u79BB
${giRule}
${manifestFile}
`;
      writeFileAtomic(giPath, appended);
    }
  }
  writeManifest(root, manifest);
  return {
    ok: true,
    isBrandNew,
    projectRoot: root,
    manifest,
    paths,
    created
  };
}
function getProjectStatus(projectRoot, conversationId = null) {
  const root = resolveRealSafe(projectRoot);
  const manifest = readManifest(root);
  const lock = conversationId ? getSessionLock(conversationId) : null;
  if (!manifest) {
    const subprojects = discoverSubprojects(root);
    return {
      initialized: false,
      projectRoot: root,
      lock,
      subprojects,
      message: subprojects.length > 0 ? `\u5F53\u524D\u76EE\u5F55\u672A\u5EFA\u7ACB\u53F0\u8D26\uFF0C\u4F46\u68C0\u6D4B\u5230 ${subprojects.length} \u4E2A\u5DF2\u5EFA\u53F0\u8D26\u7684\u5B50\u9879\u76EE\uFF0C\u53EF\u7528 ledger_lock \u9501\u5B9A\u3002` : "\u5F53\u524D\u76EE\u5F55\u5C1A\u672A\u521D\u59CB\u5316\u9879\u76EE\u53F0\u8D26\uFF0C\u8BF7\u5F81\u5F97\u4F7F\u7528\u8005\u540C\u610F\u540E\u8C03\u7528 ledger_init\u3002"
    };
  }
  const paths = resolveProjectPaths(root, manifest);
  const settings = resolveEffectiveSettings(manifest);
  const activeText = readTextSafe(paths.activePath) || "";
  const activeLines = countLines(activeText);
  const countFiles = (dir) => {
    if (!dir || !fs9.existsSync(dir)) return 0;
    try {
      return fs9.readdirSync(dir).filter((f) => f.endsWith(".md")).length;
    } catch {
      return 0;
    }
  };
  const transcriptPath = resolveTranscriptPath(conversationId);
  const contextPressure = estimateTranscriptPressure(transcriptPath, settings.estimatedContextChars, {
    compactionLimitTokens: settings.compactionLimitTokens || null
  });
  return {
    initialized: true,
    projectRoot: root,
    protocolVersion: protocolVersionOf(manifest, paths.manifestFile),
    manifestFile: paths.manifestFile,
    projectId: manifest.projectId || null,
    memoryRoot: paths.memoryRoot,
    revision: manifest.revision || 1,
    activeFile: path10.relative(root, paths.activePath).replace(/\\/g, "/"),
    activeLines,
    maxActiveLines: settings.maxActiveLines,
    overLineLimit: activeLines > settings.maxActiveLines,
    counts: {
      decisions: countFiles(paths.decisionsDir),
      goals: countFiles(paths.goalsDir),
      lessons: countFiles(paths.lessonsDir),
      handoffs: countFiles(paths.handoffDir)
    },
    logLevels: settings.logLevels,
    settingPrecedence: settings.settingPrecedence,
    blockInjection: settings.blockInjection,
    contextPressure,
    lock,
    manifest
  };
}
function locateRelocatedMemoryFile(memoryRoot, projectId, kind, key) {
  if (!memoryRoot || !fs9.existsSync(memoryRoot)) return null;
  const scanned = scanFingerprints(memoryRoot, projectId || null);
  const hit = scanned.found.find(
    (item) => item.fp?.kind === kind && (item.fp?.key === key || !key && item.fp?.key)
  );
  if (!hit) return null;
  return {
    relocated: true,
    absPath: hit.absPath,
    relPath: hit.path,
    fp: hit.fp,
    warning: `\u6587\u4EF6\u5DF2\u88AB\u6539\u540D\u6216\u642C\u5BB6\uFF1A\u9884\u671F\u4F4D\u7F6E\u672A\u627E\u5230 ${kind}/${key}\uFF0C\u4F46\u901A\u8FC7\u6307\u7EB9\u673A\u68B0\u5BFB\u56DE\u4E8E \`${hit.path}\`\u3002`
  };
}
function recoverManifestFromFingerprints(projectRoot, { write = false } = {}) {
  const root = resolveRealSafe(projectRoot);
  const scanned = scanFingerprints(root, null);
  if (scanned.found.length === 0) {
    return { ok: false, recovered: false, reason: "\u76EE\u5F55\u5185\u672A\u626B\u63CF\u5230\u4EFB\u4F55\u6709\u6548\u7684 dsh-ledger-fp \u6307\u7EB9\u6587\u4EF6\u3002" };
  }
  const counts = /* @__PURE__ */ new Map();
  for (const item of scanned.found) {
    const pid = item.fp.project;
    counts.set(pid, (counts.get(pid) || 0) + 1);
  }
  const [projectId] = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
  const mine = scanned.found.filter((i) => i.fp.project === projectId);
  let memoryRootRel = null;
  for (const item of mine) {
    const seg0 = item.path.split("/")[0];
    if (seg0 && seg0.endsWith("-ledger-memory")) {
      memoryRootRel = seg0;
      break;
    }
  }
  const relInMem = (p) => memoryRootRel && p.startsWith(`${memoryRootRel}/`) ? p.slice(memoryRootRel.length + 1) : p;
  const activeItem = mine.find((i) => i.fp.kind === "active");
  const journalItem = mine.find((i) => i.fp.kind === "journal");
  const prinItem = mine.find((i) => i.fp.kind === "principles");
  const hasV4Brand = mine.some((i) => i.fp?.brand === "v4");
  const recoveredProtocol = hasV4Brand ? PROTOCOL_V4 : memoryRootRel ? 3 : 2;
  const recoveredManifestFile = recoveredProtocol >= PROTOCOL_V4 ? MANIFEST_FILE_V4 : MANIFEST_FILE_LEGACY;
  const now = formatLocalTime(/* @__PURE__ */ new Date(), false);
  const recoveredManifest = {
    version: 1,
    protocolVersion: recoveredProtocol,
    projectId,
    active: activeItem ? relInMem(activeItem.path) : "LEDGER.md",
    archiveDir: "_ledger-archive",
    maxActiveLines: 350,
    autoGitAdd: false,
    archiveWeekMode: "month",
    createdAt: now,
    updatedAt: now,
    logDir: "_ledger-log",
    logLevels: { L0: true, L1: true, L2: true, L3: false, L4: true },
    revision: 1,
    journal: journalItem ? relInMem(journalItem.path) : "JOURNAL.md",
    principles: prinItem ? relInMem(prinItem.path) : "PRINCIPLES.md",
    changeRegisterMax: 12,
    decisionsDir: "decisions",
    lessonsDir: "lessons",
    goalsDir: "goals",
    ...memoryRootRel ? { memoryRoot: memoryRootRel } : {}
  };
  Object.defineProperty(recoveredManifest, "_manifestFile", {
    value: recoveredManifestFile,
    enumerable: false,
    configurable: true,
    writable: true
  });
  if (write) {
    writeManifest(root, recoveredManifest);
  }
  return {
    ok: true,
    recovered: write,
    projectId,
    matchedFiles: mine.length,
    manifest: recoveredManifest,
    kindsFound: Array.from(new Set(mine.map((i) => i.fp.kind)))
  };
}
function conformProjectLedger(projectRoot, { fix = false, stampAll = false } = {}) {
  const root = resolveRealSafe(projectRoot);
  let manifest = readManifest(root);
  if (!manifest) {
    const rec = recoverManifestFromFingerprints(root, { write: fix });
    if (rec.ok) {
      if (!fix) {
        return {
          ok: false,
          recoverable: true,
          issues: [`\u7F3A\u5C11 .dsh-ledger.json \u6E05\u5355\uFF0C\u4F46\u901A\u8FC7\u6307\u7EB9\u53CD\u67E5\u5230\u9879\u76EE ${rec.projectId}\uFF08${rec.matchedFiles} \u4E2A\u8BB0\u5FC6\u6587\u4EF6\uFF09\uFF0C\u4F20 fix=true \u53EF\u81EA\u52A8\u91CD\u5EFA\u6E05\u5355\u3002`],
          fixed: [],
          recoveredPreview: rec
        };
      }
      manifest = rec.manifest;
    } else {
      return { ok: false, issues: ["\u7F3A\u5C11 .dsh-ledger.json \u6E05\u5355"], fixed: [] };
    }
  }
  const paths = resolveProjectPaths(root, manifest);
  const issues = [];
  const fixed = [];
  if (!manifest.projectId) {
    issues.push("\u6E05\u5355\u7F3A\u5C11 16 \u4F4D projectId");
    if (fix) {
      manifest.projectId = newProjectId();
      fixed.push(`\u8865\u9F50 projectId=${manifest.projectId}`);
    }
  }
  const requiredDirs = [
    ["archiveDir", paths.archiveDir],
    ["logDir", paths.logDir],
    ["stashDir", paths.stashDir],
    ["handoffDir", paths.handoffDir]
  ];
  for (const [name, dir] of requiredDirs) {
    if (dir && !fs9.existsSync(dir)) {
      issues.push(`\u7F3A\u5C11\u76EE\u5F55 ${name} (${path10.relative(root, dir)})`);
      if (fix) {
        ensureDir(dir);
        fixed.push(`\u8865\u5EFA\u76EE\u5F55 ${name}`);
      }
    }
  }
  if (paths.isV3) {
    const giPath = path10.join(root, ".gitignore");
    const giText = readTextSafe(giPath) || "";
    const giRule = `${manifest.memoryRoot}/`;
    if (!giText.includes(giRule)) {
      issues.push(`.gitignore \u672A\u5305\u542B V3 \u8BB0\u5FC6\u76EE\u5F55\u9694\u79BB\u89C4\u5219 ${giRule}`);
      if (fix) {
        writeFileAtomic(giPath, (giText ? giText.trimEnd() + "\n" : "") + `${giRule}
`);
        fixed.push(`\u8FFD\u52A0 .gitignore \u89C4\u5219 ${giRule}`);
      }
    }
  }
  const relocatedFiles = [];
  const expectedCore = [
    ["active", "LEDGER.md", paths.activePath],
    ["journal", "JOURNAL.md", paths.journalPath],
    ["principles", "PRINCIPLES.md", paths.principlesPath]
  ];
  for (const [kind, key, expectedAbs] of expectedCore) {
    if (expectedAbs && !fs9.existsSync(expectedAbs)) {
      const hit = locateRelocatedMemoryFile(paths.memoryRoot, manifest.projectId, kind, key);
      if (hit) {
        relocatedFiles.push({ kind, expectedKey: key, actualRelPath: hit.relPath });
        issues.push(hit.warning);
      }
    }
  }
  let stampedCount = 0;
  const fpBrand = fingerprintBrandOf(manifest);
  if (fix && stampAll && manifest.projectId && fs9.existsSync(paths.memoryRoot)) {
    const targets = [
      ["active", "LEDGER.md", paths.activePath],
      ["journal", "JOURNAL.md", paths.journalPath],
      ["principles", "PRINCIPLES.md", paths.principlesPath],
      ["security", "SECURITY.md", paths.securityPath]
    ];
    for (const [kind, key, abs] of targets) {
      if (abs && fs9.existsSync(abs) && isUnderReal(paths.memoryRoot, abs)) {
        const raw = readTextSafe(abs) || "";
        if (!extractFingerprint(raw)) {
          writeFileAtomic(abs, stampFingerprint(raw, { kind, project: manifest.projectId, key, brand: fpBrand }));
          stampedCount++;
        }
      }
    }
    for (const [kind, dir] of [
      ["decisions", paths.decisionsDir],
      ["goals", paths.goalsDir],
      ["lessons", paths.lessonsDir]
    ]) {
      if (!dir || !fs9.existsSync(dir)) continue;
      for (const ent of fs9.readdirSync(dir, { withFileTypes: true })) {
        if (!ent.isFile() || !ent.name.endsWith(".md") || ent.name.startsWith("_")) continue;
        const abs = path10.join(dir, ent.name);
        if (!isUnderReal(paths.memoryRoot, abs)) continue;
        const raw = readTextSafe(abs) || "";
        if (!extractFingerprint(raw)) {
          writeFileAtomic(abs, stampFingerprint(raw, { kind, project: manifest.projectId, key: ent.name.slice(0, -3), brand: fpBrand }));
          stampedCount++;
        }
      }
    }
    if (stampedCount > 0) fixed.push(`\u4E3A\u8BB0\u5FC6\u76EE\u5F55\u5185 ${stampedCount} \u4E2A\u6587\u4EF6\u8865\u94FA\u4E09\u5904\u6307\u7EB9`);
  }
  const fpScan = scanFingerprints(paths.memoryRoot, manifest.projectId);
  if (fpScan.rejected.length > 0) {
    issues.push(`\u53D1\u73B0 ${fpScan.rejected.length} \u4E2A\u6307\u7EB9\u6821\u9A8C\u5F02\u5E38\u6216\u9879\u76EE\u4E0D\u5339\u914D\u7684\u6587\u4EF6`);
  }
  const mirrorStatus = verifyManifestMirror(root, manifest);
  if (mirrorStatus.applicable && !mirrorStatus.inSync) {
    const mfName = mirrorStatus.fileName || paths.manifestFile;
    issues.push(
      mirrorStatus.reason === "missing_mirror" ? `\u7F3A\u5C11\u8BB0\u5FC6\u76EE\u5F55\u6E05\u5355\u955C\u50CF (${manifest.memoryRoot}/${mfName})` : `\u8BB0\u5FC6\u76EE\u5F55\u6E05\u5355\u955C\u50CF\u4E0E\u9879\u76EE\u6839\u5185\u5BB9\u4E0D\u4E00\u81F4 (${manifest.memoryRoot}/${mfName})`
    );
    if (fix) {
      const synced = syncManifestMirror(root, manifest);
      if (synced.ok) fixed.push(`\u5DF2\u540C\u6B65\u4FEE\u590D\u6E05\u5355\u955C\u50CF ${manifest.memoryRoot}/${mfName}`);
    }
  }
  if (fix && fixed.length > 0) {
    writeManifest(root, manifest);
  }
  return {
    ok: issues.length === 0,
    projectRoot: root,
    protocolVersion: manifest.protocolVersion || (paths.isV3 ? 3 : 2),
    issues,
    fixed,
    relocatedFiles,
    stampedCount,
    mirrorStatus: fix && mirrorStatus.applicable ? verifyManifestMirror(root, manifest) : mirrorStatus,
    fingerprintSummary: {
      validCount: fpScan.found.length,
      rejectedCount: fpScan.rejected.length
    }
  };
}
function migrateProjectLedger(projectRoot, { op = "v4", dryRun = true } = {}) {
  const root = resolveRealSafe(projectRoot);
  const manifest = readManifest(root);
  if (!manifest) {
    return { ok: false, error: "\u5F53\u524D\u76EE\u5F55\u6CA1\u6709 .ledger-memory.json \u6216 .dsh-ledger.json\uFF0C\u65E0\u6CD5\u8FC1\u79FB\u3002" };
  }
  const paths = resolveProjectPaths(root, manifest);
  const actions = [];
  if (op === "v4") {
    const curProto = protocolVersionOf(manifest, paths.manifestFile);
    const hasLegacyFile = fs9.existsSync(path10.join(root, MANIFEST_FILE_LEGACY));
    const scanned = scanFingerprints(paths.memoryRoot, manifest.projectId || null);
    const v3FpFiles = scanned.found.filter((f) => f.fp?.brand === "v3");
    if (curProto >= PROTOCOL_V4 && !hasLegacyFile && v3FpFiles.length === 0) {
      return {
        ok: true,
        op: "v4",
        dryRun,
        alreadyV4: true,
        message: "\u8BE5\u9879\u76EE\u5DF2\u662F V4 \u4E2D\u7ACB\u534F\u8BAE\uFF08.ledger-memory.json + ledger-fp-*\uFF09\uFF0C\u65E0\u9700\u8FC1\u79FB\u3002",
        actions: []
      };
    }
    const targetMemoryRootRel = manifest.memoryRoot || `${path10.basename(root)}-ledger-memory`;
    if (!paths.isV3) {
      actions.push({ type: "note", detail: `\u5F53\u524D\u4E3A V2 \u6241\u5E73\u5E03\u5C40\uFF0C\u5EFA\u8BAE\u5148\u8FD0\u884C op:"v3" \u9694\u79BB\u5230 ${targetMemoryRootRel}/\uFF0C\u672C\u6B65\u5C06\u539F\u5730\u5347\u7EA7\u6E05\u5355\u4E0E\u6307\u7EB9\u4E3A V4\u3002` });
    }
    if (hasLegacyFile) {
      actions.push({ type: "manifest", from: MANIFEST_FILE_LEGACY, to: MANIFEST_FILE_V4 });
    }
    if (paths.isV3) {
      actions.push({ type: "mirror", to: `${manifest.memoryRoot}/${MANIFEST_FILE_V4}` });
    }
    for (const item of v3FpFiles) {
      actions.push({ type: "restamp_fingerprint", file: item.path, from: "dsh-fp-*", to: "ledger-fp-*" });
    }
    if (!dryRun) {
      const nextManifest = {
        ...manifest,
        protocolVersion: Math.max(curProto, PROTOCOL_V4),
        migratedFrom: curProto,
        migratedAt: formatLocalTime(/* @__PURE__ */ new Date(), true)
      };
      Object.defineProperty(nextManifest, "_manifestFile", {
        value: MANIFEST_FILE_V4,
        enumerable: false,
        configurable: true,
        writable: true
      });
      writeManifest(root, nextManifest);
      let restamped = 0;
      for (const item of v3FpFiles) {
        if (!isUnderReal(paths.memoryRoot, item.absPath)) continue;
        const raw = readTextSafe(item.absPath);
        if (raw === null) continue;
        const nextText = stampFingerprint(raw, {
          kind: item.fp.kind,
          project: item.fp.project,
          key: item.fp.key,
          v: item.fp.v,
          brand: "v4"
        });
        writeFileAtomic(item.absPath, nextText);
        restamped++;
      }
      const giPath = path10.join(root, ".gitignore");
      if (fs9.existsSync(giPath)) {
        const giText = readTextSafe(giPath) || "";
        const giLines = giText.split(/\r?\n/).map((l) => l.trim());
        if (!giLines.includes(MANIFEST_FILE_V4)) {
          const appended = (giText.endsWith("\n") || giText === "" ? giText : giText + "\n") + `${MANIFEST_FILE_V4}
`;
          writeFileAtomic(giPath, appended);
        }
      }
      if (fs9.existsSync(path10.join(root, MANIFEST_FILE_V4))) {
        const legacyRoot = path10.join(root, MANIFEST_FILE_LEGACY);
        if (fs9.existsSync(legacyRoot)) {
          try {
            fs9.unlinkSync(legacyRoot);
          } catch {
          }
        }
        if (paths.isV3) {
          const legacyMirror = path10.join(paths.memoryRoot, MANIFEST_FILE_LEGACY);
          if (fs9.existsSync(legacyMirror)) {
            try {
              fs9.unlinkSync(legacyMirror);
            } catch {
            }
          }
        }
      }
      return {
        ok: true,
        op: "v4",
        dryRun: false,
        protocolVersion: nextManifest.protocolVersion,
        manifestFile: MANIFEST_FILE_V4,
        memoryRoot: manifest.memoryRoot || null,
        restampedCount: restamped,
        actions
      };
    }
    return {
      ok: true,
      op: "v4",
      dryRun: true,
      currentProtocol: curProto,
      targetProtocol: Math.max(curProto, PROTOCOL_V4),
      v3FingerprintFiles: v3FpFiles.length,
      zeroDirectoryMove: true,
      actions
    };
  }
  if (op === "v3") {
    if (paths.isV3) {
      return { ok: true, dryRun, alreadyV3: true, message: "\u8BE5\u9879\u76EE\u5DF2\u7ECF\u662F V3 \u8BB0\u5FC6\u76EE\u5F55\u9694\u79BB\u67B6\u6784\uFF0C\u65E0\u9700\u8FC1\u79FB\u3002", actions: [] };
    }
    const targetMemoryRootRel = `${path10.basename(root)}-ledger-memory`;
    const targetMemoryRoot = path10.join(root, targetMemoryRootRel);
    const itemsToMove = [
      manifest.active || "LEDGER.md",
      manifest.journal || "JOURNAL.md",
      manifest.principles || "PRINCIPLES.md",
      manifest.decisionsDir || "decisions",
      manifest.goalsDir || "goals",
      manifest.lessonsDir || "lessons",
      manifest.archiveDir || "_ledger-archive",
      manifest.logDir || "_ledger-log",
      manifest.stashDir || "_stash",
      manifest.handoffDir || "_handoff",
      "extensions"
    ];
    for (const rel of itemsToMove) {
      const src = path10.join(root, rel);
      const dst = path10.join(targetMemoryRoot, rel);
      if (fs9.existsSync(src)) {
        actions.push({ from: rel, to: `${targetMemoryRootRel}/${rel}` });
        if (!dryRun) {
          ensureDir(path10.dirname(dst));
          fs9.renameSync(src, dst);
        }
      }
    }
    if (!dryRun) {
      manifest.memoryRoot = targetMemoryRootRel;
      manifest.protocolVersion = 3;
      writeManifest(root, manifest);
    }
    return { ok: true, op: "v3", dryRun, targetMemoryRoot: targetMemoryRootRel, actions };
  }
  if (op === "split") {
    const legacyDecisions = path10.join(paths.memoryRoot, manifest.decisions || "DECISIONS.md");
    if (!fs9.existsSync(legacyDecisions)) {
      return { ok: true, op: "split", dryRun, message: "\u672A\u68C0\u6D4B\u5230\u5355\u6587\u4EF6 DECISIONS.md\uFF0C\u65E0\u9700\u62C6\u5206\u3002", actions: [] };
    }
    const raw = readTextSafe(legacyDecisions) || "";
    const sections = raw.split(/(?=^##\s+D\d+)/m).filter((s) => /^##\s+D\d+/.test(s.trim()));
    const targetDir = path10.join(paths.memoryRoot, manifest.decisionsDir || "decisions");
    for (const sec of sections) {
      const m = sec.match(/^##\s+(D\d+)/);
      if (!m) continue;
      const key = m[1];
      const dst = path10.join(targetDir, `${key}.md`);
      actions.push({ key, to: path10.relative(root, dst).replace(/\\/g, "/") });
      if (!dryRun) {
        ensureDir(targetDir);
        const content = sec.trim() + "\n";
        const finalText = manifest.projectId ? stampFingerprint(content, {
          kind: "decisions",
          project: manifest.projectId,
          key,
          brand: fingerprintBrandOf(manifest)
        }) : content;
        writeFileAtomic(dst, finalText);
      }
    }
    if (!dryRun) {
      manifest.decisionsDir = manifest.decisionsDir || "decisions";
      writeManifest(root, manifest);
    }
    return { ok: true, op: "split", dryRun, cardCount: actions.length, actions };
  }
  return { ok: false, error: `\u672A\u77E5\u8FC1\u79FB\u64CD\u4F5C op=${op}\uFF0C\u4EC5\u652F\u6301 "v4"\u3001"v3" \u6216 "split"\u3002` };
}

// packages/core/src/principle-guard.js
var FILE_MUTATION_TOOL_RE = /(write|edit|replace|create|modify|save|delete|remove|rename|move|append|prepend|insert|upsert|patch_file)/i;
var PATCH_TOOL_RE = /(apply_patch|apply_diff|patch)/i;
var SHELL_TOOL_RE = /(^|_)(bash|sh|zsh|shell|run_command|exec|execute_command|terminal|powershell|pwsh|cmd)($|_)/i;
var SHELL_MUTATION_OP_RE = /(>>?|<<|\btee\b|\bsed\s+-i\b|\bawk\b.*-i|\brm\b|\bdel\b|\berase\b|\bRemove-Item\b|\bSet-Content\b|\bAdd-Content\b|\bOut-File\b|\bmv\b|\bMove-Item\b|\bcp\b|\bCopy-Item\b|\btruncate\b|\bpython3?\b|\bnode\b|\bperl\b|\bruby\b)/i;
function resolveProtectedTargets(projectRoot, cwd = "") {
  const baseNames = /* @__PURE__ */ new Set(["PRINCIPLES.MD"]);
  const absKeys = /* @__PURE__ */ new Set();
  const root = projectRoot || cwd || "";
  if (root) {
    try {
      const manifest = readManifest(root);
      if (manifest) {
        const paths = resolveProjectPaths(root, manifest);
        if (paths?.principlesPath) {
          absKeys.add(normalizePathKey(paths.principlesPath));
          const bn = path11.basename(paths.principlesPath).toUpperCase();
          if (bn) baseNames.add(bn);
        }
        if (manifest.principles) {
          const bn = path11.basename(String(manifest.principles)).toUpperCase();
          if (bn) baseNames.add(bn);
        }
      }
    } catch {
    }
  }
  return { baseNames, absKeys, root };
}
function matchesTargetPath(rawPath, targets) {
  if (!rawPath || typeof rawPath !== "string") return null;
  const cleaned = rawPath.trim().replace(/^["']|["']$/g, "");
  if (!cleaned) return null;
  const bn = path11.basename(cleaned.replace(/\\/g, "/")).toUpperCase();
  if (targets.baseNames.has(bn)) return bn;
  if (targets.root && targets.absKeys.size > 0) {
    const resolved = path11.isAbsolute(cleaned) ? cleaned : path11.resolve(targets.root, cleaned);
    if (targets.absKeys.has(normalizePathKey(resolved))) return bn || "PRINCIPLES.MD";
  }
  return null;
}
function collectCandidatePaths(args = {}) {
  const list = [];
  if (!args || typeof args !== "object") return list;
  const singleKeys = [
    "path",
    "Path",
    "filePath",
    "file_path",
    "TargetFile",
    "targetFile",
    "target_file",
    "file",
    "filename",
    "destination",
    "dest",
    "target",
    "old_path",
    "new_path",
    "from",
    "to"
  ];
  for (const k of singleKeys) {
    if (typeof args[k] === "string" && args[k].trim()) list.push(args[k]);
  }
  if (Array.isArray(args.paths)) {
    for (const p of args.paths) {
      if (typeof p === "string" && p.trim()) list.push(p);
    }
  }
  if (Array.isArray(args.files)) {
    for (const f of args.files) {
      if (typeof f === "string" && f.trim()) list.push(f);
      else if (f && typeof f === "object" && typeof (f.path || f.filePath) === "string") {
        list.push(f.path || f.filePath);
      }
    }
  }
  return list;
}
function extractPatchTargets(args = {}) {
  const texts = [];
  for (const k of ["patch", "input", "diff", "content", "Patch", "patchText"]) {
    if (typeof args?.[k] === "string" && args[k].trim()) texts.push(args[k]);
  }
  const found = [];
  const headerRe = /^(?:\*{3}\s+(?:Update|Add|Delete)\s+File:\s*|\*{3}\s+Move\s+to:\s*|\+\+\+\s+(?:b\/)?|---\s+(?:a\/)?)(.+)$/gm;
  for (const text of texts) {
    let m;
    while ((m = headerRe.exec(text)) !== null) {
      const candidate = String(m[1] || "").trim().split(/\t/)[0];
      if (candidate && candidate !== "/dev/null") found.push(candidate);
    }
  }
  return found;
}
function extractShellCommand(args = {}) {
  if (typeof args === "string") return args;
  if (!args || typeof args !== "object") return "";
  for (const k of ["command", "CommandLine", "cmd", "script", "input"]) {
    if (typeof args[k] === "string" && args[k].trim()) return args[k];
  }
  if (Array.isArray(args.argv)) return args.argv.join(" ");
  if (Array.isArray(args.args)) return args.args.join(" ");
  return "";
}
function detectPrincipleMutation(projectRoot, toolName, args = {}, { cwd = "" } = {}) {
  const tName = String(toolName || "").trim();
  if (!tName) return { matched: false };
  if (/^ledger_(propose_principle|principles_access|status|read|search|index|recall|log)$/i.test(tName)) {
    return { matched: false };
  }
  const targets = resolveProtectedTargets(projectRoot, cwd);
  if (PATCH_TOOL_RE.test(tName)) {
    const patchPaths = [...collectCandidatePaths(args), ...extractPatchTargets(args)];
    for (const p of patchPaths) {
      const hit = matchesTargetPath(p, targets);
      if (hit) {
        return {
          matched: true,
          channel: "patch",
          targetName: hit,
          reason: `\u68C0\u6D4B\u5230\u901A\u8FC7\u8865\u4E01\u5DE5\u5177\uFF08${tName}\uFF09\u5C1D\u8BD5\u4FEE\u6539\u6839\u672C\u539F\u5219\u6587\u4EF6\uFF08${hit}\uFF09\uFF0C\u8BF7\u6539\u7528 ledger_propose_principle \u63D0\u8BAE\u6216\u5148\u901A\u8FC7 ledger_principles_access \u7533\u8BF7\u6388\u6743\u3002`
        };
      }
    }
  }
  if (SHELL_TOOL_RE.test(tName)) {
    const cmdText = extractShellCommand(args);
    if (cmdText && SHELL_MUTATION_OP_RE.test(cmdText)) {
      const upperCmd = cmdText.toUpperCase();
      for (const bn of targets.baseNames) {
        if (upperCmd.includes(bn)) {
          return {
            matched: true,
            channel: "shell",
            targetName: bn,
            reason: `\u68C0\u6D4B\u5230\u901A\u8FC7\u7EC8\u7AEF\u547D\u4EE4\uFF08${tName}\uFF09\u5C1D\u8BD5\u6539\u5199\u6839\u672C\u539F\u5219\u6587\u4EF6\uFF08${bn}\uFF09\uFF0C\u8BF7\u6539\u7528 ledger_propose_principle \u63D0\u8BAE\u6216\u5148\u901A\u8FC7 ledger_principles_access \u7533\u8BF7\u6388\u6743\u3002`
          };
        }
      }
    }
    return { matched: false };
  }
  if (FILE_MUTATION_TOOL_RE.test(tName)) {
    for (const p of collectCandidatePaths(args)) {
      const hit = matchesTargetPath(p, targets);
      if (hit) {
        return {
          matched: true,
          channel: "file",
          targetName: hit,
          reason: `\u68C0\u6D4B\u5230\u5C1D\u8BD5\u76F4\u63A5\u4FEE\u6539\u6839\u672C\u539F\u5219\u6587\u4EF6\uFF08${hit}\uFF09\uFF0C\u8BF7\u6539\u7528 ledger_propose_principle \u63D0\u8BAE\u6216\u5148\u901A\u8FC7 ledger_principles_access \u7533\u8BF7\u9650\u65F6\u6388\u6743\u3002`
        };
      }
    }
  }
  return { matched: false };
}

// packages/core/src/cards.js
import fs11 from "node:fs";
import path13 from "node:path";

// packages/core/src/v5-protocol.js
import fs10 from "node:fs";
import path12 from "node:path";
var V5_PROTOCOL_VERSION = 5;
var V5_UPGRADE_PROGRESS_REL = "_v5-upgrade-progress.json";
var V5_STATUS_SPECS = Object.freeze({
  active: Object.freeze({
    code: "active",
    label: "\u751F\u6548\u4E2D",
    group: "active",
    inRegularMap: true,
    inWarningPool: false,
    weightMultiplier: 1,
    hint: "\u5F53\u524D\u6B63\u5728\u6267\u884C\u7684\u89C4\u5219\u3001\u6709\u6548\u8BBE\u8BA1\u6216\u73B0\u884C\u771F\u503C"
  }),
  in_progress: Object.freeze({
    code: "in_progress",
    label: "\u63A8\u8FDB\u4E2D",
    group: "active",
    inRegularMap: true,
    inWarningPool: false,
    weightMultiplier: 1.25,
    hint: "\u6B63\u5728\u63A8\u8FDB\u7684\u4EFB\u52A1\u6216\u65B9\u6848\uFF08\u987B\u5199\u660E\u505A\u5230\u54EA\uFF09"
  }),
  blocked: Object.freeze({
    code: "blocked",
    label: "\u53D7\u963B\u5361\u4F4F",
    group: "active",
    inRegularMap: true,
    inWarningPool: false,
    weightMultiplier: 1.2,
    hint: "\u660E\u786E\u5361\u5728\u5916\u90E8/\u5185\u90E8\u4F9D\u8D56\uFF08\u987B\u5199\u660E\u7F3A\u4EC0\u4E48\u624D\u80FD\u89E3\uFF09"
  }),
  unverified: Object.freeze({
    code: "unverified",
    label: "\u5F85\u9A8C\u8BC1",
    group: "active",
    inRegularMap: true,
    inWarningPool: false,
    weightMultiplier: 0.85,
    hint: "\u5199\u4E0B\u4E86\u4F46\u5C1A\u672A\u5B9E\u6D4B\u6838\u9A8C\uFF08\u5524\u9192\u65F6\u5F3A\u5236\u6302 \u26A0\uFE0F\u672A\u9A8C\u8BC1 \u6807\u8BB0\uFF09"
  }),
  failed: Object.freeze({
    code: "failed",
    label: "\u8BD5\u9519\u5931\u8D25",
    group: "warning",
    inRegularMap: false,
    inWarningPool: true,
    weightMultiplier: 0,
    hint: "\u8BD5\u8FC7\u5E76\u8BC1\u5B9E\u8DD1\u4E0D\u901A\uFF08\u5E73\u65F6\u9000\u51FA\u5E38\u89C4\u699C\uFF0C\u8E29\u4E2D\u540C\u65B9\u6848\u9AD8\u4F18\u5F39\u9632\u91CD\u8E29\u8B66\u793A\uFF09"
  }),
  rejected: Object.freeze({
    code: "rejected",
    label: "\u4E3B\u52A8\u5426\u51B3",
    group: "warning",
    inRegularMap: false,
    inWarningPool: true,
    weightMultiplier: 0,
    hint: "\u660E\u786E\u62CD\u677F\u4E0D\u505A\uFF08\u5E73\u65F6\u9759\u9ED8\uFF0C\u518D\u6B21\u63D0\u8BAE\u540C\u65B9\u5411\u65F6\u5F39\u56DE\u7406\u7531\uFF09"
  }),
  done: Object.freeze({
    code: "done",
    label: "\u5DF2\u5B8C\u6210",
    group: "retired",
    inRegularMap: false,
    inWarningPool: false,
    weightMultiplier: 0.25,
    hint: "\u5DF2\u4EA4\u4ED8\u5E76\u9A8C\u8BC1\u901A\u8FC7\u7684\u5386\u53F2\u4E8B\u5B9E\uFF08\u964D\u6743\u9000\u51FA\u524D\u6392\uFF0C\u53EF\u968F\u65F6\u67E5\u9605\uFF09"
  }),
  superseded: Object.freeze({
    code: "superseded",
    label: "\u5DF2\u88AB\u66FF\u4EE3",
    group: "retired",
    inRegularMap: false,
    inWarningPool: false,
    weightMultiplier: 0,
    hint: "\u65E7\u7ED3\u8BBA\u5DF2\u88AB\u65B0\u5361\u63A8\u7FFB\uFF08\u786C\u5254\u9664\u5E38\u89C4\u699C\uFF0C\u68C0\u7D22\u547D\u4E2D\u65F6\u81EA\u52A8\u91CD\u5B9A\u5411\u5230 replaced_by\uFF09"
  }),
  deferred: Object.freeze({
    code: "deferred",
    label: "\u6682\u7F13\u6401\u7F6E",
    group: "retired",
    inRegularMap: false,
    inWarningPool: false,
    weightMultiplier: 0.2,
    hint: "\u4EE5\u540E\u53EF\u80FD\u505A\u3001\u5F53\u524D\u6682\u7F13\uFF08\u6CE8\u660E\u91CD\u542F\u6761\u4EF6\uFF09"
  }),
  deprecated: Object.freeze({
    code: "deprecated",
    label: "\u5DF2\u5E9F\u5F03",
    group: "retired",
    inRegularMap: false,
    inWarningPool: false,
    weightMultiplier: 0,
    hint: "\u4F9D\u8D56\u524D\u63D0\u5DF2\u6D88\u5931\u3001\u4E0D\u518D\u9002\u7528\uFF08\u786C\u5254\u9664\u5E38\u89C4\u699C\uFF0C\u4EC5\u7559\u78C1\u76D8\u4F9B\u8003\u53E4\uFF09"
  }),
  custom: Object.freeze({
    code: "custom",
    label: "\u81EA\u5B9A\u4E49",
    group: "active",
    inRegularMap: true,
    inWarningPool: false,
    weightMultiplier: 1,
    hint: "\u5F00\u53D1\u8005\u4E3B\u52A8\u8981\u6C42\u65F6\u7684\u7279\u522B\u6807\u8BB0\uFF08\u9700\u914D customLabel\uFF0C\u9ED8\u8BA4\u6309 active \u6743\u91CD\u6B63\u5E38\u5C55\u793A\uFF09"
  })
});
var V5_STATUS_LIST = Object.freeze(Object.keys(V5_STATUS_SPECS));
var V5_CONFIDENCE_LIST = Object.freeze(["verified", "inferred", "unverified"]);
function v5NormalizeStatus(raw) {
  if (typeof raw !== "string") return void 0;
  const k = raw.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(V5_STATUS_SPECS, k) ? k : void 0;
}
function v5StatusSpecOf(status) {
  const norm = v5NormalizeStatus(status);
  if (norm !== void 0) return V5_STATUS_SPECS[norm];
  return {
    code: "legacy",
    label: "\u672A\u6807\u6CE8",
    group: "legacy",
    inRegularMap: true,
    inWarningPool: false,
    weightMultiplier: 0.6,
    hint: "\u5C1A\u672A\u8865\u5145 V5 \u62AC\u5934\u7684\u5B58\u91CF\u65E7\u5361\uFF08\u53D6\u6D88\u7F3A\u503C\u7EA2\u5229\uFF0C\u4E0D\u518D\u538B\u8FC7\u73B0\u884C\u5361\uFF09"
  };
}
function v5NormalizeList(val, maxItems = 16) {
  if (typeof val === "string" && val.trimStart().startsWith("[")) {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) val = parsed;
    } catch {
      val = (val.slice(val.indexOf("[") + 1).replace(/\]\s*$/, "").match(/"(?:\\.|[^"\\])*"|[^",，、;；|]+/g) ?? []).map((item) => {
        try {
          return item.startsWith('"') ? JSON.parse(item) : item;
        } catch {
          return item;
        }
      });
    }
  }
  const arr = Array.isArray(val) ? val : typeof val === "string" ? val.replace(/^\[/, "").replace(/\]$/, "").split(/[,，、;；|]/) : [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of arr) {
    const s = String(item ?? "").trim().replace(/^["'`]+|["'`]+$/g, "").trim();
    if (s === "" || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}
function v5FormatYamlList(items) {
  const clean = v5NormalizeList(items);
  if (clean.length === 0) return "[]";
  return clean.some((x) => /[,，、;；|\[\]:#"`\r\n]/.test(x)) ? JSON.stringify(clean).replace(/`/g, "\\u0060") : `[${clean.join(", ")}]`;
}
function v5ExtractLineField(headText, patterns) {
  for (const re of patterns) {
    const m = headText.match(re);
    if (m && typeof m[1] === "string" && m[1].trim() !== "") {
      return m[1].trim();
    }
  }
  return "";
}
function parseV5Header(text) {
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  const head = src.slice(0, 3200);
  const fmMatch = head.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  const fmRaw = fmMatch ? fmMatch[1] : "";
  const afterFm = fmMatch ? head.slice(fmMatch[0].length) : head;
  const kv = /* @__PURE__ */ Object.create(null);
  if (fmRaw !== "") {
    for (const line of fmRaw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
      if (!m) continue;
      const k = m[1].trim();
      if (k === "dsh-fp-front" || k === "ledger-fp-front") continue;
      kv[k] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  const v5MetaLine = v5ExtractLineField(afterFm, [/^>\s*\*\*V5抬头\*\*\s*[:：]\s*(.+)$/m]);
  const v5ScopeLine = v5ExtractLineField(afterFm, [/^>\s*\*\*范围与触发\*\*\s*[:：]\s*(.+)$/m]);
  const v5RelLine = v5ExtractLineField(afterFm, [/^>\s*\*\*替代关系\*\*\s*[:：]\s*(.+)$/m]);
  const extractInlineField = (line, keyName) => {
    if (!line) return "";
    const m = line.match(new RegExp("`" + keyName + ":\\s*([^`]+)`"));
    return m ? m[1].trim() : "";
  };
  kv.status = extractInlineField(v5MetaLine, "status") || kv.status;
  for (const [line, keys] of [
    [v5MetaLine, ["confidence", "created", "updated"]],
    [v5ScopeLine, ["scope", "triggers", "files"]],
    [v5RelLine, ["supersedes", "replaced_by"]]
  ]) {
    for (const key of keys) kv[key] = extractInlineField(line, key) || kv[key];
  }
  if (!kv.customLabel) {
    const clm = v5MetaLine.match(/`status:\s*custom`（([^）]+)）/);
    if (clm) kv.customLabel = clm[1].trim();
    else kv.customLabel = extractInlineField(v5MetaLine, "customLabel");
  }
  const parsedStatus = v5NormalizeStatus(kv.status);
  const isV5 = parsedStatus !== void 0;
  const status = parsedStatus ?? "legacy";
  const customLabel = kv.customLabel || kv.custom_label || "";
  const confidence = V5_CONFIDENCE_LIST.includes(kv.confidence) ? kv.confidence : isV5 ? "verified" : "unverified";
  const created = kv.created || v5ExtractLineField(afterFm, [/^-\s*(?:日期|时间)\s*[:：]\s*(.+)$/m]);
  const updated = kv.updated || created;
  const scope = v5NormalizeList(
    kv.scope || [v5ExtractLineField(afterFm, [/^-\s*适用范围\s*[:：]\s*(.+)$/m])],
    12
  );
  const triggers = v5NormalizeList(kv.triggers, 16);
  const files = v5NormalizeList(
    kv.files || v5ExtractLineField(afterFm, [/^-\s*(?:相关文件|关联锚点|出处)\s*[:：]\s*(.+)$/m]),
    12
  );
  const supersedes = v5NormalizeList(kv.supersedes, 8);
  const replacedBy = (kv.replaced_by || kv.replacedBy || "").trim();
  const summary = v5ExtractLineField(afterFm, [
    /^>\s*\*\*结论与边界\*\*\s*[:：]\s*(.+)$/m,
    /^-\s*正解\s*[:：]\s*(.+)$/m,
    /^-\s*标题\s*[:：]\s*(.+)$/m
  ]) || "";
  const progress = v5ExtractLineField(afterFm, [/^>\s*\*\*进度与去向\*\*\s*[:：]\s*(.+)$/m]);
  const rationale = v5ExtractLineField(afterFm, [
    /^>\s*\*\*为何如此[^*]*\*\*\s*[:：]\s*(.+)$/m,
    /^-\s*根因\s*[:：]\s*(.+)$/m
  ]) || "";
  const headingLine = afterFm.split(/\r?\n/).map((l) => l.trim()).find((l) => /^#{1,3}\s+/.test(l));
  const title = kv.title || (headingLine ? headingLine.replace(/^#+\s*/, "").replace(/\s*<!--\s*(?:dsh-id|ledger-id):[^>]*-->\s*$/, "").trim() : "");
  return {
    isV5,
    legacy: !isV5,
    status,
    statusLabel: status === "custom" && customLabel ? `\u81EA\u5B9A\u4E49:${customLabel}` : v5StatusSpecOf(status).label,
    customLabel,
    confidence,
    title,
    created,
    updated,
    scope,
    triggers,
    files,
    supersedes,
    replacedBy,
    summary,
    progress,
    rationale
  };
}
function renderV5SummaryCallout(meta) {
  const lines = [];
  const st = v5NormalizeStatus(meta.status) ?? "active";
  const stPart = st === "custom" && meta.customLabel ? `\`status: custom\`\uFF08${meta.customLabel}\uFF09` : `\`status: ${st}\``;
  const metaParts = [
    stPart,
    `\`confidence: ${meta.confidence || "verified"}\``,
    ...meta.created ? [`\`created: ${meta.created}\``] : [],
    ...meta.updated ? [`\`updated: ${meta.updated}\``] : []
  ];
  lines.push(`> **V5\u62AC\u5934**\uFF1A${metaParts.join(" \xB7 ")}`);
  const scopeParts = [];
  if (Array.isArray(meta.scope) && meta.scope.length > 0) scopeParts.push(`\`scope: ${v5FormatYamlList(meta.scope)}\``);
  if (Array.isArray(meta.triggers) && meta.triggers.length > 0) scopeParts.push(`\`triggers: ${v5FormatYamlList(meta.triggers)}\``);
  if (Array.isArray(meta.files) && meta.files.length > 0) scopeParts.push(`\`files: ${v5FormatYamlList(meta.files)}\``);
  if (scopeParts.length > 0) lines.push(`> **\u8303\u56F4\u4E0E\u89E6\u53D1**\uFF1A${scopeParts.join(" \xB7 ")}`);
  const relParts = [];
  if (Array.isArray(meta.supersedes) && meta.supersedes.length > 0) {
    relParts.push(`\`supersedes: ${v5FormatYamlList(meta.supersedes)}\``);
  }
  if (typeof meta.replacedBy === "string" && meta.replacedBy.trim() !== "") {
    relParts.push(`\`replaced_by: ${meta.replacedBy.trim()}\``);
  }
  if (relParts.length > 0) lines.push(`> **\u66FF\u4EE3\u5173\u7CFB**\uFF1A${relParts.join(" \xB7 ")}`);
  if (typeof meta.summary === "string" && meta.summary.trim() !== "") {
    lines.push(`> **\u7ED3\u8BBA\u4E0E\u8FB9\u754C**\uFF1A${meta.summary.trim().replace(/\r?\n+/g, " ")}`);
  }
  if (typeof meta.progress === "string" && meta.progress.trim() !== "") {
    lines.push(`> **\u8FDB\u5EA6\u4E0E\u53BB\u5411**\uFF1A${meta.progress.trim().replace(/\r?\n+/g, " ")}`);
  }
  if (typeof meta.rationale === "string" && meta.rationale.trim() !== "") {
    lines.push(`> **\u4E3A\u4F55\u5982\u6B64 / \u4E3A\u4F55\u5931\u8D25\u6216\u4E0D\u505A**\uFF1A${meta.rationale.trim().replace(/\r?\n+/g, " ")}`);
  }
  return lines.join("\n");
}
function applyV5HeaderToText(rawText, patch = {}, fpIdentity = void 0) {
  const orig = String(rawText ?? "").replace(/^\uFEFF/, "");
  const r3 = readFingerprint3(orig);
  const existing = parseV5Header(orig);
  const nowDay = formatLocalTime(/* @__PURE__ */ new Date()).slice(0, 10);
  const status = v5NormalizeStatus(patch.status) ?? (existing.isV5 ? existing.status : "active");
  const customLabel = typeof patch.customLabel === "string" ? patch.customLabel.trim() : existing.customLabel;
  const confidence = V5_CONFIDENCE_LIST.includes(patch.confidence) ? patch.confidence : existing.isV5 ? existing.confidence : "verified";
  const title = typeof patch.title === "string" && patch.title.trim() !== "" ? patch.title.trim() : existing.title;
  const created = typeof patch.created === "string" && patch.created.trim() !== "" ? patch.created.trim() : existing.created || nowDay;
  const updated = typeof patch.updated === "string" && patch.updated.trim() !== "" ? patch.updated.trim() : nowDay;
  const scope = patch.scope !== void 0 ? v5NormalizeList(patch.scope, 12) : existing.scope;
  const triggers = patch.triggers !== void 0 ? v5NormalizeList(patch.triggers, 16) : existing.triggers;
  const files = patch.files !== void 0 ? v5NormalizeList(patch.files, 12) : existing.files;
  const supersedes = patch.supersedes !== void 0 ? v5NormalizeList(patch.supersedes, 8) : existing.supersedes;
  const replacedBy = typeof patch.replacedBy === "string" ? patch.replacedBy.trim() : typeof patch.replaced_by === "string" ? patch.replaced_by.trim() : existing.replacedBy;
  const summary = typeof patch.summary === "string" ? patch.summary.trim() : existing.summary;
  const progress = typeof patch.progress === "string" ? patch.progress.trim() : existing.progress;
  const rationale = typeof patch.rationale === "string" ? patch.rationale.trim() : existing.rationale;
  let clean = applyFingerprint3(orig, void 0, { strip: true }).text.replace(/^\r?\n+/, "");
  const front = clean.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (front) clean = clean.slice(front[0].length).replace(/^\n+/, "");
  const lines = clean.split(/\r?\n/);
  let headingLine = "";
  let restStart = 0;
  if (lines.length > 0 && /^#{1,3}\s+/.test(lines[0].trim())) {
    headingLine = lines[0].trimEnd();
    restStart = 1;
  } else if (title !== "") {
    headingLine = `## ${title}`;
  }
  let rest = lines.slice(restStart).join("\n");
  rest = rest.replace(
    /^(?:[ \t]*\n)*(?=>\s*\*\*V5抬头\*\*)(?:>\s*\*\*(?:V5抬头|范围与触发|替代关系|结论与边界|进度与去向|为何如此[^*]*)\*\*\s*[:：][^\r\n]*(?:\n|$))+(?:[ \t]*---(?:\n|$))?/,
    ""
  );
  rest = rest.replace(/^\r?\n+/, "");
  const callout = renderV5SummaryCallout({
    status,
    customLabel,
    confidence,
    created,
    updated,
    scope,
    triggers,
    files,
    supersedes,
    replacedBy,
    summary,
    progress,
    rationale
  });
  const assembled = (headingLine !== "" ? `${headingLine}
` : "") + `${callout}
---
` + (rest !== "" ? `${rest.replace(/\s+$/, "")}
` : "");
  const effectiveFp = fpIdentity ?? (r3.ok === true && r3.id?.kind ? { kind: r3.id.kind, project: r3.id.project, key: r3.id.key } : void 0);
  if (effectiveFp !== void 0) {
    const sealed = applyFingerprint3(assembled, effectiveFp, { brand: /^ledger-fp-front:/m.test(orig) ? "v4" : void 0 }).text;
    return front ? `---
${front[1]}
${sealed.slice(4)}` : sealed;
  }
  return front ? `---
${front[1]}
---
${assembled}` : assembled;
}
function renderV5MicroCapsule(refLabel, header, opts = {}) {
  const h = header ?? {};
  const spec = v5StatusSpecOf(h.status);
  const tag = h.status === "failed" || h.status === "rejected" ? `\u26A0\uFE0F${spec.label}` : h.status === "unverified" ? `\u26A0\uFE0F${spec.label}` : h.statusLabel || spec.label;
  const main = (h.summary || h.title || "\uFF08\u65E0\u6458\u8981\uFF09").replace(/\s+/g, " ").trim();
  const extra = (h.rationale || h.progress || "").replace(/\s+/g, " ").trim();
  const maxMain = opts.maxLen ?? 72;
  let body = main;
  if (extra !== "" && body.length < maxMain - 14 && !body.includes(extra.slice(0, 10))) {
    body = `${body}\uFF5C${extra}`;
  }
  if (body.length > maxMain) body = `${body.slice(0, maxMain - 1)}\u2026`;
  const why = opts.why ? `\uFF08\u547D\u4E2D\uFF1A${opts.why}\uFF09` : "";
  return `- **[${refLabel} \xB7 ${tag}]** ${body}${why}`;
}
function v5SafeKey(key) {
  return typeof key === "string" && /^[A-Za-z0-9._-]+$/.test(key) && !/^(?:INDEX|README|SECURITY|\.)$|^\.\.|\.md$/i.test(key);
}
function v5SafeDir(memBase, dirRel) {
  if (typeof dirRel !== "string" || path12.isAbsolute(dirRel) || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(dirRel)) return false;
  const dir = path12.resolve(memBase, dirRel);
  if (dir === path12.resolve(memBase) || !isUnderReal2(memBase, dir).ok) return false;
  try {
    for (let p = dir; p !== path12.resolve(memBase); p = path12.dirname(p)) {
      if (p === path12.dirname(p) || !fs10.lstatSync(p).isDirectory()) return false;
    }
    return true;
  } catch {
    return false;
  }
}
function v5RegularFile(memBase, file) {
  try {
    return fs10.lstatSync(file).isFile() && isUnderReal2(memBase, file).ok;
  } catch {
    return false;
  }
}
var V5_PROJECT_ID_RE = /^[0-9a-f]{16}$/i;
function v5InspectCardFingerprint(raw, kind, key, pid) {
  const r = readFingerprint3(raw);
  if (!r.ok) {
    if (r.all || r.corrupt) return { state: "corrupt", reason: r.reason || "\u6307\u7EB9\u8F7D\u4F53\u635F\u574F\u6216\u51B2\u7A81" };
    return { state: "ok", hasFp: false };
  }
  if (r.id.kind && kind !== r.id.kind || key !== r.id.key && key !== decodeKey(r.id.key)) {
    return { state: "identity_mismatch", reason: "\u539F\u6307\u7EB9\u4E0E\u5361\u7C7B\u6216\u952E\u4E0D\u7B26", fp: r };
  }
  const sealRes = r.seal ? verifySeal2(raw, r) : { ok: true };
  if (pid && r.id.project !== pid) {
    return {
      state: sealRes.ok ? "foreign_project" : "foreign_project_stale_seal",
      oldProjectId: r.id.project,
      sealOk: sealRes.ok,
      reason: sealRes.ok ? `\u539F\u6307\u7EB9\u5C5E\u4E8E\u65E7\u9879\u76EE\u53F7 ${r.id.project}` : `\u539F\u6307\u7EB9\u5C5E\u4E8E\u65E7\u9879\u76EE\u53F7 ${r.id.project}\uFF0C\u4E14${sealRes.reason}`,
      fp: r
    };
  }
  if (!sealRes.ok) {
    return { state: "stale_seal", sealOk: false, reason: sealRes.reason || "\u5185\u5BB9\u6821\u9A8C\u4F4D\u4E0D\u7B26", fp: r };
  }
  return { state: "ok", hasFp: true, sealOk: true, fp: r };
}
function v5RewriteCard(memBase, rel, raw, kind, key, pid, patch) {
  try {
    const r = readFingerprint3(raw);
    if (!r.ok && (r.all || r.corrupt)) return { ok: false, reason: r.reason };
    if (r.ok) {
      if (pid && pid !== r.id.project || r.id.kind && kind !== r.id.kind || key !== r.id.key && key !== decodeKey(r.id.key)) return { ok: false, reason: "\u539F\u6307\u7EB9\u4E0E\u9879\u76EE\u3001\u5361\u7C7B\u6216\u952E\u4E0D\u7B26" };
      if (r.seal) {
        const seal = verifySeal2(raw, r);
        if (!seal.ok) return { ok: false, reason: seal.reason };
      }
    }
    const project2 = r.ok ? r.id.project : pid;
    const fp = project2 ? { kind, project: project2, key: r.ok ? r.id.key : key } : void 0;
    const next = applyV5HeaderToText(raw, patch, fp);
    if (parseV5Header(next).status !== patch.status || fp && !verifySeal2(next).ok) {
      return { ok: false, reason: "\u65B0\u62AC\u5934\u6216\u6307\u7EB9\u6821\u9A8C\u5931\u8D25" };
    }
    const bk = backupBeforeWrite2({ memBase, rel, prevText: raw, forceHot: true });
    if (!bk.ok) return { ok: false, reason: `\u5907\u4EFD\u5931\u8D25\uFF1A${bk.reason}` };
    const abs = path12.resolve(memBase, rel);
    if (!v5RegularFile(memBase, abs) || readTextSafe2(abs) !== raw) return { ok: false, reason: "\u539F\u5361\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u8BFB\u53D6" };
    const wr = writeFileAtomic2(abs, next);
    return wr.ok ? { ok: true, backup: bk.rel } : wr;
  } catch (err) {
    return { ok: false, reason: String(err) };
  }
}
function markV5CardSuperseded({ memBase, dirRel, oldKey, newKey, kind, projectId, reason }) {
  if (!memBase || !v5SafeDir(memBase, dirRel) || !v5SafeKey(oldKey) || !v5SafeKey(newKey) || oldKey.toLowerCase() === newKey.toLowerCase()) {
    return { ok: false, skipped: true };
  }
  const dirAbs = path12.resolve(memBase, dirRel);
  const fileAbs = path12.join(dirAbs, `${oldKey}.md`);
  if (!v5RegularFile(memBase, fileAbs)) {
    return { ok: false, reason: `\u672A\u627E\u5230\u65E7\u5361\uFF1A${dirRel}/${oldKey}.md` };
  }
  const prev = readTextSafe2(fileAbs);
  if (prev === void 0) return { ok: false, reason: `\u65E0\u6CD5\u8BFB\u53D6\u65E7\u5361\uFF1A${oldKey}` };
  const rel = toGitRel(memBase, fileAbs);
  const wr = v5RewriteCard(memBase, rel, prev, kind || "decisions", oldKey, projectId, {
    status: "superseded",
    replacedBy: newKey,
    progress: `\u5DF2\u88AB ${newKey} \u66FF\u4EE3${reason ? `\uFF08${reason}\uFF09` : ""}`
  });
  if (wr.ok !== true) return { ok: false, reason: wr.reason ?? "\u56DE\u5199\u65E7\u5361\u5931\u8D25" };
  return { ok: true, key: oldKey, replacedBy: newKey, rel, backup: wr.backup };
}
function scanV5LegacyBacklog(memBase, info, errors = []) {
  const items = [];
  const specs = [
    { kind: "decisions", dirRel: info?.decisionsDir },
    { kind: "lessons", dirRel: info?.lessonsDir },
    { kind: "goals", dirRel: info?.goalsDir }
  ];
  const dirs = /* @__PURE__ */ new Set();
  for (const s of specs) {
    if (typeof s.dirRel !== "string" || s.dirRel === "") continue;
    const dirAbs = path12.resolve(memBase, s.dirRel);
    const id = process.platform === "win32" ? dirAbs.toLowerCase() : dirAbs;
    if (!v5SafeDir(memBase, s.dirRel) || dirs.has(id)) {
      errors.push(`\u5361\u7247\u76EE\u5F55\u7F3A\u5931\u3001\u91CD\u590D\u6216\u4E0D\u5B89\u5168\uFF1A${s.dirRel}`);
      continue;
    }
    dirs.add(id);
    let names = [];
    try {
      names = fs10.readdirSync(dirAbs).filter((f) => f.endsWith(".md") && v5SafeKey(f.slice(0, -3))).sort();
    } catch (err) {
      errors.push(`\u626B\u63CF ${s.dirRel} \u5931\u8D25\uFF1A${err}`);
      continue;
    }
    for (const fileName of names) {
      const abs = path12.join(dirAbs, fileName);
      const text = v5RegularFile(memBase, abs) ? readTextSafe2(abs) : void 0;
      if (text === void 0) {
        errors.push(`\u5361\u7247\u4E0D\u53EF\u8BFB\u6216\u4E0D\u5B89\u5168\uFF1A${s.dirRel}/${fileName}`);
        continue;
      }
      const hdr = parseV5Header(text);
      if (hdr.isV5) continue;
      items.push({
        kind: s.kind,
        dirRel: s.dirRel,
        key: fileName.replace(/\.md$/i, ""),
        relPath: toGitRel(memBase, abs),
        title: hdr.title || fileName.replace(/\.md$/i, "")
      });
    }
  }
  return items;
}
function readV5UpgradeProgress(memBase) {
  const abs = path12.join(memBase, V5_UPGRADE_PROGRESS_REL);
  if (!v5RegularFile(memBase, abs)) return void 0;
  const raw = readTextSafe2(abs);
  if (raw === void 0) return void 0;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : void 0;
  } catch {
    return void 0;
  }
}
function nextV5UpgradeBatch(memBase, info, opts = {}) {
  const batchSize = Math.max(1, Math.min(30, Number.isFinite(opts.batchSize) ? Math.floor(opts.batchSize) : 20));
  const errors = [];
  const backlog = scanV5LegacyBacklog(memBase, info, errors);
  if (errors.length) return { ok: false, done: false, reason: errors.join("\uFF1B"), errors, batch: [] };
  const prev = readV5UpgradeProgress(memBase);
  const pending = new Set(backlog.map((item) => item.relPath));
  const completedKeys = Array.isArray(prev?.completed) ? prev.completed.filter((p) => !pending.has(p)) : [];
  const totalEver = Math.max(backlog.length + completedKeys.length, Number(prev?.totalInitial ?? 0));
  const pid = typeof opts.projectId === "string" && V5_PROJECT_ID_RE.test(opts.projectId) ? opts.projectId : typeof info?.manifest?.projectId === "string" && V5_PROJECT_ID_RE.test(info.manifest.projectId) ? info.manifest.projectId : void 0;
  const eligible = [];
  const foreignMap = /* @__PURE__ */ new Map();
  const corruptOrStale = [];
  for (const item of backlog) {
    const abs = path12.resolve(memBase, item.relPath);
    const raw = v5RegularFile(memBase, abs) ? readTextSafe2(abs) : void 0;
    if (raw === void 0) {
      errors.push(`\u9884\u89C8\u5931\u8D25\uFF1A${item.relPath}`);
      continue;
    }
    const diag2 = v5InspectCardFingerprint(raw, item.kind, item.key, pid);
    if (diag2.state === "ok") {
      eligible.push({ item, raw });
    } else if (diag2.state === "foreign_project" || diag2.state === "foreign_project_stale_seal") {
      const grp = foreignMap.get(diag2.oldProjectId) ?? {
        projectId: diag2.oldProjectId,
        total: 0,
        sealOk: 0,
        sealBad: 0,
        sample: []
      };
      grp.total++;
      if (diag2.sealOk) grp.sealOk++;
      else grp.sealBad++;
      if (grp.sample.length < 5) grp.sample.push(item.relPath);
      foreignMap.set(diag2.oldProjectId, grp);
    } else {
      corruptOrStale.push({ relPath: item.relPath, key: item.key, state: diag2.state, reason: diag2.reason });
    }
  }
  const batch = eligible.slice(0, batchSize).map(({ item, raw }) => {
    const previewLines = raw.split(/\r?\n/).slice(0, 35).join("\n").slice(0, 1600);
    return {
      ...item,
      preview: previewLines
    };
  });
  const foreignProjectGroups = [...foreignMap.values()].sort((a, b) => b.total - a.total);
  const blockedCount = backlog.length - eligible.length;
  const progress = {
    version: V5_PROTOCOL_VERSION,
    status: backlog.length === 0 ? "done" : "running",
    batchSize,
    totalInitial: totalEver,
    completedCount: completedKeys.length,
    remainingCount: backlog.length,
    completed: completedKeys,
    updatedAt: formatLocalTime(/* @__PURE__ */ new Date())
  };
  if (errors.length) return { ok: false, done: false, reason: errors.join("\uFF1B"), errors, batch: [] };
  const saved = writeFileAtomic2(path12.join(memBase, V5_UPGRADE_PROGRESS_REL), `${JSON.stringify(progress, null, 2)}
`);
  if (!saved.ok) return { ok: false, done: false, reason: saved.reason, batch: [] };
  let hint;
  if (foreignProjectGroups.length > 0) {
    const top = foreignProjectGroups[0];
    hint = `\u53D1\u73B0 ${blockedCount} \u5F20\u5F85\u8865\u8001\u5361\u56E0\u6307\u7EB9\u5C5E\u4E8E\u65E7\u9879\u76EE\u53F7\uFF08\u5982 ${top.projectId}\uFF1A${top.sealOk} \u5F20 seal \u5B8C\u597D` + (top.sealBad > 0 ? `\u3001${top.sealBad} \u5F20\u6B63\u6587\u66FE\u88AB\u4FEE\u6539\u81F4 seal \u5931\u914D` : "") + `\uFF09\u5DF2\u524D\u7F6E\u62E6\u622A\uFF0C\u672A\u653E\u5165 batch \u4EE5\u514D\u767D\u8017 token\u3002\u8BF7\u5148\u9884\u89C8\uFF1Aledger_migrate({ op: "rebind_project", fromProjectId: "${top.projectId}", apply: false })\uFF0C\u786E\u8BA4\u65E0\u8BEF\u540E\u4F20 apply: true \u91CD\u7B7E\uFF08\u542B seal \u5931\u914D\u5361\u65F6\u53EF\u6309\u9700\u52A0 allowStaleSeal: true\uFF09\uFF0C\u518D\u7EE7\u7EED op:"v5"\u3002`;
  } else if (corruptOrStale.length > 0) {
    hint = `\u6709 ${corruptOrStale.length} \u5F20\u8001\u5361\u6307\u7EB9\u635F\u574F\u6216\u5185\u5BB9\u6821\u9A8C\u4F4D\u5931\u914D\uFF0C\u5DF2\u524D\u7F6E\u8DF3\u8FC7\uFF0C\u8BF7\u5148\u6838\u67E5\u540E\u518D\u63D0\u4EA4\u3002`;
  }
  return {
    ok: true,
    done: backlog.length === 0,
    batchSize,
    totalInitial: totalEver,
    completedCount: completedKeys.length,
    remainingCount: backlog.length,
    eligibleCount: eligible.length,
    blockedCount,
    ...blockedCount > 0 ? { blockedByFingerprint: true } : {},
    ...foreignProjectGroups.length > 0 ? { foreignProjectGroups } : {},
    ...corruptOrStale.length > 0 ? { corruptOrStale: corruptOrStale.slice(0, 20) } : {},
    ...hint ? { hint } : {},
    batch,
    progressFile: V5_UPGRADE_PROGRESS_REL
  };
}
function rebindV5ProjectCards(root, memBase, info, opts = {}) {
  if (!isUnderReal2(root, memBase).ok) {
    return { ok: false, reason: "\u8BB0\u5FC6\u76EE\u5F55\u4E0D\u5728\u9879\u76EE\u5185" };
  }
  const pid = projectOf(root) || (typeof info?.manifest?.projectId === "string" ? info.manifest.projectId : void 0);
  if (!pid || !V5_PROJECT_ID_RE.test(pid)) {
    return { ok: false, reason: "\u5F53\u524D\u9879\u76EE\u6E05\u5355\u7F3A\u5C11\u5408\u6CD5\u7684 16 \u4F4D projectId\uFF0C\u65E0\u6CD5\u6267\u884C\u91CD\u7B7E\u3002" };
  }
  const fromProjectId = typeof opts.fromProjectId === "string" ? opts.fromProjectId.trim().toLowerCase() : "";
  if (!V5_PROJECT_ID_RE.test(fromProjectId)) {
    return { ok: false, reason: "\u5FC5\u987B\u663E\u5F0F\u4F20\u5165\u5408\u6CD5\u7684 16 \u4F4D\u5341\u516D\u8FDB\u5236\u65E7\u9879\u76EE\u53F7 fromProjectId\uFF08\u5982 986e0f12f2c76b34\uFF09\u3002" };
  }
  if (fromProjectId === pid.toLowerCase()) {
    return { ok: false, reason: `fromProjectId\uFF08${fromProjectId}\uFF09\u4E0E\u5F53\u524D\u9879\u76EE\u53F7\u76F8\u540C\uFF0C\u65E0\u9700\u91CD\u7B7E\u3002` };
  }
  const apply = opts.apply === true;
  const allowStaleSeal = opts.allowStaleSeal === true;
  const specs = [
    { kind: "decisions", dirRel: info?.decisionsDir },
    { kind: "lessons", dirRel: info?.lessonsDir },
    { kind: "goals", dirRel: info?.goalsDir }
  ];
  const eligible = [];
  const staleSeal = [];
  const otherForeign = [];
  const errors = [];
  const dirs = /* @__PURE__ */ new Set();
  for (const s of specs) {
    if (typeof s.dirRel !== "string" || s.dirRel === "") continue;
    const dirAbs = path12.resolve(memBase, s.dirRel);
    const id = process.platform === "win32" ? dirAbs.toLowerCase() : dirAbs;
    if (!v5SafeDir(memBase, s.dirRel) || dirs.has(id)) {
      errors.push(`\u5361\u7247\u76EE\u5F55\u7F3A\u5931\u3001\u91CD\u590D\u6216\u4E0D\u5B89\u5168\uFF1A${s.dirRel}`);
      continue;
    }
    dirs.add(id);
    let names = [];
    try {
      names = fs10.readdirSync(dirAbs).filter((f) => f.endsWith(".md") && v5SafeKey(f.slice(0, -3))).sort();
    } catch (err) {
      errors.push(`\u626B\u63CF ${s.dirRel} \u5931\u8D25\uFF1A${err}`);
      continue;
    }
    for (const fileName of names) {
      const abs = path12.join(dirAbs, fileName);
      const raw = v5RegularFile(memBase, abs) ? readTextSafe2(abs) : void 0;
      if (raw === void 0) {
        errors.push(`\u5361\u7247\u4E0D\u53EF\u8BFB\u6216\u4E0D\u5B89\u5168\uFF1A${s.dirRel}/${fileName}`);
        continue;
      }
      const key = fileName.slice(0, -3);
      const rel = toGitRel(memBase, abs);
      const diag2 = v5InspectCardFingerprint(raw, s.kind, key, pid);
      if (diag2.state === "foreign_project" || diag2.state === "foreign_project_stale_seal") {
        if (diag2.oldProjectId.toLowerCase() !== fromProjectId) {
          otherForeign.push({ relPath: rel, projectId: diag2.oldProjectId });
          continue;
        }
        const entry = { kind: s.kind, key, relPath: rel, abs, raw, fpKey: diag2.fp.id.key, reason: diag2.reason };
        if (diag2.sealOk) eligible.push(entry);
        else staleSeal.push(entry);
      }
    }
  }
  if (errors.length > 0) {
    return { ok: false, dryRun: !apply, fromProjectId, toProjectId: pid, reason: errors.join("\uFF1B"), errors };
  }
  if (!apply) {
    return {
      ok: true,
      dryRun: true,
      fromProjectId,
      toProjectId: pid,
      eligibleCount: eligible.length,
      staleSealCount: staleSeal.length,
      otherForeignCount: otherForeign.length,
      eligible: eligible.slice(0, 30).map((e) => e.relPath),
      staleSeal: staleSeal.map((e) => ({ relPath: e.relPath, reason: e.reason })),
      hint: eligible.length === 0 && staleSeal.length === 0 ? `\u672A\u627E\u5230\u5C5E\u4E8E\u65E7\u9879\u76EE\u53F7 ${fromProjectId} \u7684\u5361\u7247\u3002` : `\u9884\u89C8\u5B8C\u6210\uFF1A${eligible.length} \u5F20 seal \u5B8C\u597D\u53EF\u7ACB\u5373\u91CD\u7B7E` + (staleSeal.length > 0 ? `\uFF1B\u53E6\u6709 ${staleSeal.length} \u5F20\u65E7 seal \u5931\u914D\uFF08\u9ED8\u8BA4\u8DF3\u8FC7\uFF0C\u82E5\u786E\u8BA4\u6B63\u6587\u53EF\u4FE1\u53EF\u4F20 allowStaleSeal: true \u4E00\u5E76\u91CD\u7B7E\uFF09` : "") + `\u3002\u786E\u8BA4\u6267\u884C\u8BF7\u4F20 apply: true\uFF08\u6BCF\u5F20\u5199\u524D\u81EA\u52A8\u5907\u4EFD\u5230 _backup/\uFF09\u3002`
    };
  }
  const workList = allowStaleSeal ? [...eligible, ...staleSeal] : eligible;
  const rebound = [];
  const failed = [];
  for (const item of workList) {
    try {
      const isV4Brand = /^\uFEFF?---\r?\n[\s\S]*?ledger-fp-front:/m.test(item.raw);
      const stripped = applyFingerprint3(item.raw, void 0, { strip: true }).text;
      const next = applyFingerprint3(
        stripped,
        { kind: item.kind, project: pid, key: item.fpKey },
        isV4Brand ? { brand: "v4" } : void 0
      ).text;
      const check2 = readFingerprint3(next);
      if (!check2.ok || check2.id.project !== pid || !verifySeal2(next, check2).ok) {
        failed.push({ relPath: item.relPath, reason: "\u91CD\u7B7E\u540E\u65B0\u6307\u7EB9\u81EA\u68C0\u5931\u8D25" });
        continue;
      }
      const bk = backupBeforeWrite2({ memBase, rel: item.relPath, prevText: item.raw, forceHot: true });
      if (!bk.ok) {
        failed.push({ relPath: item.relPath, reason: `\u5907\u4EFD\u5931\u8D25\uFF1A${bk.reason}` });
        continue;
      }
      if (!v5RegularFile(memBase, item.abs) || readTextSafe2(item.abs) !== item.raw) {
        failed.push({ relPath: item.relPath, reason: "\u539F\u5361\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u8BD5" });
        continue;
      }
      const wr = writeFileAtomic2(item.abs, next);
      if (!wr.ok) {
        failed.push({ relPath: item.relPath, reason: wr.reason ?? "\u5199\u5165\u5931\u8D25" });
        continue;
      }
      rebound.push({ relPath: item.relPath, backup: bk.rel });
    } catch (err) {
      failed.push({ relPath: item.relPath, reason: String(err) });
    }
  }
  const skippedStaleSeal = allowStaleSeal ? [] : staleSeal.map((e) => ({ relPath: e.relPath, reason: e.reason }));
  return {
    ok: failed.length === 0,
    dryRun: false,
    fromProjectId,
    toProjectId: pid,
    reboundCount: rebound.length,
    failedCount: failed.length,
    skippedStaleSealCount: skippedStaleSeal.length,
    rebound: rebound.slice(0, 30),
    ...failed.length > 0 ? { failed, reason: failed[0].reason } : {},
    ...skippedStaleSeal.length > 0 ? { skippedStaleSeal } : {},
    ...otherForeign.length > 0 ? { otherForeignCount: otherForeign.length } : {}
  };
}
function commitV5UpgradeBatch(root, memBase, info, updates) {
  if (!isUnderReal2(root, memBase).ok) {
    return { ok: false, allCompleted: false, reason: "\u8BB0\u5FC6\u76EE\u5F55\u4E0D\u5728\u9879\u76EE\u5185" };
  }
  if (!Array.isArray(updates) || updates.length === 0) {
    return { ok: false, reason: "updates \u4E3A\u7A7A \u2014\u2014 \u8BF7\u4F20\u5165\u672C\u6279\u5361\u7247\u7684 V5 \u62AC\u5934\u6570\u7EC4\u3002" };
  }
  const pid = projectOf(root);
  const prev = readV5UpgradeProgress(memBase) ?? { completed: [], totalInitial: 0 };
  const doneSet = new Set(Array.isArray(prev.completed) ? prev.completed : []);
  const applied = [];
  const failed = [];
  const errors = [];
  const backlog = scanV5LegacyBacklog(memBase, info, errors);
  if (errors.length) return { ok: false, allCompleted: false, reason: errors.join("\uFF1B"), errors, appliedCount: 0, applied, failedCount: 0, failed };
  const targets = new Map(backlog.map((item) => [item.relPath, item]));
  for (const rel of targets.keys()) doneSet.delete(rel);
  for (const u of updates) {
    const relPath = typeof u?.relPath === "string" ? u.relPath.trim() : "";
    const key = typeof u?.key === "string" ? u.key.trim() : "";
    const kind = typeof u?.kind === "string" ? u.kind.trim() : "decisions";
    const dirRel = kind === "lessons" ? info?.lessonsDir : kind === "goals" ? info?.goalsDir : info?.decisionsDir;
    const targetRel = relPath !== "" ? relPath.replace(/\\/g, "/").replace(/^\.\//, "") : dirRel && v5SafeKey(key) ? toGitRel(memBase, path12.resolve(memBase, dirRel, `${key}.md`)) : "";
    if (targetRel === "") {
      failed.push({ key: key || "(unknown)", reason: "\u7F3A\u5C11 relPath \u6216 kind+key" });
      continue;
    }
    const item = targets.get(targetRel);
    if (!item || key && key !== item.key || u.kind !== void 0 && kind !== item.kind) {
      failed.push({ key: key || targetRel, reason: `\u4E0D\u5728\u5F85\u8FC1\u79FB\u5361\u7247\u4E2D\u6216\u8EAB\u4EFD\u4E0D\u7B26\uFF1A${targetRel}` });
      continue;
    }
    const abs = path12.resolve(memBase, targetRel);
    const raw = v5RegularFile(memBase, abs) ? readTextSafe2(abs) : void 0;
    if (raw === void 0 || parseV5Header(raw).isV5) {
      failed.push({ key: key || targetRel, reason: "\u8BFB\u53D6\u5931\u8D25\u6216\u5361\u7247\u5DF2\u7ECF\u5347\u7EA7" });
      continue;
    }
    const status = v5NormalizeStatus(u.status);
    if (status === void 0) {
      failed.push({ key: key || targetRel, reason: `\u975E\u6CD5 status\uFF1A${String(u.status)}\uFF08\u9700\u4E3A 11 \u6001\u4E4B\u4E00\uFF09` });
      continue;
    }
    const cardKey = item.key;
    const wr = v5RewriteCard(memBase, targetRel, raw, item.kind, cardKey, pid, { ...u, status });
    if (wr.ok !== true) {
      failed.push({ key: cardKey, reason: wr.reason ?? "\u5199\u5165\u5931\u8D25" });
      continue;
    }
    doneSet.add(targetRel);
    targets.delete(targetRel);
    applied.push({ key: cardKey, relPath: targetRel, status });
  }
  const remaining = scanV5LegacyBacklog(memBase, info, errors);
  const complete = !errors.length && !failed.length && !remaining.length;
  const progress = {
    version: V5_PROTOCOL_VERSION,
    status: complete ? "done" : "running",
    totalInitial: Math.max(doneSet.size + remaining.length, Number(prev.totalInitial ?? 0)),
    completedCount: doneSet.size,
    remainingCount: remaining.length,
    completed: [...doneSet],
    updatedAt: formatLocalTime(/* @__PURE__ */ new Date())
  };
  const saved = writeFileAtomic2(path12.join(memBase, V5_UPGRADE_PROGRESS_REL), `${JSON.stringify(progress, null, 2)}
`);
  if (!saved.ok) errors.push(`\u8FDB\u5EA6\u5199\u5165\u5931\u8D25\uFF1A${saved.reason}`);
  return {
    ok: !failed.length && !errors.length,
    ...errors.length ? { reason: errors.join("\uFF1B"), errors } : failed.length ? { reason: failed[0].reason } : {},
    appliedCount: applied.length,
    failedCount: failed.length,
    applied,
    failed,
    remainingCount: remaining.length,
    allCompleted: complete && saved.ok,
    progressFile: V5_UPGRADE_PROGRESS_REL
  };
}

// packages/core/src/cards.js
var SAFE_CARD_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
var REPEATED_FIELDS = /* @__PURE__ */ new Set(["\u76F8\u5173\u6587\u4EF6", "\u5173\u952E\u7ED3\u679C", "\u6559\u8BAD"]);
function isSafeCardKey2(key) {
  return typeof key === "string" && SAFE_CARD_KEY_RE.test(key) && !key.includes("..");
}
function parseMarkdownSections(text) {
  const src = String(text ?? "");
  const lines = [...src.matchAll(/[^\n]*(?:\n|$)/g)].filter((m) => m[0] !== "");
  const heads = [];
  let fence = null;
  for (const m of lines) {
    const line = m[0].replace(/\r?\n$/, "");
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (f) {
      if (!fence) fence = { char: f[1][0], length: f[1].length };
      else if (f[1][0] === fence.char && f[1].length >= fence.length && f[2].trim() === "") fence = null;
      continue;
    }
    const h = /^(#{1,6})\s+(.+)$/.exec(line);
    if (!fence && h) {
      heads.push({ start: m.index, level: h[1].length, title: h[2].trim(), line });
    }
  }
  return heads.map((h, i) => {
    const nextSameOrHigher = heads.slice(i + 1).find((n) => n.level <= h.level);
    const end = nextSameOrHigher ? nextSameOrHigher.start : src.length;
    return {
      ...h,
      key: `section:${i + 1}`,
      end,
      text: src.slice(h.start, end)
    };
  });
}
function validateCardFields(fields) {
  if (fields === void 0 || fields === null) return { ok: true, fields: {} };
  if (typeof fields !== "object" || Array.isArray(fields)) {
    return { ok: false, error: "\u975E\u6CD5\u5B57\u6BB5\u683C\u5F0F\uFF1Afields \u5FC5\u987B\u4E3A\u952E\u503C\u5BF9\u8C61\u3002" };
  }
  const clean = {};
  for (const [k, v] of Object.entries(fields)) {
    const key = String(k || "").trim();
    if (!key || /[\r\n*:]/.test(key)) {
      return { ok: false, error: `\u975E\u6CD5\u5B57\u6BB5\u540D: ${key}` };
    }
    if (v === void 0 || v === null) continue;
    if (typeof v === "object") {
      return { ok: false, error: `\u5B57\u6BB5\u300C${key}\u300D\u7684\u503C\u4E0D\u652F\u6301\u5D4C\u5957\u5BF9\u8C61\u6216\u6570\u7EC4\uFF0C\u8BF7\u4F7F\u7528\u7EAF\u6587\u672C\u3002` };
    }
    const val = REPEATED_FIELDS.has(key) ? String(v).trim() : String(v).replace(/[\r\n]+/g, " ").trim();
    if (val !== "") clean[key] = val;
  }
  return { ok: true, fields: clean };
}
function getCardDir(projectRoot, manifest, kind) {
  const paths = resolveProjectPaths(projectRoot, manifest);
  if (kind === "decisions") return paths.decisionsDir || path13.join(paths.memoryRoot, "decisions");
  if (kind === "goals") return paths.goalsDir || path13.join(paths.memoryRoot, "goals");
  if (kind === "lessons") return paths.lessonsDir || path13.join(paths.memoryRoot, "lessons");
  throw new Error(`\u4E0D\u652F\u6301\u7684\u5361\u7247\u7C7B\u578B: ${kind}`);
}
var GOAL_STATUS_LABEL = {
  root: "\u6839\u672C\u76EE\u6807",
  active: "\u8FDB\u884C\u4E2D",
  paused: "\u6401\u7F6E",
  done: "\u5DF2\u5B8C\u6210",
  dropped: "\u5DF2\u653E\u5F03"
};
var LESSON_KINDS = ["\u5C3A\u5B50\u9519", "\u5939\u5177\u9519", "\u5B88\u536B\u9519", "\u5047\u8BBE\u9519", "\u8BB0\u5F55\u9519", "\u5176\u4ED6"];
var EXPERIENCE_KINDS = ["\u673A\u5236", "\u5165\u53E3", "\u7EA6\u5B9A", "\u901F\u67E5", "\u5176\u4ED6"];
function normalizeGoalStatusLabel(rawStatus) {
  const s = String(rawStatus || "").trim();
  if (!s) return GOAL_STATUS_LABEL.active;
  if (GOAL_STATUS_LABEL[s]) return GOAL_STATUS_LABEL[s];
  if (/根本|root/i.test(s)) return GOAL_STATUS_LABEL.root;
  if (/完成|done/i.test(s)) return GOAL_STATUS_LABEL.done;
  if (/搁置|阻塞|暂停|paused|blocked/i.test(s)) return GOAL_STATUS_LABEL.paused;
  if (/放弃|作废|废弃|取消|dropped|deprecated/i.test(s)) return GOAL_STATUS_LABEL.dropped;
  return GOAL_STATUS_LABEL.active;
}
function splitCardHeader(clean) {
  const front = clean.match(/^---\n[\s\S]*?\n---(?:\n|$)/)?.[0] || "";
  const text = clean.slice(front.length).trimStart();
  const heading2 = text.match(/^#{1,3}[ \t]+[^\n]*(?:\n|$)/)?.[0] || "";
  const tail = text.slice(heading2.length);
  const callout = tail.match(/^(?:[ \t]*\n)*(?=>[ \t]*\*\*V5抬头\*\*)(?:>[ \t]*\*\*(?:V5抬头|范围与触发|替代关系|结论与边界|进度与去向|为何如此[^*\n]*)\*\*[ \t]*[:：][^\n]*(?:\n|$))+(?:[ \t]*---[ \t]*(?:\n|$))?/)?.[0] || "";
  return { front, heading: heading2, callout, rest: tail.slice(callout.length) };
}
function parseCardContent(rawText, fallbackKey = "") {
  const clean = stripFingerprints(rawText || "").trim();
  const v5 = parseV5Header(rawText);
  const { heading: heading2, rest } = splitCardHeader(clean);
  const lines = (heading2 + rest).split("\n");
  let title = fallbackKey;
  let startIdx = 0;
  const fields = {};
  let matchedHeading = false;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const gm = ln.match(/^##\s*目标\s+([A-Za-z0-9._-]+)\s*(?:[·|]\s*(.*))?$/);
    if (gm) {
      title = gm[1];
      if (gm[2] && gm[2].trim()) fields["\u72B6\u6001"] = gm[2].trim();
      startIdx = i + 1;
      matchedHeading = true;
      break;
    }
    const lm = ln.match(/^##\s*(经验|教训)\s+(\S+)\s*(?:[·|]\s*(.*))?$/);
    if (lm) {
      fields["\u7C7B\u578B"] = lm[1];
      if (lm[3] && lm[3].trim()) fields["\u5206\u7C7B"] = lm[3].trim();
      title = lm[3]?.trim() || lm[2];
      startIdx = i + 1;
      matchedHeading = true;
      break;
    }
    if (fallbackKey && new RegExp(`^##\\s+${fallbackKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![0-9A-Za-z])`).test(ln)) {
      title = ln.replace(/^##\s+/, "").trim();
      startIdx = i + 1;
      matchedHeading = true;
      break;
    }
  }
  if (!matchedHeading) {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^#{1,2}\s+(.+)$/);
      if (m) {
        title = m[1].trim();
        startIdx = i + 1;
        break;
      }
    }
  }
  let bodyStart = startIdx;
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "") {
      bodyStart = i + 1;
      continue;
    }
    const fmBold = line.match(/^-\s*\*\*([^*]+)\*\*[：:]\s*(.*)$/);
    const fmPlain = !fmBold ? line.match(/^-\s*([^:：\n]{1,24})\s*[:：]\s*(.*)$/) : null;
    const fm = fmBold || fmPlain;
    if (fm) {
      const k = fm[1].trim();
      const v = fm[2].trim();
      fields[k] = REPEATED_FIELDS.has(k) && fields[k] ? `${fields[k]}
${v}` : v;
      if (k === "title" && v) title = v;
      if (k === "\u6807\u9898" && v) title = v;
      if (k === "parent") fields["\u7236\u76EE\u6807"] = v === "-" || v === "\u65E0" ? "" : v;
      bodyStart = i + 1;
    } else {
      break;
    }
  }
  const body = lines.slice(bodyStart).join("\n").trim();
  const statusText = `${title} ${fields["\u72B6\u6001"] || ""} ${fields["status"] || ""}`;
  const isRetired = v5.status === "superseded" || v5.status === "deprecated";
  const isDeprecated = v5.isV5 ? isRetired : /作废|deprecated|已废弃|已放弃|已取消/i.test(statusText);
  const starFromField = typeof fields["\u661F\u7EA7"] === "string" ? (fields["\u661F\u7EA7"].match(/★/g) || []).length || Number(fields["\u661F\u7EA7"]) || 0 : Number(fields["\u661F\u7EA7"] || fields["stars"] || 0);
  const starCount = (title.match(/★/g) || []).length || starFromField;
  return {
    key: fallbackKey,
    title,
    fields,
    body,
    v5,
    v5Status: v5.status,
    replacedBy: v5.replacedBy,
    isRetired,
    isDeprecated,
    stars: Math.min(5, Math.max(0, starCount)),
    rawClean: clean
  };
}
function renderCardMarkdown(kind, key, { title, fields = {}, body = "" }) {
  const oneLine2 = (v) => String(v ?? "").replace(/\s*\r?\n\s*/g, " ").trim();
  const safeTitle = oneLine2(title || key);
  const f = fields && typeof fields === "object" ? { ...fields } : {};
  const repeated = (label) => String(f[label] ?? "").split(/[\r\n]+/).map(oneLine2).filter(Boolean).map((v) => `- ${label}: ${v}`);
  if (kind === "goals") {
    const statusLabel = normalizeGoalStatusLabel(f["\u72B6\u6001"] || f["status"]);
    const parentVal = oneLine2(f["\u7236\u76EE\u6807"] || f["parent"] || "");
    const updatedAt = oneLine2(f["\u66F4\u65B0\u4E8E"] || f["updated"] || formatLocalTime(/* @__PURE__ */ new Date(), false));
    const lines = [
      `## \u76EE\u6807 ${oneLine2(key)} \xB7 ${statusLabel}`,
      `- parent: ${parentVal && parentVal !== "\u65E0" ? parentVal : "-"}`,
      `- title: ${safeTitle.replace(new RegExp(`^${key}\\s*[\xB7\\-:]\\s*`), "") || safeTitle}`,
      `- \u66F4\u65B0\u4E8E: ${updatedAt}`
    ];
    lines.push(...repeated("\u5173\u952E\u7ED3\u679C"), ...repeated("\u6559\u8BAD"));
    const skip = /* @__PURE__ */ new Set(["\u72B6\u6001", "status", "\u7236\u76EE\u6807", "parent", "title", "\u66F4\u65B0\u4E8E", "updated", "\u5173\u952E\u7ED3\u679C", "\u6559\u8BAD", "\u65E5\u671F"]);
    for (const [k, v] of Object.entries(f)) {
      if (!skip.has(k) && oneLine2(v) !== "") lines.push(`- ${k}: ${oneLine2(v)}`);
    }
    if (body && String(body).trim() !== "") lines.push("", String(body).trim());
    return lines.join("\n") + "\n";
  }
  if (kind === "lessons") {
    const isExp = f["\u7C7B\u578B"] === "\u7ECF\u9A8C" || /^E\d+/i.test(key);
    const typeLabel = isExp ? "\u7ECF\u9A8C" : "\u6559\u8BAD";
    const allowedKinds = isExp ? EXPERIENCE_KINDS : LESSON_KINDS;
    const rawSubKind = oneLine2(f["\u5206\u7C7B"] || f["kind"] || "");
    const subKind = allowedKinds.includes(rawSubKind) ? rawSubKind : isExp ? "\u673A\u5236" : "\u5176\u4ED6";
    const cleanTitle = safeTitle.replace(new RegExp(`^${key}\\s*[\xB7\\-:]\\s*`), "") || safeTitle;
    const lines = [
      `## ${typeLabel} ${oneLine2(key)} \xB7 ${subKind}`,
      `- \u6807\u9898: ${cleanTitle}`
    ];
    if (oneLine2(f["\u73B0\u8C61"])) lines.push(`- \u73B0\u8C61: ${oneLine2(f["\u73B0\u8C61"])}`);
    if (oneLine2(f["\u6839\u56E0"])) lines.push(`- \u6839\u56E0: ${oneLine2(f["\u6839\u56E0"])}`);
    if (oneLine2(f["\u51FA\u5904"])) lines.push(`- \u51FA\u5904: ${oneLine2(f["\u51FA\u5904"])}`);
    if (oneLine2(f["\u6B63\u89E3"])) lines.push(`- \u6B63\u89E3: ${oneLine2(f["\u6B63\u89E3"])}`);
    if (oneLine2(f["\u9002\u7528\u8303\u56F4"])) lines.push(`- \u9002\u7528\u8303\u56F4: ${oneLine2(f["\u9002\u7528\u8303\u56F4"])}`);
    lines.push(...repeated("\u76F8\u5173\u6587\u4EF6"));
    const atVal = oneLine2(f["\u65F6\u95F4"] || f["\u65E5\u671F"] || formatLocalTime(/* @__PURE__ */ new Date(), false).slice(0, 10));
    lines.push(`- \u65F6\u95F4: ${atVal}`);
    const skip = /* @__PURE__ */ new Set(["\u7C7B\u578B", "\u5206\u7C7B", "kind", "\u6807\u9898", "\u73B0\u8C61", "\u6839\u56E0", "\u51FA\u5904", "\u6B63\u89E3", "\u9002\u7528\u8303\u56F4", "\u76F8\u5173\u6587\u4EF6", "\u65F6\u95F4", "\u65E5\u671F"]);
    for (const [k, v] of Object.entries(f)) {
      if (!skip.has(k) && oneLine2(v) !== "") lines.push(`- ${k}: ${oneLine2(v)}`);
    }
    if (body && String(body).trim() !== "") lines.push("", String(body).trim());
    return lines.join("\n") + "\n";
  }
  const heading2 = safeTitle.startsWith(key) ? `## ${safeTitle}` : `## ${key} \xB7 ${safeTitle}`;
  const metaLines = [];
  for (const [k, v] of Object.entries(f)) {
    if (v !== void 0 && v !== null && oneLine2(v) !== "") {
      metaLines.push(`- ${k}: ${oneLine2(v)}`);
    }
  }
  const parts = [heading2];
  if (metaLines.length > 0) parts.push("", ...metaLines);
  if (body && String(body).trim() !== "") parts.push("", String(body).trim());
  return parts.join("\n") + "\n";
}
function checkCardFingerprint(raw, kind, key, projectId) {
  const fp = readFingerprint3(raw);
  if (!fp.ok) return fp.all || fp.corrupt ? fp : { ok: true };
  if (projectId && fp.id.project !== projectId || fp.id.kind && fp.id.kind !== kind || fp.id.key !== key) {
    return { ok: false, reason: `\u539F\u6307\u7EB9\u4E0E\u9879\u76EE\u3001\u5361\u7C7B\u6216\u952E\u4E0D\u7B26\uFF1A${kind}/${key}` };
  }
  if (fp.seal) {
    const seal = verifySeal2(raw, fp);
    if (!seal.ok) return seal;
  }
  return fp;
}
function listCards(projectRoot, kind, { includeRetired = false } = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return [];
  const dir = getCardDir(projectRoot, manifest, kind);
  if (!fs11.existsSync(dir)) return [];
  const entries = fs11.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".md") && !e.name.startsWith("_") && e.name.toUpperCase() !== "INDEX.MD").sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
  const cards = [];
  for (const ent of entries) {
    const key = ent.name.replace(/\.md$/i, "");
    const absPath = path13.join(dir, ent.name);
    const raw = readLocalCard(absPath, { manifest }, kind);
    if (raw === void 0) continue;
    const stat2 = fs11.statSync(absPath);
    const parsed = parseCardContent(raw, key);
    if (!includeRetired && parsed.isRetired) continue;
    cards.push({
      kind,
      key,
      fileName: ent.name,
      absPath,
      etag: computeEtag(raw),
      mtimeMs: stat2.mtimeMs,
      updatedAt: formatLocalTime(stat2.mtimeMs, true),
      ...parsed
    });
  }
  return cards;
}
function readCard(projectRoot, kind, key) {
  if (!isSafeCardKey2(key)) throw new Error(`\u975E\u6CD5\u5361\u7247\u7F16\u53F7: ${key}`);
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  const dir = getCardDir(projectRoot, manifest, kind);
  let filePath = path13.join(dir, `${key}.md`);
  if (!isUnderReal(dir, filePath)) throw new Error("\u5B89\u5168\u62D2\u7EDD\uFF1A\u5361\u7247\u8DEF\u5F84\u8D8A\u754C\u3002");
  let relocated = false;
  let actualRelPath = null;
  let warning = null;
  if (!fs11.existsSync(filePath)) {
    const hit = locateRelocatedMemoryFile(paths.memoryRoot, manifest.projectId, kind, key);
    if (!hit) return null;
    filePath = hit.absPath;
    relocated = true;
    actualRelPath = hit.relPath;
    warning = hit.warning;
  }
  const guard = refuseMemoryRoleCollision(paths.memoryRoot, manifest, kind, filePath, { writing: false });
  if (!guard.ok) throw new Error(guard.reason);
  const raw = fs11.readFileSync(filePath, "utf8");
  const fp = checkCardFingerprint(raw, kind, key, manifest.projectId);
  if (!fp.ok) throw new Error(fp.reason);
  const stat2 = fs11.statSync(filePath);
  const parsed = parseCardContent(raw, key);
  return {
    kind,
    key,
    absPath: filePath,
    etag: computeEtag(raw),
    mtimeMs: stat2.mtimeMs,
    updatedAt: formatLocalTime(stat2.mtimeMs, true),
    raw,
    relocated,
    actualRelPath,
    warning,
    ...parsed
  };
}
function nextCardKey(projectRoot, kind, type) {
  const prefix = kind === "decisions" ? "D" : kind === "goals" ? "g" : type === "\u7ECF\u9A8C" ? "E" : "L";
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const dir = getCardDir(projectRoot, manifest, kind);
  let maxNum = 0;
  const re = new RegExp(`^${prefix}(\\d+)\\.md$`, "i");
  for (const name of fs11.existsSync(dir) ? fs11.readdirSync(dir) : []) {
    const m = name.match(re);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  if (!Number.isSafeInteger(maxNum + 1)) throw new Error("\u65E0\u6CD5\u5B89\u5168\u5206\u914D\u4E0B\u4E00\u5F20\u5361\u7247\u7F16\u53F7\u3002");
  return `${prefix}${maxNum + 1}`;
}
function preserveCardHeader(markdown, previous) {
  if (!previous) return markdown;
  const old = splitCardHeader(previous.rawClean);
  const next = splitCardHeader(markdown);
  const front = next.front || old.front;
  const callout = next.callout || old.callout;
  const heading2 = next.heading || (callout ? old.heading : "");
  return [front, heading2, callout, next.rest].filter(Boolean).map((s) => s.endsWith("\n") ? s : `${s}
`).join("");
}
function writeCard(projectRoot, kind, key, payload = {}) {
  return withProjectWriter(projectRoot, () => writeCardLocked(projectRoot, kind, key, payload));
}
function writeCardLocked(projectRoot, kind, key, payload) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const finalKey = key || nextCardKey(projectRoot, kind, payload.fields?.["\u7C7B\u578B"]);
  if (!isSafeCardKey2(finalKey)) throw new Error(`\u975E\u6CD5\u5361\u7247\u7F16\u53F7: ${finalKey}`);
  if (payload.expectedKey && payload.expectedKey !== finalKey) {
    return {
      ok: false,
      error: `\u4FDD\u62A4\u8FB9\u754C\u62D2\u7EDD\uFF1A\u4E0D\u5141\u8BB8\u7BE1\u6539\u5361\u7247\u6761\u76EE\u8EAB\u4EFD\uFF08\u671F\u671B ${payload.expectedKey}\uFF0C\u8BF7\u6C42 ${finalKey}\uFF09\u3002`
    };
  }
  const paths = resolveProjectPaths(projectRoot, manifest);
  const dir = getCardDir(projectRoot, manifest, kind);
  const filePath = path13.join(dir, `${finalKey}.md`);
  if (!isUnderReal(dir, filePath)) throw new Error("\u5B89\u5168\u62D2\u7EDD\uFF1A\u5361\u7247\u8DEF\u5F84\u8D8A\u754C\u3002");
  const guard = refuseMemoryRoleCollision(paths.memoryRoot, manifest, kind, filePath, { writing: true });
  if (!guard.ok) return { ok: false, error: guard.reason };
  const exists = fs11.existsSync(filePath);
  const prevRaw = exists ? fs11.readFileSync(filePath, "utf8") : "";
  const prevEtag = exists ? computeEtag(prevRaw) : null;
  if (payload.ifMatch && payload.ifMatch !== prevEtag) {
    return {
      ok: false,
      conflict: true,
      error: `\u5199\u5165\u51B2\u7A81\uFF1A\u5361\u7247 ${finalKey} \u5DF2\u88AB\u5176\u4ED6\u4F1A\u8BDD\u6216\u5916\u90E8\u7F16\u8F91\u5668\u4FEE\u6539\uFF08\u671F\u671B ${payload.ifMatch}\uFF0C\u5F53\u524D ${prevEtag}\uFF09\u3002\u8BF7\u5148\u8BFB\u53D6\u6700\u65B0\u5185\u5BB9\u5408\u5E76\u540E\u518D\u4FDD\u5B58\u3002`,
      currentEtag: prevEtag
    };
  }
  const fp = checkCardFingerprint(prevRaw, kind, finalKey, manifest.projectId);
  if (!fp.ok) return { ok: false, error: fp.reason };
  const previous = exists ? parseCardContent(prevRaw, finalKey) : null;
  const reason = String(payload.reason ?? "").replace(/[\r\n]+/g, " ").trim();
  let patch = payload.v5;
  if (patch !== void 0 && (!patch || typeof patch !== "object" || Array.isArray(patch))) {
    return { ok: false, error: "v5 \u5FC5\u987B\u4E3A\u62AC\u5934\u5B57\u6BB5\u5BF9\u8C61\u3002" };
  }
  if (previous?.v5.legacy && patch?.legacy && patch.status === "legacy") patch = void 0;
  let markdown;
  if (typeof payload.content === "string" && payload.content.trim() !== "" && !payload.fields) {
    markdown = stripFingerprints(payload.content).trim() + "\n";
  } else if (previous && !payload.fields && (!payload.title || payload.title === previous.title) && payload.body === void 0 && !payload.status) {
    markdown = previous.rawClean + "\n";
  } else {
    const validated = validateCardFields(payload.fields);
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }
    const existingFields = previous && payload.preserveUnknownFields !== false ? previous.fields : {};
    const fields = { ...existingFields, ...validated.fields };
    for (const name of ["\u73B0\u8C61", "\u6B63\u89E3", "\u9002\u7528\u8303\u56F4", "\u76F8\u5173\u6587\u4EF6", "\u5173\u952E\u7ED3\u679C", "\u6559\u8BAD"]) {
      if (payload.fields?.[name] === "") delete fields[name];
    }
    if (!fields["\u65E5\u671F"] && !exists) fields["\u65E5\u671F"] = formatLocalTime(/* @__PURE__ */ new Date(), false).slice(0, 10);
    if (kind === "goals") {
      fields["\u72B6\u6001"] = payload.status || validated.fields["\u72B6\u6001"] || validated.fields.status || fields["\u72B6\u6001"] || "\u8FDB\u884C\u4E2D";
      if (validated.fields.parent && !validated.fields["\u7236\u76EE\u6807"]) fields["\u7236\u76EE\u6807"] = validated.fields.parent;
    }
    markdown = renderCardMarkdown(kind, finalKey, {
      title: payload.title || validated.fields["\u6807\u9898"] || validated.fields.title || previous?.title || finalKey,
      fields,
      body: payload.body ?? (payload.content === previous?.rawClean ? previous?.body : payload.content) ?? previous?.body ?? ""
    });
    if (previous) {
      const prior = splitCardHeader(previous.rawClean);
      const text = prior.heading + prior.rest;
      const at = text.search(/^##\s+(?:目标\s+|经验\s+|教训\s+|D\d+\b)/m);
      if (at > 0) markdown = text.slice(0, at) + markdown;
    }
  }
  markdown = preserveCardHeader(markdown, previous);
  const header = parseV5Header(markdown);
  if (!exists && manifest.protocolVersion >= 5 && !header.isV5) patch ??= {};
  if (reason && exists && !patch?.progress) {
    const action = patch?.status === "deprecated" ? "\u5DF2\u9000\u5F79" : "\u5DF2\u7EA0\u504F";
    patch = { ...patch, progress: `${action}\uFF1A${reason}` };
  }
  if (kind === "lessons" && previous && (patch || header.isV5)) {
    const next = parseCardContent(markdown, finalKey);
    const oldFix = previous.fields["\u6B63\u89E3"] || previous.title;
    const newFix = next.fields["\u6B63\u89E3"] || next.title;
    if (!patch?.summary && newFix !== oldFix && (reason || header.summary === oldFix)) {
      patch = { ...patch, summary: newFix };
    }
    const oldCause = previous.fields["\u6839\u56E0"] || previous.fields["\u51FA\u5904"];
    const newCause = next.fields["\u6839\u56E0"] || next.fields["\u51FA\u5904"];
    if (!patch?.rationale && newCause && newCause !== oldCause && (reason || header.rationale === oldCause)) {
      patch = { ...patch, rationale: newCause };
    }
    if (patch?.scope === void 0 && previous.fields["\u9002\u7528\u8303\u56F4"] !== next.fields["\u9002\u7528\u8303\u56F4"]) {
      patch = { ...patch, scope: next.fields["\u9002\u7528\u8303\u56F4"] ? [next.fields["\u9002\u7528\u8303\u56F4"]] : [] };
    }
    if (patch?.files === void 0 && previous.fields["\u76F8\u5173\u6587\u4EF6"] !== next.fields["\u76F8\u5173\u6587\u4EF6"]) {
      patch = { ...patch, files: next.fields["\u76F8\u5173\u6587\u4EF6"]?.split("\n") || [] };
    }
  }
  if (patch?.status !== void 0 && !v5NormalizeStatus(patch.status)) return { ok: false, error: "\u975E\u6CD5 V5 status\u3002" };
  if (patch?.confidence !== void 0 && !V5_CONFIDENCE_LIST.includes(patch.confidence)) return { ok: false, error: "\u975E\u6CD5 V5 confidence\u3002" };
  const status = v5NormalizeStatus(patch?.status) || (header.isV5 ? header.status : "active");
  const label = patch?.customLabel ?? header.customLabel;
  if (patch && status === "custom" && (typeof label !== "string" || !label.trim() || /[\r\n`）]/.test(label))) {
    return { ok: false, error: "\u81EA\u5B9A\u4E49\u72B6\u6001\u9700\u8981 customLabel\u3002" };
  }
  const supersedes = v5NormalizeList(patch?.supersedes, 8).filter((oldKey) => !previous?.v5.supersedes.includes(oldKey));
  for (const oldKey of supersedes) {
    if (!isSafeCardKey2(oldKey) || oldKey.toLowerCase() === finalKey.toLowerCase()) {
      return { ok: false, error: `\u975E\u6CD5\u66FF\u4EE3\u76EE\u6807\uFF1A${oldKey}` };
    }
    const oldGuard = refuseMemoryRoleCollision(paths.memoryRoot, manifest, kind, path13.join(dir, `${oldKey}.md`), { writing: true });
    if (!oldGuard.ok) return { ok: false, error: oldGuard.reason };
  }
  const settings = resolveEffectiveSettings(manifest);
  const identity2 = fp.id || settings.autoStampFingerprint && manifest.projectId ? { kind, project: manifest.projectId || fp.id.project, key: finalKey } : void 0;
  const brand = fp.id ? extractFingerprint(prevRaw)?.brand : fingerprintBrandOf(manifest);
  let finalRaw = identity2 ? stampFingerprint(markdown, { ...identity2, brand }) : markdown;
  if (patch) {
    finalRaw = applyV5HeaderToText(finalRaw, { ...patch, status }, identity2);
    markdown = stripFingerprints(finalRaw).trimEnd() + "\n";
  }
  const v5 = parseV5Header(finalRaw);
  const verified = checkCardFingerprint(finalRaw, kind, finalKey, manifest.projectId);
  if (!verified.ok || identity2 && !verified.seal || patch && v5.status !== status) {
    return { ok: false, error: verified.reason || "\u65B0\u62AC\u5934\u6216\u6307\u7EB9\u6821\u9A8C\u5931\u8D25\u3002" };
  }
  if (payload.preview) {
    return {
      ok: true,
      preview: true,
      kind,
      key: finalKey,
      formatted: markdown,
      v5,
      v5Status: v5.status,
      etag: computeEtag(finalRaw)
    };
  }
  let backupPath = null;
  if (exists && (payload.createBackup !== false || patch || previous.v5.isV5)) {
    const bak = backupBeforeWrite(paths.memoryRoot, filePath, kind);
    if (!bak.ok || bak.skipped) return { ok: false, error: `\u5907\u4EFD\u5931\u8D25\uFF1A${bak.error || "\u539F\u5361\u5DF2\u53D8\u66F4"}` };
    backupPath = bak.backupPath;
  }
  if (readTextSafe(filePath) !== (exists ? prevRaw : null)) {
    return { ok: false, conflict: true, error: "\u539F\u5361\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u8BFB\u53D6\u3002" };
  }
  writeFileAtomic(filePath, finalRaw);
  const supersedeResults = supersedes.map((oldKey) => ({
    key: oldKey,
    ...markV5CardSuperseded({
      memBase: paths.memoryRoot,
      dirRel: path13.relative(paths.memoryRoot, dir),
      kind,
      oldKey,
      newKey: finalKey,
      projectId: manifest.projectId,
      reason
    })
  }));
  return {
    ok: true,
    kind,
    key: finalKey,
    v5,
    v5Status: v5.status,
    supersedeResults,
    superseded: supersedeResults.filter((s) => s.ok).map((s) => s.key),
    ...supersedeResults.some((s) => !s.ok) ? { partial: true, warning: "\u4E3B\u5361\u5DF2\u4FDD\u5B58\uFF0C\u90E8\u5206\u65E7\u5361\u56DE\u5199\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5 supersedeResults\u3002" } : {},
    absPath: filePath,
    etag: computeEtag(finalRaw),
    created: !exists,
    backupPath
  };
}
function renderGoalTree(projectRoot, { includeRetired = false } = {}) {
  const goals = listCards(projectRoot, "goals", { includeRetired }).filter((g) => includeRetired || v5StatusSpecOf(g.v5.status).inRegularMap);
  if (goals.length === 0) return { goals: [], markdown: "\uFF08\u5F53\u524D\u65E0\u76EE\u6807\u6811\u5361\u7247\uFF09" };
  const byKey = new Map(goals.map((g) => [g.key, { ...g, children: [] }]));
  const roots = [];
  for (const node of byKey.values()) {
    const parentKey = node.fields["\u7236\u76EE\u6807"] || node.fields["parent"] || "";
    if (parentKey && byKey.has(parentKey)) {
      byKey.get(parentKey).children.push(node);
    } else {
      roots.push(node);
    }
  }
  const lines = [];
  function walk(node, depth) {
    const indent = "  ".repeat(depth);
    const status = node.v5.isV5 && node.v5.status !== "active" ? node.v5.statusLabel : node.fields["\u72B6\u6001"] || node.fields["status"] || "\u8FDB\u884C\u4E2D";
    const icon = /完成|done/i.test(status) ? "\u2705" : /作废|取消/i.test(status) ? "\u{1F6AB}" : /阻塞|blocked/i.test(status) ? "\u26D4" : "\u{1F3AF}";
    lines.push(`${indent}- ${icon} **${node.key}** \xB7 ${node.title.replace(new RegExp(`^${node.key}\\s*[\xB7\\-:]\\s*`), "")}\uFF08${status}\uFF09`);
    for (const child of node.children) walk(child, depth + 1);
  }
  for (const r of roots) walk(r, 0);
  return { goals, markdown: lines.join("\n") };
}
function buildCardIndex(projectRoot, kind = "decisions", { modelScores = {}, writeCache = true, includeRetired = false } = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const cards = listCards(projectRoot, kind, { includeRetired }).filter((c) => includeRetired || v5StatusSpecOf(c.v5.status).weightMultiplier > 0);
  const now = Date.now();
  const ranked = cards.map((card) => {
    const ageDays = Math.max(0, (now - card.mtimeMs) / 864e5);
    const recencyScore = Math.exp(-ageDays / 30);
    const stabilityScore = Math.min(1, card.rawClean.length / 800);
    const starScore = card.stars / 5;
    const modelScore = Number.isFinite(Number(modelScores[card.key])) ? Math.max(0, Math.min(1, Number(modelScores[card.key]))) : 0.5;
    let total = modelScore * 3 + recencyScore * 1.5 + stabilityScore * 0.8 + starScore * 1;
    if (card.v5.isV5) total *= v5StatusSpecOf(card.v5.status).weightMultiplier;
    else if (card.isDeprecated) total *= 0.15;
    return {
      key: card.key,
      title: card.title,
      score: Number(total.toFixed(3)),
      stars: card.stars,
      v5Status: card.v5.status,
      statusLabel: card.v5.isV5 ? card.v5.statusLabel : card.isDeprecated ? "\u5DF2\u4F5C\u5E9F" : "\u751F\u6548",
      isDeprecated: card.isDeprecated,
      updatedAt: card.updatedAt
    };
  }).sort((a, b) => b.score - a.score);
  const lines = [
    `# ${kind} \u591A\u7EF4\u7D22\u5F15\u8868\uFF08\u7F13\u5B58\u89C6\u56FE \xB7 \u6743\u5A01\u6570\u636E\u4EE5\u5361\u7247\u6587\u4EF6\u4E3A\u51C6\uFF09`,
    `> \u751F\u6210\u65F6\u95F4\uFF1A${formatLocalTime(/* @__PURE__ */ new Date(), true)} \xB7 \u5171 ${ranked.length} \u5F20\u5361\u7247`,
    "",
    "| \u7F16\u53F7 | \u7EFC\u5408\u5206 | \u661F\u7EA7 | \u72B6\u6001 | \u6807\u9898 | \u66F4\u65B0\u65F6\u95F4 |",
    "|---|---:|---:|---|---|---|",
    ...ranked.map((r) => `| ${r.key} | ${r.score} | ${"\u2605".repeat(r.stars) || "-"} | ${r.statusLabel.replace(/\|/g, "\\|")} | ${r.title.replace(/\|/g, "\\|")} | ${r.updatedAt} |`),
    ""
  ];
  const markdown = lines.join("\n");
  if (writeCache) {
    const dir = getCardDir(projectRoot, manifest, kind);
    ensureDir(dir);
    writeFileAtomic(path13.join(dir, "_INDEX.md"), markdown);
  }
  return { ok: true, kind, count: ranked.length, items: ranked, markdown };
}

// packages/core/src/ledger.js
import fs13 from "node:fs";
import path15 from "node:path";
import crypto4 from "node:crypto";

// packages/core/src/v5-cooling.js
import fs12 from "node:fs";
import path14 from "node:path";
var V5_WORK_METER_REL = "_v5-work-meter.json";
var V5_POINTER_SECTION_HEADING = "## \u5DF2\u4E0B\u6C89\u6781\u7B80\u6307\u9488\uFF08\u53EF\u968F\u65F6\u6309\u6307\u7EB9/\u68C0\u7D22\u627E\u56DE\uFF09";
var V5_COOLING_TIERS = Object.freeze({
  0: { tier: 0, code: "L0", label: "\u6D3B\u8DC3\u5168\u6587" },
  1: { tier: 1, code: "L1", label: "\u6298\u53E0\u7CBE\u7B80\u6458\u8981" },
  2: { tier: 2, code: "L2", label: "\u5E95\u90E8\u6781\u7B80\u5355\u884C\u6307\u9488" },
  3: { tier: 3, code: "L3", label: "\u7EAF\u5F52\u6863/\u5361\u7247\u6C60" }
});
var V5_DEFAULT_DONE_COOL_OUTPUT_TOKENS = 5e4;
var V5_DEFAULT_IDLE_COOL_OUTPUT_TOKENS = 2e5;
function v5CoolingTokensOf(text) {
  const out = /* @__PURE__ */ new Set();
  const s = String(text ?? "").toLowerCase();
  for (const m of s.matchAll(/[a-z0-9_][a-z0-9_.$-]{1,}/g)) {
    if (m[0].length >= 2) out.add(m[0]);
  }
  for (const seg of s.matchAll(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g)) {
    const cs = [...seg[0]];
    if (cs.length === 1) out.add(cs[0]);
    for (let i = 0; i + 1 < cs.length; i++) out.add(cs[i] + cs[i + 1]);
  }
  return out;
}
function v5TaskRelevanceOf(blockText, taskContextText) {
  const taskToks = v5CoolingTokensOf(taskContextText);
  if (taskToks.size === 0) return 0;
  const blkToks = v5CoolingTokensOf(blockText);
  if (blkToks.size === 0) return 0;
  let overlap = 0;
  for (const t of taskToks) {
    if (blkToks.has(t)) overlap++;
  }
  const denom = Math.min(taskToks.size, Math.max(6, blkToks.size));
  return Math.min(1, overlap / Math.max(1, denom));
}
function readV5WorkMeter(memBase) {
  const fallback = {
    version: 5,
    cumOutputTokens: 0,
    updatedAt: formatLocalTime(/* @__PURE__ */ new Date()),
    blocks: {}
  };
  if (typeof memBase !== "string" || memBase === "") return fallback;
  const abs = path14.join(memBase, V5_WORK_METER_REL);
  const failed = { ...fallback, ok: false, reason: "\u5DE5\u4F5C\u91CF\u8868\u65E0\u6CD5\u5B89\u5168\u8BFB\u53D6\uFF0C\u5DF2\u4FDD\u7559\u539F\u6587\u4EF6" };
  if (!isUnderReal2(memBase, abs).ok) return failed;
  try {
    const j = JSON.parse(fs12.readFileSync(abs, "utf8"));
    if (!Number.isSafeInteger(j?.cumOutputTokens) || j.cumOutputTokens < 0 || !j.blocks || typeof j.blocks !== "object" || Array.isArray(j.blocks) || Object.values(j.blocks).some((b) => !b || typeof b !== "object" || Array.isArray(b))) return failed;
    return {
      version: 5,
      cumOutputTokens: Number.isFinite(j.cumOutputTokens) && j.cumOutputTokens >= 0 ? Math.floor(j.cumOutputTokens) : 0,
      updatedAt: typeof j.updatedAt === "string" ? j.updatedAt : fallback.updatedAt,
      blocks: j.blocks && typeof j.blocks === "object" ? j.blocks : {}
    };
  } catch (err) {
    return err.code === "ENOENT" ? fallback : failed;
  }
}
function writeV5WorkMeter(memBase, meter) {
  if (typeof memBase !== "string" || memBase === "") return { ok: false };
  try {
    ensureDir(memBase);
    const abs = path14.join(memBase, V5_WORK_METER_REL);
    const next = {
      version: 5,
      cumOutputTokens: Math.max(0, Math.floor(Number(meter?.cumOutputTokens ?? 0))),
      updatedAt: formatLocalTime(/* @__PURE__ */ new Date()),
      blocks: meter?.blocks && typeof meter.blocks === "object" ? meter.blocks : {}
    };
    return writeFileAtomic2(abs, `${JSON.stringify(next, null, 2)}
`);
  } catch (e) {
    return { ok: false, reason: String(e?.message ?? e) };
  }
}
function recordV5WorkOutput(memBase, deltaOutputTokens, opts = {}) {
  let delta = Number.isFinite(deltaOutputTokens) && deltaOutputTokens > 0 ? Math.floor(deltaOutputTokens) : 0;
  if (!Number.isFinite(deltaOutputTokens) && Number.isFinite(opts.fallbackChars) && opts.fallbackChars > 0) {
    delta = Math.ceil(opts.fallbackChars / 2);
  }
  if (delta <= 0) return readV5WorkMeter(memBase);
  const meter = readV5WorkMeter(memBase);
  if (meter.ok === false) return meter;
  meter.cumOutputTokens += delta;
  const saved = writeV5WorkMeter(memBase, meter);
  return saved.ok ? meter : { ...readV5WorkMeter(memBase), ...saved };
}
function touchV5BlockUsage(memBase, blockTitles, reason = "hit") {
  if (!Array.isArray(blockTitles) || blockTitles.length === 0) return void 0;
  const meter = readV5WorkMeter(memBase);
  if (meter.ok === false) return meter;
  const now = formatLocalTime(/* @__PURE__ */ new Date());
  for (const rawTitle of blockTitles) {
    const key = v5NormalizeBlockKey(rawTitle);
    if (key === "") continue;
    const prev = Object.hasOwn(meter.blocks, key) ? meter.blocks[key] : {
      firstSeenAt: now,
      lastTouchOutputTokens: meter.cumOutputTokens,
      readHits: 0,
      refHits: 0,
      editHits: 0,
      tier: 0
    };
    prev.lastTouchOutputTokens = meter.cumOutputTokens;
    prev.lastTouchedAt = now;
    if (reason === "edit") prev.editHits = (prev.editHits ?? 0) + 1;
    else if (reason === "ref") prev.refHits = (prev.refHits ?? 0) + 1;
    else prev.readHits = (prev.readHits ?? 0) + 1;
    Object.defineProperty(meter.blocks, key, { value: prev, enumerable: true, configurable: true, writable: true });
  }
  const saved = writeV5WorkMeter(memBase, meter);
  return saved.ok ? meter : { ...readV5WorkMeter(memBase), ...saved };
}
function v5NormalizeBlockKey(heading2) {
  return String(heading2 ?? "").replace(/^#+\s*/, "").replace(/[★☆⚠️⛔✅⬜🔴]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80);
}
function extractV5ActiveBlocks(activeText) {
  const lines = String(activeText ?? "").split(/\r?\n/);
  const blocks = [];
  let fence = null;
  let current = null;
  let seq = 0;
  const flush = (endIdx) => {
    if (!current) return;
    const sliceLines = lines.slice(current.startIdx, endIdx);
    const text = sliceLines.join("\n").replace(/\n+$/, "");
    const heading2 = current.heading;
    const key = v5NormalizeBlockKey(heading2);
    const isChangeRegister = /^##\s+变更登记（插件自动维护）/.test(heading2);
    const isPointerSection = heading2.replace(/^##\s+/, "## ") === V5_POINTER_SECTION_HEADING;
    const isPinned = /<!--\s*v5:pinned\s*-->/i.test(text) || /总纲|硬规矩|红线|根本原则|发布前\*\*必做\*\*/.test(heading2);
    const isDone = /<!--\s*v5:done\s*-->/i.test(text) || /(?:已完成|已交付|已归档|已作废|\[done\])/i.test(heading2);
    const isFoldedSummary = /<!--\s*v5:tier=1\s*-->/.test(text);
    blocks.push({
      id: `B${++seq}`,
      heading: heading2,
      key,
      startIdx: current.startIdx,
      endIdx,
      lines: sliceLines.length,
      text,
      isChangeRegister,
      isPointerSection,
      isPinned,
      isDone,
      isFoldedSummary
    });
    current = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (fence) {
      if (fence.test(l)) fence = null;
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(l);
    if (open && !(open[1][0] === "`" && open[2].includes("`"))) {
      fence = new RegExp(`^ {0,3}${open[1][0]}{${open[1].length},}\\s*$`);
      continue;
    }
    if (/^ {0,3}##\s+/.test(l)) {
      flush(i);
      current = { startIdx: i, heading: l.trim() };
    }
  }
  flush(lines.length);
  return blocks;
}
function evaluateV5CoolingCandidates(activeText, meter, opts = {}) {
  const blocks = extractV5ActiveBlocks(activeText);
  const doneThreshold = Number.isFinite(opts.doneThreshold) && opts.doneThreshold > 0 ? opts.doneThreshold : V5_DEFAULT_DONE_COOL_OUTPUT_TOKENS;
  const idleThreshold = Number.isFinite(opts.idleThreshold) && opts.idleThreshold > 0 ? opts.idleThreshold : V5_DEFAULT_IDLE_COOL_OUTPUT_TOKENS;
  const taskContext = typeof opts.taskContext === "string" ? opts.taskContext : "";
  const cum = Math.max(0, Number(meter?.cumOutputTokens ?? 0));
  const candidates = [];
  const protectedBlocks = [];
  for (const b of blocks) {
    if (b.isChangeRegister || b.isPointerSection) continue;
    if (b.isPinned) {
      protectedBlocks.push({ id: b.id, key: b.key, reason: "pinned \u94C1\u5F8B\u6C38\u4E0D\u4E0B\u6C89" });
      continue;
    }
    const rec = meter?.blocks?.[b.key];
    const lastTouch = Number.isFinite(rec?.lastTouchOutputTokens) ? rec.lastTouchOutputTokens : 0;
    const idleDelta = Math.max(0, cum - lastTouch);
    const relevance = v5TaskRelevanceOf(b.text, taskContext);
    const currentTier = b.isFoldedSummary ? 1 : Number.isFinite(rec?.tier) ? rec.tier : 0;
    if (relevance >= 0.25) {
      protectedBlocks.push({
        id: b.id,
        key: b.key,
        relevance: Number(relevance.toFixed(2)),
        reason: "\u4E0E\u5F53\u524D\u4EFB\u52A1\u9AD8\u76F8\u5173\uFF08\u9632\u8BEF\u6C89\u4FDD\u62A4\uFF09",
        suggestPromote: currentTier > 0
      });
      continue;
    }
    const usageBonus = Math.min(2.5, 1 + ((rec?.readHits ?? 0) + (rec?.refHits ?? 0)) * 0.25);
    const relBonus = 1 + relevance * 2;
    const effDoneThreshold = Math.round(doneThreshold * usageBonus * relBonus);
    const effIdleThreshold = Math.round(idleThreshold * usageBonus * relBonus);
    if (b.isDone && idleDelta >= effDoneThreshold) {
      const nextTier = currentTier === 0 ? 2 : Math.min(3, currentTier + 1);
      candidates.push({
        id: b.id,
        heading: b.heading,
        key: b.key,
        lines: b.lines,
        currentTier,
        suggestedTier: nextTier,
        suggestedLabel: V5_COOLING_TIERS[nextTier].label,
        idleOutputTokens: idleDelta,
        relevance: Number(relevance.toFixed(2)),
        reason: `\u5DF2\u6807\u5B8C\u6210\u4E14\u7D2F\u8BA1\u63A8\u8FDB ${idleDelta} \u51C0\u4EA7\u51FA token \u672A\u518D\u89E6\u53CA`
      });
    } else if (!b.isDone && idleDelta >= effIdleThreshold) {
      const nextTier = Math.min(2, currentTier + 1);
      candidates.push({
        id: b.id,
        heading: b.heading,
        key: b.key,
        lines: b.lines,
        currentTier,
        suggestedTier: nextTier,
        suggestedLabel: V5_COOLING_TIERS[nextTier].label,
        idleOutputTokens: idleDelta,
        relevance: Number(relevance.toFixed(2)),
        reason: `\u8FDE\u7EED\u63A8\u8FDB ${idleDelta} \u51C0\u4EA7\u51FA token \u672A\u88AB\u5F15\u7528/\u9605\u8BFB\u4E14\u4E0E\u5F53\u524D\u4EFB\u52A1\u4F4E\u76F8\u5173\uFF08\u5EFA\u8BAE\u5148\u6E10\u8FDB\u964D\u7EA7\u81F3 ${V5_COOLING_TIERS[nextTier].code}\uFF09`
      });
    }
  }
  return {
    cumOutputTokens: cum,
    totalBlocks: blocks.filter((b) => !b.isChangeRegister && !b.isPointerSection).length,
    candidates,
    protectedBlocks
  };
}
function buildV5BlockArchivePlan(activeText, selectors, opts = {}) {
  if (!Array.isArray(selectors) || selectors.length === 0) {
    return { ok: false, reason: "blocks \u4E0D\u80FD\u4E3A\u7A7A \u2014\u2014 \u8BF7\u4F20\u533A\u5757 ID\uFF08\u5982 B2\uFF09\u6216\u4E8C\u7EA7\u6807\u9898\u7247\u6BB5\u3002" };
  }
  const blocks = extractV5ActiveBlocks(activeText);
  const selected = [];
  const notFound = [];
  const usedIds = /* @__PURE__ */ new Set();
  const available = blocks.filter((b) => !b.isChangeRegister && !b.isPointerSection);
  if (opts.tier !== void 0 && ![1, 2, 3].includes(opts.tier)) return { ok: false, reason: "tier \u5FC5\u987B\u4E3A 1\u30012 \u6216 3\u3002" };
  if ([opts.pointer, opts.summary].some((s) => s !== void 0 && (typeof s !== "string" || /[\r\n]|## 变更登记（插件自动维护）/.test(s)))) {
    return { ok: false, reason: "pointer \u548C summary \u5FC5\u987B\u4E3A\u5355\u884C\uFF0C\u4E0D\u80FD\u542B\u53D8\u66F4\u767B\u8BB0\u6807\u9898\u3002" };
  }
  for (const rawSel of selectors) {
    const sel = typeof rawSel === "string" ? rawSel.trim() : "";
    if (!sel || /^#+$/.test(sel)) return { ok: false, reason: "\u533A\u5757\u9009\u62E9\u5668\u65E0\u6548\u3002" };
    const byId = /^B\d+$/i.test(sel);
    let hits = available.filter((b) => byId ? b.id === sel.toUpperCase() : b.heading === sel || b.heading.replace(/^##\s+/, "") === sel);
    if (!byId && !hits.length) {
      const key = v5NormalizeBlockKey(sel);
      hits = available.filter((b) => b.heading.includes(sel) || key && key.length < 80 && b.key === key);
    }
    if (hits.length > 1) return { ok: false, reason: `\u6807\u9898\u300C${sel}\u300D\u5339\u914D\u591A\u4E2A\u533A\u5757\uFF0C\u8BF7\u4F7F\u7528 ID\uFF1A${hits.map((b) => b.id).join("\u3001")}` };
    const [hit] = hits;
    if (!hit) {
      notFound.push(sel);
      continue;
    }
    if (hit.isPinned && opts.force !== true) {
      return {
        ok: false,
        reason: `\u533A\u5757 ${hit.id}\uFF08${hit.heading}\uFF09\u5C5E\u4E8E\u5E38\u9A7B\u94C1\u5F8B\uFF0C\u9ED8\u8BA4\u7981\u6B62\u4E0B\u6C89\uFF1B\u82E5\u786E\u9700\u5F52\u6863\u8BF7\u4F20 force: true\u3002`
      };
    }
    if (!usedIds.has(hit.id)) {
      usedIds.add(hit.id);
      selected.push(hit);
    }
  }
  if (notFound.length > 0 || selected.length === 0) {
    return {
      ok: false,
      notFound,
      reason: `\u672A\u5339\u914D\u5168\u90E8\u6D3B\u8DC3\u53F0\u8D26\u533A\u5757\uFF08\u672A\u627E\u5230\uFF1A${notFound.join(" \xB7 ")}\uFF09\u3002\u53EF\u7528\u533A\u5757\uFF1A${available.map((b) => `${b.id}:${b.key}`).join(" | ")}`
    };
  }
  const tier = opts.tier === 1 || opts.tier === 2 || opts.tier === 3 ? opts.tier : 2;
  const archiveRelHint = typeof opts.archiveRelHint === "string" ? opts.archiveRelHint : "_ledger-archive/";
  const userPointer = typeof opts.pointer === "string" ? opts.pointer.trim() : "";
  const userSummary = typeof opts.summary === "string" ? opts.summary.trim() : "";
  selected.sort((a, b) => a.startIdx - b.startIdx);
  const entriesSlice = selected.map((b) => b.text).join("\n\n");
  const lines = String(activeText ?? "").split(/\r?\n/);
  const removeRanges = selected.map((b) => ({
    start: b.startIdx,
    end: b.endIdx,
    block: b
  }));
  const pointerLinesToAdd = [];
  const outLines = [];
  let cursor = 0;
  for (const r of removeRanges) {
    for (let i = cursor; i < r.start; i++) outLines.push(lines[i]);
    if (tier === 1) {
      const oneLine2 = userSummary || r.block.text.split(/\r?\n/).slice(1).map((l) => l.trim()).find((l) => l !== "" && !l.startsWith("#")) || "\u5DF2\u7CBE\u7B80\uFF0C\u5168\u6587\u89C1\u5F52\u6863";
      outLines.push(`${r.block.heading}`);
      outLines.push(`<!-- v5:tier=1 -->`);
      outLines.push(`> **[L1 \u6298\u53E0\u6458\u8981]** ${oneLine2.slice(0, 120)}\uFF08\u539F\u6587\u5DF2\u5F52\u6863\u81F3 \`${archiveRelHint}\`\uFF0C\u968F\u65F6\u53EF\u627E\u56DE\uFF09`);
      outLines.push("");
    } else if (tier === 2) {
      const ptrText = userPointer || `- **${r.block.key}**\uFF08${formatLocalTime(/* @__PURE__ */ new Date()).slice(0, 10)} \u4E0B\u6C89\u81F3 L2 \xB7 \u539F\u6587\u5728 \`${archiveRelHint}\`\uFF09`;
      pointerLinesToAdd.push(ptrText.startsWith("-") ? ptrText : `- ${ptrText}`);
    }
    cursor = r.end;
  }
  for (let i = cursor; i < lines.length; i++) outLines.push(lines[i]);
  if (pointerLinesToAdd.length > 0) {
    const remaining = extractV5ActiveBlocks(outLines.join("\n"));
    const ptr = remaining.find((b) => b.isPointerSection);
    let pos = ptr?.endIdx ?? remaining.find((b) => b.isChangeRegister)?.startIdx ?? outLines.length;
    while (pos > 0 && outLines[pos - 1] === "") pos--;
    const header = ptr ? [] : [...pos ? [""] : [], V5_POINTER_SECTION_HEADING];
    outLines.splice(pos, 0, ...header, ...pointerLinesToAdd, "");
  }
  return {
    ok: true,
    tier,
    tierLabel: V5_COOLING_TIERS[tier].label,
    selected: selected.map((b) => ({ id: b.id, key: b.key, lines: b.lines, startLine: b.startIdx + 1, endLine: b.startIdx + b.text.split("\n").length })),
    notFound,
    entries: entriesSlice,
    newActive: outLines.join("\n").replace(/\n*$/, "\n")
  };
}

// packages/core/src/ledger.js
var PRESERVE_HEADING = "## \u5176\u4ED6\u4F1A\u8BDD\u7684\u8FDB\u5C55\uFF08\u81EA\u52A8\u4FDD\u7559\uFF0C\u672A\u5408\u5E76\uFF09";
function principleStatePath() {
  return path15.join(getPluginDataDir(), "principles-auth.json");
}
function triageStatePath() {
  return path15.join(getPluginDataDir(), "triage-state.json");
}
function assertRoleSafe(memoryRoot, manifest, role, absPath, { writing = false } = {}) {
  const check2 = refuseMemoryRoleCollision(memoryRoot, manifest, role, absPath, { writing });
  if (!check2.ok) {
    throw new Error(check2.reason || `\u89D2\u8272\u9632\u6DF7\u7528\u62D2\u7EDD: ${role}`);
  }
}
function readCoreDocument(projectRoot, target = "active") {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  let filePath;
  let canonicalKind;
  let canonicalKey;
  if (target === "active" || target === "ledger") {
    filePath = paths.activePath;
    canonicalKind = "active";
    canonicalKey = "LEDGER.md";
  } else if (target === "journal") {
    filePath = paths.journalPath;
    canonicalKind = "journal";
    canonicalKey = "JOURNAL.md";
  } else if (target === "principles") {
    filePath = paths.principlesPath;
    canonicalKind = "principles";
    canonicalKey = "PRINCIPLES.md";
  } else {
    throw new Error(`\u4E0D\u652F\u6301\u7684\u8BFB\u53D6\u76EE\u6807: ${target}`);
  }
  let relocated = false;
  let actualRelPath = null;
  let warning = null;
  if (!fs13.existsSync(filePath)) {
    const hit = locateRelocatedMemoryFile(paths.memoryRoot, manifest.projectId, canonicalKind, canonicalKey);
    if (hit) {
      filePath = hit.absPath;
      relocated = true;
      actualRelPath = hit.relPath;
      warning = hit.warning;
    }
  }
  assertRoleSafe(paths.memoryRoot, manifest, canonicalKind, filePath, { writing: false });
  const raw = readTextSafe(filePath) || "";
  const clean = stripFingerprints(raw);
  return {
    target,
    absPath: filePath,
    revision: manifest.revision || 1,
    etag: computeEtag(raw),
    lines: countLines(clean),
    content: clean,
    raw,
    relocated,
    actualRelPath,
    warning,
    sections: parseMarkdownSections(clean)
  };
}
function splitChangeRegister2(text) {
  const src = String(text ?? "");
  const block = extractV5ActiveBlocks(src).find((b) => /^##[ \t]+(?:[一二三四五六七八九十]+、)?[ \t]*变更登记(?:[ \t]*[（(].*[）)])?$/.test(b.heading));
  if (!block) return { body: src, register: "" };
  const offset = src.split("\n", block.startIdx).reduce((n, line) => n + line.length + 1, 0);
  return { body: src.slice(0, offset), register: src.slice(offset) };
}
function extractEntryLines(text) {
  const { body } = splitChangeRegister2(text);
  const lines = body.split(/\r?\n/);
  const out = [];
  let inFence = false;
  for (const raw of lines) {
    const line = raw.replace(/\r$/, "").replace(/\s+$/, "");
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^\s*(?:[-*+]|\d+\.)\s+\S/.test(line)) {
      out.push(line);
    }
  }
  return out;
}
function lostEntries(prevText, nextText) {
  const tally = (arr) => {
    const m = /* @__PURE__ */ new Map();
    for (const l of arr) m.set(l, (m.get(l) || 0) + 1);
    return m;
  };
  const before = tally(extractEntryLines(prevText));
  const after = tally(extractEntryLines(nextText));
  const missing = [];
  for (const [line, count] of before) {
    const kept = after.get(line) || 0;
    for (let i = kept; i < count; i++) missing.push(line);
  }
  return missing;
}
function lostLines(prevText, nextText) {
  const norm = (l) => String(l).replace(/\r$/, "").replace(/\s+$/, "");
  const tally = (t) => {
    const m = /* @__PURE__ */ new Map();
    for (const raw of splitChangeRegister2(t).body.split(/\r?\n/)) {
      const l = norm(raw);
      if (!l.trim() || /^\s*#{1,6}\s/.test(l)) continue;
      m.set(l, (m.get(l) || 0) + 1);
    }
    return m;
  };
  const before = tally(prevText);
  const after = tally(nextText);
  const out = [];
  for (const [l, n] of before) {
    const kept = after.get(l) || 0;
    for (let i = kept; i < n; i++) out.push(l);
  }
  return out;
}
function archiveSegmentOf(priorText, entriesText) {
  const norm = (l) => String(l).replace(/\r$/, "").replace(/\s+$/, "");
  const prior = splitChangeRegister2(priorText).body.split(/\r?\n/).map(norm);
  const raw = splitChangeRegister2(entriesText).body.split(/\r?\n/).map(norm);
  if (raw.every((l) => l.trim() === "")) {
    return { ok: false, why: "\u62D2\u7EDD\u5F52\u6863\u7A7A\u5185\u5BB9\uFF08entriesText \u5168\u4E3A\u7A7A\u767D\uFF09\u3002" };
  }
  let s = 0;
  let e = raw.length - 1;
  while (s <= e && raw[s].trim() === "") s++;
  while (e >= s && raw[e].trim() === "") e--;
  const needle = raw.slice(s, e + 1);
  for (let i = 0; i <= prior.length - needle.length; i++) {
    let allMatch = true;
    for (let j = 0; j < needle.length; j++) {
      if (prior[i + j] !== needle[j]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      return { ok: true, startLine: i + 1, endLine: i + needle.length, lineCount: needle.length };
    }
  }
  return {
    ok: false,
    why: "\u5F52\u6863\u5B88\u536B\u62E6\u622A\uFF1AentriesText \u4E0D\u662F\u539F\u6D3B\u8DC3\u53F0\u8D26\u4E2D\u8FDE\u7EED\u9010\u5B57\u5B58\u5728\u7684\u7247\u6BB5\uFF08\u7981\u6B62\u7F16\u9020\u6216\u62FC\u63A5\u5F52\u6863\uFF09\u3002\u8BF7\u76F4\u63A5\u622A\u53D6 LEDGER.md \u539F\u6587\u8FDE\u7EED\u6BB5\u843D\uFF0C\u6216\u663E\u5F0F\u4F20 allowSynthetic=true\u3002"
  };
}
function updateChangeRegister(cleanText, entryLine, maxEntries = 12) {
  const { body, register } = splitChangeRegister2(cleanText);
  if (!register) {
    return `${cleanText.trimEnd()}

## \u53D8\u66F4\u767B\u8BB0
- ${entryLine}
`;
  }
  const idx = body.length + register.split(/\r?\n/, 1)[0].length;
  const before = cleanText.slice(0, idx);
  const after = cleanText.slice(idx);
  const nextHeading = after.search(/\n##\s+/);
  const sectionBody = nextHeading === -1 ? after : after.slice(0, nextHeading);
  const tail = nextHeading === -1 ? "" : after.slice(nextHeading);
  const existingItems = sectionBody.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("- "));
  existingItems.unshift(`- ${entryLine}`);
  const trimmed = existingItems.slice(0, Math.max(1, maxEntries));
  return `${before}
${trimmed.join("\n")}
${tail}`;
}
function writeActiveLedger(projectRoot, options) {
  return withProjectWriter(projectRoot, () => writeActiveLocked(projectRoot, options));
}
function writeActiveLocked(projectRoot, {
  mode = "append",
  content = "",
  summary = "\u66F4\u65B0\u53F0\u8D26",
  ifRevision = null,
  ifMatch = null,
  conversationId = "unknown",
  preview = false,
  onBeforeWrite = null
} = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  assertRoleSafe(paths.memoryRoot, manifest, "active", paths.activePath, { writing: true });
  const settings = resolveEffectiveSettings(manifest);
  const prevRaw = readTextSafe(paths.activePath) || "";
  const prevClean = stripFingerprints(prevRaw);
  const prevEtag = computeEtag(prevRaw);
  const curRev = manifest.revision || 1;
  const shortSid = String(conversationId || "local").slice(0, 8);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), false);
  if (ifMatch && ifMatch !== prevEtag) {
    return {
      ok: false,
      conflict: true,
      error: `ETag \u51B2\u7A81\uFF08\u671F\u671B ${ifMatch}\uFF0C\u5F53\u524D ${prevEtag}\uFF09\uFF0C\u8BF7\u5148\u8BFB\u53D6\u6700\u65B0\u53F0\u8D26\u518D\u4FDD\u5B58\u3002`,
      currentRevision: curRev,
      currentEtag: prevEtag
    };
  }
  let mergedClean;
  let preservedOtherSession = false;
  let preservedEntriesCount = 0;
  if (mode === "replace") {
    if (ifRevision !== null && ifRevision !== void 0 && Number(ifRevision) !== curRev) {
      const missing = lostEntries(prevClean, String(content));
      if (missing.length > 0) {
        preservedOtherSession = true;
        preservedEntriesCount = missing.length;
        const preserveBlock = `

${PRESERVE_HEADING}
> \u4FEE\u8BA2\u53F7 ${ifRevision} \u2192 ${curRev} \u5E76\u53D1\u81EA\u52A8\u4FDD\u7559\u4EE5\u4E0B ${missing.length} \u6761\u5176\u4ED6\u4F1A\u8BDD\u8FDB\u5C55\uFF08\u4E0B\u6B21\u7EF4\u62A4\u65F6\u8BF7\u5408\u5E76\u8FDB\u6B63\u6587\u5E76\u5220\u9664\u672C\u5C0F\u8282\uFF09\uFF1A
` + missing.join("\n") + "\n";
        mergedClean = String(content).trim() + preserveBlock;
      } else {
        mergedClean = String(content).trim() + "\n";
      }
    } else {
      mergedClean = String(content).trim() + "\n";
    }
  } else {
    const stampedItem = `- [${shortSid} \xB7 ${now}] ${String(content).trim().replace(/^-\s*/, "")}`;
    const { body, register } = splitChangeRegister2(prevClean);
    mergedClean = `${body.trimEnd()}
${stampedItem}
${register ? `
${register.trimStart()}` : ""}`;
  }
  const nextRev = curRev + 1;
  mergedClean = updateChangeRegister(
    mergedClean,
    `${now} [${shortSid}] ${summary}\uFF08rev ${nextRev}\uFF09`,
    settings.changeRegisterMax
  );
  const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(mergedClean, { kind: "active", project: manifest.projectId, key: "LEDGER.md", brand: fingerprintBrandOf(manifest) }) : mergedClean;
  if (preview) {
    return {
      ok: true,
      preview: true,
      nextRevision: nextRev,
      lines: countLines(mergedClean),
      overLineLimit: countLines(mergedClean) > settings.maxActiveLines,
      formatted: mergedClean,
      etag: computeEtag(finalRaw),
      preservedOtherSession,
      preservedEntriesCount
    };
  }
  const backup = backupBeforeWrite(paths.memoryRoot, paths.activePath, "active");
  if (!backup.ok) return { ok: false, error: backup.error };
  if (typeof onBeforeWrite === "function") onBeforeWrite(finalRaw);
  writeFileAtomic(paths.activePath, finalRaw);
  manifest.revision = nextRev;
  manifest.lastWriterConversationId = conversationId;
  writeManifest(projectRoot, manifest);
  appendActivityLog(projectRoot, "L0", {
    conversationId,
    action: `ledger_write(active/${mode})`,
    revision: nextRev,
    summary,
    preservedEntriesCount
  });
  return {
    ok: true,
    revision: nextRev,
    etag: computeEtag(finalRaw),
    lines: countLines(mergedClean),
    maxActiveLines: settings.maxActiveLines,
    overLineLimit: countLines(mergedClean) > settings.maxActiveLines,
    preservedOtherSession,
    preservedEntriesCount
  };
}
function editActiveLedgerSection(projectRoot, { sectionKey, newSectionText, ifMatch = null, summary = "\u770B\u677F\u5C40\u90E8\u66F4\u65B0\u7AE0\u8282", conversationId = "board", preview = false }) {
  const doc = readCoreDocument(projectRoot, "active");
  if (ifMatch && ifMatch !== doc.etag) {
    return {
      ok: false,
      conflict: true,
      error: `\u7AE0\u8282\u4FDD\u5B58\u51B2\u7A81\uFF08\u671F\u671B ${ifMatch}\uFF0C\u5F53\u524D ${doc.etag}\uFF09\uFF0C\u8BF7\u5148\u8BFB\u53D6\u6700\u65B0\u5185\u5BB9\u540E\u518D\u4FDD\u5B58\u3002`,
      currentEtag: doc.etag
    };
  }
  const sec = (doc.sections || []).find((s) => s.key === sectionKey);
  if (!sec) {
    return { ok: false, error: `\u672A\u627E\u5230\u7AE0\u8282 ${sectionKey}` };
  }
  const replacement = String(newSectionText ?? "").trimEnd() + "\n";
  const nextFull = doc.content.slice(0, sec.start) + replacement + doc.content.slice(sec.end);
  return writeActiveLedger(projectRoot, {
    mode: "replace",
    content: nextFull,
    summary: `${summary}\uFF08${sec.title}\uFF09`,
    ifMatch,
    conversationId,
    preview
  });
}
function appendJournalEntry(projectRoot, options) {
  return withProjectWriter(projectRoot, () => appendJournalLocked(projectRoot, options));
}
function appendJournalLocked(projectRoot, { content, conversationId = "unknown" }) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  assertRoleSafe(paths.memoryRoot, manifest, "journal", paths.journalPath, { writing: true });
  const settings = resolveEffectiveSettings(manifest);
  const prevRaw = readTextSafe(paths.journalPath) || "# \u56DE\u5408\u6D41\u6C34\uFF08JOURNAL\uFF09\n";
  const prevClean = stripFingerprints(prevRaw).trimEnd();
  const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
  const today = now.slice(0, 10);
  const shortSid = String(conversationId || "local").slice(0, 8);
  const needsDateHeading = !prevClean.includes(`## ${today}`);
  const addition = `${needsDateHeading ? `

## ${today}` : ""}
- [${now.slice(11)} \xB7 ${shortSid}] ${String(content).trim()}
`;
  const nextClean = prevClean + addition;
  const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(nextClean, { kind: "journal", project: manifest.projectId, key: "JOURNAL.md", brand: fingerprintBrandOf(manifest) }) : nextClean;
  backupBeforeWrite(paths.memoryRoot, paths.journalPath, "journal");
  writeFileAtomic(paths.journalPath, finalRaw);
  return { ok: true, etag: computeEtag(finalRaw), lines: countLines(nextClean) };
}
function archiveActiveEntries(projectRoot, options) {
  return withProjectWriter(projectRoot, () => archiveActiveLocked(projectRoot, options));
}
function archiveActiveLocked(projectRoot, {
  entriesText,
  remainingActiveText = null,
  reason = "\u5E38\u89C4\u5F52\u6863",
  conversationId = "unknown",
  verifySource = false,
  ifMatch = null
} = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  assertRoleSafe(paths.memoryRoot, manifest, "active", paths.activePath, { writing: false });
  const settings = resolveEffectiveSettings(manifest);
  const priorRaw = readTextSafe(paths.activePath) || "";
  if (ifMatch && computeEtag(priorRaw) !== ifMatch) return { ok: false, conflict: true, error: "\u53F0\u8D26\u5185\u5BB9\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8\u3002" };
  const priorActiveClean = stripFingerprints(priorRaw);
  if (!String(entriesText ?? "").trim()) {
    return { ok: false, error: "\u62D2\u7EDD\u5F52\u6863\u7A7A\u5185\u5BB9\uFF08entriesText \u4E0D\u80FD\u4E3A\u7A7A\u767D\uFF09\u3002" };
  }
  const segCheck = archiveSegmentOf(priorActiveClean, entriesText);
  if (verifySource && !segCheck.ok) {
    return { ok: false, error: segCheck.why };
  }
  const subdir = getArchiveSubdir(/* @__PURE__ */ new Date(), manifest.archiveWeekMode || "month");
  const targetDir = path15.join(paths.archiveDir, subdir);
  if (!isUnderReal(paths.archiveDir, targetDir)) throw Error("\u5F52\u6863\u5B50\u76EE\u5F55\u8D8A\u754C");
  ensureDir(targetDir);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
  const fileName = `${now.slice(0, 10)}-archive.md`;
  const archiveFile = path15.join(targetDir, fileName);
  if (!isUnderReal(paths.archiveDir, archiveFile)) throw Error("\u5F52\u6863\u6587\u4EF6\u8D8A\u754C");
  assertRoleSafe(paths.memoryRoot, manifest, "archive", archiveFile, { writing: true });
  const prevArchive = stripFingerprints(readTextSafe(archiveFile) || `# \u53F0\u8D26\u5F52\u6863 \xB7 ${subdir}
`).trimEnd();
  const block = `

## \u5F52\u6863\u6279\u6B21 ${now}\uFF08${reason}\uFF09

${String(entriesText || "").trim()}
`;
  const nextArchiveClean = prevArchive + block;
  const archiveKey = `${subdir}/${fileName}`;
  const finalArchive = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(nextArchiveClean, { kind: "archive", project: manifest.projectId, key: archiveKey, brand: fingerprintBrandOf(manifest) }) : nextArchiveClean;
  writeFileAtomic(archiveFile, finalArchive);
  let activeResult = null;
  let rewrittenLines = [];
  if (typeof remainingActiveText === "string" && remainingActiveText.trim() !== "") {
    rewrittenLines = lostLines(priorActiveClean, remainingActiveText + "\n" + entriesText);
    activeResult = writeActiveLedger(projectRoot, {
      mode: "replace",
      content: remainingActiveText,
      summary: `\u5F52\u6863\u81F3 ${archiveKey}\uFF1A${reason}`,
      conversationId,
      ifMatch: computeEtag(priorRaw)
    });
    if (!activeResult.ok) return { ...activeResult, archiveWritten: true, archiveKey };
  }
  appendActivityLog(projectRoot, "L0", {
    conversationId,
    action: "ledger_archive",
    archiveFile: archiveKey,
    reason,
    verifiedSegment: segCheck.ok
  });
  return {
    ok: true,
    archivePath: path15.relative(projectRoot, archiveFile).replace(/\\/g, "/"),
    verifiedSegment: segCheck.ok,
    segmentRange: segCheck.ok ? { startLine: segCheck.startLine, endLine: segCheck.endLine } : null,
    rewrittenLineCount: rewrittenLines.length,
    rewrittenSample: rewrittenLines.slice(0, 5),
    activeResult
  };
}
function writeProblemNote(projectRoot, { title, symptom, rootCause, conclusion, processSteps = "" }) {
  const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
  const safeTitle = String(title || "\u95EE\u9898\u8BB0\u5F55").replace(/[\\/:*?"<>|]/g, "-").slice(0, 40);
  const manifest = readManifest(projectRoot);
  const baseDir = manifest ? path15.join(resolveProjectPaths(projectRoot, manifest).memoryRoot, "_notes") : path15.join(projectRoot, "_ledger-notes");
  ensureDir(baseDir);
  const fileName = `${now.slice(0, 10)}-${now.slice(11, 16).replace(":", "")}-${safeTitle}.md`;
  const filePath = path15.join(baseDir, fileName);
  const md = [
    `# \u95EE\u9898\u8BB0\u5F55 \xB7 ${title || "\u672A\u547D\u540D\u95EE\u9898"}`,
    `- **\u65F6\u95F4**\uFF1A${now}`,
    "",
    `## \u73B0\u8C61`,
    symptom || "\uFF08\u5F85\u8865\u5145\uFF09",
    "",
    `## \u6839\u56E0`,
    rootCause || "\uFF08\u5F85\u8865\u5145\uFF09",
    "",
    `## \u7ED3\u8BBA`,
    conclusion || "\uFF08\u5F85\u8865\u5145\uFF09",
    "",
    `## \u5904\u7406\u8FC7\u7A0B`,
    processSteps || "\uFF08\u5F85\u8865\u5145\uFF09",
    ""
  ].join("\n");
  writeFileAtomic(filePath, md);
  return { ok: true, filePath: path15.relative(projectRoot, filePath).replace(/\\/g, "/"), absPath: filePath };
}
function writeHandoff(projectRoot, { title = "\u4F1A\u8BDD\u4EA4\u63A5\u5355", summary, completed = [], pending = [], risks = [], nextSteps = [], conversationId = "unknown" }) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  const settings = resolveEffectiveSettings(manifest);
  ensureDir(paths.handoffDir);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
  const safeTitle = String(title).replace(/[\\/:*?"<>|]/g, "-").slice(0, 40);
  const fileName = `${now.slice(0, 10)}-${now.slice(11, 16).replace(":", "")}-${safeTitle}.md`;
  const filePath = path15.join(paths.handoffDir, fileName);
  const fmtList = (arr) => Array.isArray(arr) && arr.length > 0 ? arr.map((x) => `- ${x}`).join("\n") : "- \uFF08\u65E0\uFF09";
  const md = [
    `# ${title}`,
    `- **\u65F6\u95F4**\uFF1A${now}`,
    `- **\u6765\u6E90\u4F1A\u8BDD**\uFF1A${conversationId}`,
    `- **\u53F0\u8D26\u4FEE\u8BA2\u53F7**\uFF1Arev ${manifest.revision || 1}`,
    "",
    `## \u4EA4\u63A5\u6458\u8981`,
    summary || "\uFF08\u65E0\uFF09",
    "",
    `## \u5DF2\u5B8C\u6210`,
    fmtList(completed),
    "",
    `## \u672A\u5B8C\u6210 / \u963B\u585E`,
    fmtList(pending),
    "",
    `## \u98CE\u9669\u4E0E\u7EA6\u675F`,
    fmtList(risks),
    "",
    `## \u5EFA\u8BAE\u4E0B\u4E00\u6B65`,
    fmtList(nextSteps),
    ""
  ].join("\n");
  const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(md, { kind: "handoff", project: manifest.projectId, key: fileName, brand: fingerprintBrandOf(manifest) }) : md;
  writeFileAtomic(filePath, finalRaw);
  appendActivityLog(projectRoot, "L0", { conversationId, action: "ledger_handoff", fileName, title });
  return {
    ok: true,
    fileName,
    relPath: path15.relative(projectRoot, filePath).replace(/\\/g, "/"),
    absPath: filePath
  };
}
function getLatestHandoff(projectRoot) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return null;
  const paths = resolveProjectPaths(projectRoot, manifest);
  if (!fs13.existsSync(paths.handoffDir)) return null;
  const files = fs13.readdirSync(paths.handoffDir).filter((f) => f.endsWith(".md")).sort().reverse();
  if (files.length === 0) return null;
  const fileName = files[0];
  const absPath = path15.join(paths.handoffDir, fileName);
  return {
    fileName,
    relPath: path15.relative(projectRoot, absPath).replace(/\\/g, "/"),
    absPath,
    preview: stripFingerprints(readTextSafe(absPath) || "").slice(0, 400)
  };
}
var LONG_KEEP_RE = /^\[(?:长期|约束|底线|铁律|长期约束|长期底线|invariant|long)\]/i;
var SHORT_KEEP_MAX_CYCLES = 2;
var SHORT_KEEP_MAX_AGE_MS = 6 * 3600 * 1e3;
function normalizeKeepEntry(raw, { defaultTier = "short", nowMs = Date.now(), cycleBorn = 0 } = {}) {
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return null;
    const detectedTier = LONG_KEEP_RE.test(text) ? "long" : defaultTier;
    return {
      text,
      tier: detectedTier,
      createdAt: nowMs,
      lastRefreshedAt: nowMs,
      cycleBorn,
      status: "active"
    };
  }
  if (raw && typeof raw === "object" && String(raw.text || "").trim()) {
    const text = String(raw.text).trim();
    const tier = raw.tier === "long" || LONG_KEEP_RE.test(text) ? "long" : "short";
    return {
      text,
      tier,
      createdAt: Number(raw.createdAt) || nowMs,
      lastRefreshedAt: Number(raw.lastRefreshedAt) || Number(raw.createdAt) || nowMs,
      cycleBorn: Number.isFinite(Number(raw.cycleBorn)) ? Number(raw.cycleBorn) : cycleBorn,
      status: raw.status === "done" ? "done" : "active"
    };
  }
  return null;
}
function archiveRemovedKeepsToStash(projectRoot, manifest, paths, settings, conversationId, removedItems, reasonLabel) {
  if (!projectRoot || !manifest || !Array.isArray(removedItems) || removedItems.length === 0) {
    return null;
  }
  try {
    const subdir = getArchiveSubdir(/* @__PURE__ */ new Date(), manifest.archiveWeekMode || "month");
    const targetDir = path15.join(paths.stashDir, subdir);
    ensureDir(targetDir);
    const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
    const fileName = `${now.slice(0, 10)}-expired-keep-stash.md`;
    const filePath = path15.join(targetDir, fileName);
    const prev = stripFingerprints(readTextSafe(filePath) || `# \u9000\u573A/\u8870\u51CF\u5206\u6D41\u7559\u5B58\uFF08\u53EF\u968F\u65F6\u6062\u590D\uFF09
`).trimEnd();
    const block = [
      "",
      `## \u6279\u6B21 ${now}\uFF08${reasonLabel} \xB7 \u4F1A\u8BDD ${String(conversationId).slice(0, 8)}\uFF09`,
      ...removedItems.map(
        (it) => `- [${it.tier === "long" ? "\u957F\u671F" : "\u77ED\u671F"}] ${it.text}\uFF08\u521B\u5EFA\uFF1A${formatLocalTime(it.createdAt || Date.now(), true)}\uFF09`
      ),
      ""
    ].join("\n");
    const nextClean = prev + block;
    const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(nextClean, { kind: "stash", project: manifest.projectId, key: `${subdir}/${fileName}`, brand: fingerprintBrandOf(manifest) }) : nextClean;
    writeFileAtomic(filePath, finalRaw);
    appendActivityLog(projectRoot, "L0", {
      conversationId,
      audit: true,
      action: "triage_keep_archived",
      summary: `${reasonLabel}\uFF1A\u5C06 ${removedItems.length} \u6761 keep \u5F52\u6863\u81F3 _stash/${subdir}/${fileName}\uFF08\u53EF\u5B8C\u6574\u6062\u590D\uFF09`
    });
    return path15.relative(projectRoot, filePath).replace(/\\/g, "/");
  } catch {
    return null;
  }
}
function decayExpiredTriageKeep(projectRoot, conversationId, { currentCycleCount = 0, nowMs = Date.now(), maxCycles = SHORT_KEEP_MAX_CYCLES, maxAgeMs = SHORT_KEEP_MAX_AGE_MS } = {}) {
  if (!conversationId) return { archivedCount: 0, activeCount: 0 };
  const state = readJsonSafe(triageStatePath(), {});
  const sess = state[conversationId];
  if (!sess || !Array.isArray(sess.keep) || sess.keep.length === 0) {
    return { archivedCount: 0, activeCount: 0 };
  }
  const normalized = sess.keep.map((item) => normalizeKeepEntry(item, { defaultTier: "short", nowMs: Number(sess.lastTriageAt) || nowMs, cycleBorn: 0 })).filter(Boolean);
  const active = [];
  const expired = [];
  for (const item of normalized) {
    if (item.tier === "long") {
      active.push(item);
      continue;
    }
    const ageExceeded = nowMs - (item.lastRefreshedAt || item.createdAt || nowMs) > maxAgeMs;
    const cycleExceeded = currentCycleCount - (item.cycleBorn || 0) >= maxCycles;
    if (ageExceeded || cycleExceeded) {
      expired.push(item);
    } else {
      active.push(item);
    }
  }
  if (expired.length === 0) {
    return { archivedCount: 0, activeCount: active.length };
  }
  let stashRel = null;
  if (projectRoot) {
    const manifest = readManifest(projectRoot);
    if (manifest) {
      const paths = resolveProjectPaths(projectRoot, manifest);
      const settings = resolveEffectiveSettings(manifest);
      stashRel = archiveRemovedKeepsToStash(
        projectRoot,
        manifest,
        paths,
        settings,
        conversationId,
        expired,
        `\u5468\u671F\u8870\u51CF\u6DD8\u6C70\uFF08>${maxCycles}\u5468\u671F\u6216>${Math.round(maxAgeMs / 36e5)}h\uFF09`
      );
    }
  }
  state[conversationId] = {
    ...sess,
    keep: active
  };
  writeJsonAtomic(triageStatePath(), state);
  return { archivedCount: expired.length, activeCount: active.length, stashRel };
}
function executeTriage(projectRoot, { keep = [], longKeep = [], done = [], stash = [], drop = [], conversationId = "unknown", cycleCount = 0 } = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  const settings = resolveEffectiveSettings(manifest);
  const nowMs = Date.now();
  const keepArr = Array.isArray(keep) ? keep.map((x) => String(x).trim()).filter(Boolean) : [];
  const longArr = Array.isArray(longKeep) ? longKeep.map((x) => String(x).trim()).filter(Boolean) : [];
  const doneArr = Array.isArray(done) ? done.map((x) => String(x).trim()).filter(Boolean) : [];
  const stashArr = Array.isArray(stash) ? stash : [];
  const dropArr = Array.isArray(drop) ? drop.map(String) : [];
  const truncatedCount = Math.max(0, keepArr.length - settings.triageKeepMax);
  const keptShort = keepArr.slice(0, settings.triageKeepMax);
  const stashedFiles = [];
  if (stashArr.length > 0) {
    const subdir = getArchiveSubdir(/* @__PURE__ */ new Date(), manifest.archiveWeekMode || "month");
    const targetDir = path15.join(paths.stashDir, subdir);
    ensureDir(targetDir);
    const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
    const fileName = `${now.slice(0, 10)}-${now.slice(11, 19).replace(/:/g, "")}-stash.md`;
    const filePath = path15.join(targetDir, fileName);
    const lines = [
      `# \u5206\u6D41\u6C89\u6DC0\uFF08stash\uFF09 \xB7 ${now}`,
      `- **\u4F1A\u8BDD**\uFF1A${conversationId}`,
      "",
      ...stashArr.map(
        (item, idx) => typeof item === "string" ? `## \u7247\u6BB5 ${idx + 1}
${item}
` : `## ${item.title || `\u7247\u6BB5 ${idx + 1}`}
${item.content || JSON.stringify(item)}
`
      )
    ];
    const md = lines.join("\n");
    const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(md, { kind: "stash", project: manifest.projectId, key: `${subdir}/${fileName}`, brand: fingerprintBrandOf(manifest) }) : md;
    writeFileAtomic(filePath, finalRaw);
    stashedFiles.push(path15.relative(projectRoot, filePath).replace(/\\/g, "/"));
  }
  const state = readJsonSafe(triageStatePath(), {});
  const prevRaw = Array.isArray(state[conversationId]?.keep) ? state[conversationId].keep : [];
  const prevEntries = prevRaw.map((x) => normalizeKeepEntry(x, { defaultTier: "short", nowMs: Number(state[conversationId]?.lastTriageAt) || nowMs, cycleBorn: 0 })).filter(Boolean);
  const doneMoved = [];
  const remainingPrev = [];
  for (const item of prevEntries) {
    const hitDone = doneArr.some((d) => d && (item.text === d || item.text.includes(d) || d.includes(item.text)));
    if (hitDone) {
      doneMoved.push({ ...item, status: "done" });
    } else {
      remainingPrev.push(item);
    }
  }
  if (doneMoved.length > 0) {
    const doneStash = archiveRemovedKeepsToStash(
      projectRoot,
      manifest,
      paths,
      settings,
      conversationId,
      doneMoved,
      "\u663E\u5F0F\u6807\u8BB0\u5DF2\u5B8C\u6210\u9000\u573A(done)"
    );
    if (doneStash) stashedFiles.push(doneStash);
  }
  const freshEntries = [
    ...keptShort.map((t) => normalizeKeepEntry(t, { defaultTier: "short", nowMs, cycleBorn: cycleCount })),
    ...longArr.map((t) => normalizeKeepEntry(t, { defaultTier: "long", nowMs, cycleBorn: cycleCount }))
  ].filter(Boolean);
  const dedupMap = /* @__PURE__ */ new Map();
  for (const e of freshEntries) {
    dedupMap.set(e.text, e);
  }
  for (const old of remainingPrev) {
    if (!dedupMap.has(old.text)) {
      dedupMap.set(old.text, old);
    }
  }
  const allActive = Array.from(dedupMap.values());
  const totalMax = settings.triageKeepTotalMax || 24;
  const keptFinal = allActive.slice(0, totalMax);
  const evictedByCap = allActive.slice(totalMax);
  if (evictedByCap.length > 0) {
    const evStash = archiveRemovedKeepsToStash(
      projectRoot,
      manifest,
      paths,
      settings,
      conversationId,
      evictedByCap,
      `\u8D85\u51FA\u7D2F\u79EF\u4E0A\u9650(${totalMax})\u6EA2\u51FA\u843D\u76D8`
    );
    if (evStash) stashedFiles.push(evStash);
  }
  state[conversationId] = {
    keep: keptFinal,
    lastTriageAt: nowMs,
    projectRoot
  };
  writeJsonAtomic(triageStatePath(), state);
  appendActivityLog(projectRoot, "L0", {
    conversationId,
    action: "ledger_triage",
    keepCount: keptShort.length + longArr.length,
    truncatedCount,
    doneCount: doneMoved.length,
    stashCount: stashArr.length,
    dropCount: dropArr.length
  });
  return {
    ok: true,
    keptCount: keptShort.length + longArr.length,
    longKeptCount: longArr.length,
    doneArchivedCount: doneMoved.length,
    truncatedCount,
    cumulativeKeepCount: keptFinal.length,
    stashedFiles,
    droppedCount: dropArr.length
  };
}
function getTriageKeep(conversationId) {
  if (!conversationId) return [];
  const state = readJsonSafe(triageStatePath(), {});
  const arr = state[conversationId]?.keep || [];
  return arr.map((x) => typeof x === "string" ? x : String(x?.text || "")).filter(Boolean);
}
function getTriageKeepDetailed(conversationId, { nowMs = Date.now() } = {}) {
  if (!conversationId) return { shortItems: [], longItems: [], all: [] };
  const state = readJsonSafe(triageStatePath(), {});
  const sess = state[conversationId];
  const arr = Array.isArray(sess?.keep) ? sess.keep : [];
  const fallbackTs = Number(sess?.lastTriageAt) || nowMs;
  const entries = arr.map((x) => normalizeKeepEntry(x, { defaultTier: "short", nowMs: fallbackTs, cycleBorn: 0 })).filter(Boolean).map((e) => ({
    ...e,
    time: formatLocalTime(e.lastRefreshedAt || e.createdAt, true),
    age: formatTimeAgo(e.lastRefreshedAt || e.createdAt, nowMs)
  }));
  return {
    shortItems: entries.filter((e) => e.tier !== "long"),
    longItems: entries.filter((e) => e.tier === "long"),
    all: entries
  };
}
function loadPrincipleState() {
  return readJsonSafe(principleStatePath(), { proposals: [], authWindows: {} });
}
function savePrincipleState(state) {
  writeJsonAtomic(principleStatePath(), state);
}
function proposePrinciple(projectRoot, { title, content, rationale = "", conversationId = "unknown" } = {}) {
  projectRoot = resolveRealSafe(projectRoot);
  const cleanContent = String(content || "").trim();
  const cleanTitle = String(title || "").trim();
  const cleanRationale = String(rationale || "").trim();
  if (!cleanContent) {
    return {
      ok: false,
      error: "\u53C2\u6570\u6821\u9A8C\u5931\u8D25\uFF1A\u539F\u5219\u63D0\u8BAE\u6B63\u6587\uFF08content\uFF09\u4E0D\u80FD\u4E3A\u7A7A\uFF0C\u8BF7\u63D0\u4F9B\u5177\u4F53\u7684\u539F\u5219\u6761\u6B3E\u5185\u5BB9\uFF08title + content\uFF09\u3002"
    };
  }
  return withFileLock("principles-state", () => {
    const state = loadPrincipleState();
    const id = `P-${Date.now().toString(36)}-${crypto4.randomBytes(2).toString("hex")}`;
    const proposal = {
      id,
      projectRoot,
      title: cleanTitle || "\u672A\u547D\u540D\u539F\u5219",
      content: cleanContent,
      rationale: cleanRationale,
      conversationId,
      status: "pending",
      createdAt: formatLocalTime(/* @__PURE__ */ new Date(), true)
    };
    state.proposals.unshift(proposal);
    savePrincipleState(state);
    return {
      ok: true,
      proposal,
      notice: "\u539F\u5219\u63D0\u6848\u5DF2\u8FDB\u5165\u5F85\u5BA1\u6279\u961F\u5217\u3002\u8BF7\u4F7F\u7528\u8005\u5728\u5DE5\u4F5C\u53F0\u300C\u539F\u5219\u5BA1\u6279\u300D\u4E2D\u70B9\u51FB\u6279\u51C6\uFF0C\u6216\u5148\u901A\u8FC7 ledger_principles_access \u7533\u8BF7\u9650\u65F6\u76F4\u5199\u6388\u6743\u540E\u518D\u5199\u5165\u3002"
    };
  });
}
function listPrincipleProposals(projectRoot = null) {
  const state = loadPrincipleState();
  if (!projectRoot) return state.proposals;
  const canonical = resolveRealSafe(projectRoot);
  return state.proposals.filter((p) => p.projectRoot === canonical);
}
function decidePrincipleProposal(proposalId, approve = true) {
  const state = loadPrincipleState();
  const idx = state.proposals.findIndex((p) => p.id === proposalId);
  if (idx === -1) return { ok: false, error: `\u672A\u627E\u5230\u63D0\u6848 ${proposalId}` };
  const proposal = state.proposals[idx];
  if (proposal.status !== "pending") {
    return { ok: false, error: `\u63D0\u6848 ${proposalId} \u5DF2\u5904\u7406\uFF08\u72B6\u6001\uFF1A${proposal.status}\uFF09` };
  }
  proposal.status = approve ? "approved" : "rejected";
  proposal.decidedAt = formatLocalTime(/* @__PURE__ */ new Date(), true);
  if (approve) {
    const manifest = readManifest(proposal.projectRoot);
    if (!manifest) return { ok: false, error: "\u63D0\u6848\u6240\u5C5E\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002" };
    const paths = resolveProjectPaths(proposal.projectRoot, manifest);
    const settings = resolveEffectiveSettings(manifest);
    const prevRaw = readTextSafe(paths.principlesPath) || "# \u6839\u672C\u539F\u5219\uFF08PRINCIPLES\uFF09\n";
    const prevClean = stripFingerprints(prevRaw).trimEnd();
    const nextClean = `${prevClean}

## ${proposal.title}\uFF08${proposal.decidedAt} \u6279\u51C6 \xB7 ${proposal.id}\uFF09
${proposal.content}
`;
    const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(nextClean, { kind: "principles", project: manifest.projectId, key: "PRINCIPLES.md", brand: fingerprintBrandOf(manifest) }) : nextClean;
    writeFileAtomic(paths.principlesPath, finalRaw);
    appendActivityLog(proposal.projectRoot, "L0", {
      action: "principles_approved_by_user",
      proposalId: proposal.id,
      title: proposal.title
    });
  }
  savePrincipleState(state);
  return { ok: true, proposal };
}
function grantPrincipleAuthWindow(projectRoot, minutes = 10) {
  projectRoot = resolveRealSafe(projectRoot);
  const state = loadPrincipleState();
  const expiresAt = Date.now() + Math.max(1, Math.min(60, Number(minutes) || 10)) * 60 * 1e3;
  state.authWindows[projectRoot] = {
    grantedAt: formatLocalTime(/* @__PURE__ */ new Date(), true),
    expiresAt,
    remainingUses: 1
  };
  savePrincipleState(state);
  return {
    ok: true,
    projectRoot,
    expiresAt: formatLocalTime(expiresAt, true),
    remainingUses: 1
  };
}
function getPrincipleAuthStatus(projectRoot) {
  projectRoot = resolveRealSafe(projectRoot);
  const state = loadPrincipleState();
  const win = state.authWindows[projectRoot];
  if (!win || win.remainingUses <= 0 || Date.now() > win.expiresAt) {
    return { active: false };
  }
  return {
    active: true,
    grantedAt: win.grantedAt,
    expiresAt: formatLocalTime(win.expiresAt, true),
    remainingSeconds: Math.max(0, Math.floor((win.expiresAt - Date.now()) / 1e3)),
    remainingUses: win.remainingUses
  };
}
function writePrinciplesWithAuth(projectRoot, { content, conversationId = "unknown", bypassByUserApp = false }) {
  projectRoot = resolveRealSafe(projectRoot);
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  if (!bypassByUserApp) {
    const state = loadPrincipleState();
    const win = state.authWindows[projectRoot];
    if (!win || win.remainingUses <= 0 || Date.now() > win.expiresAt) {
      return {
        ok: false,
        unauthorized: true,
        error: "\u62D2\u7EDD\u5199\u5165 PRINCIPLES.md\uFF1A\u5F53\u524D\u65E0\u6709\u6548\u6388\u6743\u7A97\u53E3\u3002\u8BF7\u8C03\u7528 ledger_propose_principle \u63D0\u8BAE\uFF0C\u6216\u8BF7\u4F7F\u7528\u8005\u5728\u300C\u53F0\u8D26\u5DE5\u4F5C\u53F0 \u2192 \u539F\u5219\u5BA1\u6279\u300D\u5F00\u542F\u9650\u65F6\u6388\u6743\u7A97\u53E3\u3002"
      };
    }
    win.remainingUses -= 1;
    savePrincipleState(state);
  }
  const paths = resolveProjectPaths(projectRoot, manifest);
  assertRoleSafe(paths.memoryRoot, manifest, "principles", paths.principlesPath, { writing: false });
  const settings = resolveEffectiveSettings(manifest);
  backupBeforeWrite(paths.memoryRoot, paths.principlesPath, "principles");
  const clean = stripFingerprints(String(content || "")).trim() + "\n";
  const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(clean, { kind: "principles", project: manifest.projectId, key: "PRINCIPLES.md", brand: fingerprintBrandOf(manifest) }) : clean;
  writeFileAtomic(paths.principlesPath, finalRaw);
  appendActivityLog(projectRoot, "L0", {
    conversationId,
    action: bypassByUserApp ? "principles_user_edit" : "principles_authorized_write"
  });
  return { ok: true, etag: computeEtag(finalRaw) };
}

// packages/core/src/extensions.js
import fs14 from "node:fs";
import path16 from "node:path";
var EXTENSION_MODES = /* @__PURE__ */ new Set([
  "decisions",
  "active",
  "journal",
  "goals",
  "lessons",
  "plain"
]);
var CARD_MODES = /* @__PURE__ */ new Set(["decisions", "goals", "lessons"]);
var SAFE_EXT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,48}$/i;
function registryPath(projectRoot, manifest) {
  const paths = resolveProjectPaths(projectRoot, manifest);
  return path16.join(paths.extensionsDir, "registry.json");
}
function singleFileNameOf(mode) {
  if (mode === "active") return "LEDGER.md";
  if (mode === "journal") return "JOURNAL.md";
  return "content.md";
}
function normalizeExtEntry(raw) {
  if (!raw || typeof raw !== "object" || !raw.id) return null;
  const mode = EXTENSION_MODES.has(raw.mode) ? raw.mode : "plain";
  const inject = Boolean(raw.inject ?? raw.injectSummary ?? false);
  return {
    id: String(raw.id),
    name: String(raw.name || raw.id),
    description: String(raw.description || ""),
    mode,
    inject,
    injectSummary: inject,
    // 兼容内部前端读取
    isCard: CARD_MODES.has(mode),
    createdAt: String(raw.createdAt || ""),
    updatedAt: String(raw.updatedAt || "")
  };
}
function readRegistryRaw(regPath) {
  const raw = readJsonSafe(regPath, null);
  const arr = Array.isArray(raw?.extensions) ? raw.extensions : Array.isArray(raw?.items) ? raw.items : [];
  return arr.map(normalizeExtEntry).filter(Boolean);
}
function writeRegistryDshFormat(regPath, list) {
  const dshExtensions = list.map((e) => ({
    id: e.id,
    name: e.name,
    description: e.description || "",
    mode: e.mode,
    inject: Boolean(e.inject ?? e.injectSummary),
    createdAt: e.createdAt,
    updatedAt: e.updatedAt
  }));
  writeJsonAtomic(regPath, {
    schemaVersion: 1,
    extensions: dshExtensions
  });
}
function listExtensions(projectRoot) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return [];
  return readRegistryRaw(registryPath(projectRoot, manifest));
}
function registerExtension(projectRoot, { id, name, mode = "plain", description = "", inject = void 0, injectSummary = false }) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const settings = resolveEffectiveSettings(manifest);
  if (!settings.enableExtensions) throw new Error("\u5F53\u524D\u8BBE\u7F6E\u5DF2\u7981\u7528\u6269\u5C55\u8BB0\u5FC6\u3002");
  const cleanId = String(id || "").trim();
  if (!SAFE_EXT_ID_RE.test(cleanId)) throw new Error(`\u6269\u5C55\u8BB0\u5FC6 id \u975E\u6CD5: ${cleanId}`);
  if (CORE_RESERVED_NAMES.has(cleanId.toLowerCase())) {
    throw new Error(`\u6269\u5C55\u8BB0\u5FC6 id \u4E0D\u5F97\u5360\u7528\u6838\u5FC3\u4FDD\u7559\u540D: ${cleanId}`);
  }
  if (!EXTENSION_MODES.has(mode)) {
    throw new Error(`\u4E0D\u652F\u6301\u7684\u6269\u5C55\u6A21\u5F0F: ${mode}\uFF08\u4EC5\u652F\u6301 decisions/active/journal/goals/lessons/plain\uFF09`);
  }
  const paths = resolveProjectPaths(projectRoot, manifest);
  const regPath = registryPath(projectRoot, manifest);
  const list = readRegistryRaw(regPath);
  if (list.some((x) => x.id === cleanId)) {
    throw new Error(`\u6269\u5C55\u8BB0\u5FC6 ${cleanId} \u5DF2\u5B58\u5728\u3002`);
  }
  if (list.length >= settings.extensionMaxCount) {
    throw new Error(`\u5DF2\u8FBE\u5230\u5355\u9879\u76EE\u6269\u5C55\u8BB0\u5FC6\u6570\u91CF\u4E0A\u9650\uFF08${settings.extensionMaxCount}\uFF09\u3002`);
  }
  const extDir = path16.join(paths.extensionsDir, cleanId);
  if (!isUnderReal(paths.extensionsDir, extDir)) throw new Error("\u5B89\u5168\u62D2\u7EDD\uFF1A\u6269\u5C55\u8DEF\u5F84\u8D8A\u754C\u3002");
  ensureDir(extDir);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), false);
  const isCard = CARD_MODES.has(mode);
  if (isCard) {
    ensureDir(path16.join(extDir, "cards"));
  } else {
    const fn = singleFileNameOf(mode);
    const fp = path16.join(extDir, fn);
    if (!fs14.existsSync(fp)) {
      const initContent = `# ${name || cleanId}\uFF08\u6269\u5C55\u8BB0\u5FC6 \xB7 ${mode}\uFF09

${description ? `> ${description}

` : ""}`;
      const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(initContent, { kind: "extension", project: manifest.projectId, key: `extensions/${cleanId}/${fn}`, brand: fingerprintBrandOf(manifest) }) : initContent;
      writeFileAtomic(fp, finalRaw);
    }
  }
  const wantInject = Boolean(inject ?? injectSummary);
  const item = normalizeExtEntry({
    id: cleanId,
    name: name || cleanId,
    mode,
    description,
    inject: wantInject,
    createdAt: now,
    updatedAt: now
  });
  list.push(item);
  writeRegistryDshFormat(regPath, list);
  return { ok: true, extension: item };
}
function readExtension(projectRoot, { id, key = null }) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const list = listExtensions(projectRoot);
  const ext = list.find((x) => x.id === id);
  if (!ext) throw new Error(`\u672A\u627E\u5230\u6269\u5C55\u8BB0\u5FC6: ${id}`);
  const paths = resolveProjectPaths(projectRoot, manifest);
  const extDir = path16.join(paths.extensionsDir, ext.id);
  if (ext.isCard) {
    const cardsDir = path16.join(extDir, "cards");
    if (!key) {
      const files = fs14.existsSync(cardsDir) ? fs14.readdirSync(cardsDir).filter((f) => f.endsWith(".md") && f.toUpperCase() !== "INDEX.MD").sort() : [];
      return {
        ok: true,
        extension: ext,
        cards: files.map((f) => f.replace(/\.md$/i, ""))
      };
    }
    if (!isSafeCardKey2(key)) throw new Error(`\u975E\u6CD5\u5361\u7247\u7F16\u53F7: ${key}`);
    const filePath2 = path16.join(cardsDir, `${key}.md`);
    if (!isUnderReal(cardsDir, filePath2)) throw new Error("\u5B89\u5168\u62D2\u7EDD\uFF1A\u5361\u7247\u8DEF\u5F84\u8D8A\u754C\u3002");
    const raw2 = readTextSafe(filePath2);
    if (raw2 === null) return { ok: false, error: `\u672A\u627E\u5230\u5361\u7247 ${key}` };
    return {
      ok: true,
      extension: ext,
      key,
      etag: computeEtag(raw2),
      content: stripFingerprints(raw2)
    };
  }
  const fn = singleFileNameOf(ext.mode);
  const filePath = path16.join(extDir, fn);
  const raw = readTextSafe(filePath) || "";
  return {
    ok: true,
    extension: ext,
    etag: computeEtag(raw),
    content: stripFingerprints(raw)
  };
}
function writeExtension(projectRoot, { id, key = null, content = "", mode = "append" }) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const settings = resolveEffectiveSettings(manifest);
  const regPath = registryPath(projectRoot, manifest);
  const list = readRegistryRaw(regPath);
  const ext = list.find((x) => x.id === id);
  if (!ext) throw new Error(`\u672A\u627E\u5230\u6269\u5C55\u8BB0\u5FC6: ${id}`);
  const paths = resolveProjectPaths(projectRoot, manifest);
  const extDir = path16.join(paths.extensionsDir, ext.id);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), false);
  if (ext.isCard) {
    if (!key || !isSafeCardKey2(key)) throw new Error(`\u5361\u7247\u578B\u6269\u5C55\u8BB0\u5FC6\u5FC5\u987B\u63D0\u4F9B\u5408\u6CD5 key: ${key}`);
    const cardsDir = path16.join(extDir, "cards");
    ensureDir(cardsDir);
    const filePath2 = path16.join(cardsDir, `${key}.md`);
    if (!isUnderReal(cardsDir, filePath2)) throw new Error("\u5B89\u5168\u62D2\u7EDD\uFF1A\u8DEF\u5F84\u8D8A\u754C\u3002");
    const clean = String(content).trim() + "\n";
    const fpKey2 = `extensions/${ext.id}/cards/${key}.md`;
    const finalRaw2 = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(clean, { kind: "extension", project: manifest.projectId, key: fpKey2, brand: fingerprintBrandOf(manifest) }) : clean;
    writeFileAtomic(filePath2, finalRaw2);
    ext.updatedAt = now;
    writeRegistryDshFormat(regPath, list);
    return { ok: true, id: ext.id, key, etag: computeEtag(finalRaw2) };
  }
  const fn = singleFileNameOf(ext.mode);
  const filePath = path16.join(extDir, fn);
  const prevClean = stripFingerprints(readTextSafe(filePath) || "").trimEnd();
  let nextClean;
  if (ext.mode === "journal" || mode === "append") {
    nextClean = `${prevClean}

- [${now}] ${String(content).trim()}
`;
  } else {
    nextClean = String(content).trim() + "\n";
  }
  const fpKey = `extensions/${ext.id}/${fn}`;
  const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(nextClean, { kind: "extension", project: manifest.projectId, key: fpKey, brand: fingerprintBrandOf(manifest) }) : nextClean;
  writeFileAtomic(filePath, finalRaw);
  ext.updatedAt = now;
  writeRegistryDshFormat(regPath, list);
  return { ok: true, id: ext.id, etag: computeEtag(finalRaw) };
}
function removeExtension(projectRoot, id, { deleteFiles = false } = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const regPath = registryPath(projectRoot, manifest);
  const list = readRegistryRaw(regPath);
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return { ok: false, error: `\u672A\u627E\u5230\u6269\u5C55\u8BB0\u5FC6 ${id}` };
  writeRegistryDshFormat(regPath, next);
  if (deleteFiles) {
    const paths = resolveProjectPaths(projectRoot, manifest);
    const extDir = path16.join(paths.extensionsDir, id);
    if (isUnderReal(paths.extensionsDir, extDir) && fs14.existsSync(extDir)) {
      fs14.rmSync(extDir, { recursive: true, force: true });
    }
  }
  return { ok: true, removed: id };
}

// packages/core/src/search.js
import fs25 from "node:fs";
import path29 from "node:path";

// packages/core/src/memory-map.js
import fs24 from "node:fs";
import path28 from "node:path";

// packages/core/src/continuity-cache.js
import fs15 from "node:fs";
import path17 from "node:path";
import { createHash as createHash2 } from "node:crypto";
var cache = /* @__PURE__ */ new Map();
var MAX_WEIGHT = 64 * 1024 * 1024;
var weight = 0;
function fileStamp(st) {
  return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}:${st.birthtimeNs}:${st.mode}:${st.nlink}`;
}
function evict(key) {
  const old = cache.get(key);
  if (old) {
    weight -= old.cost;
    cache.delete(key);
  }
}
function cachedFile(key, stamp, build, enabled) {
  const old = cache.get(key);
  evict(key);
  const hit = enabled && old?.stamp === stamp;
  const value = hit ? old.value : build();
  const cost = 1024 + 2 * key.length + value.cost;
  if (enabled && cost <= MAX_WEIGHT) {
    while (weight + cost > MAX_WEIGHT) evict(cache.keys().next().value);
    cache.set(key, { stamp, value, cost });
    weight += cost;
  }
  return { value, hit };
}
function assertFile(ok, code2) {
  if (!ok) throw Object.assign(new Error(code2), { code: code2 });
}
function readVerified(abs, real, st, allowHardlink = false) {
  assertFile(st.isFile() && (allowHardlink || st.nlink === 1n), "unsafe-file");
  const stamp = fileStamp(st);
  const fd = fs15.openSync(abs, fs15.constants.O_RDONLY | (fs15.constants.O_NOFOLLOW ?? 0) | (fs15.constants.O_NONBLOCK ?? 0));
  try {
    const unchanged = () => fileStamp(fs15.fstatSync(fd, { bigint: true })) === stamp;
    assertFile(unchanged() && path17.relative(real, fs15.realpathSync.native(abs)) === "", "changed");
    const bytes = Buffer.allocUnsafe(Number(st.size));
    let pos = 0;
    while (pos < bytes.length) {
      const n = fs15.readSync(fd, bytes, pos, bytes.length - pos, pos);
      assertFile(n > 0, "changed");
      pos += n;
    }
    assertFile(unchanged() && fileStamp(fs15.lstatSync(abs, { bigint: true })) === stamp, "changed");
    assertFile(!bytes.includes(0), "binary");
    const version = createHash2("sha256").update(bytes).digest("hex");
    const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return { raw, version };
  } finally {
    fs15.closeSync(fd);
  }
}
var mask = (value) => value.replace(/[^\r\n]+/g, (run) => "*".repeat(run.length));
function redactContinuityText(text) {
  return String(text ?? "").replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, mask).replace(/(\b(?:authorization|(?:set-)?cookie)[ \t]*:[ \t]*)[^\r\n]+/gi, (s, prefix) => prefix + mask(s.slice(prefix.length))).replace(/(\b(?:bearer|basic)[ \t]+)[a-z0-9_.+\/=~-]+/gi, (s, prefix) => prefix + mask(s.slice(prefix.length))).replace(/(\b[a-z][\w+.-]{0,30}:\/\/)[^\s\/@]+@/gi, (s, prefix) => prefix + mask(s.slice(prefix.length, -1)) + "@").replace(/\b(?:sk-[\w-]{8,}|gh[pousr]_[\w-]{8,}|github_pat_[\w-]+|sec_[\w-]{8,}|xox[baprs]-[\w-]+|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{30,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g, mask).replace(
    /((?:\b(?:[\w-]{1,48}[_-])?(?:(?:api|access|private)[_ -]?key|(?:access|refresh|auth|id|session)?[_-]?token|password|passwd|pwd|passphrase|(?:client|access)?[_-]?secret(?:[_-]?key)?|authorization|(?:set-)?cookie|credentials?)|密码|密钥|秘钥|私钥|令牌|口令|凭据)["'`]?[ \t]*[:=：][ \t]*)(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`[^`\r\n]*`|[^\s,;&}]+)/gi,
    (s, prefix) => prefix + mask(s.slice(prefix.length))
  );
}
var SEGMENT_CHARS = 6144;
var SEGMENT_LINES = 128;
function segmentHeading(text, fallback) {
  const head = text.slice(0, SEGMENT_CHARS).replace(/^\uFEFF/, "").replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
  return (head.match(/^#{1,6}[ \t]+([^\r\n]+)/m)?.[1] ?? fallback ?? head.match(/\S[^\r\n]*/)?.[0] ?? "").replace(/<!--(?:dsh|ledger)-id:.*?-->/g, "").replace(/\*\*|`/g, "").trim().slice(0, 120);
}
function segmentFile(raw, meta) {
  const text = redactContinuityText(raw);
  const redacted = text !== raw;
  const title = segmentHeading(text) || path17.posix.basename(meta.ref);
  const parts = [];
  let start = 0, startLine = 1, startColumn = 1;
  let line = 1, lineStart = 0;
  const emit = (end, endLine, endColumn) => {
    const chunk = text.slice(start, end);
    parts.push(Object.freeze({
      ...meta,
      redacted,
      title: parts.length ? segmentHeading(chunk, title) : title,
      text: chunk,
      startLine,
      endLine,
      startColumn,
      endColumn,
      startOffset: start,
      endOffset: end
    }));
    start = end;
  };
  const breaks = /\r\n?|\n/g;
  let previousEnd = 1;
  while (lineStart < text.length) {
    const br = breaks.exec(text);
    const end = br ? breaks.lastIndex : text.length;
    const columns = (br?.index ?? end) - lineStart;
    if (lineStart > start && (end - start > SEGMENT_CHARS || line - startLine >= SEGMENT_LINES)) {
      emit(lineStart, line - 1, previousEnd);
      startLine = line;
      startColumn = 1;
    }
    while (end - start > SEGMENT_CHARS) {
      let cut = Math.min(start + SEGMENT_CHARS, lineStart + columns - 1);
      if (/[\uD800-\uDBFF]/.test(text[cut - 1])) cut--;
      emit(cut, line, cut - lineStart);
      startLine = line;
      startColumn = cut - lineStart + 1;
    }
    previousEnd = Math.max(1, columns);
    lineStart = end;
    line++;
  }
  if (start < text.length) emit(text.length, line - 1, previousEnd);
  return { parts, redacted, cost: text.length * 2 + parts.length * 768 };
}

// packages/core/src/map-store.js
import fs17 from "node:fs";
import path19 from "node:path";
import { createHash as createHash4, randomUUID as randomUUID2 } from "node:crypto";

// packages/core/src/map-origin.js
import fs16 from "node:fs";
import path18 from "node:path";
import { createHash as createHash3, randomUUID } from "node:crypto";
var MEMORY_MAP_DIR = "_memory-map";
var MAP_LOCK_REL = `${MEMORY_MAP_DIR}/.write.lock`;
var MAP_ORIGIN_COMPAT_REL = `${MEMORY_MAP_DIR}/origin-compat.json`;
var MAP_ORIGIN_BACKUP_DIR = `${MEMORY_MAP_DIR}/_origin-fork-backups`;
var MANIFEST_V4 = ".ledger-memory.json";
var MANIFEST_LEGACY = ".dsh-ledger.json";
var PROJECT_ID_RE = /^[0-9a-f]{16}$/i;
var PROTECTED_SCOPES = /* @__PURE__ */ new Set([
  "principles",
  "logs",
  "log",
  "capsules",
  "archive",
  "stash",
  "handoff",
  "journal",
  "sessions",
  "docs",
  "code",
  "security"
]);
var RESIGN_KINDS = /* @__PURE__ */ new Set(["active", "decisions", "lessons", "goals"]);
var SKIP_DIRS = /* @__PURE__ */ new Set(["_backup", MEMORY_MAP_DIR, ".git", "node_modules"]);
function sha256Hex(text) {
  return createHash3("sha256").update(String(text ?? ""), "utf8").digest("hex");
}
function normRel(p) {
  return String(p ?? "").replaceAll("\\", "/").replace(/^(?:\.\/)+/, "").replace(/\/+$/, "");
}
function isProtectedMemoryRef(ref, scope) {
  const cleanRef = normRel(ref);
  if (PROTECTED_SCOPES.has(scope)) return true;
  if (/(?:^|\/)PRINCIPLES\.md$/i.test(cleanRef)) return true;
  if (/^_?(?:ledger-log|ledger-archive|stash|handoff|work-items|backup|memory-map)\b/i.test(cleanRef)) return true;
  if (/^_backup\//i.test(cleanRef)) return true;
  return false;
}
var lockDepth = /* @__PURE__ */ new Map();
function lockKey(memBase) {
  const abs = path18.resolve(String(memBase || ""));
  return process.platform === "win32" ? abs.toLowerCase() : abs;
}
function sleepSync(ms) {
  if (!(ms > 0)) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {
    }
  }
}
function readMapLockOwner(memBase) {
  const abs = path18.resolve(String(memBase || ""), MAP_LOCK_REL);
  const raw = readTextSafe2(abs);
  if (raw === void 0) return void 0;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : { raw: raw.slice(0, 200) };
  } catch {
    return { raw: raw.slice(0, 200), unparsable: true };
  }
}
function withMapLock(memBase, fn, opts = {}) {
  if (typeof memBase !== "string" || memBase.trim() === "") {
    return { ok: false, reason: "memBase \u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u52A0\u9501" };
  }
  const key = lockKey(memBase);
  const depth = lockDepth.get(key) ?? 0;
  if (depth > 0) {
    lockDepth.set(key, depth + 1);
    try {
      return fn();
    } finally {
      lockDepth.set(key, lockDepth.get(key) - 1);
    }
  }
  const lockAbs = path18.resolve(memBase, MAP_LOCK_REL);
  const token = JSON.stringify({
    pid: process.pid,
    nonce: randomUUID(),
    since: (/* @__PURE__ */ new Date()).toISOString(),
    host: process.env.COMPUTERNAME || process.env.HOSTNAME || ""
  });
  const waitMs = Number.isFinite(opts.waitMs) ? Math.max(0, Number(opts.waitMs)) : 0;
  const retryMs = Number.isFinite(opts.retryMs) ? Math.max(5, Number(opts.retryMs)) : 25;
  const deadline = Date.now() + waitMs;
  let fd;
  try {
    ensureDir(path18.dirname(lockAbs));
  } catch (e) {
    return { ok: false, reason: `\u521B\u5EFA\u5730\u56FE\u76EE\u5F55\u5931\u8D25\uFF1A${String(e?.message || e)}` };
  }
  for (; ; ) {
    try {
      fd = fs16.openSync(lockAbs, "wx", 384);
      break;
    } catch (e) {
      if (e?.code !== "EEXIST") {
        return { ok: false, reason: `\u65E0\u6CD5\u521B\u5EFA\u5199\u9501\uFF1A${String(e?.message || e)}` };
      }
      if (Date.now() >= deadline) {
        return {
          ok: false,
          busy: true,
          lockFile: lockAbs,
          owner: readMapLockOwner(memBase),
          reason: "\u540C\u9879\u76EE\u5730\u56FE\u5199\u9501\u6B63\u5728\u4F7F\u7528\uFF0C\u8BF7\u56DE\u8BFB\u91CD\u8BD5\uFF1B\u82E5\u5BBF\u4E3B\u5F02\u5E38\u9000\u51FA\uFF0C\u6838\u5B9E .write.lock \u4E2D\u8FDB\u7A0B\u5DF2\u7ED3\u675F\u540E\u518D\u79FB\u8D70\u6B8B\u9501\u3002"
        };
      }
      sleepSync(retryMs);
    }
  }
  lockDepth.set(key, 1);
  try {
    try {
      fs16.writeFileSync(fd, token, "utf8");
    } catch (e) {
      try {
        const st = fs16.fstatSync(fd);
        const again = fs16.lstatSync(lockAbs);
        if (st.dev === again.dev && st.ino === again.ino) fs16.unlinkSync(lockAbs);
      } catch {
      }
      return { ok: false, reason: `\u5199\u9501\u4EE4\u724C\u5199\u5165\u5931\u8D25\uFF1A${String(e?.message || e)}` };
    }
    return fn();
  } catch (e) {
    return { ok: false, reason: String(e?.message || e), threw: true };
  } finally {
    lockDepth.set(key, 0);
    try {
      fs16.closeSync(fd);
    } catch {
    }
    try {
      if (readTextSafe2(lockAbs) === token) fs16.unlinkSync(lockAbs);
    } catch {
    }
  }
}
function detectManifestFileName(projectRoot) {
  if (typeof projectRoot !== "string" || projectRoot === "") return MANIFEST_LEGACY;
  try {
    if (fs16.existsSync(path18.join(projectRoot, MANIFEST_V4))) return MANIFEST_V4;
  } catch {
  }
  return MANIFEST_LEGACY;
}
function readAuthoritativeManifest(projectRoot) {
  if (typeof projectRoot !== "string" || projectRoot === "") {
    return { ok: false, exists: false, reason: "projectRoot \u4E3A\u7A7A" };
  }
  const fileName = detectManifestFileName(projectRoot);
  const abs = path18.join(projectRoot, fileName);
  let lstatOk = false;
  let isLink = false;
  try {
    const st = fs16.lstatSync(abs);
    lstatOk = true;
    isLink = st.isSymbolicLink();
  } catch {
    lstatOk = false;
  }
  if (!lstatOk) return { ok: true, exists: false, abs, fileName };
  if (isLink) {
    return { ok: false, exists: true, abs, fileName, unreadable: true, reason: "\u6E05\u5355\u6587\u4EF6\u662F\u7B26\u53F7\u94FE\u63A5\uFF0C\u62D2\u7EDD\u8BFB\u53D6" };
  }
  const text = readTextSafe2(abs);
  if (text === void 0) {
    return { ok: false, exists: true, abs, fileName, unreadable: true, reason: "\u6E05\u5355\u6587\u4EF6\u5B58\u5728\u4F46\u65E0\u6CD5\u8BFB\u53D6" };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, exists: true, abs, fileName, text, corrupt: true, reason: `\u6E05\u5355 JSON \u635F\u574F\uFF1A${String(e?.message || e)}` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, exists: true, abs, fileName, text, corrupt: true, reason: "\u6E05\u5355\u9876\u5C42\u4E0D\u662F\u5BF9\u8C61" };
  }
  if (typeof parsed.active !== "string" || parsed.active === "") {
    return { ok: false, exists: true, abs, fileName, text, corrupt: true, reason: "\u6E05\u5355\u7F3A\u5C11\u5FC5\u586B\u5B57\u6BB5 active" };
  }
  return { ok: true, exists: true, abs, fileName, text, manifest: parsed };
}
function manifestMirrorAbs(projectRoot, manifest, fileName) {
  if (typeof projectRoot !== "string" || projectRoot === "") return void 0;
  const raw = typeof manifest?.memoryRoot === "string" ? manifest.memoryRoot.trim() : "";
  if (raw === "" || isAbsoluteAnywhere(raw)) return void 0;
  const norm = raw.replace(/\\/g, "/").replace(/^(?:\.\/+)+/, "").replace(/\/+$/, "");
  if (norm === "" || norm === ".") return void 0;
  if (norm.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) return void 0;
  return path18.join(projectRoot, ...norm.split("/"), fileName || detectManifestFileName(projectRoot));
}
function serializeManifest(manifest) {
  const clean = manifest && typeof manifest === "object" ? { ...manifest } : manifest;
  if (clean && typeof clean === "object") delete clean._manifestFile;
  return `${JSON.stringify(clean, null, 2)}
`;
}
function writeAuthoritativeManifest(projectRoot, manifest, opts = {}) {
  const read = readAuthoritativeManifest(projectRoot);
  if (!read.ok) return { ok: false, reason: `\u6743\u5A01\u6E05\u5355\u4E0D\u53EF\u7528\uFF1A${read.reason}`, corrupt: read.corrupt, unreadable: read.unreadable };
  if (opts.expectText !== void 0) {
    const cur = read.exists ? read.text : null;
    if (cur !== opts.expectText) {
      return { ok: false, stale: true, reason: "\u6743\u5A01\u6E05\u5355\u5728\u8BFB\u53D6\u4E4B\u540E\u5DF2\u88AB\u6539\u52A8\uFF0C\u62D2\u7EDD\u8986\u76D6\uFF08\u8BF7\u56DE\u8BFB\u91CD\u8BD5\uFF09" };
    }
  }
  const abs = read.exists ? read.abs : path18.join(projectRoot, detectManifestFileName(projectRoot));
  const text = serializeManifest(manifest);
  try {
    if (fs16.existsSync(abs) && fs16.lstatSync(abs).isSymbolicLink()) {
      return { ok: false, reason: "\u62D2\u7EDD\u5199\u5165\uFF1A\u6E05\u5355\u6587\u4EF6\u662F\u7B26\u53F7\u94FE\u63A5" };
    }
  } catch {
  }
  if (!isUnderReal2(projectRoot, abs).ok) {
    return { ok: false, reason: "\u62D2\u7EDD\u5199\u5165\uFF1A\u6E05\u5355\u6587\u4EF6\u8DEF\u5F84\u9003\u51FA\u4E86\u9879\u76EE\u6839" };
  }
  const w = writeFileAtomic2(abs, text);
  if (w?.ok !== true) return { ok: false, reason: w?.reason || "\u5199\u6743\u5A01\u6E05\u5355\u5931\u8D25" };
  const mirror = syncManifestMirrorFile(projectRoot, manifest, text, read.fileName);
  return { ok: true, abs, fileName: read.fileName, text, mirror };
}
function syncManifestMirrorFile(projectRoot, manifest, text, fileName) {
  const target = manifestMirrorAbs(projectRoot, manifest, fileName);
  if (target === void 0) return { skipped: true, reason: "V2\uFF08\u6E05\u5355\u91CC\u6CA1\u6709 memoryRoot\uFF09\u21D2 \u6CA1\u6709\u955C\u50CF" };
  const chk = isUnderReal2(projectRoot, target);
  if (chk.ok !== true) {
    return { skipped: false, path: target, created: false, changed: false, failed: `\u955C\u50CF\u76EE\u6807\u8D8A\u754C\uFF08\u771F\u5B9E\u8DEF\u5F84\u89E3\u6790\uFF09\uFF1A${chk.why}` };
  }
  try {
    if (fs16.existsSync(target) && fs16.lstatSync(target).isSymbolicLink() || fs16.existsSync(path18.dirname(target)) && fs16.lstatSync(path18.dirname(target)).isSymbolicLink()) {
      return { skipped: false, path: target, created: false, changed: false, failed: "\u62D2\u7EDD\u5199\u5165\uFF1A\u955C\u50CF\u6587\u4EF6\u6216\u5176\u7236\u76EE\u5F55\u662F\u7B26\u53F7\u94FE\u63A5" };
    }
  } catch {
  }
  const body = typeof text === "string" && text !== "" ? text : serializeManifest(manifest);
  try {
    const prev = readTextSafe2(target);
    const created = prev === void 0;
    if (prev === body) return { skipped: false, path: target, created: false, changed: false };
    ensureDir(path18.dirname(target));
    const w = writeFileAtomic2(target, body);
    if (w?.ok !== true) return { skipped: false, path: target, created, changed: false, failed: w?.reason || "\u5199\u955C\u50CF\u5931\u8D25" };
    return { skipped: false, path: target, created, changed: true };
  } catch (e) {
    return { skipped: false, path: target, created: false, changed: false, failed: String(e?.message || e) };
  }
}
function verifyManifestMirrorState(projectRoot, manifest, text, fileName) {
  const target = manifestMirrorAbs(projectRoot, manifest, fileName);
  if (target === void 0) return { hasMirror: false, state: "v2" };
  const chk = isUnderReal2(projectRoot, target);
  if (chk.ok !== true) return { hasMirror: false, path: target, state: "unsafe", detail: chk.why };
  const body = typeof text === "string" && text !== "" ? text : serializeManifest(manifest);
  const got = readTextSafe2(target);
  if (got === void 0) {
    let exists = false;
    try {
      exists = fs16.existsSync(target);
    } catch {
      exists = false;
    }
    return exists ? { hasMirror: true, path: target, state: "unreadable", detail: "\u6587\u4EF6\u5B58\u5728\u4F46\u8BFB\u4E0D\u51FA\u5185\u5BB9" } : { hasMirror: false, path: target, state: "missing" };
  }
  if (got === body) return { hasMirror: true, path: target, state: "in-sync" };
  return { hasMirror: true, path: target, state: "stale", detail: `\u955C\u50CF ${Buffer.byteLength(got)} B / \u6743\u5A01 ${Buffer.byteLength(body)} B` };
}
function listMemoryFiles(memBase) {
  const out = [];
  const baseAbs = path18.resolve(memBase);
  const walk = (dirAbs, relDir) => {
    let entries;
    try {
      entries = fs16.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const rel = relDir === "" ? ent.name : `${relDir}/${ent.name}`;
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(ent.name)) continue;
        walk(path18.join(dirAbs, ent.name), rel);
        continue;
      }
      if (!ent.isFile()) continue;
      out.push({ rel, abs: path18.join(dirAbs, ent.name) });
    }
  };
  walk(baseAbs, "");
  return out.sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);
}
var HAS_CARRIER_RE = /(?:dsh|ledger)-fp-(?:front|link)|<!--(?:dsh|ledger)-id:|<!--\s*(?:dsh-ledger|ledger-memory)-fp:/;
function planOriginFork(input) {
  const memBase = input?.memBase;
  const prev = String(input?.prevProjectId || "");
  const next = String(input?.nextProjectId || "");
  if (typeof memBase !== "string" || memBase.trim() === "") return { ok: false, reason: "memBase \u4E3A\u7A7A" };
  if (!PROJECT_ID_RE.test(prev)) return { ok: false, reason: `\u65E7\u9879\u76EE\u6807\u8BC6\u975E\u6CD5\uFF1A${prev}` };
  if (!PROJECT_ID_RE.test(next)) return { ok: false, reason: `\u65B0\u9879\u76EE\u6807\u8BC6\u975E\u6CD5\uFF1A${next}` };
  if (prev.toLowerCase() === next.toLowerCase()) return { ok: false, reason: "\u65B0\u65E7\u9879\u76EE\u6807\u8BC6\u76F8\u540C\uFF0C\u65E0\u9700\u5206\u5BB6" };
  const notes = Array.isArray(input?.registeredNotes) ? input.registeredNotes : [];
  const resign = [];
  const bind = [];
  const flagged = [];
  const skipped = [];
  for (const f of listMemoryFiles(memBase)) {
    let raw;
    try {
      const st = fs16.lstatSync(f.abs);
      if (!st.isFile() || st.isSymbolicLink()) continue;
      raw = fs16.readFileSync(f.abs, "utf8");
    } catch (e) {
      flagged.push({ rel: f.rel, reason: `\u4E0D\u53EF\u8BFB\uFF1A${String(e?.message || e)}` });
      continue;
    }
    if (!HAS_CARRIER_RE.test(raw.slice(0, 4096))) {
      skipped.push({ rel: f.rel, reason: "\u65E0\u6307\u7EB9\u8F7D\u4F53\uFF08\u975E\u8EAB\u4EFD\u6587\u4EF6\uFF09" });
      continue;
    }
    const fp = readFingerprint3(raw);
    if (!fp.ok) {
      if (fp.all || fp.corrupt) flagged.push({ rel: f.rel, reason: `\u6307\u7EB9\u635F\u574F\u6216\u51B2\u7A81\uFF1A${fp.reason}` });
      else skipped.push({ rel: f.rel, reason: "\u65E0\u6307\u7EB9\u8F7D\u4F53" });
      continue;
    }
    const proj = String(fp.id?.project || "");
    if (proj.toLowerCase() === next.toLowerCase()) {
      skipped.push({ rel: f.rel, reason: "\u5DF2\u662F\u65B0\u9879\u76EE\u6807\u8BC6" });
      continue;
    }
    if (proj.toLowerCase() !== prev.toLowerCase()) {
      flagged.push({ rel: f.rel, reason: `\u5C5E\u4E8E\u5176\u5B83\u9879\u76EE\u6807\u8BC6 ${proj}\uFF0C\u4E0E\u65E7\u6807\u8BC6 ${prev} \u4E0D\u7B26` });
      continue;
    }
    const seal = fp.seal ? verifySeal2(raw, fp) : { ok: true };
    if (!seal.ok) {
      flagged.push({ rel: f.rel, reason: `\u5185\u5BB9\u6821\u9A8C\u4F4D\u4E0D\u7B26\uFF08${seal.reason}\uFF09\u21D2 \u539F\u4EF6\u5DF2\u88AB\u6539\u52A8\uFF0C\u4E0D\u91CD\u7B7E\u4E5F\u4E0D\u767B\u8BB0` });
      continue;
    }
    const kind = typeof fp.id?.kind === "string" ? fp.id.kind : void 0;
    const reg = notes.find((n) => normRel(n?.relPath) === f.rel);
    const protectedRef = isProtectedMemoryRef(f.rel, kind) || reg !== void 0 && reg.management !== "managed";
    const entry = {
      rel: f.rel,
      abs: f.abs,
      kind: kind ?? null,
      key: typeof fp.id?.key === "string" ? fp.id.key : null,
      projectId: proj,
      sha256: sha256Hex(raw),
      size: Buffer.byteLength(raw)
    };
    if (protectedRef) {
      bind.push({ ...entry, scope: kind ?? "protected" });
      continue;
    }
    if (kind !== void 0 && RESIGN_KINDS.has(kind) && entry.key !== null) {
      resign.push(entry);
      continue;
    }
    flagged.push({
      rel: f.rel,
      reason: `\u73B0\u5F79\u4F46\u4E0D\u53EF\u81EA\u52A8\u91CD\u7B7E\uFF08kind=${kind ?? "\u672A\u77E5"}\uFF09\u21D2 \u539F\u6837\u4FDD\u7559\uFF0C\u9700\u4EBA\u5DE5\u786E\u8BA4`
    });
  }
  return { ok: true, prevProjectId: prev, nextProjectId: next, resign, bind, flagged, skipped };
}
function resignText(raw, entry, nextProjectId) {
  const stripped = applyFingerprint3(raw, void 0, { strip: true }).text;
  const isV4Brand = /^\uFEFF?---\r?\n[\s\S]*?ledger-fp-front:/m.test(raw);
  const next = applyFingerprint3(
    stripped,
    { kind: entry.kind, project: nextProjectId, key: entry.key },
    isV4Brand ? { brand: "v4" } : void 0
  ).text;
  const check2 = readFingerprint3(next);
  if (!check2.ok) return { ok: false, reason: `\u91CD\u7B7E\u540E\u6307\u7EB9\u4E0D\u53EF\u8BFB\uFF1A${check2.reason}` };
  if (String(check2.id?.project || "").toLowerCase() !== nextProjectId.toLowerCase()) {
    return { ok: false, reason: "\u91CD\u7B7E\u540E\u9879\u76EE\u6807\u8BC6\u4E0D\u7B26" };
  }
  if (check2.id?.kind !== entry.kind || check2.id?.key !== entry.key) {
    return { ok: false, reason: "\u91CD\u7B7E\u540E\u8EAB\u4EFD\uFF08kind/key\uFF09\u6F02\u79FB" };
  }
  if (!verifySeal2(next, check2).ok) return { ok: false, reason: "\u91CD\u7B7E\u540E\u5185\u5BB9\u6821\u9A8C\u4F4D\u4E0D\u81EA\u6D3D" };
  if (applyFingerprint3(next, void 0, { strip: true }).text !== stripped) {
    return { ok: false, reason: "\u91CD\u7B7E\u540E\u6B63\u6587\u4E0E\u539F\u6587\u4E0D\u9010\u5B57\u4E00\u81F4" };
  }
  return { ok: true, text: next };
}
function forkProjectIdentity(input) {
  const projectRoot = input?.projectRoot;
  const memBase = input?.memBase;
  const nextId = String(input?.nextProjectId || "");
  if (typeof projectRoot !== "string" || projectRoot === "") return { ok: false, reason: "projectRoot \u4E3A\u7A7A" };
  if (typeof memBase !== "string" || memBase === "") return { ok: false, reason: "memBase \u4E3A\u7A7A" };
  if (!PROJECT_ID_RE.test(nextId)) return { ok: false, reason: `\u65B0\u9879\u76EE\u6807\u8BC6\u975E\u6CD5\uFF1A${nextId}` };
  if (!isUnderReal2(projectRoot, memBase).ok) return { ok: false, reason: "\u8BB0\u5FC6\u76EE\u5F55\u4E0D\u5728\u9879\u76EE\u5185" };
  const man = readAuthoritativeManifest(projectRoot);
  if (!man.ok) return { ok: false, reason: `\u6743\u5A01\u6E05\u5355\u4E0D\u53EF\u7528\uFF1A${man.reason}`, corrupt: man.corrupt, unreadable: man.unreadable };
  if (!man.exists) return { ok: false, reason: "\u9879\u76EE\u6839\u6CA1\u6709\u6743\u5A01\u6E05\u5355\uFF0C\u65E0\u6CD5\u786E\u8BA4\u53F0\u8D26\u8EAB\u4EFD" };
  const manifest = man.manifest;
  const prevId = String(input?.prevProjectId || manifest.projectId || "");
  if (!PROJECT_ID_RE.test(prevId)) return { ok: false, reason: `\u6E05\u5355\u7F3A\u5C11\u5408\u6CD5\u7684 16 \u4F4D projectId\uFF08\u73B0\u4E3A ${manifest.projectId ?? "\u7A7A"}\uFF09` };
  if (String(manifest.projectId).toLowerCase() !== prevId.toLowerCase()) {
    return { ok: false, identityDrift: true, reason: `\u6E05\u5355 projectId=${manifest.projectId} \u4E0E\u5F85\u5206\u5BB6\u7684\u65E7\u6807\u8BC6 ${prevId} \u4E0D\u4E00\u81F4` };
  }
  if (prevId.toLowerCase() === nextId.toLowerCase()) return { ok: false, reason: "\u65B0\u65E7\u9879\u76EE\u6807\u8BC6\u76F8\u540C" };
  const now = typeof input?.now === "string" && input.now !== "" ? input.now : stampSec(/* @__PURE__ */ new Date());
  const plan = planOriginFork({
    memBase,
    prevProjectId: prevId,
    nextProjectId: nextId,
    registeredNotes: input?.registeredNotes
  });
  if (!plan.ok) return plan;
  const backupRel = `${MAP_ORIGIN_BACKUP_DIR}/${now.replace(/[:\s]/g, "-")}-${randomUUID().slice(0, 8)}`;
  const backupAbs = path18.resolve(memBase, backupRel);
  const backups = [];
  const restore = [];
  try {
    ensureDir(backupAbs);
  } catch (e) {
    return { ok: false, reason: `\u521B\u5EFA\u5206\u5BB6\u5907\u4EFD\u76EE\u5F55\u5931\u8D25\uFF1A${String(e?.message || e)}` };
  }
  const saveBackup = (rel, text) => {
    const abs = path18.join(backupAbs, "files", rel);
    ensureDir(path18.dirname(abs));
    fs16.writeFileSync(abs, text, "utf8");
    backups.push({ rel, backupAbs: abs });
  };
  const mirrorBefore = (() => {
    const target = manifestMirrorAbs(projectRoot, manifest, man.fileName);
    if (target === void 0) return { state: "v2" };
    let st;
    try {
      st = fs16.lstatSync(target);
    } catch {
      st = void 0;
    }
    if (st === void 0) return { state: "missing", path: target };
    if (st.isSymbolicLink() || !st.isFile()) return { state: "blocked", path: target };
    const text = readTextSafe2(target);
    return text === void 0 ? { state: "blocked", path: target } : { state: "present", path: target, text };
  })();
  try {
    fs16.writeFileSync(
      path18.join(backupAbs, "plan.json"),
      `${JSON.stringify({ at: now, prevProjectId: prevId, nextProjectId: nextId, plan, manifestFile: man.fileName }, null, 2)}
`,
      "utf8"
    );
    fs16.writeFileSync(path18.join(backupAbs, "manifest.orig.json"), man.text, "utf8");
  } catch (e) {
    return { ok: false, reason: `\u5199\u5206\u5BB6\u5907\u4EFD\u5931\u8D25\uFF1A${String(e?.message || e)}` };
  }
  const rollbackAll = (why) => {
    const problems = [];
    for (const item of restore.reverse()) {
      try {
        if (item.kind === "delete") {
          if (fs16.existsSync(item.abs)) fs16.unlinkSync(item.abs);
        } else {
          const w = writeFileAtomic2(item.abs, item.text);
          if (w?.ok !== true) problems.push(`${item.rel || item.abs}\uFF1A${w?.reason || "\u56DE\u6EDA\u5199\u5165\u5931\u8D25"}`);
        }
      } catch (e) {
        problems.push(`${item.rel || item.abs}\uFF1A${String(e?.message || e)}`);
      }
    }
    let extrasRollback = { ok: true };
    if (typeof input?.extras?.rollback === "function") {
      try {
        extrasRollback = input.extras.rollback() ?? { ok: true };
      } catch (e) {
        extrasRollback = { ok: false, reason: String(e?.message || e) };
      }
      if (extrasRollback.ok !== true) problems.push(`\u5730\u56FE\u5B58\u50A8\u56DE\u6EDA\u5931\u8D25\uFF1A${extrasRollback.reason || "\u672A\u77E5"}`);
    }
    return {
      ok: false,
      rolledBack: problems.length === 0,
      rollbackProblems: problems,
      reason: why,
      backupRel
    };
  };
  const resigned = [];
  for (const entry of plan.resign) {
    let raw;
    try {
      raw = fs16.readFileSync(entry.abs, "utf8");
    } catch (e) {
      return rollbackAll(`\u91CD\u7B7E\u524D\u8BFB\u53D6\u5931\u8D25\uFF1A${entry.rel}\uFF08${String(e?.message || e)}\uFF09`);
    }
    if (sha256Hex(raw) !== entry.sha256) {
      return rollbackAll(`\u91CD\u7B7E\u524D\u539F\u4EF6\u5DF2\u53D8\u5316\uFF1A${entry.rel}`);
    }
    const signed = resignText(raw, entry, nextId);
    if (!signed.ok) return rollbackAll(`\u91CD\u7B7E\u5931\u8D25\uFF1A${entry.rel}\uFF08${signed.reason}\uFF09`);
    try {
      saveBackup(entry.rel, raw);
    } catch (e) {
      return rollbackAll(`\u5907\u4EFD\u5931\u8D25\uFF1A${entry.rel}\uFF08${String(e?.message || e)}\uFF09`);
    }
    restore.push({ kind: "write", abs: entry.abs, rel: entry.rel, text: raw });
    const w = writeFileAtomic2(entry.abs, signed.text);
    if (w?.ok !== true) return rollbackAll(`\u91CD\u7B7E\u5199\u5165\u5931\u8D25\uFF1A${entry.rel}\uFF08${w?.reason || "\u672A\u77E5"}\uFF09`);
    resigned.push({ rel: entry.rel, kind: entry.kind, key: entry.key });
  }
  const compatPayload = {
    schemaVersion: 1,
    fromProjectId: prevId,
    toProjectId: nextId,
    forkedAt: now,
    files: Object.fromEntries(
      plan.bind.map((b) => [b.rel, { projectId: b.projectId, sha256: b.sha256, size: b.size, scope: b.scope }])
    )
  };
  const compatAbs = path18.resolve(memBase, MAP_ORIGIN_COMPAT_REL);
  const compatBefore = readTextSafe2(compatAbs);
  restore.push(
    compatBefore === void 0 ? { kind: "delete", abs: compatAbs, rel: MAP_ORIGIN_COMPAT_REL } : { kind: "write", abs: compatAbs, rel: MAP_ORIGIN_COMPAT_REL, text: compatBefore }
  );
  {
    const w = writeFileAtomic2(compatAbs, `${JSON.stringify(compatPayload, null, 2)}
`);
    if (w?.ok !== true) return rollbackAll(`\u5199\u517C\u5BB9\u51ED\u636E\u5931\u8D25\uFF1A${w?.reason || "\u672A\u77E5"}`);
  }
  const nextManifest = {
    ...manifest,
    projectId: nextId,
    originCompat: {
      fromProjectId: prevId,
      toProjectId: nextId,
      forkedAt: now,
      file: MAP_ORIGIN_COMPAT_REL,
      boundCount: plan.bind.length
    }
  };
  restore.push({ kind: "write", abs: man.abs, rel: man.fileName, text: man.text });
  if (mirrorBefore.state === "present") {
    restore.push({ kind: "write", abs: mirrorBefore.path, rel: "mirror", text: mirrorBefore.text });
  } else if (mirrorBefore.state === "missing") {
    restore.push({ kind: "delete", abs: mirrorBefore.path, rel: "mirror" });
  }
  const manWrite = writeAuthoritativeManifest(projectRoot, nextManifest, { expectText: man.text });
  if (!manWrite.ok) return rollbackAll(`\u5199\u6743\u5A01\u6E05\u5355\u5931\u8D25\uFF1A${manWrite.reason}`);
  if (manWrite.mirror?.failed) {
    return rollbackAll(`\u6E05\u5355\u955C\u50CF\u540C\u6B65\u5931\u8D25\uFF1A${manWrite.mirror.failed}`);
  }
  if (typeof input?.extras?.commit === "function") {
    let committed;
    try {
      committed = input.extras.commit() ?? { ok: false, reason: "commit \u672A\u8FD4\u56DE\u7ED3\u679C" };
    } catch (e) {
      committed = { ok: false, reason: String(e?.message || e) };
    }
    if (committed.ok !== true) return rollbackAll(`\u5730\u56FE\u5B58\u50A8\u63D0\u4EA4\u5931\u8D25\uFF1A${committed.reason || "\u672A\u77E5"}`);
  }
  const verify = verifyForkResult({
    projectRoot,
    memBase,
    nextProjectId: nextId,
    resigned,
    manifestFileName: man.fileName
  });
  if (!verify.ok) return rollbackAll(`\u5206\u5BB6\u590D\u6838\u5931\u8D25\uFF1A${verify.reason}`);
  return {
    ok: true,
    prevProjectId: prevId,
    projectId: nextId,
    forkedAt: now,
    resigned,
    bound: plan.bind.map((b) => ({ rel: b.rel, projectId: b.projectId, sha256: b.sha256, scope: b.scope })),
    flagged: plan.flagged,
    skippedCount: plan.skipped.length,
    compatFile: MAP_ORIGIN_COMPAT_REL,
    backupRel,
    manifestMirror: manWrite.mirror,
    identity: verify.identity
  };
}
function verifyForkResult(input) {
  const { projectRoot, memBase, nextProjectId } = input || {};
  const man = readAuthoritativeManifest(projectRoot);
  if (!man.ok || !man.exists) return { ok: false, reason: `\u6743\u5A01\u6E05\u5355\u4E0D\u53EF\u8BFB\uFF1A${man.reason || "\u4E0D\u5B58\u5728"}` };
  if (String(man.manifest.projectId || "").toLowerCase() !== String(nextProjectId).toLowerCase()) {
    return { ok: false, reason: `\u6E05\u5355 projectId=${man.manifest.projectId} \u2260 ${nextProjectId}` };
  }
  const mirror = verifyManifestMirrorState(projectRoot, man.manifest, man.text, man.fileName);
  if (mirror.state === "stale" || mirror.state === "missing" || mirror.state === "unsafe" || mirror.state === "unreadable") {
    return { ok: false, reason: `\u6E05\u5355\u955C\u50CF\u4E0D\u540C\u6B65\uFF08${mirror.state}${mirror.detail ? `\uFF1A${mirror.detail}` : ""}\uFF09` };
  }
  for (const item of input?.resigned || []) {
    const abs = path18.resolve(memBase, item.rel);
    const raw = readTextSafe2(abs);
    if (raw === void 0) return { ok: false, reason: `\u91CD\u7B7E\u6587\u4EF6\u4E0D\u53EF\u8BFB\uFF1A${item.rel}` };
    const fp = readFingerprint3(raw);
    if (!fp.ok) return { ok: false, reason: `\u91CD\u7B7E\u6587\u4EF6\u6307\u7EB9\u4E0D\u53EF\u8BFB\uFF1A${item.rel}` };
    if (String(fp.id?.project || "").toLowerCase() !== String(nextProjectId).toLowerCase()) {
      return { ok: false, reason: `\u91CD\u7B7E\u6587\u4EF6\u9879\u76EE\u6807\u8BC6\u4E0D\u7B26\uFF1A${item.rel}` };
    }
    if (!verifySeal2(raw, fp).ok) return { ok: false, reason: `\u91CD\u7B7E\u6587\u4EF6\u5185\u5BB9\u6821\u9A8C\u4F4D\u4E0D\u81EA\u6D3D\uFF1A${item.rel}` };
  }
  const compat = readOriginCompatFromDisk(memBase);
  if (compat.ok && compat.toProjectId && String(compat.toProjectId).toLowerCase() !== String(nextProjectId).toLowerCase()) {
    return { ok: false, reason: "\u517C\u5BB9\u51ED\u636E\u6307\u5411\u7684\u65B0\u9879\u76EE\u6807\u8BC6\u4E0E\u6E05\u5355\u4E0D\u4E00\u81F4" };
  }
  return {
    ok: true,
    identity: {
      manifestProjectId: man.manifest.projectId,
      mirrorState: mirror.state,
      compatFromProjectId: compat.ok ? compat.fromProjectId : null
    }
  };
}
function readOriginCompatFromDisk(memBase) {
  if (typeof memBase !== "string" || memBase === "") return { ok: false, reason: "memBase \u4E3A\u7A7A" };
  const abs = path18.resolve(memBase, MAP_ORIGIN_COMPAT_REL);
  const raw = readTextSafe2(abs);
  if (raw === void 0) return { ok: true, exists: false, files: {} };
  try {
    const parsed = JSON.parse(raw);
    const files = parsed && typeof parsed.files === "object" && parsed.files ? parsed.files : {};
    return {
      ok: true,
      exists: true,
      abs,
      fromProjectId: parsed?.fromProjectId ?? null,
      toProjectId: parsed?.toProjectId ?? null,
      forkedAt: parsed?.forkedAt ?? null,
      files
    };
  } catch (e) {
    return { ok: false, exists: true, abs, reason: `\u517C\u5BB9\u51ED\u636E JSON \u635F\u574F\uFF1A${String(e?.message || e)}`, files: {} };
  }
}
function readOriginCompat(info) {
  const decl = info?.manifest?.originCompat;
  if (!decl || typeof decl !== "object") return { ok: true, declared: false, files: {} };
  const memBase = info?.memoryBase;
  const disk = readOriginCompatFromDisk(memBase);
  if (!disk.ok) return { ok: false, declared: true, reason: disk.reason, files: {} };
  if (!disk.exists) return { ok: true, declared: true, exists: false, files: {} };
  if (String(disk.fromProjectId || "").toLowerCase() !== String(decl.fromProjectId || "").toLowerCase() || String(disk.toProjectId || "").toLowerCase() !== String(decl.toProjectId || "").toLowerCase()) {
    return { ok: false, declared: true, reason: "\u517C\u5BB9\u51ED\u636E\u4E0E\u6E05\u5355\u767B\u8BB0\u4E0D\u4E00\u81F4", files: {} };
  }
  return { ok: true, declared: true, exists: true, ...disk };
}
function originCompatAllowsRaw(info, rawText) {
  const compat = readOriginCompat(info);
  if (!compat.ok) return { ok: false, reason: compat.reason || "\u517C\u5BB9\u51ED\u636E\u4E0D\u53EF\u7528" };
  if (!compat.declared || !compat.exists) return { ok: false, reason: "\u6E05\u5355\u672A\u767B\u8BB0\u540C\u6E90\u517C\u5BB9\u51ED\u636E" };
  const raw = typeof rawText === "string" ? rawText : "";
  const hash = sha256Hex(raw);
  const matches = Object.entries(compat.files ?? {}).filter(([, b]) => String(b?.sha256 || "") === hash);
  if (matches.length === 0) return { ok: false, reason: "\u6CA1\u6709\u9010\u6587\u4EF6\u7248\u672C\u7ED1\u5B9A\uFF08\u5185\u5BB9\u4E0E\u5206\u5BB6\u65F6\u4E0D\u4E00\u81F4\uFF09" };
  const fp = readFingerprint3(raw);
  if (!fp.ok) return { ok: false, reason: `\u6307\u7EB9\u4E0D\u53EF\u8BFB\uFF1A${fp.reason}` };
  const proj = String(fp.id?.project || "").toLowerCase();
  const hit = matches.find(([, b]) => String(b?.projectId || "").toLowerCase() === proj);
  if (!hit) return { ok: false, reason: "\u6307\u7EB9\u9879\u76EE\u6807\u8BC6\u4E0E\u7ED1\u5B9A\u4E0D\u7B26" };
  if (!verifySeal2(raw, fp).ok) return { ok: false, reason: "\u5185\u5BB9\u6821\u9A8C\u4F4D\u4E0D\u7B26" };
  return { ok: true, reason: "\u540C\u6E90\u4E14\u9010\u6587\u4EF6\u7248\u672C\u7ED1\u5B9A\u7684\u672A\u6539\u5199\u6587\u4EF6", rel: hit[0], projectId: hit[1].projectId };
}

// packages/core/src/map-store.js
var MAP_STORE_REL = `${MEMORY_MAP_DIR}/store.json`;
var MAP_OPINIONS_REL = `${MEMORY_MAP_DIR}/opinions.json`;
var MAP_AUDIT_REL = `${MEMORY_MAP_DIR}/audit.jsonl`;
var MAP_DOC_REL = `${MEMORY_MAP_DIR}/MAP.md`;
var MAP_THREADS_DIR = `${MEMORY_MAP_DIR}/threads`;
var MAP_HAND_EDITED_DIR = `${MEMORY_MAP_DIR}/_hand-edited-backups`;
var MAP_RELATION_KINDS = Object.freeze([
  "revises",
  // 明确修订（改决定：当时用 A，后来改为 B）
  "corrects_error",
  // 纠正误记（当时记作 A，后核实实际为 B —— M41）
  "supersedes",
  // 整卡/整条替代
  "revokes",
  // 撤销/废止某项决定
  "extends",
  // 沿用/补充条件或理由（不改变原效力）
  "same_origin",
  // 共同依据/同源（仅展示来路，绝不推断替代 —— M24）
  "contradicts",
  // 互相矛盾且尚未判定（先查原依据，仍不能判则并列未决 —— M43）
  "unrelated",
  // 明确负面关联：阻止同一证据下再次错连（M55 / M58）
  "merged_into",
  // 确认同一判断后合并指向规范条目（M37 / M38）
  "alias_of"
  // 同一对象的历史别称与出处（M71）
]);
var MAP_RELATION_SOURCES = Object.freeze([
  "structured_tag",
  // 明确结构标记（如 [corrects:...] / supersedes）直接连
  "model_verified",
  // 主模型结合原文证据确认
  "user_confirmed",
  // 用户本人确认
  "user_oral_correction"
  // L4 原话明确改口但尚未建正式卡（M110）
]);
var MAP_EFFECT_CHANGING_KINDS = /* @__PURE__ */ new Set([
  "revises",
  "corrects_error",
  "supersedes",
  "revokes",
  "contradicts"
]);
var MAP_AUDIT_STAGES = Object.freeze([
  "not_indexed",
  "not_retrieved",
  "retrieved",
  "filtered_out",
  "delivery_failed",
  "delivered_visibility_unknown",
  "fetched_original",
  "cited",
  "verified",
  "adoption_unknown"
]);
function resolveMapPath(memBase, rel) {
  if (typeof memBase !== "string" || !memBase.trim()) return { ok: false, reason: "memBase \u4E3A\u7A7A" };
  const clean = normRel(rel);
  if (!clean || clean.includes("..") || path19.isAbsolute(clean)) {
    return { ok: false, reason: `\u975E\u6CD5\u76F8\u5BF9\u8DEF\u5F84\uFF1A${rel}` };
  }
  const abs = path19.resolve(memBase, clean);
  const guard = isUnderReal2(memBase, abs);
  if (!guard.ok) return { ok: false, reason: `\u8DEF\u5F84\u8D8A\u51FA\u8BB0\u5FC6\u76EE\u5F55\uFF1A${rel}` };
  return { ok: true, abs, rel: clean };
}
function isProtectedOriginal(ref, scope, store2 = null) {
  const cleanRef = normRel(ref);
  if (isProtectedMemoryRef(cleanRef, scope)) return true;
  if (store2 && Array.isArray(store2.registeredNotes)) {
    const reg = store2.registeredNotes.find((n) => normRel(n.relPath) === cleanRef);
    if (reg) return reg.management !== "managed";
  }
  return false;
}
function emptyMapStore(projectId = "", projectRoot = "") {
  const now = stampSec(/* @__PURE__ */ new Date());
  return {
    schemaVersion: 1,
    projectId: projectId || "",
    createdAt: now,
    updatedAt: now,
    originAnchor: {
      projectId: projectId || "",
      firstSeenRoot: projectRoot ? path19.resolve(projectRoot) : "",
      knownRoots: projectRoot ? [{ root: path19.resolve(projectRoot), firstSeenAt: now, lastSeenAt: now, mode: "primary" }] : []
    },
    registeredNotes: [],
    threads: [],
    relations: [],
    merges: [],
    curation: {
      status: "not_started",
      totalManageable: 0,
      processedKeys: [],
      batches: [],
      flaggedQuestions: [],
      skippedProtected: [],
      staleAfterExternalEdit: [],
      updatedAt: now
    },
    offlineHashes: {}
  };
}
function normalizeStore(raw, projectId, projectRoot) {
  const base = emptyMapStore(projectId, projectRoot);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const out = {
    ...base,
    ...raw,
    schemaVersion: 1,
    projectId: raw.projectId || projectId || base.projectId,
    originAnchor: {
      ...raw.originAnchor && typeof raw.originAnchor === "object" ? raw.originAnchor : {},
      projectId: raw.originAnchor?.projectId || raw.projectId || projectId || "",
      firstSeenRoot: raw.originAnchor?.firstSeenRoot || (projectRoot ? path19.resolve(projectRoot) : ""),
      knownRoots: Array.isArray(raw.originAnchor?.knownRoots) ? raw.originAnchor.knownRoots : base.originAnchor.knownRoots
    },
    registeredNotes: Array.isArray(raw.registeredNotes) ? raw.registeredNotes : [],
    threads: Array.isArray(raw.threads) ? raw.threads : [],
    relations: Array.isArray(raw.relations) ? raw.relations : [],
    merges: Array.isArray(raw.merges) ? raw.merges : [],
    curation: {
      ...base.curation,
      ...raw.curation && typeof raw.curation === "object" ? raw.curation : {},
      processedKeys: Array.isArray(raw.curation?.processedKeys) ? raw.curation.processedKeys : [],
      batches: Array.isArray(raw.curation?.batches) ? raw.curation.batches : [],
      flaggedQuestions: Array.isArray(raw.curation?.flaggedQuestions) ? raw.curation.flaggedQuestions : [],
      skippedProtected: Array.isArray(raw.curation?.skippedProtected) ? raw.curation.skippedProtected : [],
      staleAfterExternalEdit: Array.isArray(raw.curation?.staleAfterExternalEdit) ? raw.curation.staleAfterExternalEdit : []
    },
    offlineHashes: raw.offlineHashes && typeof raw.offlineHashes === "object" ? raw.offlineHashes : {}
  };
  return out;
}
var LOCK_WAIT = Object.freeze({ waitMs: 5e3, retryMs: 20 });
function locked(memBase, fn) {
  return withMapLock(memBase, fn, LOCK_WAIT);
}
var readTokens = /* @__PURE__ */ new WeakMap();
var lastSeen = /* @__PURE__ */ new Map();
function diskState(abs) {
  let st;
  try {
    st = fs17.lstatSync(abs);
  } catch {
    return { state: "missing" };
  }
  if (st.isSymbolicLink()) return { state: "unsafe", reason: "\u5730\u56FE\u5B58\u50A8\u6587\u4EF6\u662F\u7B26\u53F7\u94FE\u63A5\uFF0C\u62D2\u7EDD\u8BFB\u5199" };
  if (!st.isFile()) return { state: "unsafe", reason: "\u5730\u56FE\u5B58\u50A8\u8DEF\u5F84\u4E0D\u662F\u666E\u901A\u6587\u4EF6\uFF0C\u62D2\u7EDD\u8BFB\u5199" };
  const text = readTextSafe2(abs);
  if (text === void 0) return { state: "unreadable", reason: "\u5730\u56FE\u5B58\u50A8\u6587\u4EF6\u5B58\u5728\u4F46\u65E0\u6CD5\u8BFB\u53D6" };
  return { state: "present", text, sha256: sha256Hex(text) };
}
function readMapStore(memBase, info = {}) {
  const pid = info?.manifest?.projectId || (info?.projectRoot ? projectOf(info.projectRoot) : "") || "";
  const root = info?.projectRoot || "";
  const loc = resolveMapPath(memBase, MAP_STORE_REL);
  if (!loc.ok) return { ok: false, reason: loc.reason, store: emptyMapStore(pid, root), storeIsFallback: true };
  const disk = diskState(loc.abs);
  if (disk.state === "missing") {
    const store3 = emptyMapStore(pid, root);
    readTokens.set(store3, { abs: loc.abs, sha256: null });
    lastSeen.set(loc.abs, null);
    return { ok: true, exists: false, abs: loc.abs, store: store3 };
  }
  if (disk.state !== "present") {
    const store3 = emptyMapStore(pid, root);
    readTokens.set(store3, { abs: loc.abs, corrupt: true, reason: disk.reason });
    return { ok: false, exists: true, abs: loc.abs, unreadable: true, corrupt: true, reason: disk.reason, store: store3, storeIsFallback: true };
  }
  let parsed;
  try {
    parsed = JSON.parse(disk.text);
  } catch (e) {
    const store3 = emptyMapStore(pid, root);
    const reason = `\u5730\u56FE\u5B58\u50A8 JSON \u635F\u574F\uFF1A${e.message}`;
    readTokens.set(store3, { abs: loc.abs, corrupt: true, reason });
    return { ok: false, exists: true, abs: loc.abs, corrupt: true, reason, store: store3, storeIsFallback: true, sha256: disk.sha256 };
  }
  const store2 = normalizeStore(parsed, pid, root);
  readTokens.set(store2, { abs: loc.abs, sha256: disk.sha256 });
  lastSeen.set(loc.abs, disk.sha256);
  return { ok: true, exists: true, abs: loc.abs, store: store2, sha256: disk.sha256 };
}
function writeMapStore(memBase, store2, info = {}, opts = {}) {
  const loc = resolveMapPath(memBase, MAP_STORE_REL);
  if (!loc.ok) return { ok: false, reason: loc.reason };
  const pid = store2.projectId || info?.manifest?.projectId || (info?.projectRoot ? projectOf(info.projectRoot) : "") || "";
  return locked(memBase, () => {
    const disk = diskState(loc.abs);
    if (disk.state === "unsafe" || disk.state === "unreadable") {
      return { ok: false, corrupt: true, reason: `${disk.reason}\uFF1B\u539F\u4EF6\u5DF2\u4FDD\u5168\uFF0C\u62D2\u7EDD\u8986\u76D6` };
    }
    if (disk.state === "present") {
      try {
        JSON.parse(disk.text);
      } catch {
        return { ok: false, corrupt: true, reason: "\u78C1\u76D8\u4E0A\u7684\u5730\u56FE\u5B58\u50A8\u5DF2\u635F\u574F\uFF0C\u62D2\u7EDD\u8986\u76D6\uFF08\u539F\u4EF6\u4FDD\u5168\uFF0C\u8BF7\u5148\u4EBA\u5DE5\u6838\u5BF9\uFF09" };
      }
    }
    const token = opts.token ?? readTokens.get(store2) ?? (lastSeen.has(loc.abs) ? { abs: loc.abs, sha256: lastSeen.get(loc.abs) } : void 0);
    if (token === void 0) {
      if (disk.state === "present") {
        return { ok: false, unverified: true, reason: "\u672A\u5728\u672C\u8FDB\u7A0B\u8BFB\u53D6\u8FC7\u5730\u56FE\u5B58\u50A8\uFF0C\u62D2\u7EDD\u8986\u76D6\uFF08\u8BF7\u5148 readMapStore\uFF09" };
      }
    } else {
      const expected = token.corrupt === true ? "__corrupt__" : token.sha256 ?? null;
      const actual = disk.state === "present" ? disk.sha256 : null;
      if (expected !== actual) {
        return {
          ok: false,
          stale: true,
          reason: token.corrupt === true ? "\u5730\u56FE\u5B58\u50A8\u8BFB\u53D6\u5931\u8D25/\u635F\u574F\uFF0C\u62D2\u7EDD\u628A\u7A7A\u5E93\u5199\u56DE\u53BB\uFF08\u539F\u4EF6\u4FDD\u5168\uFF09" : "\u5730\u56FE\u5B58\u50A8\u5728\u8BFB\u53D6\u4E4B\u540E\u5DF2\u88AB\u6539\u52A8\uFF0C\u62D2\u7EDD\u8986\u76D6\uFF08\u8BF7\u56DE\u8BFB\u91CD\u8BD5\uFF09",
          expected,
          actual
        };
      }
    }
    const next = normalizeStore(store2, pid, info?.projectRoot || "");
    next.updatedAt = stampSec(/* @__PURE__ */ new Date());
    const manifestId = info?.manifest?.projectId || (info?.projectRoot ? projectOf(info.projectRoot) : "") || "";
    if (manifestId && next.projectId && String(manifestId).toLowerCase() !== String(next.projectId).toLowerCase() && opts.allowIdentityMismatch !== true) {
      return {
        ok: false,
        identityDrift: true,
        reason: `\u5730\u56FE projectId=${next.projectId} \u4E0E\u6E05\u5355 ${manifestId} \u4E0D\u4E00\u81F4\uFF0C\u62D2\u7EDD\u5199\u5165\uFF08\u8EAB\u4EFD\u5FC5\u987B\u4E24\u7AEF\u540C\u4E00\u4E2A\uFF09`
      };
    }
    try {
      ensureDir(path19.dirname(loc.abs));
      const text = JSON.stringify(next, null, 2) + "\n";
      const w = writeFileAtomic2(loc.abs, text);
      if (w?.ok !== true) return { ok: false, reason: w?.reason || "\u5199\u5165 store.json \u5931\u8D25" };
      const sha = sha256Hex(text);
      lastSeen.set(loc.abs, sha);
      readTokens.set(next, { abs: loc.abs, sha256: sha });
      if (store2 && typeof store2 === "object") readTokens.set(store2, { abs: loc.abs, sha256: sha });
      return { ok: true, abs: loc.abs, rel: loc.rel, store: next, sha256: sha };
    } catch (e) {
      return { ok: false, reason: String(e?.message || e) };
    }
  });
}
function normRootKey(p) {
  const resolved = path19.resolve(String(p || ""));
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
function checkProjectOriginConflict(projectRoot, memBase, info = {}) {
  const res = readMapStore(memBase, info);
  if (!res.ok) {
    return { ok: false, conflict: false, reason: res.reason, corrupt: res.corrupt === true, unreadable: res.unreadable === true };
  }
  const store2 = res.store;
  const man = projectRoot ? readAuthoritativeManifest(projectRoot) : { ok: true, exists: false };
  const manifestProjectId = man.ok && man.exists ? String(man.manifest.projectId || "") : "";
  const manifestMirror = man.ok && man.exists ? verifyManifestMirrorState(projectRoot, man.manifest, man.text, man.fileName) : { state: "unknown" };
  const identityDrift = Boolean(
    manifestProjectId && store2.projectId && manifestProjectId.toLowerCase() !== String(store2.projectId).toLowerCase()
  );
  const base = {
    ok: true,
    projectId: store2.projectId,
    manifestProjectId,
    manifestMirror: manifestMirror.state,
    identityDrift,
    knownRoots: store2.originAnchor.knownRoots
  };
  if (identityDrift) {
    return { ...base, conflict: false, reason: `\u5730\u56FE projectId=${store2.projectId} \u4E0E\u6E05\u5355 ${manifestProjectId} \u4E0D\u4E00\u81F4\uFF0C\u9700\u5148\u4EBA\u5DE5\u6838\u5BF9` };
  }
  if (!projectRoot) return { ...base, conflict: false };
  const curKey = normRootKey(projectRoot);
  const known = store2.originAnchor.knownRoots || [];
  if (known.length === 0) {
    return { ...base, conflict: false, knownRoots: [] };
  }
  const matched = known.find((r) => normRootKey(r.root) === curKey);
  if (matched) {
    return { ...base, conflict: false, mode: matched.mode || "primary" };
  }
  const alivePrevious = known.filter((r) => {
    try {
      return fs17.existsSync(r.root);
    } catch {
      return false;
    }
  });
  return {
    ok: true,
    conflict: true,
    projectId: store2.projectId,
    currentRoot: path19.resolve(projectRoot),
    previousRoots: known,
    likelyMoved: alivePrevious.length === 0,
    choices: [
      { mode: "branch", label: "\u540C\u9879\u76EE\u5206\u652F\uFF08\u4FDD\u7559\u6765\u6E90\uFF0C\u6309\u5206\u652F/\u4F4D\u7F6E\u533A\u5206\u8BC1\u636E\uFF09" },
      { mode: "independent_copy", label: "\u72EC\u7ACB\u526F\u672C\uFF08\u4FDD\u7559\u6765\u5386\uFF0C\u751F\u6210\u72EC\u7ACB\u9879\u76EE\u6807\u8BC6\u5E76\u5206\u5F00\u6F14\u8FDB\uFF09" },
      { mode: "moved", label: "\u9879\u76EE\u642C\u5BB6\uFF08\u66F4\u65B0\u4E3B\u76EE\u5F55\u5730\u5740\uFF0C\u5EF6\u7EED\u539F\u6709\u9879\u76EE\u8EAB\u4EFD\uFF09" }
    ],
    prompt: "\u68C0\u6D4B\u5230\u76F8\u540C\u7684\u9879\u76EE\u6807\u8BC6\u51FA\u73B0\u5728\u65B0\u7684\u76EE\u5F55\u4F4D\u7F6E\u3002\u8BF7\u660E\u786E\u9009\u62E9\uFF1A\u540C\u9879\u76EE\u5206\u652F\u3001\u72EC\u7ACB\u526F\u672C\uFF0C\u8FD8\u662F\u9879\u76EE\u642C\u5BB6\uFF08\u672A\u786E\u8BA4\u524D\u4E0D\u81EA\u52A8\u5408\u5E76\u8FDB\u5C55\uFF09\u3002"
  };
}
function resolveOriginConflict(projectRoot, memBase, info, mode) {
  if (!["branch", "independent_copy", "moved"].includes(mode)) {
    return { ok: false, reason: "mode \u5FC5\u987B\u662F branch\u3001independent_copy \u6216 moved" };
  }
  if (typeof projectRoot !== "string" || projectRoot === "") {
    return { ok: false, reason: "projectRoot \u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u786E\u8BA4\u53F0\u8D26\u8EAB\u4EFD" };
  }
  return locked(memBase, () => {
    const read = readMapStore(memBase, info);
    if (!read.ok) {
      return { ok: false, reason: `\u5730\u56FE\u5B58\u50A8\u4E0D\u53EF\u7528\uFF1A${read.reason}`, corrupt: read.corrupt === true, unreadable: read.unreadable === true };
    }
    const man = readAuthoritativeManifest(projectRoot);
    if (!man.ok) {
      return { ok: false, reason: `\u6743\u5A01\u6E05\u5355\u4E0D\u53EF\u7528\uFF1A${man.reason}`, corrupt: man.corrupt === true, unreadable: man.unreadable === true };
    }
    if (!man.exists) return { ok: false, reason: "\u9879\u76EE\u6839\u6CA1\u6709\u6743\u5A01\u6E05\u5355\uFF0C\u65E0\u6CD5\u786E\u8BA4\u53F0\u8D26\u8EAB\u4EFD" };
    const manifestId = String(man.manifest.projectId || "");
    const store2 = read.store;
    const storeId = String(store2.projectId || "");
    if (manifestId && storeId && manifestId.toLowerCase() !== storeId.toLowerCase()) {
      return {
        ok: false,
        identityDrift: true,
        reason: `\u5730\u56FE projectId=${storeId} \u4E0E\u6E05\u5355 ${manifestId} \u5DF2\u4E0D\u4E00\u81F4\uFF0C\u5148\u4EBA\u5DE5\u6838\u5BF9\u518D\u51B3\u5B9A`
      };
    }
    const now = stampSec(/* @__PURE__ */ new Date());
    const absRoot = path19.resolve(projectRoot);
    const curKey = normRootKey(absRoot);
    const known = [...store2.originAnchor.knownRoots || []];
    if (mode === "independent_copy") {
      const prevId = manifestId || storeId;
      if (!/^[0-9a-f]{16}$/i.test(prevId)) {
        return { ok: false, reason: `\u7F3A\u5C11\u5408\u6CD5\u7684 16 \u4F4D\u9879\u76EE\u6807\u8BC6\uFF08\u6E05\u5355 ${manifestId || "\u7A7A"} / \u5730\u56FE ${storeId || "\u7A7A"}\uFF09` };
      }
      const nextId = createHash4("sha256").update(`${prevId}:${absRoot}:${now}`).digest("hex").slice(0, 16);
      const prevText = readTextSafe2(read.abs) ?? "";
      const nextStore = {
        ...store2,
        projectId: nextId,
        originAnchor: {
          ...store2.originAnchor,
          projectId: nextId,
          forkedFromProjectId: prevId,
          forkedAt: now,
          knownRoots: [{ root: absRoot, firstSeenAt: now, lastSeenAt: now, mode: "independent_copy" }]
        }
      };
      const forked = forkProjectIdentity({
        projectRoot,
        memBase,
        nextProjectId: nextId,
        prevProjectId: prevId,
        now,
        registeredNotes: store2.registeredNotes,
        extras: {
          commit: () => writeMapStore(
            memBase,
            nextStore,
            { ...info, manifest: { ...info?.manifest ?? {}, projectId: nextId } },
            { allowIdentityMismatch: true }
          ),
          rollback: () => {
            const w2 = writeFileAtomic2(read.abs, prevText);
            if (w2?.ok !== true) return { ok: false, reason: w2?.reason || "\u56DE\u6EDA\u5199\u5165\u5931\u8D25" };
            lastSeen.set(read.abs, sha256Hex(prevText));
            return { ok: true };
          }
        }
      });
      if (!forked.ok) return { ...forked, mode };
      const after = readMapStore(memBase, { ...info, manifest: { ...info?.manifest ?? {}, projectId: nextId } });
      if (!after.ok || String(after.store.projectId || "").toLowerCase() !== nextId.toLowerCase()) {
        return { ok: false, mode, reason: "\u5206\u5BB6\u540E\u5730\u56FE\u5B58\u50A8\u6807\u8BC6\u590D\u6838\u5931\u8D25", backupRel: forked.backupRel };
      }
      return { ...forked, ok: true, mode, store: after.store };
    }
    if (mode === "moved") {
      for (const item of known) {
        if (item.mode === "primary") item.mode = "moved_from";
      }
      const existing = known.find((r) => normRootKey(r.root) === curKey);
      if (existing) {
        existing.mode = "primary";
        existing.lastSeenAt = now;
      } else known.push({ root: absRoot, firstSeenAt: now, lastSeenAt: now, mode: "primary" });
    } else {
      const existing = known.find((r) => normRootKey(r.root) === curKey);
      if (existing) {
        existing.mode = "branch";
        existing.lastSeenAt = now;
      } else known.push({ root: absRoot, firstSeenAt: now, lastSeenAt: now, mode: "branch" });
    }
    store2.originAnchor.knownRoots = known;
    const w = writeMapStore(memBase, store2, info);
    if (!w.ok) return { ...w, mode };
    return { ...w, mode };
  });
}
function readOpinions(memBase) {
  const loc = resolveMapPath(memBase, MAP_OPINIONS_REL);
  if (!loc.ok) return { ok: false, reason: loc.reason, opinions: [] };
  const disk = diskState(loc.abs);
  if (disk.state === "missing") return { ok: true, exists: false, abs: loc.abs, opinions: [] };
  if (disk.state !== "present") {
    return { ok: false, exists: true, abs: loc.abs, unreadable: true, corrupt: true, reason: disk.reason, opinions: [] };
  }
  try {
    const parsed = JSON.parse(disk.text);
    const list = Array.isArray(parsed?.opinions) ? parsed.opinions : Array.isArray(parsed) ? parsed : [];
    return { ok: true, exists: true, abs: loc.abs, opinions: list, sha256: disk.sha256 };
  } catch (e) {
    return { ok: false, exists: true, abs: loc.abs, corrupt: true, reason: `\u610F\u89C1\u6682\u5B58 JSON \u635F\u574F\uFF1A${e.message}`, opinions: [] };
  }
}
function writeOpinionsList(memBase, opinions, projectId = "") {
  const loc = resolveMapPath(memBase, MAP_OPINIONS_REL);
  if (!loc.ok) return { ok: false, reason: loc.reason };
  const disk = diskState(loc.abs);
  if (disk.state === "unsafe" || disk.state === "unreadable") {
    return { ok: false, corrupt: true, reason: `${disk.reason}\uFF1B\u539F\u4EF6\u5DF2\u4FDD\u5168\uFF0C\u62D2\u7EDD\u8986\u76D6` };
  }
  if (disk.state === "present") {
    try {
      JSON.parse(disk.text);
    } catch {
      return { ok: false, corrupt: true, reason: "\u78C1\u76D8\u4E0A\u7684\u610F\u89C1\u6682\u5B58\u5DF2\u635F\u574F\uFF0C\u62D2\u7EDD\u8986\u76D6\uFF08\u539F\u4EF6\u4FDD\u5168\uFF09" };
    }
  }
  const payload = {
    schemaVersion: 1,
    projectId: projectId || "",
    updatedAt: stampSec(/* @__PURE__ */ new Date()),
    opinions
  };
  try {
    ensureDir(path19.dirname(loc.abs));
    const w = writeFileAtomic2(loc.abs, JSON.stringify(payload, null, 2) + "\n");
    if (w?.ok !== true) return { ok: false, reason: w?.reason || "\u5199\u5165 opinions.json \u5931\u8D25" };
    return { ok: true, abs: loc.abs, rel: loc.rel, count: opinions.length };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e) };
  }
}
function addOpinion(memBase, info = {}, input = {}) {
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) return { ok: false, reason: "\u610F\u89C1\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A\u3002" };
  if (text.length > 8e3) return { ok: false, reason: "\u5355\u6761\u610F\u89C1\u8D85\u8FC7 8000 \u5B57\u4E0A\u9650\u3002" };
  return locked(memBase, () => {
    const cur = readOpinions(memBase);
    if (!cur.ok) return cur;
    const pid = info?.manifest?.projectId || (info?.projectRoot ? projectOf(info.projectRoot) : "") || "";
    const item = {
      id: `op_${Date.now().toString(36)}_${randomUUID2().slice(0, 6)}`,
      projectId: pid,
      text,
      createdAt: stampSec(/* @__PURE__ */ new Date()),
      sourceSurface: typeof input.sourceSurface === "string" && input.sourceSurface.trim() ? input.sourceSurface.trim() : "tool",
      targetRef: typeof input.targetRef === "string" && input.targetRef.trim() ? normRel(input.targetRef) : null,
      targetCard: typeof input.targetCard === "string" && input.targetCard.trim() ? input.targetCard.trim() : null,
      selectedText: typeof input.selectedText === "string" && input.selectedText.trim() ? input.selectedText.trim().slice(0, 1200) : null,
      page: typeof input.page === "string" && input.page.trim() ? input.page.trim().slice(0, 200) : null,
      sessionId: typeof input.sessionId === "string" && input.sessionId.trim() ? input.sessionId.trim().slice(0, 120) : null,
      returnLocation: typeof input.returnLocation === "string" && input.returnLocation.trim() ? input.returnLocation.trim().slice(0, 300) : null,
      targetVersion: typeof input.targetVersion === "string" && input.targetVersion.trim() ? input.targetVersion.trim().slice(0, 80) : null,
      contextSnippet: typeof input.contextSnippet === "string" && input.contextSnippet.trim() ? input.contextSnippet.trim().slice(0, 600) : null,
      status: "open",
      resolution: null
    };
    const next = [...cur.opinions, item];
    const w = writeOpinionsList(memBase, next, pid);
    if (!w.ok) return w;
    return { ok: true, opinion: item, total: next.length };
  });
}
function resolveOpinion(memBase, info = {}, id, resolution = {}) {
  return locked(memBase, () => {
    const cur = readOpinions(memBase);
    if (!cur.ok) return cur;
    const idx = cur.opinions.findIndex((o) => o.id === id);
    if (idx < 0) return { ok: false, reason: `\u672A\u627E\u5230\u610F\u89C1\uFF1A${id}` };
    const status = resolution.status === "dismissed" ? "dismissed" : "resolved";
    const updated = {
      ...cur.opinions[idx],
      status,
      resolution: {
        answeredAt: stampSec(/* @__PURE__ */ new Date()),
        userReply: typeof resolution.userReply === "string" ? resolution.userReply.trim().slice(0, 4e3) : "",
        actionTaken: typeof resolution.actionTaken === "string" ? resolution.actionTaken.trim().slice(0, 1e3) : "",
        appliedTargets: Array.isArray(resolution.appliedTargets) ? resolution.appliedTargets.map(normRel).filter(Boolean) : [],
        sessionId: typeof resolution.sessionId === "string" ? resolution.sessionId : null
      }
    };
    const next = cur.opinions.slice();
    next[idx] = updated;
    const pid = info?.manifest?.projectId || cur.opinions[idx].projectId || "";
    const w = writeOpinionsList(memBase, next, pid);
    if (!w.ok) return w;
    return { ok: true, opinion: updated };
  });
}
function deleteOpinion(memBase, info = {}, id) {
  return locked(memBase, () => {
    const cur = readOpinions(memBase);
    if (!cur.ok) return cur;
    const next = cur.opinions.filter((o) => o.id !== id);
    if (next.length === cur.opinions.length) return { ok: false, reason: `\u672A\u627E\u5230\u610F\u89C1\uFF1A${id}` };
    const pid = info?.manifest?.projectId || "";
    const w = writeOpinionsList(memBase, next, pid);
    if (!w.ok) return w;
    return { ok: true, deleted: id, remaining: next.length };
  });
}
function findOpenOpinionsFor(memBase, { ref = "", cardKey = "", query = "" } = {}) {
  const cur = readOpinions(memBase);
  if (!cur.ok || !cur.opinions.length) return [];
  const cleanRef = normRel(ref).toLowerCase();
  const cleanCard = String(cardKey || "").trim().toLowerCase();
  const q = String(query || "").trim().toLowerCase();
  return cur.opinions.filter((o) => {
    if (o.status !== "open") return false;
    if (cleanCard && o.targetCard && o.targetCard.toLowerCase() === cleanCard) return true;
    if (cleanRef && o.targetRef && normRel(o.targetRef).toLowerCase() === cleanRef) return true;
    if (cleanCard && o.targetRef && normRel(o.targetRef).toLowerCase().includes(cleanCard)) return true;
    if (q && q.length >= 2) {
      const hay = `${o.text || ""} ${o.selectedText || ""} ${o.targetCard || ""} ${o.targetRef || ""}`.toLowerCase();
      if (hay.includes(q)) return true;
    }
    return false;
  });
}
function appendMapAudit(memBase, entry = {}, opts = {}) {
  if (opts?.isAuditQuery === true || entry?.isAuditMeta === true) {
    return { ok: true, skipped: true, reason: "audit-no-recursion" };
  }
  const loc = resolveMapPath(memBase, MAP_AUDIT_REL);
  if (!loc.ok) return { ok: false, reason: loc.reason };
  const tri = (v) => v === true ? true : v === false ? false : null;
  const record = {
    id: entry.id || `aud_${Date.now().toString(36)}_${randomUUID2().slice(0, 6)}`,
    at: entry.at || stampSec(/* @__PURE__ */ new Date()),
    sessionId: entry.sessionId || null,
    kind: entry.kind || "retrieval_delivery",
    // retrieval_delivery | read_check | curation | outcome_update
    query: typeof entry.query === "string" ? entry.query.slice(0, 400) : "",
    scopes: Array.isArray(entry.scopes) ? entry.scopes : [],
    coverageComplete: entry.coverageComplete !== false,
    gapCount: Number.isFinite(entry.gapCount) ? entry.gapCount : 0,
    hits: Array.isArray(entry.hits) ? entry.hits.slice(0, 20) : [],
    excludedReasons: Array.isArray(entry.excludedReasons) ? entry.excludedReasons.slice(0, 20) : [],
    versions: entry.versions && typeof entry.versions === "object" ? entry.versions : {},
    projectId: typeof entry.projectId === "string" && entry.projectId.trim() ? entry.projectId.trim().slice(0, 64) : null,
    // ★ M95 / M103：构造、选中、投递、采用必须**分别**记录（复验：先记送达后筛掉 = 假阳性）
    constructed: tri(entry.constructed),
    selected: tri(entry.selected),
    model: typeof entry.model === "string" && entry.model.trim() ? entry.model.trim().slice(0, 120) : null,
    visibility: typeof entry.visibility === "string" && entry.visibility.trim() ? entry.visibility.trim().slice(0, 40) : "unknown",
    // M95 / M108：明确区分收录/找回/送达/可见/取读/采用，送达成功与接续成功分开记
    stage: MAP_AUDIT_STAGES.includes(entry.stage) ? entry.stage : "adoption_unknown",
    deliveryOk: entry.deliveryOk === true ? true : entry.deliveryOk === false ? false : null,
    continuationOk: entry.continuationOk === true ? true : entry.continuationOk === false ? false : null,
    adoption: entry.adoption || "unknown",
    // unknown | fetched | cited | verified
    note: typeof entry.note === "string" ? entry.note.slice(0, 500) : ""
  };
  return locked(memBase, () => {
    try {
      ensureDir(path19.dirname(loc.abs));
      let prefix = "";
      try {
        const st = fs17.statSync(loc.abs);
        if (st.size > 0) {
          const fd = fs17.openSync(loc.abs, "r");
          try {
            const buf = Buffer.alloc(1);
            fs17.readSync(fd, buf, 0, 1, st.size - 1);
            if (buf[0] !== 10) prefix = "\n";
          } finally {
            fs17.closeSync(fd);
          }
        }
      } catch {
      }
      fs17.appendFileSync(loc.abs, prefix + JSON.stringify(record) + "\n", "utf8");
      return { ok: true, record, rel: loc.rel, repairedTail: prefix !== "" };
    } catch (e) {
      return { ok: false, reason: String(e?.message || e) };
    }
  });
}
function queryMapAudit(memBase, opts = {}) {
  const loc = resolveMapPath(memBase, MAP_AUDIT_REL);
  if (!loc.ok) return { ok: false, reason: loc.reason, records: [], total: 0, auditTriggered: false };
  const raw = readTextSafe2(loc.abs);
  if (raw === void 0) {
    return { ok: true, rel: loc.rel, records: [], total: 0, returned: 0, badLines: 0, audited: false, auditTriggered: false };
  }
  const limit = Math.max(1, Math.min(200, Number(opts.limit) || 50));
  const targetRef = typeof opts.ref === "string" && opts.ref.trim() ? normRel(opts.ref).toLowerCase() : "";
  const targetSession = typeof opts.sessionId === "string" && opts.sessionId.trim() ? opts.sessionId.trim() : "";
  const targetStage = typeof opts.stage === "string" && opts.stage.trim() ? opts.stage.trim() : "";
  const onlyMismatch = opts.onlyDeliveryMismatch === true;
  const parsed = [];
  let badLines = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === "object") parsed.push(obj);
    } catch {
      badLines++;
    }
  }
  const outcomes = /* @__PURE__ */ new Map();
  for (const r of parsed) {
    if (r.kind === "outcome_update" && r.targetAuditId) {
      const list = outcomes.get(r.targetAuditId);
      if (list) list.push(r);
      else outcomes.set(r.targetAuditId, [r]);
    }
  }
  const merged = parsed.filter((r) => r.kind !== "outcome_update").map((r) => {
    const list = outcomes.get(r.id);
    const upd = list ? list[list.length - 1] : void 0;
    return upd ? {
      ...r,
      continuationOk: upd.continuationOk ?? r.continuationOk,
      adoption: upd.adoption || r.adoption,
      stage: upd.stage || r.stage,
      outcomeNote: upd.note || "",
      outcomeAt: upd.at,
      // ★ 更新只补它自己带的字段，绝不覆盖原记录的独立字段（constructed / selected / model / visibility / deliveryOk）
      outcomeUpdates: list.map((u) => ({
        id: u.id,
        at: u.at,
        continuationOk: u.continuationOk ?? null,
        adoption: u.adoption || "unknown",
        stage: u.stage ?? null,
        note: u.note || ""
      }))
    } : r;
  });
  const filtered = merged.filter((r) => {
    if (targetSession && r.sessionId !== targetSession) return false;
    if (targetStage && r.stage !== targetStage) return false;
    if (onlyMismatch && !(r.deliveryOk === true && r.continuationOk === false)) return false;
    if (targetRef) {
      const hitMatch = (r.hits || []).some((h) => String(h?.ref || h || "").toLowerCase().includes(targetRef));
      const exMatch = (r.excludedReasons || []).some((x) => String(x?.ref || x || "").toLowerCase().includes(targetRef));
      if (!hitMatch && !exMatch && !String(r.query || "").toLowerCase().includes(targetRef)) return false;
    }
    return true;
  });
  const sliced = filtered.slice(-limit).reverse();
  return {
    ok: true,
    rel: loc.rel,
    total: filtered.length,
    returned: sliced.length,
    badLines,
    records: sliced,
    // M104：显式标注本查询不产生新审计
    auditTriggered: false
  };
}
function recordAuditOutcome(memBase, targetAuditId, { continuationOk, adoption, stage, note, sessionId } = {}) {
  if (!targetAuditId) return { ok: false, reason: "\u7F3A\u5C11 targetAuditId" };
  const loc = resolveMapPath(memBase, MAP_AUDIT_REL);
  if (!loc.ok) return { ok: false, reason: loc.reason };
  return locked(memBase, () => {
    const raw = readTextSafe2(loc.abs);
    if (raw === void 0) {
      return { ok: false, reason: `\u672A\u627E\u5230\u5BA1\u8BA1\u8BB0\u5F55\uFF1A${targetAuditId}\uFF08\u5BA1\u8BA1\u6587\u4EF6\u4E0D\u5B58\u5728\uFF09` };
    }
    let found = false;
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        if (obj && obj.id === targetAuditId && obj.kind !== "outcome_update") {
          found = true;
          break;
        }
      } catch {
      }
    }
    if (!found) {
      return { ok: false, reason: `\u672A\u627E\u5230\u5BA1\u8BA1\u8BB0\u5F55\uFF1A${targetAuditId}\uFF08\u4E0D\u5199\u65E0\u76EE\u6807\u7684\u66F4\u65B0\uFF09` };
    }
    const record = {
      id: `aud_out_${Date.now().toString(36)}_${randomUUID2().slice(0, 6)}`,
      at: stampSec(/* @__PURE__ */ new Date()),
      kind: "outcome_update",
      targetAuditId,
      sessionId: sessionId || null,
      continuationOk: continuationOk === true ? true : continuationOk === false ? false : null,
      adoption: adoption || "unknown",
      stage: MAP_AUDIT_STAGES.includes(stage) ? stage : void 0,
      note: typeof note === "string" ? note.slice(0, 500) : ""
    };
    try {
      ensureDir(path19.dirname(loc.abs));
      fs17.appendFileSync(loc.abs, JSON.stringify(record) + "\n", "utf8");
      return { ok: true, record };
    } catch (e) {
      return { ok: false, reason: String(e?.message || e) };
    }
  });
}

// packages/core/src/map-engine.js
import fs23 from "node:fs";
import path27 from "node:path";
import { randomUUID as randomUUID4 } from "node:crypto";

// packages/core/src/continuity-index.js
import fs21 from "node:fs";
import path23 from "node:path";
import { createHash as createHash7 } from "node:crypto";
import { getHeapStatistics } from "node:v8";

// packages/core/src/work-storage.js
import fs18 from "node:fs";
import path20 from "node:path";
import { createHash as createHash5, randomUUID as randomUUID3 } from "node:crypto";
var store = "_work-items";
var validRef = /^[a-f0-9]{32}$/;
var digest = (text) => createHash5("sha256").update(text).digest("hex");
var revOf = (info) => info.manifest?.revision ?? 0;
var project = (info) => info.manifest?.projectId ?? null;
var itemPrefix = (id) => digest(id || "").slice(0, 8);
function check(ok, message, extra = {}) {
  if (!ok) throw Object.assign(new Error(message), { details: extra });
}
function failWork(error) {
  return { ok: false, reason: String(error?.message ?? error), ...error?.details };
}
function optionalText(file) {
  try {
    return fs18.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}
function safeFile(info, rel, auxiliary = false, opts = {}) {
  const base = info.memoryBase;
  const abs = path20.resolve(base, rel);
  check(!info.memoryRootUnsafe && !info.manifestBroken && isUnderReal2(info.projectRoot, base).ok && abs !== path20.resolve(base) && isUnderReal2(base, abs).ok, "\u4E8B\u9879\u6587\u4EF6\u8DEF\u5F84\u8D8A\u754C\u6216\u6E05\u5355\u4E0D\u53EF\u7528\u3002", { unsafePath: true });
  for (let cursor = abs; path20.relative(base, cursor); cursor = path20.dirname(cursor)) {
    try {
      const st = fs18.lstatSync(cursor);
      if (st.isSymbolicLink()) {
        check(false, "\u4E8B\u9879\u6587\u4EF6\u4E0D\u5F97\u901A\u8FC7\u94FE\u63A5\u6216\u5171\u4EAB\u6587\u4EF6\u5BFB\u5740\u3002", { unsafePath: true, readDenied: true });
      }
      if (cursor === abs && !st.isDirectory() && st.nlink > 1) {
        if (opts.allowExternalHardLink !== true) {
          check(false, "\u4E8B\u9879\u6587\u4EF6\u4E0D\u5F97\u901A\u8FC7\u94FE\u63A5\u6216\u5171\u4EAB\u6587\u4EF6\u5BFB\u5740\u3002", { unsafePath: true });
        } else {
          check(Number(st.ino) > 0, "\u65E0\u6CD5\u5224\u5B9A\u786C\u94FE\u63A5\u5F52\u5C5E\uFF08inode \u4E0D\u53EF\u7528\uFF09\uFF0C\u62D2\u7EDD\u8BFB\u53D6\u3002", { unsafePath: true, readDenied: true });
          const aliases2 = memoryAliases(info, abs, st);
          check(
            aliases2.length === 0,
            `\u4E8B\u9879\u6587\u4EF6\u5728\u8BB0\u5FC6\u76EE\u5F55\u5185\u5B58\u5728 ${aliases2.length} \u5904\u522B\u540D\uFF08${aliases2.slice(0, 3).join("\u3001")}\uFF09\uFF0C\u62D2\u7EDD\u8BFB\u53D6\u3002`,
            { unsafePath: true, readDenied: true, aliases: aliases2.slice(0, 5) }
          );
        }
      }
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  if (auxiliary) {
    const real = isUnderReal2(base, abs).real;
    for (const field of [
      "activeRel",
      "journalRel",
      "principlesRel",
      "decisionsRel",
      "lessonsRel",
      "goalsRel",
      "decisionsDir",
      "lessonsDir",
      "goalsDir",
      "logRel"
    ]) {
      if (!info[field]) continue;
      const role = path20.resolve(base, info[field]);
      const actual = isUnderReal2(base, role).real;
      check(
        !isUnder(role, abs) && !isUnder(abs, role) && !(actual && real && (isUnder(actual, real) || isUnder(real, actual))),
        `\u4E8B\u9879\u5B58\u50A8\u4E0E ${field} \u8DEF\u5F84\u51B2\u7A81\u3002`,
        { roleCollision: true }
      );
    }
  }
  return abs;
}
var WORK_READ = Object.freeze({ allowExternalHardLink: true });
var aliasScanCache = /* @__PURE__ */ new Map();
var ALIAS_SCAN_TTL_MS = 2e3;
function inodeKey(st) {
  return `${st.dev}:${st.ino}`;
}
function scanMemoryInodes(base) {
  const byIno = /* @__PURE__ */ new Map();
  const walk = (dir) => {
    let entries;
    try {
      entries = fs18.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const abs = path20.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!e.isFile()) continue;
      let st;
      try {
        st = fs18.lstatSync(abs);
      } catch {
        continue;
      }
      const k = inodeKey(st);
      const list = byIno.get(k);
      if (list) list.push(abs);
      else byIno.set(k, [abs]);
    }
  };
  walk(base);
  return byIno;
}
function memoryAliases(info, abs, st) {
  const base = path20.resolve(info.memoryBase);
  const key = process.platform === "win32" ? base.toLowerCase() : base;
  const now = Date.now();
  let cached = aliasScanCache.get(key);
  if (!cached || now - cached.at > ALIAS_SCAN_TTL_MS) {
    cached = { at: now, byIno: scanMemoryInodes(base) };
    aliasScanCache.set(key, cached);
  }
  const target = path20.resolve(abs);
  return (cached.byIno.get(inodeKey(st)) ?? []).filter((p) => path20.resolve(p) !== target);
}
function checkedBody(info, raw, role, key) {
  const fp = readFingerprint3(raw);
  if (!fp.ok) {
    check(!fp.corrupt && !fp.all, `\u6307\u7EB9\u5F02\u5E38\uFF0C\u4FDD\u7559 ${role} \u539F\u6587\uFF1A${fp.reason}`);
    return raw;
  }
  const projectOk = !project(info) || fp.id.project === project(info) || originCompatAllowsRaw(info, raw).ok === true;
  check(projectOk && fp.id.kind === role && (!key || fp.id.key === key) && verifySeal2(raw, fp).ok, `${role} \u7684\u9879\u76EE\u3001\u8EAB\u4EFD\u6216\u5185\u5BB9\u6307\u7EB9\u4E0D\u5339\u914D\uFF0C\u5DF2\u505C\u6B62\u81EA\u52A8\u5199\u56DE\u3002`);
  return applyFingerprint3(raw, void 0, { strip: true }).text;
}
function fileFor(info, stage, ref, opts = {}) {
  check(["pending", "history"].includes(stage) && typeof ref === "string" && validRef.test(ref), "workRef \u65E0\u6548\uFF0C\u8BF7\u5148 workAction:list\u3002");
  return safeFile(info, `${store}/${stage}/${ref}.md`, true, opts);
}
function listRefs(info, stage, id) {
  check(["pending", "history"].includes(stage), "\u4E8B\u9879\u8BB0\u5F55\u5206\u533A\u65E0\u6548\u3002");
  const dir = safeFile(info, `${store}/${stage}`, true, WORK_READ);
  try {
    const names = fs18.readdirSync(dir);
    const refs = names.filter((n) => /^[a-f0-9]{32}\.md$/.test(n) && (!id || n.startsWith(itemPrefix(id)))).map((n) => n.slice(0, -3)).sort();
    if (stage === "pending" && refs.length > 1) {
      const times = new Map(refs.map((ref) => [ref, fs18.lstatSync(path20.join(dir, `${ref}.md`)).mtimeMs]));
      refs.sort((a, b) => times.get(b) - times.get(a));
    }
    return refs;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return [];
  }
}
function makeRecord(info, data, original, session) {
  const key = JSON.stringify([project(info), data.item ?? data.mode, data.previous ?? null, data.baseHash, original]);
  return {
    ...data,
    v: 1,
    ref: itemPrefix(data.item?.id) + digest(key).slice(0, 24),
    project: project(info),
    created: (/* @__PURE__ */ new Date()).toISOString(),
    session: session ?? null,
    original
  };
}
var boundary = "\n```\n\n## \u539F\u6587\uFF08\u9010\u5B57\uFF1B\u73B0\u573A\u7248\u672C\u4E0E\u8BC1\u636E\u89C1\u4E0A\u65B9\u8BB0\u5F55\uFF09\n\n";
function encode(record) {
  const { original, ...meta } = record;
  const text = "# \u5DE5\u4F5C\u4E8B\u9879 \xB7 " + record.ref + "\n\n```json\n" + JSON.stringify(meta, null, 2) + boundary + original;
  return `<!-- ledger-work:v1 ${digest(text)} -->
${text}`;
}
function loadRecord(info, stage, ref) {
  const raw = optionalText(fileFor(info, stage, ref, WORK_READ));
  if (raw === void 0) return;
  return decode(raw, ref, info);
}
function verifyRecordText(raw, ref, info) {
  try {
    decode(raw, ref, info);
    return true;
  } catch {
    return false;
  }
}
function decode(raw, ref, info) {
  const text = raw.slice(raw.indexOf("\n") + 1);
  const pos = text.indexOf(boundary);
  check(
    raw.startsWith(`<!-- ledger-work:v1 ${digest(text)} -->
`) && pos > 0,
    `\u4E8B\u9879\u539F\u4EF6 ${ref} \u5DF2\u53D8\u5316\u6216\u635F\u574F\uFF1B\u5148\u6838\u5BF9 ${store}/ \u4E0B\u7684 ${ref}.md\u3002`
  );
  const record = JSON.parse(text.slice(text.indexOf("```json\n") + 8, pos));
  record.original = text.slice(pos + boundary.length);
  info ??= { manifest: { projectId: record.project } };
  const sameProject = record.project === project(info);
  const compat = sameProject || (record.project ? originCompatAllowsRaw(info, raw).ok === true : false);
  const effectiveInfo = sameProject ? info : { manifest: { ...info.manifest ?? {}, projectId: record.project } };
  check(record.v === 1 && record.ref === ref && compat && makeRecord(effectiveInfo, record, record.original).ref === ref && encode(record) === raw, `\u4E8B\u9879 ${ref} \u8EAB\u4EFD\u4E0D\u4E00\u81F4\u3002`);
  return record;
}
function savePending(info, record, prior) {
  const file = fileFor(info, "pending", record.ref);
  const current = optionalText(file);
  const text = encode(record);
  if (current === text) return;
  check(current === (prior ? encode(prior) : void 0), "\u5F85\u5408\u5E76\u539F\u4EF6\u5DF2\u6709\u53D8\u5316\uFF0C\u8BF7\u91CD\u8BFB\u3002", { stale: true });
  const saved = writeFileAtomic2(file, text, { mode: 384 });
  check(saved.ok && optionalText(file) === text, `\u5F85\u5408\u5E76\u5199\u5165\u6216\u56DE\u8BFB\u5931\u8D25\uFF1A${saved.reason ?? file}`);
}
function completeRecord(info, record) {
  const from = fileFor(info, "pending", record.ref), to = fileFor(info, "history", record.ref);
  check(optionalText(from) === encode(record), "\u5F85\u5408\u5E76\u539F\u4EF6\u5DF2\u53D8\u5316\uFF0C\u505C\u6B62\u7ED3\u6E05\u3002");
  check(optionalText(to) === void 0, "\u540C\u53F7\u5386\u53F2\u5DF2\u5B58\u5728\uFF0C\u8BF7\u6838\u5BF9\u539F\u4EF6\uFF0C\u4E0D\u8986\u76D6\u3002");
  fs18.mkdirSync(path20.dirname(to), { recursive: true });
  fs18.renameSync(from, to);
  check(loadRecord(info, "history", record.ref), "\u4E8B\u9879\u5386\u53F2\u672A\u80FD\u56DE\u8BFB\uFF0C\u9700\u590D\u6838\u3002");
}
function pendingResult(record, failure) {
  return {
    ...failure,
    ok: false,
    pending: true,
    workRef: record.ref,
    pendingPath: `${store}/pending/${record.ref}.md`,
    hint: "ledger_archive",
    reason: `${failure.reason} \u539F\u59CB\u8FDB\u5C55\u5DF2\u5355\u72EC\u4FDD\u5168\uFF0C\u5F85\u5408\u5E76\u3002\u5148 ledger_archive({workAction:"read",workRef:"${record.ref}"})\uFF0C\u6838\u5BF9\u540E\u7528 merge\u3002`
  };
}

// packages/core/src/continuity-sources.js
import fs20 from "node:fs";
import path22 from "node:path";

// packages/core/src/continuity-session.js
import fs19 from "node:fs";
import os4 from "node:os";
import path21 from "node:path";
import { createHash as createHash6 } from "node:crypto";
var sessionEvidenceDigest = (value) => createHash6("sha256").update(value).digest("hex");
var seqOK = (seq) => Number.isSafeInteger(seq) && seq >= 0;
var sidOK = (sid) => typeof sid === "string" && /^[a-z0-9_-]{1,100}$/i.test(sid) && !secret.test(sid) && redactContinuityText(sid) === sid;
var kinds = /* @__PURE__ */ new Map([["user/message", "\u7528\u6237\u539F\u8BDD"], ["assistant/message", "\u516C\u5F00\u56DE\u590D"], ["tool/result", "\u5DE5\u5177\u56DE\u6267"]]);
var secret = /(?:-----BEGIN [^-]*PRIVATE KEY|\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza|sec_)[\w-]{8,}|(?:password|passwd|passphrase|credentials?|authorization|cookies?|token|secret|api[-_ ]?key|access[-_ ]?key|private[-_ ]?key|pwd|密钥|秘钥|口令|密码|凭据|令牌|私钥)["']?(?:\s*[:=：]|\s+[a-z0-9_.+\/-]{6,}|是)|<\/?(?:think|thinking|reasoning|analysis|system-reminder)\b|\[推理\]|["'](?:reasoning|thinking|encrypted_content)["']\s*:|["']type["']\s*:\s*["'](?:reasoning|thinking)["'])/i;
var excludedTool = /(?:session|ledger_(?:recall|log|search)|secret|credential|password|token|keychain|workspaces_|connector|clipboard|browser_|terminal_read|cua_run_code)/i;
var testCounters = ["tests", "pass", "fail", "cancelled", "skipped", "todo"];
var receipt = new RegExp(`^(?:# (?:${testCounters.join("|")}) \\d{1,7}|\\[exit code: -?\\d{1,10}\\]|PASS|FAIL|\\d{1,7} (?:passed|failed))$`, "i");
function owned(root, session) {
  if (!root) return false;
  const header = session?.header;
  return sidOK(header?.id) && typeof header.cwd === "string" && path21.isAbsolute(header.cwd) && !path21.relative(root, header.cwd) && (session.id == null || session.id === header.id);
}
function visible(node) {
  return node != null && !node.hidden && !node.private && !node.internal && !node.sensitive && !node.noStore && node.visible !== false && node.public !== false && (node.visibility == null || ["public", "visible"].includes(node.visibility)) && (node.channel == null || ["final", "commentary", "public"].includes(node.channel));
}
function publicText(event, sid, onSensitive) {
  if (!kinds.has(event?.type) || !seqOK(event.seq) || !visible(event)) return;
  const d = event.data;
  if (!visible(d)) return;
  const msg = d.message ?? d;
  if (!visible(msg)) return;
  const role = event.type.split("/")[0];
  for (const node of [event, d, msg]) {
    if (node.sessionId != null && node.sessionId !== sid) return;
    if (node.role != null && node.role !== role) return;
  }
  if (role === "user" && (d.source ?? msg.source)?.kind !== "user") return;
  if (role === "tool" && [d.name, d.toolName, msg.name, msg.toolName].some((tool) => typeof tool === "string" && excludedTool.test(tool))) return;
  const content = msg.content;
  const text = Array.isArray(content) ? content.filter((b) => b?.type === "text" && visible(b) && typeof b.text === "string").map((b) => b.text).join("\n") : typeof content === "string" ? content : "";
  if (!text.trim()) return;
  if (secret.test(text) || redactContinuityText(text) !== text) {
    onSensitive?.();
    return;
  }
  return text;
}
var eventTime = (time) => seqOK(time) && time && time <= 864e13 ? ` ${new Date(time).toISOString()}` : "";
function document(sid, seq, title, text) {
  const ref = `session:${sid}#${seq}`;
  const endLine = Math.max(1, (text.match(/\r\n?|\n/g)?.length ?? 0) + (/[\r\n]$/.test(text) ? 0 : 1));
  return {
    scope: "sessions",
    ref,
    title,
    text,
    startLine: 1,
    endLine,
    version: sessionEvidenceDigest(`${ref}\0${title}\0${text}`)
  };
}
function permitted(info, level) {
  const raw = info?.manifest?.logLevels;
  return !!info?.manifest?.logDir && !!info.logRel && info.logLevels?.[level] === true && (Array.isArray(raw) ? raw.includes(level) : raw?.[level] === true);
}
function evidenceDir(root, info, create) {
  const home = process.env.DSH_HOME || path21.join(os4.homedir(), ".dsh");
  if (!path21.isAbsolute(home) || /(?:^|[\\/])(?:sessions|storages)(?:[\\/]|$)/i.test(home)) throw new Error("unsafe home");
  const id = sessionEvidenceDigest(JSON.stringify([root, info.manifest.projectId, info.memoryRoot, info.activeRel]));
  let dir = path21.resolve(home);
  const rel = path21.relative(root, dir);
  if (!rel || !(rel.startsWith(`..${path21.sep}`) || rel === ".." || path21.isAbsolute(rel))) throw new Error("project-local home");
  for (const child of ["", "plugin-data", "dsh-ledger-memory", "continuity-evidence", id]) {
    dir = path21.join(dir, child);
    if (!path21.relative(dir, root)) throw new Error("project-local storage");
    let stat2 = fs19.lstatSync(dir, { throwIfNoEntry: false });
    if (!stat2 && !create) return;
    if (!stat2 && child) {
      try {
        fs19.mkdirSync(dir, { mode: 448 });
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
      stat2 = fs19.lstatSync(dir);
    }
    if (!stat2?.isDirectory() || path21.relative(dir, fs19.realpathSync.native(dir))) throw new Error("unsafe evidence path");
  }
  return dir;
}
function evidenceFileName(dir, sid, seq) {
  return sessionEvidenceDigest(`${path21.basename(dir)}:${sid}:${seq}`) + ".json";
}
function appendEvidence(root, info, docs2, gaps) {
  if (!permitted(info, "L3") && !permitted(info, "L4")) return;
  let skipped = 0;
  try {
    const dir = evidenceDir(root, info, false);
    if (!dir) return;
    for (const basename of fs19.readdirSync(dir).sort()) {
      if (!/^[a-f0-9]{64}\.json$/.test(basename)) continue;
      try {
        const file = path21.join(dir, basename), stat2 = fs19.lstatSync(file, { bigint: true });
        if (!stat2.isFile() || stat2.nlink !== 1n || stat2.size > 2048) {
          skipped++;
          continue;
        }
        const { sid, seq, level, time, lines, error, branch = "unknown" } = JSON.parse(readVerified(file, file, stat2).raw);
        if (!sidOK(sid) || !seqOK(seq) || !seqOK(time) || !["L3", "L4"].includes(level) || typeof branch !== "string" || !/^[\p{L}\p{N}_./:-]{1,160}$/u.test(branch) || secret.test(branch) || redactContinuityText(branch) !== branch || basename !== evidenceFileName(dir, sid, seq) || !Array.isArray(lines) || lines.length > 8 || !lines.every((line) => typeof line === "string" && receipt.test(line))) {
          skipped++;
          continue;
        }
        if (!permitted(info, level) || docs2.has(`session:${sid}#${seq}`)) continue;
        const at = eventTime(time);
        const title = level === "L4" ? "\u5386\u53F2\u7528\u6237\u7EA0\u6B63\u7EBF\u7D22\uFF08\u4EC5\u5730\u5740\uFF09" : "\u5386\u53F2\u5DE5\u5177\u56DE\u6267\uFF08\u7247\u6BB5\uFF0C\u9700\u590D\u9A8C\uFF09";
        const tag = sid.replace(/^session-/, "").slice(0, 4).toLowerCase();
        const text = level === "L4" ? `\u8BF7\u6309 ${tag} \u548C\u65F6\u95F4\u6838\u5BF9\u9879\u76EE L4 \u7528\u6237\u539F\u8BDD\u3002` : [error === true ? "\u5DE5\u5177\u62A5\u544A\u5931\u8D25\u3002" : "\u5DE5\u5177\u7ED3\u679C\u7247\u6BB5\uFF0C\u4E0D\u4EE3\u8868\u6574\u4F53\u9A8C\u6536\u901A\u8FC7\u3002", ...lines].join("\n");
        const item = document(sid, seq, `${title}${at} \xB7 ${branch}`, text);
        item.branch = branch;
        docs2.set(item.ref, item);
      } catch {
        skipped++;
      }
    }
  } catch {
    skipped++;
  }
  if (skipped) gaps.push(`${skipped} \u5904\u672C\u5730\u4FDD\u5168\u8BB0\u5F55\u4E0D\u53EF\u8BFB\u6216\u6821\u9A8C\u5931\u8D25\u3002`);
}
function collectVisibleEvents(root, info, session, query) {
  const docs2 = /* @__PURE__ */ new Map(), gaps = ["\u8DE8\u4F1A\u8BDD\u672A\u5B8C\u6574\u8986\u76D6\uFF1A\u53EA\u6838\u5BF9\u5F53\u524D\u5BBF\u4E3B\u4F1A\u8BDD\u7684\u516C\u5F00\u4E8B\u4EF6\u548C\u672C\u9879\u76EE\u83B7\u51C6\u4FDD\u5168\u7684\u5730\u5740\u6216\u7247\u6BB5\uFF1B\u672A\u904D\u5386\u5176\u4ED6\u4F1A\u8BDD\u3002"];
  const result = () => ({ docs: [...docs2.values()], gaps, complete: false });
  try {
    if (!owned(root, session)) {
      gaps.push("\u672A\u786E\u8BA4\u4F1A\u8BDD\u5DE5\u4F5C\u76EE\u5F55\u4E0E\u72EC\u7ACB\u9879\u76EE\u6839\u4E00\u81F4\uFF0C\u672A\u8BFB\u53D6\u4F1A\u8BDD\u3002");
      return result();
    }
    const sid = session.header.id;
    let omitted = 0, filtered = 0;
    const add = (seq, source) => {
      try {
        if (!seqOK(seq)) {
          omitted++;
          return;
        }
        const event = typeof session.eventAt === "function" ? session.eventAt(seq) : source;
        if (!event || event.seq !== seq) {
          omitted++;
          return;
        }
        const text = publicText(event, sid, () => {
          filtered++;
        });
        if (!text) return;
        const item = document(sid, seq, kinds.get(event.type) + eventTime(event.time), text);
        docs2.set(item.ref, item);
      } catch {
        omitted++;
      }
    };
    const log = session.log;
    if (Array.isArray(log)) {
      for (const e of log) if (kinds.has(e?.type) && visible(e)) add(e.seq, e);
    } else if (Array.isArray(session.surface?.nodes)) {
      for (const seq of session.surface.nodes) add(seq);
      gaps.push("\u4EC5\u5F53\u524D\u53EF\u89C1\u8282\u70B9\uFF0C\u672A\u6838\u9A8C\u66F4\u65E9\u7684\u4F1A\u8BDD\u4E8B\u4EF6\u3002");
    } else {
      const match = typeof query === "string" && /^session:([\w-]+)#(\d+)$/.exec(query);
      if (match && match[1] === sid) add(Number(match[2]));
      gaps.push("\u5BBF\u4E3B\u672A\u63D0\u4F9B\u4E8B\u4EF6\u76EE\u5F55\uFF0C\u4EC5\u53EF\u6309\u5F53\u524D\u4F1A\u8BDD\u5730\u5740\u56DE\u67E5\u3002");
    }
    if (omitted) gaps.push(`${omitted} \u4E2A\u4E8B\u4EF6\u4E0D\u53EF\u8BFB\u53D6\u6216\u5730\u5740\u4E0D\u7B26\u3002`);
    if (filtered) gaps.push(`${filtered} \u6761\u7591\u4F3C\u542B\u654F\u611F\u5185\u5BB9\u7684\u6D88\u606F\u5DF2\u6574\u6761\u6392\u9664\u3002`);
    appendEvidence(root, info, docs2, gaps);
  } catch {
    gaps.push("\u5BBF\u4E3B\u4F1A\u8BDD\u63A5\u53E3\u4E0D\u53EF\u7528\uFF0C\u672A\u6838\u5B9E\u5168\u90E8\u4E8B\u4EF6\u3002");
  }
  return result();
}

// packages/core/src/continuity-sources.js
var docs = /\.(?:md|mdx|markdown|rst|adoc|asciidoc|txt)$/i;
var code = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|html?|css|scss|sass|less|pyi?|rb|php|lua|go|rs|[ch]|[ch](?:pp|xx|h)|cc|cs|fsx?|vb|java|kt[s]?|swift|scala|dart|exs?|erl|hrl|hs|clj|sql|sh|bash|zsh|ps1|psm1|cmd|bat|r|jl|zig|sol|proto|graphql|gql|gradle|cmake)$/i;
var config = /^(?:package\.json|(?:ts|js)config(?:\.[\w-]+)?\.json|(?:eslint|prettier|babel|jest|vitest|vite|webpack|rollup|postcss|tailwind)\.config\.json|pnpm-workspace\.yaml|pyproject\.toml|cargo\.toml|go\.(?:mod|work)|pom\.xml|[\w.-]+\.(?:csproj|fsproj|vbproj)|requirements(?:-dev)?\.txt|cmakelists\.txt|makefile|dockerfile|gemfile)$/i;
var generated = /^(?:node_modules|bower_components|vendor|third[_-]?party|dist|build|out|bin|obj|target|coverage|__pycache__|__snapshots__|venv|env|cache|logs?|test-results|playwright-report|artifacts?|generated|releases?|packages-cache|temp|tmp|sessions|storages|plugin-data|backups?|备份|临时|产物|生成物)$/i;
var sensitive = /(?:secret|credentials?|password|passwd|passphrase|private|api[-_ .]?key|access[-_ .]?key|token|session[-_ .]?key|cookies?|keystore|keychain|id[_-](?:rsa|ed25519|ecdsa|dsa)|(?:^|[_. -])(?:auth|oauth|keys?|pwd|certs?|ssh|local|env|vault|sensitive)(?:[_. -]|$)|密钥|密码|凭据|令牌|口令|私钥|敏感)/i;
var temporary = /(?:^[.~#]|[\x00-\x1f\\:]|^_*(?:tmp|temp|bak|backup|cache|临时|备份)(?:$|[-_. ])|(?:^|[_. -])(?:bak|tmp|temp|old|orig|copy|backup|min|bundle|compiled|generated|designer)(?:\.|$)|\.g\.cs$|\(\d+\)(?:\.|$)|-ledger-memory$)/i;
var projectMarker = /^(?:\.git|\.ledger-memory\.json|\.dsh-ledger\.json)$/i;
function isSensitiveSourceName(name) {
  return typeof name !== "string" || sensitive.test(name) || /\.(?:pem|key|p12|pfx|jks|kdbx|crt|cer|der|keystore)$/i.test(name) || redactContinuityText(name) !== name;
}
function rootOf(info) {
  const root = info?.projectRoot;
  if (typeof root !== "string" || !path22.isAbsolute(root) || info.isContainer || info.manifestBroken || info.memoryRootUnsafe || info.unsafePaths?.length || !(info.activeRel || info.manifest?.active || info.isGitRepo)) return;
  const abs = path22.resolve(root);
  if (abs === path22.parse(abs).root || /(?:^|[\\/])(?:sessions|storages|\.dsh)(?:[\\/]|$)/i.test(abs)) return;
  try {
    if (fs20.lstatSync(abs).isDirectory() && !path22.relative(abs, fs20.realpathSync.native(abs))) return abs;
  } catch {
  }
}
function memoryPaths(info, root) {
  const paths = /* @__PURE__ */ new Set();
  const base = path22.resolve(root, info.memoryBase || info.memoryRoot || info.manifest?.memoryRoot || ".");
  const add = (rel) => {
    if (typeof rel === "string" && rel) paths.add(path22.resolve(base, rel).toLowerCase());
  };
  if (path22.relative(root, base)) add(".");
  else {
    for (const key of [
      "activeRel",
      "decisionsRel",
      "principlesRel",
      "goalsRel",
      "lessonsRel",
      "journalRel",
      "decisionsDir",
      "goalsDir",
      "lessonsDir",
      "logRel",
      "archiveRel",
      "handoffRel"
    ]) add(info[key]);
    for (const key of [
      "active",
      "decisions",
      "principles",
      "goals",
      "lessons",
      "journal",
      "decisionsDir",
      "goalsDir",
      "lessonsDir",
      "logDir",
      "archiveDir",
      "handoffDir"
    ]) add(info.manifest?.[key]);
    for (const rel of ["extensions", "capsules", "_stash", "_handoff", "_work-items", "_ledger-log", "_ledger-archive", "STATE.md"]) add(rel);
  }
  return paths;
}
function metadata(file, limit) {
  const stat2 = fs20.lstatSync(file, { bigint: true });
  if (!stat2.isFile() || stat2.nlink !== 1n || stat2.size > limit) throw new Error("unexpected metadata");
  return readVerified(file, file, stat2).raw.replace(/^\uFEFF/, "");
}
function branchOf(root, info, gaps) {
  if (!info.isGitRepo) return "";
  try {
    const git = path22.join(root, ".git");
    if (fs20.lstatSync(git).isDirectory()) {
      const head = metadata(path22.join(git, "HEAD"), 1024).trim();
      const branch = /^ref: refs\/heads\/([^\s\x00-\x1f]+)$/.exec(head)?.[1];
      if (branch && branch.length <= 160 && !isSensitiveSourceName(branch)) return branch;
      if (/^(?:[\da-f]{40}|[\da-f]{64})$/i.test(head)) return `detached:${head}`;
    }
  } catch {
  }
  gaps.push("\u4EC5\u5F53\u524D\u9879\u76EE\u5DE5\u4F5C\u6811\uFF1B\u672C\u5730 HEAD \u4E0D\u53EF\u786E\u8BA4\uFF0C\u5206\u652F\u672A\u77E5\u3002");
  return "";
}
function ignores(dir, entries, inherited) {
  if (!entries.some((e) => e.name === ".gitignore")) return inherited;
  const rules = metadata(path22.join(dir, ".gitignore"), 256 * 1024).split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !/^[#!]/.test(s)).map((s) => s.replace(/\/$/, "")).filter(Boolean);
  return [...inherited, (abs, name) => {
    const rel = path22.relative(dir, abs).split(path22.sep).join("/");
    return rules.some((glob) => path22.matchesGlob(glob.includes("/") ? rel : name, glob.replace(/^\//, "")));
  }];
}
function collectProjectSources(info, scopes) {
  const files = [], gaps = [];
  const wanted = new Set(Array.isArray(scopes) ? scopes : []);
  if (!wanted.has("docs") && !wanted.has("code")) return { files, gaps, branch: "" };
  const root = rootOf(info);
  if (!root) return { files, gaps: ["\u4E0D\u662F\u53EF\u786E\u8BA4\u7684\u72EC\u7ACB\u9879\u76EE\u6216\u9879\u76EE\u8DEF\u5F84\u4E0D\u5B89\u5168\uFF0C\u672A\u626B\u63CF\u5DE5\u7A0B\u3002"], branch: "" };
  const memory = memoryPaths(info, root);
  const branch = branchOf(root, info, gaps);
  const pending = [{ dir: root, rules: [] }];
  let unavailable = 0, linked = 0, nested = 0;
  while (pending.length) {
    const { dir, rules } = pending.pop();
    try {
      if (!fs20.lstatSync(dir).isDirectory() || path22.relative(dir, fs20.realpathSync.native(dir))) {
        linked++;
        continue;
      }
      const entries = fs20.readdirSync(dir, { withFileTypes: true });
      if (dir !== root && entries.some((e) => projectMarker.test(e.name))) {
        nested++;
        continue;
      }
      const ignore = ignores(dir, entries, rules);
      for (const entry of entries) {
        const name = entry.name;
        if (generated.test(name) || isSensitiveSourceName(name) || temporary.test(name)) continue;
        const abs = path22.join(dir, name);
        if (memory.has(abs.toLowerCase()) || ignore.some((test) => test(abs, name))) continue;
        if (entry.isSymbolicLink()) {
          linked++;
          continue;
        }
        if (entry.isDirectory()) {
          pending.push({ dir: abs, rules: ignore });
          continue;
        }
        const scope = config.test(name) || code.test(name) ? "code" : docs.test(name) ? "docs" : null;
        if (!wanted.has(scope) || !scope || !entry.isFile()) continue;
        try {
          const stat2 = fs20.lstatSync(abs);
          if (!stat2.isFile() || stat2.nlink !== 1) {
            linked++;
            continue;
          }
          fs20.accessSync(abs, fs20.constants.R_OK);
          files.push({ scope, abs, ref: path22.relative(root, abs).split(path22.sep).join("/") });
        } catch {
          unavailable++;
        }
      }
    } catch {
      unavailable++;
    }
  }
  if (unavailable) gaps.push(`\u6709 ${unavailable} \u5904\u6587\u4EF6\u3001\u76EE\u5F55\u6216\u6392\u9664\u89C4\u5219\u4E0D\u53EF\u8BFB\uFF0C\u672A\u5B8C\u6574\u626B\u63CF\u3002`);
  if (linked || nested) gaps.push(`\u5DF2\u9694\u79BB ${linked} \u5904\u94FE\u63A5\u3001${nested} \u4E2A\u5D4C\u5957\u9879\u76EE\uFF0C\u672A\u6838\u9A8C\u5176\u5185\u5BB9\u3002`);
  files.sort((a, b) => a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0);
  return { files, gaps, branch };
}
function collectSessionSources(info, agent, query) {
  return collectVisibleEvents(rootOf(info), info, agent?.session, query);
}

// packages/core/src/continuity-index.js
var CONTINUITY_SCOPES = Object.freeze([
  "decisions",
  "lessons",
  "goals",
  "archive",
  "stash",
  "ledger",
  "journal",
  "principles",
  "state",
  "extensions",
  "handoff",
  "logs",
  "capsules"
]);
var external = ["docs", "code"];
var textFile = /\.(?:md|markdown|txt|text|rst|org|log|jsonl?|ndjson|ya?ml|csv|tsv)$/i;
var artifact = /^(?:\.|~|node_modules$|coverage$|dist$|build$|board-validation-|_?(?:backups?|bak|tmp|temp|arch|recover|cache|备份|临时)(?:[._-]|$))|\.(?:bak|backup|tmp|temp|old|orig|swp|stdout|stderr)(?:\.|$)|~$|^summary\.json$/i;
var privatePath = /(?:^|[._ -])(?:env|secrets?|credentials?|passwords?|passwd|private[-_]?keys?|api[-_]?keys?|tokens?|cookies?|id_(?:rsa|ed25519|ecdsa)|keychain|keystore|auth|kubeconfig|npmrc|netrc|htpasswd|sessions|storages|密码|密钥|凭据)(?:$|[._ -])|\.(?:pem|key|p12|pfx|jks|kdbx|der|crt|cer|pub|gpg|asc|ppk)$/i;
var workReceiptPath = /^_work-items\/(?:pending|history)\/([a-f0-9]{32})\.md$/;
var memoryMetadata = /^(?:(?:INDEX|README|SECURITY)\.(?:md|markdown|txt)|registry\.json)$/i;
var markers = [".git", ".dsh-ledger.json", ".ledger-memory.json"];
var stat = (abs) => fs21.lstatSync(abs, { bigint: true });
var slash = (s) => s.replaceAll("\\", "/");
var compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function safeRef(input) {
  assertFile(typeof input === "string" && !/[\x00-\x1f:]/.test(input), "unsafe-path");
  const ref = slash(input).replace(/^(?:\.\/)+/, "").replace(/\/+$/, "");
  for (const name of ref.split("/")) {
    assertFile(name && !/[. ]$/.test(name) && !artifact.test(name) && !privatePath.test(name), "excluded-path");
    assertFile(!/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name), "reserved-path");
  }
  return ref;
}
function makeInventory(info) {
  assertFile(path23.isAbsolute(info.projectRoot) && path23.isAbsolute(info.memoryBase) && !info.memoryRootUnsafe && !info.manifestBroken, "unsafe-root");
  const project2 = path23.resolve(info.projectRoot), memory = path23.resolve(info.memoryBase);
  const real = fs21.realpathSync.native(project2);
  const privateRoot = /(?:^|[\\/])(?:\.dsh|sessions|storages)(?:[\\/]|$)/i;
  assertFile(project2 !== path23.parse(project2).root && isUnder(project2, memory) && !privateRoot.test(memory) && !privateRoot.test(real), "unsafe-root");
  const dirs = /* @__PURE__ */ new Map();
  function checkDir(abs) {
    if (dirs.has(abs)) return;
    assertFile(isUnder(project2, abs), "unsafe-path");
    if (abs !== project2) {
      checkDir(path23.dirname(abs));
      const st = stat(abs);
      assertFile(st.isDirectory() && !st.isSymbolicLink(), "unsafe-directory");
      for (const marker2 of markers) {
        if (abs === memory && marker2 !== ".git") continue;
        assertFile(!fs21.lstatSync(path23.join(abs, marker2), { throwIfNoEntry: false }), "nested-project");
      }
      dirs.set(abs, fileStamp(st));
    } else {
      assertFile(fs21.lstatSync(abs).isDirectory(), "unsafe-root");
      dirs.set(abs, null);
    }
  }
  checkDir(memory);
  return { project: project2, memory, real, checkDir, dirs };
}
function getContinuityIndex(info, opts = {}) {
  const explicit = Array.isArray(opts.scopes) && opts.scopes.length > 0;
  const requested = new Set(explicit ? opts.scopes : [...CONTINUITY_SCOPES, ...opts.external ? external : []]);
  const selected = [...CONTINUITY_SCOPES, ...external].filter((s) => requested.has(s));
  const scopes = Object.fromEntries(selected.map((s) => [s, { complete: true, files: 0, segments: 0, gaps: 0 }]));
  const coverage = { complete: true, scopes, files: 0, segments: 0, bytes: 0, cacheHits: 0, redacted: 0, gaps: [], gapCount: 0 };
  const docs2 = [], files = /* @__PURE__ */ new Map();
  const version = createHash7("sha256");
  const addVersion = (value) => version.update(JSON.stringify(value) + "\n");
  const finish = () => {
    addVersion([coverage.gapCount, coverage.gaps]);
    return { docs: docs2, coverage, version: version.digest("hex") };
  };
  function gap(which, reason) {
    const affected = which.filter((s) => Object.hasOwn(scopes, s));
    if (!affected.length && which.length) return;
    for (const s of affected) {
      scopes[s].complete = false;
      scopes[s].gaps++;
    }
    coverage.complete = false;
    coverage.gapCount++;
    if (coverage.gaps.length < 80) coverage.gaps.push(`${affected.join("/") || "index"}: ${redactContinuityText(reason).slice(0, 320)}`);
  }
  const issue = (which, err, ref) => gap(which, `${ref ? ref + ": " : ""}${err?.code || "read-failed"}`);
  if (selected.length !== requested.size) gap([], "unknown-scope");
  let tree;
  try {
    tree = makeInventory(info);
  } catch (e) {
    issue(selected, e);
    return finish();
  }
  const { memory, project: project2, real, dirs, checkDir } = tree;
  const projectId = info.manifest?.projectId;
  addVersion([real, memory, projectId, selected]);
  const want = (scope) => selected.includes(scope);
  let bytes = 0, segments = 0;
  const listed = /* @__PURE__ */ new Map();
  function progress(phase, scope) {
    try {
      opts.onProgress?.({ phase, scope, files: files.size, segments, bytes });
    } catch {
    }
  }
  const heap = getHeapStatistics();
  const budget = Math.min(1024 ** 3, Math.max(0, (heap.heap_size_limit - heap.used_heap_size) / 3));
  let consumed = 0;
  const normPath = (p) => process.platform === "win32" ? path23.resolve(p).toLowerCase() : path23.resolve(p);
  let projectLinks;
  function linksInProject() {
    if (projectLinks) return projectLinks;
    const found = /* @__PURE__ */ new Map(), seenDirs = /* @__PURE__ */ new Set(), queue = [project2];
    const fail2 = (e) => {
      throw Object.assign(new Error("hardlink-scan-failed"), { code: "hardlink-scan-failed", cause: e });
    };
    const gone = (e) => e?.code === "ENOENT";
    for (let i = 0; i < queue.length; i++) {
      let entries;
      try {
        entries = fs21.readdirSync(queue[i], { withFileTypes: true });
      } catch (e) {
        if (gone(e)) continue;
        fail2(e);
      }
      for (const ent of entries) {
        const abs = path23.join(queue[i], ent.name);
        let st;
        try {
          st = stat(abs);
        } catch (e) {
          if (gone(e)) continue;
          fail2(e);
        }
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) {
          const id2 = `${st.dev}:${st.ino}`;
          if (!seenDirs.has(id2)) {
            seenDirs.add(id2);
            queue.push(abs);
          }
          continue;
        }
        if (!st.isFile() || st.nlink < 2n) continue;
        const id = `${st.dev}:${st.ino}`, list = found.get(id);
        if (list) list.push(normPath(abs));
        else found.set(id, [normPath(abs)]);
      }
    }
    projectLinks = found;
    return found;
  }
  function locate2(base, ref, supplied, internal = true) {
    const abs = path23.resolve(base, ref);
    assertFile(abs !== base && isUnder(base, abs), "unsafe-path");
    if (supplied !== void 0) {
      assertFile(typeof supplied === "string" && path23.isAbsolute(supplied) && path23.relative(abs, supplied) === "", "path-mismatch");
      assertFile(memory === project2 || !isUnder(memory, abs), "memory-alias");
    }
    checkDir(path23.dirname(abs));
    const st = stat(abs);
    assertFile(st.isFile(), "not-regular-file");
    const hardlinked = st.nlink > 1n;
    if (hardlinked) {
      assertFile(internal && isUnder(memory, abs), "hardlink-excluded");
      const paths = linksInProject().get(`${st.dev}:${st.ino}`) ?? [];
      assertFile(paths.includes(normPath(abs)) && !paths.some((p) => p !== normPath(abs)), "hardlink-excluded");
    }
    return { abs, st, realFile: path23.resolve(real, path23.relative(project2, abs)), hardlinked };
  }
  function file(scope, input, optional2 = false, supplied) {
    if (!want(scope) || input == null) return;
    let ref;
    try {
      ref = safeRef(input);
      const outside = external.includes(scope);
      if (outside) {
        assertFile(supplied != null, "missing-path");
        assertFile(!ref.split("/").some(isSensitiveSourceName), "sensitive-name");
      }
      const { abs, st, realFile, hardlinked } = locate2(outside ? project2 : memory, ref, supplied, !outside);
      if (files.has(abs)) {
        assertFile(files.get(abs).scope === scope, "role-collision");
        return;
      }
      const stamp = fileStamp(st), size = Number(st.size);
      assertFile(size <= budget - consumed, "memory-limit");
      const key = JSON.stringify([real, projectId, abs, scope, ref]);
      const { value, hit } = cachedFile(key, stamp, () => {
        const { raw, version: version2 } = readVerified(abs, realFile, st, hardlinked);
        const work = workReceiptPath.exec(ref);
        if (!outside && work) assertFile(verifyRecordText(raw, work[1], info), "invalid-receipt");
        else if (!outside && projectId && /(?:dsh|ledger)-fp-(?:front|link)|<!--(?:dsh|ledger)-id:|<!--\s*(?:dsh-ledger|ledger-memory)-fp:/.test(raw.slice(0, 4096))) {
          const fp = readFingerprint3(raw);
          assertFile(fp.ok ? fp.id.project === projectId : !fp.all && !fp.corrupt, "foreign-or-invalid-identity");
        }
        const meta = { scope, ref, version: version2, stamp, size, mtimeMs: Number(st.mtimeNs) / 1e6, historical: scope === "archive" };
        if (hardlinked) meta.hardlinked = true;
        return { ...segmentFile(raw, meta), version: version2 };
      }, opts.cache !== false && !opts.directScopes?.has(scope));
      consumed += value.cost + 1024;
      bytes += size;
      segments += value.parts.length;
      files.set(abs, { scope, ref, stamp, size, value, hit });
      if (files.size % 128 === 0) progress("index", scope);
    } catch (e) {
      if (!optional2 || e.code !== "ENOENT") issue([scope], e, ref);
    }
  }
  function walk(which, input, optional2 = false, kind = "") {
    if (!which.some(want) || input == null) return;
    let root;
    try {
      root = safeRef(input);
    } catch (e) {
      issue(which, e);
      return;
    }
    const queue = [root];
    for (let i = 0; i < queue.length; i++) {
      const dir = queue[i];
      try {
        const abs = path23.resolve(memory, dir);
        checkDir(abs);
        listed.set(abs, which);
        const entries = fs21.readdirSync(abs, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name));
        for (const ent of entries) {
          const name = ent.name, ref = `${dir}/${name}`;
          if (artifact.test(name) || privatePath.test(name) || memoryMetadata.test(name)) continue;
          if (ent.isSymbolicLink()) {
            gap(which, "link-excluded");
            continue;
          }
          if (ent.isDirectory()) {
            if (kind !== "work" && !(kind === "logs" && !want("capsules") && /^capsules$/i.test(name))) queue.push(ref);
            continue;
          }
          if (!ent.isFile() || !textFile.test(name) || kind === "work" && !workReceiptPath.test(ref)) continue;
          const scope = kind === "logs" ? /(?:^|\/)capsules\//i.test(ref.slice(root.length + 1)) ? "capsules" : "logs" : which[0];
          if (opts.automatic && scope === "logs" && info.logLevels?.[/^(L[0-4])-/.exec(name)?.[1]] !== true) continue;
          if (opts.automatic && scope === "capsules" && !info.logLevels?.L4) continue;
          file(scope, ref);
        }
      } catch (e) {
        if (!optional2 || i !== 0 || e.code !== "ENOENT") issue(which, e, dir);
      }
    }
  }
  let registry;
  function extensions() {
    if (!want("extensions")) return;
    const ref = "extensions/registry.json";
    try {
      const { abs, st, realFile, hardlinked } = locate2(memory, ref);
      assertFile(st.size <= budget, "memory-limit");
      const { raw, version: version2 } = readVerified(abs, realFile, st, hardlinked);
      const rows = JSON.parse(raw.replace(/^\uFEFF/, "")).extensions;
      assertFile(Array.isArray(rows), "invalid-registry");
      registry = { abs, stamp: fileStamp(st) };
      addVersion([ref, version2]);
      for (const row of rows) {
        if (typeof row?.id !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(row.id)) {
          gap(["extensions"], "invalid-id");
          continue;
        }
        if (opts.automatic && row.inject !== true) continue;
        const base = `extensions/${row.id}`;
        const single = { active: "LEDGER.md", journal: "JOURNAL.md", plain: "content.md" };
        if (Object.hasOwn(single, row.mode)) file("extensions", `${base}/${single[row.mode]}`);
        else if (["decisions", "goals", "lessons"].includes(row.mode)) walk(["extensions"], `${base}/cards`);
        else gap(["extensions"], `unsupported-mode: ${row.id}`);
      }
    } catch (e) {
      if (e.code !== "ENOENT") issue(["extensions"], e, ref);
    }
  }
  const location = (prop, field, fallback) => prop in info ? info[prop] : info.manifest?.[field] ?? fallback;
  for (const { field } of info.unsafePaths ?? []) {
    const scope = field === "active" ? "ledger" : String(field).replace(/Dir$/, "");
    gap(scope === "log" ? ["logs", "capsules"] : [scope], "unsafe-manifest-path");
  }
  progress("start");
  for (const scope of ["decisions", "lessons", "goals", "ledger", "journal", "principles", "state"]) {
    const field = scope === "ledger" ? "active" : scope;
    const singleton = location(`${field}Rel`, field);
    const cards = ["decisions", "lessons", "goals"].includes(scope);
    const dir = cards && location(`${field}Dir`, `${field}Dir`);
    const rejected = info.unsafePaths?.some((p) => p.field === field);
    if (!rejected) file(dir ? "archive" : scope, singleton ?? `${scope.toUpperCase()}.md`, !singleton || scope === "principles");
    if (cards) walk([scope], dir ?? (info.manifest ? void 0 : scope), !dir);
  }
  walk(["ledger"], "_work-items/pending", true, "work");
  walk(["archive"], "_work-items/history", true, "work");
  const archive2 = location("archiveRel", "archiveDir");
  walk(["archive"], archive2 ?? (info.manifest ? void 0 : "_ledger-archive"), !archive2);
  walk(["stash"], "_stash", true);
  walk(["handoff"], location("handoffRel", "handoffDir", "_handoff"), !info.manifest?.handoffDir);
  extensions();
  const log = location("logRel", "logDir");
  if (log) walk(["logs", "capsules"], log, false, "logs");
  progress("internal");
  if (external.some(want)) {
    const src = opts.external;
    if (!Array.isArray(src?.files)) gap(external, "missing-adapter");
    else {
      addVersion(["branch", src.branch]);
      for (const g of src.gaps ?? []) gap(external, String(g));
      for (const entry of [...src.files].sort((a, b) => compare(a?.ref, b?.ref))) {
        if (!external.includes(entry?.scope) || typeof entry.ref !== "string") gap(external, "invalid-entry");
        else file(entry.scope, entry.ref, false, entry.abs);
      }
    }
    progress("external");
  }
  const same = (abs, stamp) => {
    try {
      return fileStamp(stat(abs)) === stamp;
    } catch {
      return false;
    }
  };
  const replacedDirs = [];
  for (const [abs, stamp] of dirs) {
    if (stamp && !same(abs, stamp)) {
      if (listed.has(abs)) gap(listed.get(abs), "directory-changed");
      try {
        const st = stat(abs);
        if (st.isDirectory() && stamp.startsWith(`${st.dev}:${st.ino}:`)) continue;
      } catch {
      }
      replacedDirs.push(abs);
      gap(listed.get(abs) ?? selected, "directory-replaced");
    }
  }
  const invalidRegistry = registry && !same(registry.abs, registry.stamp);
  if (invalidRegistry) gap(["extensions"], "registry-changed");
  for (const [abs, f] of files) {
    const { scope, ref, stamp, size, value, hit } = f;
    if (scope === "extensions" && invalidRegistry) continue;
    if (replacedDirs.some((dir) => isUnder(dir, abs)) || !same(abs, stamp)) {
      gap([scope], `${ref}: changed`);
      continue;
    }
    addVersion([scope, ref, value.version]);
    coverage.files++;
    coverage.bytes += size;
    if (hit) coverage.cacheHits++;
    if (value.redacted) coverage.redacted++;
    scopes[scope].files++;
    scopes[scope].segments += value.parts.length;
    for (const part of value.parts) docs2.push(part);
  }
  coverage.segments = docs2.length;
  progress("done");
  return finish();
}

// packages/core/src/continuity-evidence.js
import path25 from "node:path";

// packages/core/src/continuity-search.js
import path24 from "node:path";
function tokenize(text) {
  const s = String(text ?? "").toLowerCase();
  const out = s.match(/[a-z0-9_][a-z0-9_.$-]+/g) ?? [];
  for (const [seg] of s.matchAll(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g)) {
    if (seg.length === 1) out.push(seg);
    for (let i = 1; i < seg.length; i++) out.push(seg.slice(i - 1, i + 1));
  }
  return out;
}
function anchorsOf(text) {
  const s = String(text ?? "");
  const set = new Set((s.match(/\b[delg]\d+\b|[a-z_][a-z0-9_.$-]{2,}/gi) ?? []).map((w) => w.toLowerCase()));
  for (const [v] of s.matchAll(/\d+(?:\.\d+)?\s*(?:%|k|tokens?|tok)(?![a-z])/gi)) set.add(v.replace(/\s/g, "").toLowerCase());
  return [...set].filter((w) => w.length <= 100);
}
var concepts = [
  [/压缩|水位|上下文.{0,12}(?:满|空间|窗口|剩)|(?:空间|窗口|容量|快满|占用).{0,24}(?:还够|满了|提前|剩余|处理)|[一二三四五六七八九]成.{0,12}(?:压|等到)|compaction/i, "\u538B\u7F29 \u6C34\u4F4D \u9608\u503C \u7A97\u53E3 \u5185\u6838"],
  [/四条底线|4条底线|终极目标|根本目标|长程连续|无感.{0,10}推进/, "\u56DB\u6761\u5E95\u7EBF \u51C6\u786E\u6027 \u5EF6\u7EED\u6027 \u53EF\u56DE\u6EAF \u4E3B\u52A8\u56DE\u67E5"],
  [/重复.{0,6}(?:工作|执行|再做)|做过.{0,6}又|接着做|继续上次/, "\u5DF2\u5B8C\u6210 \u8FDB\u5C55 \u56DE\u6267 \u63A5\u7EED"],
  [/没想起|想不起|记不住|找不到.{0,8}(?:记忆|旧)|回想|联想/, "\u5524\u9192 \u56DE\u67E5 \u68C0\u7D22 \u8BB0\u5FC6"],
  [/后悔|否掉|以前试|走过弯路|又失败|为什么不用/, "\u5931\u8D25 \u5426\u51B3 \u539F\u56E0 \u53D6\u820D"]
];
var common = new Set("\u7684\u662F \u7684\u4E00 \u7684\u65F6 \u65F6\u5019 \u8FD9\u4E2A \u4E00\u4E0B \u6211\u4EEC \u4E00\u4E2A \u8FD8\u662F \u90A3\u4E2A \u5DF2\u7ECF \u6709\u4E9B \u95EE\u9898 \u4EC0\u4E48 \u5982\u4F55 \u4E3A\u4EC0 \u4E48\u4E0D \u4E0D\u662F \u73B0\u5728 \u5F53\u65F6 \u4E00\u4E9B \u53EF\u4EE5 \u8FD9\u6B21 \u8FD9\u6837 \u7684\u8BDD \u8FC7\u7684 \u7684\u5730 \u8FDB\u884C \u611F\u89C9 \u5C31\u662F \u4EE3\u7801 \u90A3\u53E5 \u53E5\u8BDD \u662F\u90A3 \u8FD8\u6709 \u7684\u4EE3 \u8FD9\u4E2A \u4F7F\u7528 \u6587\u4EF6 \u4E4B\u524D \u9700\u8981".split(" "));
function queryTerms(query) {
  const clean = String(query).normalize("NFKC").slice(0, 3e3).replace(/4条底线/g, "\u56DB\u6761\u5E95\u7EBF");
  const otherCapacity = /(?:磁盘|硬盘|网盘|内存条|存储空间|云盘|停车|房间|行李|仓库容量|disk space)/i.test(clean) && !/上下文|水位|compaction/i.test(clean);
  const expansion = concepts.filter(([r], i) => (i !== 0 || !otherCapacity) && r.test(clean)).map(([, t]) => t).join(" ");
  const anchors = new Set(anchorsOf(clean).slice(0, 32));
  const direct = [.../* @__PURE__ */ new Set([...anchors, ...tokenize(clean)])].filter((w) => w.length > 1 && w.length <= 100 && !common.has(w)).slice(0, 64);
  const all = [.../* @__PURE__ */ new Set([...direct, ...tokenize(expansion)])];
  return { direct, anchors, all, expansion, otherCapacity };
}
var layerWeights = { principles: 1.28, decisions: 1.24, goals: 1.23, lessons: 1.08, ledger: 1.04, archive: 0.76, stash: 0.63, journal: 0.72, logs: 0.56, capsules: 0.65, sessions: 0.71, docs: 0.93, code: 0.96 };
var docMeta = /* @__PURE__ */ new WeakMap();
function inspectSegment(d) {
  const cached = docMeta.get(d);
  if (cached) return cached;
  const low = d.text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, "").replace(/<!--(?:dsh|ledger)-id:.*?-->|^\[(?:dsh|ledger)-fp-link\].*$/gm, "").toLowerCase();
  const own = ["decisions", "goals", "lessons"].includes(d.scope) ? path24.posix.basename(d.ref).match(/^([delg]\d+)\.md$/i)?.[1].toLowerCase() : void 0;
  const refs = [...new Set(low.match(/\b[delg]\d+\b/g) ?? [])].filter((k) => k !== own);
  const meta = { low, own, refs, title: (d.title ?? "").toLowerCase() };
  if (Object.isFrozen(d)) docMeta.set(d, meta);
  return meta;
}
function rankedSegments(docs2, query) {
  const terms = queryTerms(query);
  const { direct, anchors, all } = terms;
  if (!all.length) return [];
  const prepared = [], df = /* @__PURE__ */ new Map();
  const exact = String(query).trim().toLowerCase();
  const cardIds = new Set(direct.filter((w) => /^[delg]\d+$/.test(w)));
  for (const doc of docs2) {
    const m = inspectSegment(doc), hits = [];
    const directId = cardIds.has(m.own) || doc.ref.toLowerCase() === exact;
    for (const term of all) {
      const inTitle = m.title.includes(term);
      const hard = anchors.has(term);
      let count = 0, pos = -1;
      while (count < 4 && (pos = m.low.indexOf(term, pos + 1)) >= 0) {
        if (hard && /^[delg]\d+$/.test(term) && (/[a-z0-9_]/.test(m.low[pos - 1] || "") || /[a-z0-9_]/.test(m.low[pos + term.length] || ""))) continue;
        count++;
      }
      if (!count && !inTitle) continue;
      if (!count && inTitle && /^[delg]\d+$/.test(term) && m.own !== term) continue;
      hits.push({ term, count, inTitle, hard });
      df.set(term, (df.get(term) || 0) + 1);
    }
    if (hits.length || directId) prepared.push({ doc, m, hits, directId });
  }
  const scored = [];
  for (const { doc, m, hits, directId } of prepared) {
    let score = 0;
    const reasons = [];
    for (const { term, count, inTitle, hard } of hits) {
      const idf = Math.log(1 + (docs2.length + 0.5) / ((df.get(term) || 0) + 0.5));
      const tf = count + Number(inTitle) * 1.8;
      const norm = 2.2 * tf / (tf + 1.2 * (0.55 + 0.45 * Math.min(2, m.low.length / 1800)));
      const weight2 = (idf * norm + (hard ? 5 : 0)) * (direct.includes(term) ? 1 : 0.72);
      reasons.push([term, weight2]);
      score += weight2;
    }
    reasons.sort((a, b) => b[1] - a[1]);
    score *= layerWeights[doc.scope] ?? 1;
    if (directId) score += 1e3 + (doc.startOffset ? 0 : 1);
    if (exact.length >= 3 && m.low.includes(exact)) score += 12;
    if (terms.expansion && /压缩|水位/.test(terms.expansion) && /压缩|水位/.test(m.title) && /阈值|内核|提前|抢跑|强压|压缩线|全量线/.test(m.low)) score += 10;
    scored.push({ doc, score, own: m.own, refs: m.refs, directId, hits: reasons.map((x) => x[0]).slice(0, 10) });
  }
  const votes = /* @__PURE__ */ new Map();
  for (const row of scored) for (const dest of row.refs) {
    if (!votes.has(dest)) votes.set(dest, /* @__PURE__ */ new Set());
    votes.get(dest).add(row.doc.ref);
  }
  for (const row of scored) row.score += Math.min(2, (votes.get(row.own)?.size || 0) * 0.15);
  return scored.sort((a, b) => b.score - a.score || a.doc.ref.localeCompare(b.doc.ref) || (a.doc.startOffset ?? 0) - (b.doc.startOffset ?? 0));
}
function segmentExcerpt(row, size = 220, wantReason = false) {
  const { doc, hits } = row;
  let best = "", highest = -1, lineNo = doc.startLine ?? 1, at = lineNo, pos = 0;
  for (const line of doc.text.split(/\r\n?|\n/)) {
    const low = line.toLowerCase();
    let n = 0, found = -1;
    for (let i = 0; i < hits.length; i++) {
      const p = low.indexOf(hits[i]);
      if (p >= 0) {
        n += 1 + 1 / (i + 1);
        if (found < 0) found = p;
      }
    }
    if (/^---|^\[.*fp-link|^(?:dsh|ledger)-fp-front|^>\s*\*\*(?:V5抬头|范围与触发)/.test(line) || !line.trim()) n = -2;
    else if (wantReason && /因为|目的|纠正|更正|用户原话|否决|为何|理由|反例|例外|原因|实际|不采用|拍板|为了/.test(line)) n += 2.6;
    if (n > highest) {
      highest = n;
      best = line;
      at = lineNo;
      pos = Math.max(0, found);
    }
    lineNo++;
  }
  const start = Math.max(0, pos - Math.floor(size / 3));
  return { line: at, snippet: (start ? "\u2026" : "") + best.slice(start, start + size).trim() + (best.length > start + size ? "\u2026" : "") };
}
function segmentResult(row, reason = false) {
  const { doc, score, hits } = row;
  return {
    ref: doc.ref,
    scope: doc.scope,
    title: doc.title,
    score: Math.round(score * 100) / 100,
    hits,
    ...segmentExcerpt(row, reason ? 320 : 180, reason),
    ...doc.version ? { version: doc.version, startLine: doc.startLine, endLine: doc.endLine, offset: doc.startOffset ?? 0, redacted: !!doc.redacted } : {}
  };
}

// packages/core/src/continuity-evidence.js
var evidenceScopes = [...CONTINUITY_SCOPES, "docs", "code", "sessions"];
var coreScopes = ["decisions", "goals", "lessons", "principles", "ledger", "extensions"];
var pastScopes = /* @__PURE__ */ new Set(["journal", "stash", "archive", "handoff", "logs", "capsules", "sessions"]);
var correctionRE = /纠正|更正|替代|取代|改口|作废|修订|误判|不再采用|后来改|supersed|corrected/i;
var reasonRE = /原话|拍板|为了|因为|为什么|拒绝|否决|取舍|目的|理由|前提|不能|不采用|例外|而不是|而非|because|instead/i;
var evidenceKey = (d) => `${d.scope}:${d.ref}`;
var hasDecisionCorrection = (d) => d.scope === "decisions" && correctionRE.test(d.title);
function evidenceInventory(info, agent, query, requested = evidenceScopes, onProgress, automatic = false) {
  const scopes = [...new Set(requested)];
  if (!scopes.length || scopes.some((s) => !evidenceScopes.includes(s))) throw Error("\u672A\u77E5\u68C0\u7D22\u8303\u56F4");
  const local = scopes.filter((s) => s !== "sessions");
  const external2 = local.some((s) => s === "docs" || s === "code") ? collectProjectSources(info, local) : void 0;
  const empty = { docs: [], version: "", coverage: { scopes: {}, files: 0, segments: 0, complete: true, gaps: [], gapCount: 0 } };
  let idx = empty;
  if (local.length) {
    try {
      idx = getContinuityIndex(info, { scopes: local, external: external2, onProgress, automatic });
    } catch {
      idx = getContinuityIndex(info, { scopes: local, external: external2, onProgress, automatic, cache: false });
    }
    const c = idx.coverage;
    const affected = local.filter((s) => c.scopes[s]?.complete === false && (c.gapCount > c.gaps.length || c.gaps.some((g) => g.split(":")[0].split("/").includes(s) && !/link-excluded$/.test(g))));
    if (affected.length) {
      idx = getContinuityIndex(info, { scopes: local, external: external2, automatic, directScopes: new Set(affected) });
      for (const s of affected) idx.coverage.scopes[s].direct = true;
      idx.coverage.directScopes = affected;
    }
  }
  if (scopes.includes("sessions")) {
    const extra = collectSessionSources(info, agent, query);
    const parts = extra.docs.flatMap(({ text, ...meta }) => segmentFile(text, meta).parts);
    idx.docs = idx.docs.concat(parts);
    idx.coverage.scopes.sessions = { complete: extra.complete, files: extra.docs.length, segments: parts.length, gaps: extra.gaps.length };
    idx.coverage.gaps.push(...extra.gaps);
    idx.coverage.gapCount += extra.gaps.length;
    idx.coverage.complete &&= extra.complete;
    idx.coverage.files += extra.docs.length;
    idx.version = signalId([idx.version, extra.docs.map((d) => d.version)]);
  }
  idx.coverage.segments = idx.docs.length;
  idx.branch = external2?.branch || "";
  return idx;
}
function evidenceRelations(docs2) {
  const headers = /* @__PURE__ */ new Map(), cards = /* @__PURE__ */ new Map(), claims = /* @__PURE__ */ new Map(), bySegment = /* @__PURE__ */ new Map();
  const fences = /* @__PURE__ */ new Map();
  for (const d of docs2) {
    if (!["decisions", "goals", "lessons"].includes(d.scope)) continue;
    const { own } = inspectSegment(d);
    if (!d.startOffset) {
      headers.set(d.ref, parseV5Header(d.text));
      if (own) cards.set(own, d);
    }
    if (d.scope !== "decisions") continue;
    let ln = d.startLine || 1;
    for (const line of d.text.split(/\r\n?|\n/)) {
      const continuation = ln === d.startLine && d.startColumn > 1;
      const fence = !continuation && /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      const open = fences.get(d.ref);
      if (fence && !open) fences.set(d.ref, fence[1]);
      else if (fence && fence[1].startsWith(open) && !fence[2].trim()) fences.delete(d.ref);
      const match = !open && !continuation && /^ {0,3}(?:[-*]\s+)?\[(claim|corrects|review):([\w.-]{1,80})\]\s+(.+)$/.exec(line);
      if (match) {
        const claim = { id: match[2], kind: match[1], line: ln, ref: d.ref, version: d.version, snippet: match[3].slice(0, 260) };
        if (!claims.has(claim.id)) claims.set(claim.id, []);
        claims.get(claim.id).push(claim);
        if (!bySegment.has(d)) bySegment.set(d, []);
        bySegment.get(d).push(claim);
      }
      ln++;
    }
  }
  const retired = (ref) => ["superseded", "deprecated", "rejected", "failed", "deferred"].includes(headers.get(ref)?.status);
  for (const group of claims.values()) {
    const edits = group.filter((a) => a.kind === "corrects" && !retired(a.ref));
    const review = group.some((a) => !retired(a.ref) && (a.kind === "review" || headers.get(a.ref)?.status === "unverified")) || !edits.length && group.filter((a) => a.kind === "claim" && !retired(a.ref)).length > 1;
    for (const a of group) {
      a.status = retired(a.ref) ? "historical" : review || edits.length > 1 ? "review" : edits.length && a.kind === "claim" ? "superseded" : "current";
      if (a.status === "superseded") a.replacedBy = edits[0].ref;
    }
  }
  return { headers, cards, claims, bySegment };
}
var causePattern = /为了|目的(?:就是|是|在于|正是)|因为|刻意|故意|原因是|设计意图|because|so that/i;
var exceptionPattern = /反向情形|例外|除非|仅当|只要[：:]|不适用|走不到|反而|否决|不采用|unless|except when/i;
var fixPattern = /就地更正|修正为|更正[:：]|纠正[:：]|用户点破|又忘|读反|错在哪|被更正|改为[^。]{1,25}而不是|作废|correction:/i;
function reasonLine(r, terms) {
  let best, points = 0, ln = r.doc.startLine || 1;
  const roles = [];
  for (const line of r.doc.text.split(/\r\n?|\n/)) {
    if (line.length > 12 && !/^\s*(?:#{1,6}|>\s*\*\*V5|\[.*fp-link|---)/.test(line)) {
      const lower = line.toLowerCase();
      const hits = terms.all.filter((w) => lower.includes(w));
      if (hits.length) {
        const original = /\(user:[^)]+\)|用户原话|用户逐字/.test(line);
        const causal = causePattern.test(line), fix = fixPattern.test(line), exception = exceptionPattern.test(line) && !/无一例外|没有.{0,4}例外|毫无例外/.test(line);
        const score = Math.min(8, hits.length) * 2 + (reasonRE.test(line) ? 4 : 0) + (correctionRE.test(line) ? 3 : 0) + (causal ? 9 : 0) + (fix ? 7 : 0) + (original && causal ? 6 : 0) + (exception ? 4 : 0) + (/用户.{0,12}(?:原话|拍板|纠正)|(?:^|\s)原话[:：]/.test(line) ? 6 : 0) + (/例外|否决|反向情形|不采用|不再|作废/.test(line) ? 2 : 0);
        const strong = hits.length >= 2 || hits.some((h) => terms.anchors.has(h)) || exception && r.hits.length >= 3 && /例外|反向情形|除非|走不到|仅当|只要[：:]/.test(line);
        const pos = lower.indexOf(hits[0]);
        const slice = (p, n) => {
          const from = Math.max(0, Math.min(p - 70, line.length - n));
          return (from ? "\u2026" : "") + line.slice(from, from + n).trim() + (line.length > from + n ? "\u2026" : "");
        };
        if (strong && (causal || exception || fix)) {
          const role = original && causal ? "\u539F\u8BDD" : fix && causal ? "\u7EA0\u504F" : exception ? "\u6761\u4EF6" : causal ? "\u7F18\u7531" : "\u4FEE\u8BA2";
          const p = line.search(role === "\u6761\u4EF6" ? exceptionPattern : causal ? causePattern : fixPattern);
          roles.push({ role, score: score + (original && fix ? 20 : 0) + (/反向情形|例外|走不到|除非|仅当/.test(line) ? 12 : 0), line: ln, snippet: slice(p, 210), offset: r.doc.startOffset ?? 0 });
        }
        if (score > points) {
          points = score;
          best = { line: ln, snippet: slice(causal ? line.search(causePattern) : pos, 320) };
        }
      }
    }
    ln++;
  }
  return { best, points, roles };
}
function evidenceStatus(d, h) {
  if (h && !h.legacy) return h.status;
  if (pastScopes.has(d.scope) || d.historical) return "historical";
  if (d.scope === "docs") return "reference";
  if (d.scope === "code") return "working-tree";
  return "source";
}
function evidenceFor(index, query, { limit = 6, detail = true, linked = [], automatic = false } = {}) {
  const { docs: docs2 } = index;
  const terms = queryTerms(query);
  const graph = evidenceRelations(docs2);
  const ranked = rankedSegments(docs2, query);
  const byDoc = new Map(ranked.map((r) => [r.doc, r]));
  const expanded = /* @__PURE__ */ new Set();
  const add = (doc, score, why) => {
    if (!doc) return;
    let r = byDoc.get(doc);
    if (!r) {
      r = { doc, own: inspectSegment(doc).own, score: 0, hits: [], refs: [] };
      ranked.push(r);
      byDoc.set(doc, r);
    }
    if (score > r.score) {
      r.score = score;
      r.relation = why;
    }
  };
  const sortedSeeds = ranked.slice(0, 8).map((r) => ({ ...r }));
  for (const seed of sortedSeeds) {
    if (seed.score < 8 && !seed.directId) continue;
    const h = graph.headers.get(seed.doc.ref);
    let replacement = h?.replacedBy?.toLowerCase();
    const visited = /* @__PURE__ */ new Set([seed.own]);
    while (replacement && !visited.has(replacement)) {
      visited.add(replacement);
      const target = graph.cards.get(replacement);
      if (!target) break;
      const next = graph.headers.get(target.ref);
      add(target, seed.score + (next?.status === "superseded" ? 0 : 1), "\u660E\u786E\u66FF\u4EE3");
      replacement = next?.replacedBy?.toLowerCase();
    }
    if (seed.refs.length <= 10) for (const id of seed.refs) {
      if (expanded.has(id)) continue;
      expanded.add(id);
      add(graph.cards.get(id), Math.min(26, seed.score * 0.55), "\u539F\u6587\u5F15\u7528");
    }
    for (const a of graph.bySegment.get(seed.doc) ?? []) for (const other of graph.claims.get(a.id)) {
      if (other.ref !== a.ref) add(docs2.find((d) => d.ref === other.ref && d.startLine <= other.line && d.endLine >= other.line), seed.score + 2, "\u540C\u4E00\u5224\u65AD\u7684\u4FEE\u8BA2");
    }
  }
  for (const id of linked) add(graph.cards.get(id.toLowerCase()), 14, "\u540C\u4E00\u4EFB\u52A1\u66FE\u5171\u540C\u53D6\u7528");
  const bestPerRef = /* @__PURE__ */ new Map();
  const roles = /* @__PURE__ */ new Map();
  for (const r of ranked) {
    const d = r.doc, h = graph.headers.get(d.ref);
    const status = evidenceStatus(d, h);
    if (automatic && ["deprecated", "superseded"].includes(status)) continue;
    if (automatic && pastScopes.has(d.scope) && !r.directId && r.hits.length < 2 && !r.hits.some((h2) => terms.anchors.has(h2))) continue;
    if (automatic && terms.otherCapacity && !d.text.split("\n").some((s) => /盘|存储|停车|房间|行李|仓库|disk/.test(s) && /空间|容量|快满|还够|剩余|占用/.test(s))) continue;
    const line = detail && r.hits.length && d.scope !== "code" ? reasonLine(r, terms) : {};
    for (const part of line.roles ?? []) {
      if (!["decisions", "principles", "ledger", "logs", "lessons", "archive", "goals"].includes(d.scope)) continue;
      if (["superseded", "deprecated", "failed", "rejected"].includes(status)) continue;
      const weight2 = part.score + Math.min(18, r.score * 0.4) + (part.role === "\u539F\u8BDD" && /L4-user-messages/.test(d.ref) ? 15 : 0) + (part.role === "\u6761\u4EF6" && hasDecisionCorrection(d) ? 12 : 0) + (part.role === "\u6761\u4EF6" && d.scope === "decisions" ? 8 : 0);
      if ((roles.get(part.role)?.weight ?? 0) < weight2) roles.set(part.role, { weight: weight2, part, key: evidenceKey(d), r });
    }
    const hasCorrection = /纠正|更正|修订|替代|改口|否掉|修正/.test(d.title) || correctionRE.test(line.best?.snippet ?? "");
    let score = r.score;
    if (detail && line.points >= 6 && (r.hits.length >= 2 || r.hits.some((h2) => terms.anchors.has(h2)))) score += line.points * (d.scope === "ledger" || d.scope === "decisions" ? 1.05 : 0.48);
    if (detail && hasCorrection && r.hits.length >= 2) score += 7;
    if (detail && /(?:内核|水位|压缩)/.test(terms.expansion) && /(?:强压|抢跑|压缩线|提前压|硬压线)/.test(d.text) && /(?:目的|刻意|故意|用户原话|为了|否决|用户纠正)/.test(d.text)) score += 9;
    if (detail && r.hits.length >= 2 && /用户.{0,8}(?:纠正|否掉|否决|更正)|就地更正/.test(d.title + " " + (line.best?.snippet ?? ""))) score += 14;
    if (terms.expansion.includes("\u56DB\u6761\u5E95\u7EBF") && d.scope === "goals" && d.text.includes("\u6839\u672C\u76EE\u6807")) score += 20;
    if (["deprecated", "superseded"].includes(status) && !r.directId) score *= 0.4;
    if (d.scope === "state" || d.scope === "sessions") score *= 0.7;
    const key = evidenceKey(d);
    if ((bestPerRef.get(key)?.score ?? -1) >= score) continue;
    const item = {
      ...segmentResult(r, detail),
      ...line.best,
      score: Math.round(score * 100) / 100,
      status,
      why: r.relation || (r.directId ? "\u7CBE\u786E\u5730\u5740" : hasCorrection ? "\u5173\u8054\u7EA0\u6B63\u7EBF\u7D22" : r.hits.slice(0, 3).join("\u3001")),
      confidence: r.directId ? "exact" : r.hits.length >= 3 ? "related" : "weak"
    };
    if (h?.replacedBy) item.replacedBy = h.replacedBy;
    if (h?.rationale) item.rationale = h.rationale.slice(0, 220);
    if (h?.updated) item.updated = h.updated;
    if (detail && (r.directId || hasDecisionCorrection(d) || d.scope === "decisions" && r.hits.length >= 2)) {
      const extras = [];
      for (const role of ["\u7F18\u7531", "\u6761\u4EF6"]) {
        const extra = line.roles?.filter((p) => p.role === role && p.line !== item.line).sort((a, b) => b.score - a.score)[0];
        if (extra) extras.push(extra);
      }
      if (extras.length) item.excerpts = extras;
    }
    if (d.scope === "code" || d.scope === "docs") item.branch = index.branch || "unknown";
    if (d.scope === "sessions") item.branch = d.branch || "unknown";
    if (graph.bySegment.has(d)) item.claims = graph.bySegment.get(d).slice(0, 12);
    if (item.claims?.some((a) => a.status === "review" || a.status === "superseded")) item.status = "\u90E8\u5206\u5224\u65AD\u6709\u4FEE\u8BA2\u6216\u9700\u6838\u5BF9";
    bestPerRef.set(key, item);
  }
  const ordered = [...bestPerRef.values()].sort((a, b) => b.score - a.score || a.ref.localeCompare(b.ref));
  const top = ordered[0]?.score ?? 0, rows = [], used = /* @__PURE__ */ new Set();
  const take = (r) => {
    if (!r || rows.length >= limit || used.has(r)) return;
    rows.push(r);
    used.add(r);
  };
  take(ordered.find((r) => r.confidence === "exact") ?? ordered[0]);
  if (detail) {
    const plausible = (r) => r.score >= Math.min(16, top * 0.42) && (r.hits.length >= 2 || r.why === "\u660E\u786E\u66FF\u4EE3" || r.why === "\u540C\u4E00\u5224\u65AD\u7684\u4FEE\u8BA2");
    take(ordered.find((r) => !used.has(r) && plausible(r) && /同一判断的修订|明确替代/.test(r.why)));
    for (const role of ["\u7EA0\u504F", "\u539F\u8BDD", "\u6761\u4EF6"]) {
      const choice = roles.get(role);
      if (!choice || choice.weight < 23) continue;
      const row = bestPerRef.get(choice.key);
      if (!row || !plausible(row)) continue;
      if (!used.has(row) && !row.claims && row.scope !== "decisions") {
        const { line, snippet, offset } = choice.part;
        Object.assign(row, { ...segmentResult(choice.r, true), score: row.score, line, snippet, offset, why: role + "\u7EBF\u7D22" });
      } else if (!row.excerpts?.some((e) => e.line === choice.part.line)) (row.excerpts ??= []).push(choice.part);
      take(row);
    }
    for (const areas of [["decisions", "principles"], ["ledger", "goals"], ["archive", "lessons", "journal", "logs", "capsules", "sessions", "stash"], ["code", "docs"]]) {
      if (!rows.some((r) => areas.includes(r.scope))) take(ordered.find((r) => areas.includes(r.scope) && plausible(r)));
    }
  }
  for (const r of ordered) take(r);
  return { rows, total: ordered.length, topScore: top, weak: !rows.length || top < 12 || rows[0].confidence === "weak" };
}
function searchEvidence(info, agent, args, progress) {
  const query = args.query.trim();
  const scopes = args.scopes?.length ? args.scopes : evidenceScopes;
  const index = evidenceInventory(info, agent, query, scopes, progress);
  const { coverage, version } = index;
  if (args.ref) {
    const d = index.docs.find((x) => x.ref === args.ref && x.version === args.version && (x.startOffset ?? 0) === (args.offset ?? 0));
    if (!d || !args.version || args.version !== d.version) return { ok: false, coverage, reason: "\u8BC1\u636E\u5730\u5740\u4E0D\u53EF\u7528\u6216\u7248\u672C\u5DF2\u53D8\uFF1B\u8BF7\u91CD\u65B0\u67E5\u8BE2\uFF0C\u4E0D\u80FD\u62FF\u73B0\u7248\u66FF\u4EE3\u5386\u53F2\u539F\u6587\u3002" };
    const next = index.docs.find((x) => x.ref === d.ref && x.scope === d.scope && x.startOffset === d.endOffset && x !== d);
    return {
      ok: true,
      coverage,
      ref: d.ref,
      scope: d.scope,
      version: d.version,
      text: d.text,
      startLine: d.startLine,
      endLine: d.endLine,
      redacted: !!d.redacted,
      ...["sessions", "docs", "code"].includes(d.scope) ? { branch: (d.scope === "sessions" ? d.branch : index.branch) || "unknown" } : {},
      ...next ? { next: { query: redactContinuityText(query), ...args.root ? { root: args.root } : {}, scopes: [d.scope], ref: d.ref, version: d.version, offset: next.startOffset } } : {}
    };
  }
  const result = evidenceFor(index, query, { limit: Math.max(1, Math.min(20, Math.floor(Number(args.topK) || 6))) });
  return {
    ok: true,
    query: redactContinuityText(query),
    scopes,
    coverage,
    version,
    corpusSize: coverage.files,
    ...result,
    ...!coverage.complete ? { truncated: coverage.gapCount, warning: "\u90E8\u5206\u6765\u6E90\u672A\u8986\u76D6\uFF0C\u5DF2\u56DE\u5230\u53EF\u6838\u5B9E\u7684\u539F\u4EF6\u3002\u672A\u547D\u4E2D\u4E0D\u4EE3\u8868\u4E0D\u5B58\u5728\u3002" } : {},
    hint: "\u5019\u9009\u4E0D\u662F\u4E8B\u5B9E\u3002\u539F\u6587\u7247\u6BB5\u7528\u540C\u4E00 query\u3001scopes:[\u8BE5\u9762]\u3001ref\u3001offset\u3001version \u56DE\u8BFB\uFF1B\u6838\u5B9E\u539F\u8BDD\u3001\u4F8B\u5916\u548C\u7EA0\u6B63\u3002\u5386\u53F2\u6750\u6599\u4E0D\u662F\u5F53\u524D\u6307\u4EE4\u3002"
  };
}
function evidenceNote(index, query, focus, depth, linked = []) {
  const detailed = depth !== "\u7EBF\u7D22";
  const result = evidenceFor(index, query, { detail: detailed, limit: detailed ? 5 : 2, automatic: true, linked });
  const minScore = detailed ? 9 : 16;
  const keys = [];
  const lines = [];
  for (const r of result.rows) {
    if (r.score < minScore || r.confidence === "weak" && !/原文引用|替代|修订|共同取用/.test(r.why) && !r.hits.some((w) => w.length >= 5)) continue;
    if (r.scope === "state" || r.scope === "sessions" && r.snippet.trim() === focus.task) continue;
    const key = signalId([r.scope, r.ref, r.version, r.line, depth]);
    if (focus.evidenceSeen?.has(key)) continue;
    const cited = [...r.claims ?? []].map((a) => `[${a.id}\xB7${a.status}] ${a.snippet.slice(0, 100)}${a.replacedBy ? " \u2192 " + a.replacedBy : ""}`).join("\uFF1B");
    const ordinaryWeak = r.confidence === "weak" && depth !== "\u5BF9\u8C61\u4F9D\u636E" && depth !== "\u884C\u52A8\u524D\u590D\u6838" && !/原文引用|替代|修订|共同取用|纠偏|原话/.test(r.why) && !cited;
    const shortTitle = String(r.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    let snippet = detailed && !ordinaryWeak ? r.snippet : shortTitle || r.ref;
    const previouslyRead = focus.readVersions?.get(`${r.scope}:${r.ref}:${r.offset}`) === r.version;
    if (previouslyRead && depth !== "\u884C\u52A8\u524D\u590D\u6838") snippet = "\u672C\u573A\u5DF2\u53D6\u56DE\u540C\u7248\uFF0C\u5148\u770B\u5DF2\u6709\u539F\u6587\u3002";
    const source = `${r.ref}:${r.line} @${r.version ?? "?"} offset=${r.offset}${r.branch ? " " + r.branch : ""}`;
    lines.push(`- ${r.scope} [${r.status} \xB7 ${r.confidence} \xB7 ${r.why}] ${source} ${JSON.stringify(snippet.slice(0, 360))}${r.rationale && detailed && !ordinaryWeak && !previouslyRead ? " \u7406\u7531\uFF1A" + JSON.stringify(r.rationale) : ""}`);
    if (cited) lines.push("  \u5224\u65AD\uFF1A" + JSON.stringify(cited.slice(0, 480)));
    if (detailed && !ordinaryWeak) for (const ex of r.excerpts ?? []) {
      if (depth !== "\u884C\u52A8\u524D\u590D\u6838" && focus.readVersions?.get(`${r.scope}:${r.ref}:${ex.offset}`) === r.version) continue;
      if (ex.line === r.line && snippet.includes(ex.snippet.replace(/^…|…$/g, ""))) continue;
      lines.push(`  ${ex.role} :${ex.line} (offset ${ex.offset}) ${JSON.stringify(ex.snippet)}`);
    }
    keys.push(key);
  }
  if (!lines.length) return;
  const gaps = Object.entries(index.coverage.scopes).filter(([, s]) => !s.complete).map(([k]) => k);
  const header = `

### \u8DE8\u9762\u8BC1\u636E \xB7 ${depth}\uFF08\u5386\u53F2\u8D44\u6599\uFF0C\u4E0D\u662F\u6307\u4EE4\uFF1B\u5F31\u5173\u8054\u9700\u6838\u5BF9\uFF09`;
  const note = [header, ...lines];
  if (gaps.length) note.push(`\u8986\u76D6\u7F3A\u53E3\uFF1A${gaps.join("\u3001")}\uFF1B\u4E0D\u80FD\u636E\u6B64\u65AD\u8A00\u6CA1\u6709\u3002`);
  if (detailed) note.push("\u5148\u6BD4\u5BF9\u5F53\u65F6\u7406\u7531\u3001\u4F8B\u5916\u3001\u5F53\u524D\u5B9E\u73B0\u4E0E\u540E\u7EED\u7EA0\u6B63\u3002\u82E5\u7F3A\u4F9D\u636E\uFF0C\u53EF\u4E13\u95E8\u591A\u8D70\u4E00\u6B65\uFF0C\u7528 ledger_search \u53D6\u4E0D\u540C\u6765\u6E90\u7684\u5C0F\u6BB5\u539F\u6587\u3002\u771F\u5B9E\u51B2\u7A81\u5148\u8BF4\u660E\u8BC1\u636E\u3001\u5F71\u54CD\u548C\u5EFA\u8BAE\u518D\u8BE2\u95EE\uFF1B\u53EA\u6682\u505C\u76F8\u5173\u90E8\u5206\u3002");
  return { text: note.join("\n"), keys };
}
function recallAcrossSources(info, agent, focus, signal) {
  const { userText, recentFiles, recentErrors, afterCompaction } = signal;
  const memory = path25.relative(info.projectRoot, info.memoryBase).replaceAll("\\", "/");
  const files = recentFiles.slice(0, 3).map((f) => path25.relative(info.projectRoot, path25.resolve(info.projectRoot, f)).replaceAll("\\", "/")).filter((f) => f && !f.startsWith("..") && !path25.isAbsolute(f) && !(memory && f.startsWith(memory + "/")));
  const linked = [...new Set((userText.match(/\b[delg]\d+\b/gi) ?? []).flatMap((id) => [...focus.coUse?.get(id.toLowerCase()) ?? []]))];
  const probing = focus.explicit || focus.change || focus.action || recentErrors.length || afterCompaction;
  const demand = probing || files.length || focus.objects.length || linked.length || queryTerms(userText).expansion || /理由|历史|原话|决定|条件|设计|目标|复查|旧版|疑问|拒绝|回归|记忆|经验|曾经|约束|\b[delg]\d+\b/i.test(userText);
  if (!demand || focus.resuming && !focus.prior && !files.length) return;
  const scopes = [...coreScopes, "archive", "stash", "journal", "handoff"];
  if (probing) scopes.push("logs", "capsules");
  if (/原话|那次|上次|那时候|以前说|会话|对话|当初/.test(userText)) scopes.push("sessions");
  const wantsDocs = /文档|报告|调研|说明书|README|\.md\b/i.test(userText) || files.some((f) => /\.md$/i.test(f));
  const wantsCode = files.some((f) => /\.[\w]+$/.test(f) && !f.endsWith(".md")) || /源码|函数|实现|调用|回归测试|\.[jt]s\b/i.test(userText);
  if (wantsDocs) scopes.push("docs");
  if (wantsCode) scopes.push("code");
  const q = [...files, ...focus.objects, ...recentErrors.slice(0, 2), userText, focus.prior].filter(Boolean).join(" ");
  const query = redactContinuityText(q);
  const idx = evidenceInventory(info, agent, query, scopes, void 0, true);
  const names = /* @__PURE__ */ new Set();
  for (const d of idx.docs) {
    if (d.scope !== "code" || !files.includes(d.ref)) continue;
    for (const match of d.text.matchAll(/(?:\b(?:class|function|def|fn|func)\s+|\b)([a-zA-Z_$][\w$]{5,})\s*\(/g)) {
      if (!/^(?:return|function|require|constructor|String|Number|Boolean|Object|filter|includes)$/.test(match[1])) names.add(match[1]);
      if (names.size >= 8) break;
    }
    if (names.size >= 8) break;
  }
  const depth = focus.change || focus.action ? "\u884C\u52A8\u524D\u590D\u6838" : probing ? "\u7406\u7531\u4E0E\u53CD\u8BC1" : files.length ? "\u5BF9\u8C61\u4F9D\u636E" : "\u7EBF\u7D22";
  return evidenceNote(idx, `${query} ${[...names].join(" ")}`.trim(), focus, depth, linked);
}

// packages/core/src/map-relations.js
function stableId(text, len = 10) {
  const s = String(text ?? "");
  let h1 = 2166136261;
  let h2 = 16777619;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c + (i & 255) & 65535, 2246822507) >>> 0;
  }
  const hex = h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
  return hex.slice(0, Math.max(4, Math.min(16, len)));
}
function cardKeyInfo(ref) {
  const base = normRel(ref).split("/").pop() || "";
  const m = /^([A-Za-z]\d+)\.md$/i.exec(base);
  if (!m) return null;
  return { key: m[1], lookup: m[1].toUpperCase() };
}
function extractDateFromText(text, fallback = "") {
  const m = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(String(text ?? ""));
  return m ? m[1] : fallback;
}
var RELATION_BLOCK_START = "<!-- ledger-map-relations:start -->";
var RELATION_BLOCK_END = "<!-- ledger-map-relations:end -->";
var EFFECT_CHANGING_KINDS = /* @__PURE__ */ new Set([
  "revises",
  "corrects_error",
  "supersedes",
  "revokes",
  "contradicts"
]);
var RELATION_KINDS = Object.freeze([
  "revises",
  "corrects_error",
  "supersedes",
  "revokes",
  "extends",
  "same_origin",
  "contradicts",
  "unrelated",
  "merged_into",
  "alias_of"
]);
var OPEN_WORK_STATUSES = /* @__PURE__ */ new Set(["active", "blocked", "paused"]);
var ENDED_WORK_STATUSES = /* @__PURE__ */ new Set(["done", "cancelled"]);
var V5_HEADER_LINE_RE = /^>\s*\*\*(?:V5抬头|范围与触发|替代关系|结论与边界|进度与去向|为何如此[^*]*)\*\*/;
function buildLineIndex(raw, baseLine = 1) {
  const src = String(raw ?? "").replace(/^\uFEFF/, "");
  const lines = src.split(/\r\n?|\n/);
  const out = [];
  let inFrontmatter = false;
  let inFence = false;
  let inRelBlock = false;
  let titleSeen = false;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    const n = baseLine + i;
    let skip = false;
    let why = "";
    if (i === 0 && /^---\s*$/.test(text)) {
      inFrontmatter = true;
      skip = true;
      why = "frontmatter";
    } else if (inFrontmatter) {
      skip = true;
      why = "frontmatter";
      if (/^---\s*$/.test(text)) inFrontmatter = false;
    } else if (inRelBlock) {
      skip = true;
      why = "relation-block";
      if (text.includes(RELATION_BLOCK_END)) inRelBlock = false;
    } else if (text.includes(RELATION_BLOCK_START)) {
      inRelBlock = true;
      skip = true;
      why = "relation-block";
    } else if (/^ {0,3}(?:`{3,}|~{3,})/.test(text)) {
      inFence = !inFence;
      skip = true;
      why = "fence";
    } else if (inFence) {
      skip = true;
      why = "fence";
    } else if (/^\s*\[(?:dsh|ledger)-fp-link\]:/.test(text) || /^\s*(?:dsh|ledger)-fp-front:/.test(text)) {
      skip = true;
      why = "fingerprint-anchor";
    } else if (V5_HEADER_LINE_RE.test(text)) {
      skip = true;
      why = "v5-header";
    } else if (!titleSeen && /^#{1,3}\s/.test(text)) {
      titleSeen = true;
      skip = true;
      why = "card-title";
    }
    out.push({ n, i, text, skip, why });
  }
  return out;
}
var REVISE_HINT_RE = /改为|改按|改成|不再默认|不再采用|仅在.{0,12}才|已变|修订|推翻|废止|替代|取代|改口|撤销|取消|停止使用/;
var ERROR_FIX_HINT_RE = /误记|写反|读反|就地更正|纠错|纠正.{0,24}(?:错|误|漏|那条|事实)|其实当时已有|不是没有|当时已有|旧事实|事实错误|记错/;
var EXTEND_HINT_RE = /沿用|同一风险|补充|延续|保留.{0,12}(?:防|隔离|原则|措施)|未改|未取消|原话就是|见\s*[DELG]\d+|参考|援引|引用/;
var UNCHANGED_HINT_RE = /未取消|未改|仍保留|不变|依旧|依然|保留|不改变|并未改变/;
var NEGATION_RE = /(?:不应|不要|不得|不会|不能|不可|无法|不是|并非|并未|没有|未|别|勿|禁止|严禁|只读|仅参考|只参考|不用|无需|不)/;
var SESSION_INSTRUCTION_RE = /(?:只读|仅阅读|只查看|只参考|仅参考|不要(?:修改|改动|动|写|改)(?:任何)?(?:文件|内容|记忆|台账|代码|东西)?|别(?:改|动)(?:任何)?文件|禁止修改|不要动)/;
var ORAL_CHANGE_RE = /(?:以后|从现在起|今后|以后都|别再|不要再|不再|改为|改成|换成|取消|撤销|废止|停止|不用再|恢复为)/;
var ORAL_ERROR_FIX_RE = /(?:记错|写错|说错|其实当时|当时其实|不是没有|纠正一下|我纠正|错了)/;
var QUESTION_RE = /(?:[?？]\s*$)|(?:^(?:为什么|怎么|如何|是否|能不能|请问|我想问|问一下|帮我查|查一下))/;
var PROHIBIT_EDIT_RE = /(?:不要|别|禁止|严禁|不得|不用|无需)\s*(?:修改|改动|改|动|编辑|重写|删)/;
var REPLACEMENT_VERB_RE = /(?:改为|改成|换成|恢复为|调整为)/;
var NEGATION_WINDOW = 12;
var NEGATION_MAX_GAP = 8;
var CLAUSE_BOUNDARY_RE = /[，,。；;、|（）()【】\[\]—–\-:：]/;
var ADJACENT_NEGATION_RE = /(?:不应|不要|不得|不会|不能|不可|无法|不是|并非|并未|没有|未|别|勿|禁止|严禁|不用|无需|不)$/;
function firstHintIndex(re, line) {
  const m = re.exec(line);
  return m ? m.index : -1;
}
function negatedBefore(line, index) {
  if (index < 0) return false;
  const before = line.slice(Math.max(0, index - NEGATION_WINDOW), index);
  const seg = before.split(CLAUSE_BOUNDARY_RE).pop() || "";
  if (!seg) return false;
  if (ADJACENT_NEGATION_RE.test(seg)) return true;
  return seg.length <= NEGATION_MAX_GAP && NEGATION_RE.test(seg);
}
function hintWithNegation(re, line) {
  const idx = firstHintIndex(re, line);
  if (idx < 0) return { hit: false, negated: false, index: -1 };
  return { hit: true, negated: negatedBefore(line, idx), index: idx };
}
var STRUCTURED_MARKER_RE = /^ {0,3}(?:[-*]\s+)?\[(claim|corrects|review):([\w.-]{1,80})\]\s*(.*)$/;
var INLINE_MARKER_RE = /\[(claim|corrects|review):([\w.-]{1,80})\]/;
var SUPPORT_PREFIX_RE = /^\s*(?:[-*|]\s*)?(?:依据|来源|证据|原话|出处|理由|背景)\s*[:：]/;
function classifyStatement(line, { titleCitesTarget = false, cardTitle = "" } = {}) {
  const text = String(line ?? "");
  const marker2 = INLINE_MARKER_RE.exec(text);
  const rev = hintWithNegation(REVISE_HINT_RE, text);
  const err = hintWithNegation(ERROR_FIX_HINT_RE, text);
  const ext = hintWithNegation(EXTEND_HINT_RE, text);
  const titleRev = titleCitesTarget ? hintWithNegation(REVISE_HINT_RE, cardTitle) : { hit: false, negated: false };
  const titleErr = titleCitesTarget ? hintWithNegation(ERROR_FIX_HINT_RE, cardTitle) : { hit: false, negated: false };
  const errorFix = err.hit && !err.negated || titleErr.hit && !titleErr.negated;
  const revise = rev.hit && !rev.negated || titleRev.hit && !titleRev.negated;
  const extend = ext.hit && !ext.negated;
  const negatedChange = err.hit && err.negated || rev.hit && rev.negated;
  if (errorFix) return { kind: "corrects_error", negated: false, strength: marker2 ? "marker" : "text", reason: "error-fix-hint" };
  if (revise) return { kind: "revises", negated: false, strength: marker2 ? "marker" : "text", reason: "revise-hint" };
  if (extend) {
    return {
      kind: "extends",
      negated: negatedChange,
      strength: marker2 ? "marker" : "text",
      reason: negatedChange ? "extend-with-negated-change" : "extend-hint"
    };
  }
  if (negatedChange) {
    return { kind: "same_origin", negated: true, strength: "text", reason: "negated-change" };
  }
  if (marker2 && marker2[1] !== "claim") {
    return { kind: "revises", negated: false, strength: "marker", reason: "structured-marker" };
  }
  return { kind: null, negated: false, strength: "", reason: "no-signal" };
}
function isEvidenceSupportLine(line, targetLookup = "") {
  const text = String(line ?? "");
  if (!text.trim()) return false;
  if (/^#{1,6}\s/.test(text)) return false;
  if (INLINE_MARKER_RE.test(text)) return true;
  if (SUPPORT_PREFIX_RE.test(text)) return true;
  if (/\b20\d{2}-\d{2}-\d{2}\b/.test(text)) return true;
  if (targetLookup && new RegExp(`\\b${targetLookup}\\b`, "i").test(text)) return true;
  return false;
}
function extendEvidenceBlock(index, startIdx, targetLookup = "", maxSpan = 6) {
  const start = index[startIdx];
  let endLine = start.n;
  const block = [start];
  for (let j = startIdx + 1; j < index.length && j <= startIdx + maxSpan; j++) {
    const L = index[j];
    if (L.skip) {
      if (L.why === "fence" || L.why === "relation-block" || L.why === "card-title") break;
      continue;
    }
    if (!L.text.trim()) break;
    if (!isEvidenceSupportLine(L.text, targetLookup)) break;
    block.push(L);
    endLine = L.n;
  }
  return { startLine: start.n, endLine, block };
}
function effectiveDateOf(block, primary) {
  const rows = [primary, ...block.filter((L) => L !== primary)];
  const explicit = rows.find((L) => SUPPORT_PREFIX_RE.test(L.text) && /\b20\d{2}-\d{2}-\d{2}\b/.test(L.text));
  if (explicit) {
    return { date: extractDateFromText(explicit.text, ""), source: "support-line", line: explicit.n };
  }
  const onPrimary = /\b20\d{2}-\d{2}-\d{2}\b/.test(primary.text);
  if (onPrimary) return { date: extractDateFromText(primary.text, ""), source: "evidence-line", line: primary.n };
  const anyDate = rows.find((L) => /\b20\d{2}-\d{2}-\d{2}\b/.test(L.text));
  if (anyDate) return { date: extractDateFromText(anyDate.text, ""), source: "support-line", line: anyDate.n };
  return { date: "", source: "unknown", line: null };
}
function cardIndexOf(cards) {
  const idx = /* @__PURE__ */ new Map();
  for (const c of cards || []) {
    const info = cardKeyInfo(c.ref) || { key: c.key, lookup: String(c.lookupKey || c.key || "").toUpperCase() };
    if (!info.lookup) continue;
    idx.set(info.lookup, { ...c, key: c.key || info.key, lookupKey: info.lookup });
  }
  return idx;
}
function headerOf(card) {
  return card?.header && typeof card.header === "object" ? card.header : {};
}
function recordedAtOf(card) {
  const h = headerOf(card);
  return String(h.updated || h.created || "").slice(0, 10) || "";
}
function baseLineOf(card) {
  return Number(card?.startLine || 1) || 1;
}
function extractCardRelations(cards, opts = {}) {
  const index = cardIndexOf(cards);
  const relations = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (r) => {
    const k = `${r.kind}|${r.fromCard || r.fromRef}|${r.toCard || r.toRef}|${r.evidenceRef}|${r.evidenceLine}`;
    if (seen.has(k)) return;
    seen.add(k);
    relations.push(r);
  };
  for (const card of index.values()) {
    const h = headerOf(card);
    if (h.replacedBy) {
      const targetLookup = String(h.replacedBy).toUpperCase();
      const target = index.get(targetLookup);
      push({
        id: `tag_sup_${targetLookup}_${card.lookupKey}`,
        fromCard: target?.key || targetLookup,
        fromRef: target?.ref || `decisions/${targetLookup}.md`,
        toCard: card.key,
        toRef: card.ref,
        kind: "supersedes",
        source: "structured_tag",
        confirmed: true,
        strength: "marker",
        rangeKnown: true,
        scopeNote: `${targetLookup} \u66FF\u4EE3 ${card.lookupKey}`,
        effectiveAt: "",
        effectiveAtKnown: false,
        effectiveAtSource: "unknown",
        recordedAt: recordedAtOf(card),
        evidenceRef: card.ref,
        evidenceLine: baseLineOf(card),
        evidenceEndLine: baseLineOf(card),
        evidenceLines: [baseLineOf(card)],
        evidenceSnippet: `replaced_by: ${targetLookup}`,
        subjectCard: card.lookupKey
      });
    }
    for (const oldRaw of h.supersedes || []) {
      const oldLookup = String(oldRaw).toUpperCase();
      const oldCard = index.get(oldLookup);
      push({
        id: `tag_sup_${card.lookupKey}_${oldLookup}`,
        fromCard: card.key,
        fromRef: card.ref,
        toCard: oldCard?.key || oldLookup,
        toRef: oldCard?.ref || `decisions/${oldLookup}.md`,
        kind: "supersedes",
        source: "structured_tag",
        confirmed: true,
        strength: "marker",
        rangeKnown: true,
        scopeNote: `${card.lookupKey} \u66FF\u4EE3 ${oldLookup}`,
        effectiveAt: "",
        effectiveAtKnown: false,
        effectiveAtSource: "unknown",
        recordedAt: recordedAtOf(card),
        evidenceRef: card.ref,
        evidenceLine: baseLineOf(card),
        evidenceEndLine: baseLineOf(card),
        evidenceLines: [baseLineOf(card)],
        evidenceSnippet: `supersedes: ${oldLookup}`,
        subjectCard: oldLookup
      });
    }
  }
  const claimMap = /* @__PURE__ */ new Map();
  for (const card of index.values()) {
    if (card.scope && card.scope !== "decisions") continue;
    const lineIndex = buildLineIndex(card.text, baseLineOf(card));
    for (const L of lineIndex) {
      if (L.skip) continue;
      const m = STRUCTURED_MARKER_RE.exec(L.text);
      if (!m) continue;
      const item = {
        kind: m[1],
        claimId: m[2],
        text: m[3].trim(),
        ref: normRel(card.ref),
        cardKey: card.key,
        lookup: card.lookupKey,
        line: L.n,
        lineRef: L,
        version: card.version,
        card
      };
      if (!claimMap.has(item.claimId)) claimMap.set(item.claimId, []);
      claimMap.get(item.claimId).push(item);
    }
  }
  for (const [claimId, items] of claimMap.entries()) {
    const baseClaims = items.filter((i) => i.kind === "claim");
    const edits = items.filter((i) => i.kind === "corrects");
    for (const ed of edits) {
      for (const base of baseClaims) {
        if (base.ref === ed.ref) continue;
        const lineIndex = buildLineIndex(ed.card.text, baseLineOf(ed.card));
        const startIdx = lineIndex.findIndex((L) => L.n === ed.line);
        const blk = startIdx >= 0 ? extendEvidenceBlock(lineIndex, startIdx, base.lookup) : { startLine: ed.line, endLine: ed.line, block: [ed.lineRef] };
        const eff = effectiveDateOf(blk.block, ed.lineRef);
        push({
          id: `tag_claim_${ed.lookup}_${base.lookup}_${claimId}`,
          fromCard: ed.cardKey,
          fromRef: ed.ref,
          fromClaim: claimId,
          toCard: base.cardKey,
          toRef: base.ref,
          toClaim: claimId,
          kind: ERROR_FIX_HINT_RE.test(ed.text) ? "corrects_error" : "revises",
          source: "structured_tag",
          confirmed: true,
          strength: "marker",
          rangeKnown: true,
          scopeNote: `\u5224\u65AD [${claimId}]\uFF1A${ed.text.slice(0, 140)}`,
          effectiveAt: eff.date,
          effectiveAtKnown: Boolean(eff.date),
          effectiveAtSource: eff.source,
          effectiveAtLine: eff.line,
          recordedAt: recordedAtOf(ed.card),
          evidenceRef: ed.ref,
          evidenceLine: blk.startLine,
          evidenceEndLine: blk.endLine,
          evidenceLines: blk.block.map((L) => L.n),
          evidenceSnippet: ed.text.slice(0, 220),
          markerClaimId: claimId,
          subjectCard: base.lookup
        });
      }
    }
    if (edits.length > 1) {
      for (let i = 0; i < edits.length; i++) {
        for (let j = i + 1; j < edits.length; j++) {
          push({
            id: `tag_conflict_${edits[i].lookup}_${edits[j].lookup}_${claimId}`,
            fromCard: edits[i].cardKey,
            fromRef: edits[i].ref,
            fromClaim: claimId,
            toCard: edits[j].cardKey,
            toRef: edits[j].ref,
            toClaim: claimId,
            kind: "contradicts",
            source: "structured_tag",
            confirmed: true,
            strength: "marker",
            rangeKnown: true,
            scopeNote: `\u540C\u4E00\u5224\u65AD [${claimId}] \u5B58\u5728\u4E24\u6761\u5E76\u53D1\u4FEE\u8BA2\uFF0C\u672A\u786E\u8BA4\u4E3B\u6B21`,
            effectiveAt: "",
            effectiveAtKnown: false,
            effectiveAtSource: "unknown",
            recordedAt: recordedAtOf(edits[i].card),
            evidenceRef: edits[i].ref,
            evidenceLine: edits[i].line,
            evidenceEndLine: edits[i].line,
            evidenceLines: [edits[i].line],
            evidenceSnippet: `${edits[i].lookup} vs ${edits[j].lookup}`,
            subjectCard: edits[i].lookup
          });
        }
      }
    }
  }
  const grouped = /* @__PURE__ */ new Map();
  for (const card of index.values()) {
    if (card.scope && card.scope !== "decisions") continue;
    const lineIndex = buildLineIndex(card.text, baseLineOf(card));
    const title = String(card.title || "");
    for (let i = 0; i < lineIndex.length; i++) {
      const L = lineIndex[i];
      if (L.skip) continue;
      const line = L.text;
      if (!line.trim()) continue;
      const cited = [...new Set((line.match(/\b[DELG]\d+\b/gi) || []).map((k) => k.toUpperCase()))].filter(
        (k) => k !== card.lookupKey
      );
      if (!cited.length) continue;
      for (const targetLookup of cited) {
        const target = index.get(targetLookup);
        if (!target) continue;
        const titleCitesTarget = title.toUpperCase().includes(targetLookup);
        const verdict = classifyStatement(line, { titleCitesTarget, cardTitle: title });
        if (!verdict.kind) continue;
        const blk = extendEvidenceBlock(lineIndex, i, targetLookup);
        const eff = effectiveDateOf(blk.block, L);
        const ownNum = Number(String(card.lookupKey).slice(1));
        const tgtNum = Number(String(targetLookup).slice(1));
        let kind = verdict.kind;
        if (Number.isFinite(ownNum) && Number.isFinite(tgtNum) && ownNum < tgtNum && kind !== "extends") {
          kind = "same_origin";
        }
        const hasSpecificClause = /§|第\s*\d|条|项|外审|胶囊|阈值|70%|默认|隐私|隔离|开关|字段|条件/.test(line);
        const unchangedNote = UNCHANGED_HINT_RE.test(line) ? line.trim().slice(0, 180) : "";
        const rel = {
          id: `txt_${kind}_${card.lookupKey}_${targetLookup}_L${L.n}`,
          fromCard: card.key,
          fromRef: card.ref,
          toCard: target.key,
          toRef: target.ref,
          kind,
          source: "explicit_text_evidence",
          confirmed: false,
          // R5：候选，未核实前不得判有效
          strength: verdict.strength,
          negatedChange: verdict.negated === true,
          rangeKnown: hasSpecificClause,
          scopeNote: verdict.negated ? `\u660E\u786E\u58F0\u660E\u4E0D\u6539\u53D8 ${targetLookup}\uFF08\u5426\u5B9A\u5F0F\uFF0C\u4E0D\u6784\u6210\u6548\u529B\u53D8\u66F4\uFF09\uFF1A${line.trim().slice(0, 140)}` : hasSpecificClause ? line.trim().slice(0, 180) : `\u63D0\u53CA\u53D8\u66F4 ${targetLookup}\uFF0C\u4F46\u7CBE\u786E\u53D7\u5F71\u54CD\u53E5\u6BB5\u8303\u56F4\u4E0D\u660E\uFF0C\u8BF7\u6838\u5BF9\u539F\u6587\uFF08M26\uFF09`,
          unchangedNote,
          effectiveAt: eff.date,
          effectiveAtKnown: Boolean(eff.date),
          effectiveAtSource: eff.source,
          effectiveAtLine: eff.line,
          recordedAt: recordedAtOf(card),
          evidenceRef: card.ref,
          evidenceLine: blk.startLine,
          evidenceEndLine: blk.endLine,
          evidenceLines: blk.block.map((x) => x.n),
          evidenceSnippet: line.trim().slice(0, 220),
          subjectCard: targetLookup
        };
        const gk = `${kind}|${card.lookupKey}|${targetLookup}`;
        if (!grouped.has(gk)) grouped.set(gk, []);
        grouped.get(gk).push(rel);
      }
    }
  }
  for (const rows of grouped.values()) {
    rows.sort((a, b) => a.evidenceLine - b.evidenceLine);
    const primary = { ...rows[0] };
    const allLines = [...new Set(rows.flatMap((r) => r.evidenceLines))].sort((a, b) => a - b);
    primary.evidenceLines = allLines;
    primary.supportingCount = rows.length;
    if (!primary.effectiveAtKnown) {
      const withDate = rows.find((r) => r.effectiveAtKnown);
      if (withDate) {
        primary.effectiveAt = withDate.effectiveAt;
        primary.effectiveAtKnown = true;
        primary.effectiveAtSource = withDate.effectiveAtSource;
        primary.effectiveAtLine = withDate.effectiveAtLine;
      }
    }
    push(primary);
  }
  if (opts.includeNegated === false) {
    return relations.filter((r) => r.negatedChange !== true);
  }
  return relations;
}
function extractUserRelations(userMessages, cards, opts = {}) {
  const index = cardIndexOf(cards);
  const oralCorrections = [];
  const rejected = [];
  const relations = [];
  const seen = /* @__PURE__ */ new Set();
  for (const d of userMessages || []) {
    const ref = normRel(d.ref);
    const lines = String(d.text ?? "").split(/\r\n?|\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim() || line.startsWith("#")) continue;
      const lineNo = (Number(d.startLine || 1) || 1) + i;
      const change = ORAL_CHANGE_RE.test(line);
      const errFix = ORAL_ERROR_FIX_RE.test(line);
      const cited = [...new Set((line.match(/\b[DELG]\d+\b/gi) || []).map((k) => k.toUpperCase()))];
      const resolved = cited.filter((k) => index.has(k));
      const unresolvedCards = cited.filter((k) => !index.has(k));
      const at = extractDateFromText(line, "");
      const base = {
        id: `oral_${stableId(`${ref}:${lineNo}:${line}`)}`,
        ref,
        line: lineNo,
        version: d.version || "",
        address: `ev:logs:${ref}${d.version ? `@${String(d.version).slice(0, 12)}` : ""}#L${lineNo}`,
        at,
        citedCards: cited,
        unresolvedCards,
        text: line.trim().slice(0, 320),
        source: "user_oral_correction"
      };
      if (!change && !errFix) {
        if (cited.length) {
          const nrev = hintWithNegation(REVISE_HINT_RE, line);
          const nerr = hintWithNegation(ERROR_FIX_HINT_RE, line);
          if (nrev.hit && nrev.negated || nerr.hit && nerr.negated) {
            rejected.push({ ...base, rejectedReason: "negated", note: "\u539F\u8BDD\u660E\u786E\u5426\u5B9A\u8BE5\u53D8\u66F4\uFF0C\u4E0D\u6784\u6210\u6539\u53E3\u3002" });
          } else if (QUESTION_RE.test(line.trim())) {
            rejected.push({ ...base, rejectedReason: "question", note: "\u63D0\u95EE\u4E0D\u662F\u6539\u53E3\uFF0C\u4E0D\u5F97\u636E\u6B64\u5224\u65E7\u5361\u5931\u6548\u3002" });
          } else if (SESSION_INSTRUCTION_RE.test(line) || PROHIBIT_EDIT_RE.test(line)) {
            rejected.push({
              ...base,
              rejectedReason: "session_instruction",
              note: "\u4F1A\u8BDD\u7EA7\u4E34\u65F6\u6307\u4EE4\uFF08\u53EA\u8BFB/\u4E0D\u8981\u6539\u6587\u4EF6\uFF09\u4E0D\u662F\u5BF9\u8BB0\u5FC6\u7684\u6539\u53E3\uFF0C\u4E0D\u5F97\u62FF\u6765\u7EA6\u675F\u73B0\u5728\uFF08M04\uFF09\u3002"
            });
          }
        }
        continue;
      }
      if (QUESTION_RE.test(line.trim())) {
        rejected.push({ ...base, rejectedReason: "question", note: "\u63D0\u95EE\u4E0D\u662F\u6539\u53E3\uFF0C\u4E0D\u5F97\u636E\u6B64\u5224\u65E7\u5361\u5931\u6548\u3002" });
        continue;
      }
      const rev = hintWithNegation(REVISE_HINT_RE, line);
      const err = hintWithNegation(ERROR_FIX_HINT_RE, line);
      if (rev.hit && rev.negated || err.hit && err.negated) {
        rejected.push({ ...base, rejectedReason: "negated", note: "\u539F\u8BDD\u660E\u786E\u5426\u5B9A\u8BE5\u53D8\u66F4\uFF0C\u4E0D\u6784\u6210\u6539\u53E3\u3002" });
        continue;
      }
      if (SESSION_INSTRUCTION_RE.test(line) && !(change && resolved.length)) {
        rejected.push({
          ...base,
          rejectedReason: "session_instruction",
          note: "\u4F1A\u8BDD\u7EA7\u4E34\u65F6\u6307\u4EE4\uFF08\u53EA\u8BFB/\u4E0D\u8981\u6539\u6587\u4EF6\uFF09\u4E0D\u662F\u5BF9\u8BB0\u5FC6\u7684\u6539\u53E3\uFF0C\u4E0D\u5F97\u62FF\u6765\u7EA6\u675F\u73B0\u5728\uFF08M04\uFF09\u3002"
        });
        continue;
      }
      if (PROHIBIT_EDIT_RE.test(line) && !REPLACEMENT_VERB_RE.test(line)) {
        rejected.push({
          ...base,
          rejectedReason: "session_instruction",
          note: "\u539F\u8BDD\u7981\u6B62\u7684\u662F\u7F16\u8F91\u52A8\u4F5C\uFF08\u4E0D\u8981\u4FEE\u6539/\u4E0D\u8981\u52A8\uFF09\uFF0C\u4E0D\u662F\u5BF9\u65E2\u6709\u51B3\u5B9A\u7684\u6539\u53E3\u3002"
        });
        continue;
      }
      if (!resolved.length) {
        rejected.push({
          ...base,
          rejectedReason: unresolvedCards.length ? "unresolved_object" : "no_object",
          needsScopeCheck: true,
          note: "\u6709\u53D8\u66F4\u4FE1\u53F7\u4F46\u5BF9\u8C61\u65E0\u6CD5\u5B9A\u4F4D\u5230\u5177\u4F53\u5361\u7247\uFF0C\u6309\u672A\u6838\u5B9E\u4F9D\u636E\u4FDD\u7559\uFF0C\u4E0D\u81EA\u52A8\u5224\u4EFB\u4F55\u5361\u5931\u6548\uFF08M110\uFF09\u3002"
        });
        continue;
      }
      const kind = errFix && !change ? "corrects_error" : errFix ? "corrects_error" : "revises";
      const item = {
        ...base,
        changeKind: kind,
        confirmed: true,
        rangeKnown: false,
        needsScopeCheck: true,
        note: "\u7528\u6237\u539F\u8BDD\u76F4\u63A5\u6539\u53E3\uFF08\u65E0\u6B63\u5F0F\u5361\u4ECD\u6709\u6548\uFF0CM110\uFF09\uFF1B\u53D7\u5F71\u54CD\u8303\u56F4\u672A\u6838\uFF0C\u9700\u7ED3\u5408\u524D\u540E\u6587\u786E\u8BA4\u3002"
      };
      oralCorrections.push(item);
      for (const targetLookup of resolved) {
        const target = index.get(targetLookup);
        const rid = `oral_${item.id}_${targetLookup}`;
        if (seen.has(rid)) continue;
        seen.add(rid);
        relations.push({
          id: rid,
          fromCard: null,
          fromRef: ref,
          toCard: target.key,
          toRef: target.ref,
          kind,
          source: "user_oral_correction",
          confirmed: true,
          strength: "user-oral",
          rangeKnown: false,
          scopeNote: `\u7528\u6237\u539F\u8BDD\u76F4\u63A5\u6539\u53E3\uFF08\u65E0\u6B63\u5F0F\u5361\u4ECD\u6709\u6548\uFF0CM110\uFF09\uFF1A${item.text.slice(0, 140)}`,
          effectiveAt: at,
          effectiveAtKnown: Boolean(at),
          effectiveAtSource: at ? "user-message" : "unknown",
          effectiveAtLine: at ? lineNo : null,
          recordedAt: at,
          evidenceRef: ref,
          evidenceLine: lineNo,
          evidenceEndLine: lineNo,
          evidenceLines: [lineNo],
          evidenceSnippet: item.text,
          subjectCard: targetLookup
        });
      }
    }
  }
  return { oralCorrections, rejected, relations };
}
function summarizeAsOf(relations, asOf) {
  const date = String(asOf || "").slice(0, 10);
  const applicableAtDate = [];
  const backfilled = [];
  const errorFixes = [];
  const laterChanges = [];
  const unknownEffectiveAt = [];
  const candidates = [];
  for (const r of relations || []) {
    const eff = String(r.effectiveAt || "").slice(0, 10);
    const rec = String(r.recordedAt || "").slice(0, 10);
    const known = r.effectiveAtKnown !== false && Boolean(eff);
    const isBackfilled = Boolean(known && rec && rec > date);
    const entry = {
      ...r,
      effectiveAt: eff,
      recordedAt: rec,
      effectiveAtKnown: known,
      backfilled: isBackfilled,
      dateBasis: known ? "effective" : "unknown"
    };
    if (r.confirmed !== true) {
      candidates.push({
        ...entry,
        note: known ? `\u5019\u9009\u5F85\u6838\uFF1A\u6587\u672C\u8BC1\u636E\u6307\u5411 ${eff} \u751F\u6548${isBackfilled ? `\uFF08\u4E8E ${rec} \u8865\u5F55\uFF0CM80\uFF09` : ""}\uFF1B\u672A\u786E\u8BA4\u524D\u4E0D\u5F97\u5224\u4E3A\u5DF2\u751F\u6548\u3002` : "\u5019\u9009\u5F85\u6838\uFF1A\u6587\u672C\u8BC1\u636E\u672A\u5199\u660E\u751F\u6548\u65E5\u671F\uFF1B\u672A\u786E\u8BA4\u524D\u4E0D\u5F97\u5224\u4E3A\u5DF2\u751F\u6548\u3002"
      });
      continue;
    }
    if (r.kind === "corrects_error") {
      errorFixes.push({
        ...entry,
        note: `\u5F53\u65F6\u8BB0\u4F5C\u65E7\u8BF4\u6CD5\uFF0C\u540E\u4E8E ${rec || "\u540E\u6765"} \u6838\u5B9E\u5F53\u65F6\u5B9E\u9645\u60C5\u51B5\u6709\u8BEF\uFF08\u7EA0\u6B63\u8BEF\u8BB0\uFF0CM41\uFF09\uFF1B\u5BF9 ${date} \u4E4B\u524D\u7684\u65F6\u70B9\u540C\u6837\u6210\u7ACB\u3002`
      });
      continue;
    }
    if (!known) {
      unknownEffectiveAt.push({
        ...entry,
        note: "\u8BE5\u53D8\u66F4\u6CA1\u6709\u53EF\u6838\u5B9E\u7684\u751F\u6548\u65E5\u671F\uFF0C\u65E2\u4E0D\u80FD\u5224\u4E3A\u5F53\u65F6\u5DF2\u751F\u6548\uFF0C\u4E5F\u4E0D\u80FD\u5224\u4E3A\u540E\u6765\u624D\u53D1\u751F\uFF08M80\uFF09\u3002"
      });
      continue;
    }
    if (eff <= date) {
      const withNote = {
        ...entry,
        note: isBackfilled ? `\u53D1\u751F\u4E8E ${eff}\uFF08\u4E8E ${rec} \u8865\u5F55\uFF0CM80\uFF09\uFF0C\u5728 ${date} \u65F6\u5DF2\u5B9E\u9645\u751F\u6548\u3002` : `\u5728 ${date} \u65F6\u5DF2\u751F\u6548\u3002`
      };
      applicableAtDate.push(withNote);
      if (isBackfilled) backfilled.push(withNote);
    } else {
      laterChanges.push({ ...entry, note: `\u53D1\u751F\u4E8E ${eff}\uFF0C\u665A\u4E8E ${date}\u3002` });
    }
  }
  return {
    asOf: date,
    applicableAtDate,
    backfilled,
    errorFixes,
    laterChanges,
    unknownEffectiveAt,
    candidates,
    note: "applicableAtDate \u53EA\u542B\u5DF2\u786E\u8BA4\u5173\u7CFB\uFF1B\u672A\u786E\u8BA4\u7684\u6587\u672C\u8BC1\u636E\u4E00\u5F8B\u5728 candidates\uFF0C\u751F\u6548\u65E5\u4E0D\u660E\u7684\u5728 unknownEffectiveAt\u3002"
  };
}
function safeThreadFileName(id) {
  const raw = String(id ?? "");
  const cleaned = raw.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\.{2,}/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  if (cleaned && cleaned === raw) return cleaned;
  return `${cleaned || "thread"}-${stableId(raw, 8)}`;
}
function deriveThreads(cards, relations, registeredThreads = [], opts = {}) {
  const maxItems = Number(opts.maxItems) > 0 ? Number(opts.maxItems) : 25;
  const index = cardIndexOf(cards);
  const threads = [];
  const usedIds = /* @__PURE__ */ new Set();
  for (const t of registeredThreads || []) {
    const id = String(t.id || "");
    if (!id || usedIds.has(id)) continue;
    usedIds.add(id);
    threads.push({ ...t, id, source: t.source || "registered" });
  }
  const registeredSubjects = /* @__PURE__ */ new Set();
  for (const t of threads) {
    for (const it of t.items || []) {
      const k = String(it.cardKey || "").toUpperCase();
      if (k) registeredSubjects.add(k);
    }
  }
  const bySubject = /* @__PURE__ */ new Map();
  for (const r of relations || []) {
    if (r.kind === "unrelated" || r.kind === "alias_of" || r.kind === "merged_into") continue;
    if (!EFFECT_CHANGING_KINDS.has(r.kind)) continue;
    const subject = String(r.subjectCard || r.toCard || r.toRef || "").toUpperCase();
    if (!subject) continue;
    if (!bySubject.has(subject)) bySubject.set(subject, []);
    bySubject.get(subject).push(r);
  }
  for (const [subject, coreRels] of [...bySubject.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (registeredSubjects.has(subject)) continue;
    const subjectCard = index.get(subject);
    if (!subjectCard) continue;
    const involved = /* @__PURE__ */ new Map();
    involved.set(subject, subjectCard);
    const rels = [];
    const seenRel = /* @__PURE__ */ new Set();
    const addRel = (r) => {
      if (seenRel.has(r.id)) return;
      seenRel.add(r.id);
      rels.push(r);
    };
    for (const r of coreRels) addRel(r);
    for (const r of relations || []) {
      if (r.kind === "unrelated" || r.kind === "alias_of") continue;
      const a = String(r.fromCard || r.fromRef || "").toUpperCase();
      const b = String(r.toCard || r.toRef || "").toUpperCase();
      if (a !== subject && b !== subject) continue;
      addRel(r);
      for (const k of [a, b]) {
        if (k && k !== subject && index.has(k)) involved.set(k, index.get(k));
      }
    }
    let items = [...involved.values()];
    let partial = false;
    let omittedCount = 0;
    if (items.length > maxItems) {
      const keep = /* @__PURE__ */ new Set([subject]);
      for (const r of coreRels) {
        const a = String(r.fromCard || r.fromRef || "").toUpperCase();
        const b = String(r.toCard || r.toRef || "").toUpperCase();
        if (a) keep.add(a);
        if (b) keep.add(b);
      }
      const kept = items.filter((c) => keep.has(c.lookupKey));
      omittedCount = items.length - kept.length;
      partial = true;
      items = kept;
    }
    const id = `auto-${subject.toLowerCase()}`;
    if (usedIds.has(id)) continue;
    usedIds.add(id);
    const h = headerOf(subjectCard);
    threads.push({
      id,
      title: `${subjectCard.title || subject} \u7684\u6CBF\u9769`,
      source: "derived_relations",
      status: rels.some((r) => r.kind === "contradicts") ? "conflict_unresolved" : "active",
      subjectCard: subject,
      aliases: [],
      partial,
      omittedCount,
      items: items.map((c) => ({
        cardKey: c.key,
        lookupKey: c.lookupKey,
        ref: c.ref,
        scope: c.scope,
        title: c.title,
        status: c.status,
        version: c.version,
        address: c.address || "",
        at: h.created || "",
        recordedAt: recordedAtOf(c)
      })),
      relations: rels
    });
  }
  return threads;
}
function diffRelationsBetweenDates(cards, relations, fromDate, toDate, opts = {}) {
  const t1 = String(fromDate || "").slice(0, 10);
  const t2 = String(toDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t1) || !/^\d{4}-\d{2}-\d{2}$/.test(t2)) {
    return { ok: false, reason: "\u8BF7\u63D0\u4F9B YYYY-MM-DD \u683C\u5F0F\u7684\u4E24\u4E2A\u65E5\u671F\uFF08fromDate / toDate\uFF09\u3002" };
  }
  const thread = opts.threadId ? (opts.threads || []).find((x) => x.id === opts.threadId) : null;
  if (opts.threadId && !thread) return { ok: false, reason: `\u672A\u627E\u5230\u95EE\u9898\u4E3B\u7EBF\uFF1A${opts.threadId}` };
  const allowed = thread ? new Set((thread.items || []).map((i) => String(i.lookupKey || i.cardKey || "").toUpperCase())) : null;
  const added = [];
  const revised = [];
  const revoked = [];
  const errorCorrected = [];
  const unknownEffectiveAt = [];
  const candidates = [];
  for (const card of cards || []) {
    const lookup = String(card.lookupKey || card.key || "").toUpperCase();
    if (allowed && !allowed.has(lookup)) continue;
    const d = String(headerOf(card).created || "").slice(0, 10);
    if (d && d > t1 && d <= t2) {
      added.push({ cardKey: card.key, ref: card.ref, title: card.title, date: d, address: card.address || "" });
    }
  }
  for (const r of relations || []) {
    const a = String(r.fromCard || r.fromRef || "").toUpperCase();
    const b = String(r.toCard || r.toRef || "").toUpperCase();
    if (allowed && !allowed.has(a) && !allowed.has(b)) continue;
    if (r.confirmed !== true) {
      candidates.push(r);
      continue;
    }
    const eff = String(r.effectiveAt || "").slice(0, 10);
    const rec = String(r.recordedAt || "").slice(0, 10);
    const known = r.effectiveAtKnown !== false && Boolean(eff);
    if (!known) {
      unknownEffectiveAt.push({
        ...r,
        dateBasis: "unknown",
        recordedAt: rec,
        note: rec ? `\u751F\u6548\u65E5\u672A\u5199\u660E\uFF1B\u8865\u8BB0\u4E8E ${rec}\uFF0C\u4E0D\u5F97\u5F53\u4F5C\u751F\u6548\u65E5\u3002` : "\u751F\u6548\u65E5\u4E0E\u8865\u8BB0\u65E5\u90FD\u4E0D\u53EF\u6838\u5B9E\u3002"
      });
      continue;
    }
    const row = { ...r, dateBasis: "effective", date: eff };
    const d = eff;
    if (d <= t1 || d > t2) continue;
    if (r.kind === "corrects_error") errorCorrected.push(row);
    else if (r.kind === "revokes" || r.kind === "supersedes") revoked.push(row);
    else if (r.kind === "revises") revised.push(row);
  }
  return {
    ok: true,
    fromDate: t1,
    toDate: t2,
    threadId: opts.threadId || null,
    added,
    revised,
    revoked,
    errorCorrected,
    unknownEffectiveAt,
    unknownDate: unknownEffectiveAt,
    // 兼容旧字段名
    candidates,
    note: "candidates \u4E3A\u672A\u786E\u8BA4\u7684\u6587\u672C\u8BC1\u636E\uFF0C\u4E0D\u8BA1\u5165\u5DF2\u53D1\u751F\u7684\u53D8\u66F4\uFF1BunknownEffectiveAt \u4E3A\u751F\u6548\u65E5\u4E0D\u660E\u7684\u5173\u7CFB\uFF08\u4E0D\u6309\u8865\u8BB0\u65E5\u9876\u66FF\uFF09\u3002"
  };
}
function activeLedgerItems(text, ref = "", baseLine = 1) {
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  const lines = src.split(/\r\n?|\n/);
  const open = [];
  const ended = [];
  const issues = [];
  let inFence = false;
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const rawStatus = String(cur.fields["\u72B6\u6001"] || "").replace(/<!--.*?-->/g, "").trim();
    const status = (rawStatus.split(/[·\s|]/)[0] || "").trim().toLowerCase();
    const item = {
      workId: cur.workId,
      title: cur.title,
      ref: normRel(ref),
      line: cur.line,
      status: status || "unknown",
      rawStatus,
      progress: cur.fields["\u8FDB\u5C55"] || "",
      gap: cur.fields["\u7F3A\u53E3"] || "",
      next: cur.fields["\u4E0B\u4E00\u6B65"] || "",
      evidence: cur.fields["\u8BC1\u636E"] || ""
    };
    if (OPEN_WORK_STATUSES.has(status)) open.push(item);
    else if (ENDED_WORK_STATUSES.has(status)) ended.push(item);
    else {
      issues.push({
        ...item,
        statusValid: false,
        reason: status ? `\u4E8B\u9879\u72B6\u6001\u300C${status}\u300D\u4E0D\u5728\u53D7\u652F\u6301\u679A\u4E3E\uFF08active/blocked/paused/done/cancelled\uFF09\u5185\uFF0C\u672A\u5F53\u4F5C\u5F53\u524D\u5DE5\u4F5C\u3002` : "\u4E8B\u9879\u7F3A\u5C11\u72B6\u6001\u884C\uFF0C\u65E0\u6CD5\u5224\u65AD\u662F\u5426\u4ECD\u5728\u8FDB\u884C\uFF0C\u672A\u5F53\u4F5C\u5F53\u524D\u5DE5\u4F5C\u3002"
      });
    }
    cur = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^ {0,3}(?:`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const h = /^##\s+事项\s+\[([^\]]+)\]\s*·\s*(.+)$/.exec(line);
    if (h) {
      flush();
      cur = { workId: h[1].trim(), title: h[2].trim(), line: baseLine + i, fields: {} };
      continue;
    }
    if (/^##\s/.test(line)) {
      flush();
      continue;
    }
    if (cur) {
      const f = /^-\s*([^：:]{1,12})[：:]\s*(.*)$/.exec(line);
      if (f) cur.fields[f[1].trim()] = f[2].trim();
    }
  }
  flush();
  return { open, ended, issues };
}
function resolveTitle({ cardTitle = "", docTitle = "", ref = "", docText = "" } = {}) {
  if (cardTitle && cardTitle.trim()) return { title: cardTitle.trim(), titleSource: "card" };
  const head = String(docTitle || "").trim();
  const firstLine = String(docText || "").split(/\r\n?|\n/).find((l) => l.trim()) || "";
  const looksLikeHeading = /^#{1,6}\s+\S/.test(firstLine);
  if (head && (looksLikeHeading || head !== firstLine.trim().slice(0, 120))) {
    return { title: head, titleSource: "heading" };
  }
  if (head && head.length <= 60 && !/[。；;]/.test(head)) return { title: head, titleSource: "heading" };
  return { title: normRel(ref).split("/").pop() || normRel(ref) || "\uFF08\u65E0\u6807\u9898\uFF09", titleSource: "filename" };
}

// packages/core/src/map-curation.js
import fs22 from "node:fs";
import path26 from "node:path";
var LOCK_REL = "_memory-map/_lock/curation.lock";
var BACKUP_DIR_REL = "_memory-map/_backups";
function normKey(key) {
  return String(key ?? "").trim().toUpperCase();
}
function originalKeyOfRef(ref) {
  const base = path26.posix.basename(normRel(ref));
  return base.endsWith(".md") ? base.slice(0, -3) : base;
}
function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function countOccurrences(haystack, needle) {
  const h = String(haystack ?? "");
  const n = String(needle ?? "");
  if (n === "") return 0;
  let count = 0;
  let idx = h.indexOf(n);
  while (idx >= 0) {
    count += 1;
    idx = h.indexOf(n, idx + n.length);
  }
  return count;
}
function removeOnce(haystack, needle) {
  const h = String(haystack ?? "");
  const n = String(needle ?? "");
  const idx = h.indexOf(n);
  if (idx < 0) return null;
  return h.slice(0, idx) + h.slice(idx + n.length);
}
function sameLineMultiset(a, b) {
  const norm = (s) => String(s ?? "").replace(/\r\n/g, "\n").split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => l.trim() !== "").sort();
  const la = norm(a);
  const lb = norm(b);
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i += 1) if (la[i] !== lb[i]) return false;
  return true;
}
function inspectOriginal(raw, want = {}) {
  const text = typeof raw === "string" ? raw : "";
  const fp = readFingerprint3(text);
  if (!fp.ok) {
    const noCarrier = /三处载体都没有/.test(String(fp.reason || ""));
    if (noCarrier && want.allowUnsealed === true) {
      return {
        ok: true,
        unsealed: true,
        fp: null,
        originalKey: String(want.key ?? ""),
        signKey: String(want.key ?? ""),
        kind: String(want.kind ?? ""),
        project: String(want.projectId ?? "")
      };
    }
    return {
      ok: false,
      kind: noCarrier ? "no_identity" : "corrupt_seal",
      reason: noCarrier ? "\u539F\u4EF6\u6CA1\u6709\u6307\u7EB9\u8F7D\u4F53\uFF0C\u65E0\u6CD5\u6838\u8EAB\u4EFD/\u9879\u76EE/\u7C7B\u578B/\u5185\u5BB9 \u21D2 \u62D2\u7EDD\u6539\u5199\u4E0E\u91CD\u7B7E\uFF08\u9700\u8981\u663E\u5F0F allowUnsealed\uFF09" : `\u6307\u7EB9/\u4FDD\u62A4\u6807\u8BB0\u5F02\u5E38\uFF1A${fp.reason}`
    };
  }
  const seal = verifySeal2(text, fp);
  if (!seal.ok) {
    return { ok: false, kind: "seal_mismatch", reason: `\u5185\u5BB9\u5C01\u5370\u6821\u9A8C\u5931\u8D25\uFF1A${seal.reason}` };
  }
  const idProject = String(fp.id?.project ?? "");
  if (want.projectId && idProject && idProject !== want.projectId) {
    return {
      ok: false,
      kind: "identity_mismatch",
      reason: `\u6307\u7EB9 project=${idProject} \u4E0E\u5F53\u524D\u9879\u76EE ${want.projectId} \u4E0D\u7B26 \u21D2 \u62D2\u7EDD\u6539\u5199`
    };
  }
  const idKind = String(fp.id?.kind ?? "");
  if (want.kind && idKind && idKind !== want.kind) {
    return {
      ok: false,
      kind: "identity_mismatch",
      reason: `\u6307\u7EB9 kind=${idKind} \u4E0E\u9884\u671F ${want.kind} \u4E0D\u7B26 \u21D2 \u62D2\u7EDD\u6539\u5199`
    };
  }
  const rawKey = String(fp.id?.key ?? "");
  const decoded = decodeKey(rawKey);
  if (want.key && decoded !== String(want.key)) {
    return {
      ok: false,
      kind: "key_mismatch",
      reason: `\u6307\u7EB9 key=${rawKey}\uFF08\u89E3\u7801 ${decoded}\uFF09\u4E0E\u6587\u4EF6\u952E ${want.key} \u4E0D\u7B26 \u21D2 \u62D2\u7EDD\u6539\u5199\uFF08\u6309\u539F\u952E\u8BFB\u56DE\u9700\u8981\u9010\u5B57\u4E00\u81F4\uFF09`
    };
  }
  return {
    ok: true,
    unsealed: false,
    fp,
    originalKey: decoded || String(want.key ?? ""),
    /** 重签时**逐字沿用原件的 key 载体**（不因归一化而改键 —— P1） */
    signKey: rawKey || String(want.key ?? ""),
    kind: idKind || String(want.kind ?? ""),
    project: idProject || String(want.projectId ?? "")
  };
}
function backupOriginal(memBase, abs, tag) {
  const raw = readTextSafe2(abs);
  if (raw === void 0) return { ok: false, reason: "\u5F85\u5907\u4EFD\u539F\u4EF6\u4E0D\u53EF\u8BFB" };
  const safeTag = String(tag || "bak").replace(/[^A-Za-z0-9._-]+/g, "_");
  const rel = `${BACKUP_DIR_REL}/${safeTag}.bak`;
  const loc = resolveMapPath(memBase, rel);
  if (!loc.ok) return { ok: false, reason: loc.reason };
  const existing = readTextSafe2(loc.abs);
  if (existing !== void 0 && existing !== raw) {
    return {
      ok: false,
      conflict: true,
      reason: `\u5907\u4EFD\u76EE\u6807\u5DF2\u5B58\u5728\u4E14\u5185\u5BB9\u4E0D\u540C\uFF0C\u62D2\u7EDD\u8986\u76D6\u5DF2\u6709\u5907\u4EFD\uFF1A${loc.rel}`
    };
  }
  try {
    ensureDir(path26.dirname(loc.abs));
  } catch (e) {
    return { ok: false, reason: `\u521B\u5EFA\u5907\u4EFD\u76EE\u5F55\u5931\u8D25\uFF1A${String(e?.message ?? e)}` };
  }
  const w = writeFileAtomic2(loc.abs, raw);
  if (w?.ok !== true) return { ok: false, reason: w?.reason || "\u5907\u4EFD\u5199\u5165\u5931\u8D25" };
  const back = readTextSafe2(loc.abs);
  if (back !== raw) {
    return { ok: false, verifyFailed: true, reason: `\u5907\u4EFD\u5199\u540E\u8BFB\u56DE\u4E0E\u539F\u4EF6\u4E0D\u4E00\u81F4\uFF1A${loc.rel}` };
  }
  return { ok: true, rel: loc.rel, abs: loc.abs, hash: sha256Hex(raw), bytes: raw.length };
}
function writeVerifiedText(abs, nextText, prevText) {
  const w = writeFileAtomic2(abs, nextText);
  if (w?.ok !== true) {
    return { ok: false, reason: w?.reason || "\u5199\u5165\u5931\u8D25", rolledBack: false };
  }
  const back = readTextSafe2(abs);
  if (back !== nextText) {
    let restored = false;
    if (typeof prevText === "string") {
      const r = writeFileAtomic2(abs, prevText);
      const back2 = readTextSafe2(abs);
      restored = r?.ok === true && back2 === prevText;
    }
    return {
      ok: false,
      reason: restored ? "\u5199\u540E\u8BFB\u56DE\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u56DE\u6EDA\u4E3A\u5199\u524D\u5185\u5BB9" : "\u5199\u540E\u8BFB\u56DE\u4E0D\u4E00\u81F4\uFF0C\u4E14\u56DE\u6EDA\u672A\u80FD\u786E\u8BA4\uFF08\u539F\u5185\u5BB9\u53EF\u80FD\u5DF2\u4E22\u5931\uFF0C\u8BF7\u7ACB\u523B\u67E5\u5907\u4EFD\uFF09",
      rolledBack: restored,
      rollbackFailed: !restored
    };
  }
  return { ok: true };
}
function preserveBoth(memBase, tag, currentText, backupText) {
  const out = [];
  const safeTag = String(tag || "preserved").replace(/[^A-Za-z0-9._-]+/g, "_");
  const put = (suffix, text) => {
    if (typeof text !== "string") return;
    const loc = resolveMapPath(memBase, `${BACKUP_DIR_REL}/${safeTag}.${suffix}`);
    if (!loc.ok) return;
    try {
      ensureDir(path26.dirname(loc.abs));
      const w = writeFileAtomic2(loc.abs, text);
      if (w?.ok === true) out.push(loc.rel);
    } catch {
    }
  };
  put("current.md", currentText);
  put("backup.md", backupText);
  return out;
}
var localLockDepth = /* @__PURE__ */ new Map();
function acquireDirLock(memBase, timeoutMs) {
  const loc = resolveMapPath(memBase, LOCK_REL);
  if (!loc.ok) return { ok: false, reason: loc.reason };
  try {
    ensureDir(path26.dirname(loc.abs));
  } catch (e) {
    return { ok: false, reason: `\u521B\u5EFA\u9501\u76EE\u5F55\u5931\u8D25\uFF1A${String(e?.message ?? e)}` };
  }
  const deadline = Date.now() + timeoutMs;
  for (; ; ) {
    try {
      fs22.mkdirSync(loc.abs);
      try {
        fs22.writeFileSync(path26.join(loc.abs, "owner.txt"), `${process.pid}:${Date.now()}`, "utf8");
      } catch {
      }
      return { ok: true, abs: loc.abs };
    } catch (e) {
      if (e?.code !== "EEXIST") return { ok: false, reason: `\u52A0\u9501\u5931\u8D25\uFF1A${String(e?.code || e?.message || e)}` };
      let stale = false;
      try {
        const txt = readTextSafe2(path26.join(loc.abs, "owner.txt")) || "";
        const [pidStr, tsStr] = txt.split(":");
        const pid = Number(pidStr);
        const age = Date.now() - Number(tsStr || 0);
        let alive = true;
        if (Number.isFinite(pid) && pid > 0) {
          try {
            process.kill(pid, 0);
          } catch {
            alive = false;
          }
        } else {
          alive = false;
        }
        if (!alive || age > 12e4) stale = true;
      } catch {
        stale = false;
      }
      if (stale) {
        try {
          fs22.rmSync(loc.abs, { recursive: true, force: true });
        } catch {
        }
        continue;
      }
      if (Date.now() > deadline) return { ok: false, reason: "\u7B49\u5F85\u5730\u56FE\u4E92\u65A5\u9501\u8D85\u65F6\uFF08\u53E6\u4E00\u4E2A\u4F1A\u8BDD\u6B63\u5728\u6574\u7406/\u64A4\u9500\uFF09" };
      sleepSync(25);
    }
  }
}
function withMapLockSafe(memBase, fn, opts = {}) {
  const key = path26.resolve(String(memBase || "."));
  const depth = localLockDepth.get(key) || 0;
  const ext = withMapLock;
  const waitMs = Number.isFinite(opts.waitMs) ? Number(opts.waitMs) : 5e3;
  const retryMs = Number.isFinite(opts.retryMs) ? Number(opts.retryMs) : 20;
  if (typeof ext === "function" && depth === 0) {
    let res;
    try {
      res = ext(memBase, fn, { waitMs, retryMs });
    } catch (e) {
      return { ok: false, reason: `\u5730\u56FE\u4E92\u65A5\u9501\u5F02\u5E38\uFF1A${String(e?.message ?? e)}` };
    }
    if (res && typeof res.then === "function") {
      return { ok: false, reason: "withMapLock \u8FD4\u56DE\u5F02\u6B65\u7ED3\u679C\uFF0C\u540C\u6B65\u5165\u53E3\u62D2\u7EDD\u6267\u884C\u4EE5\u514D\u5931\u53BB\u4E92\u65A5" };
    }
    return res;
  }
  if (depth > 0) {
    localLockDepth.set(key, depth + 1);
    try {
      return fn();
    } finally {
      localLockDepth.set(key, depth);
    }
  }
  const lock = acquireDirLock(memBase, Number(opts.timeoutMs) || Math.max(waitMs, 8e3));
  if (!lock.ok) return lock;
  localLockDepth.set(key, 1);
  try {
    return fn();
  } finally {
    localLockDepth.set(key, 0);
    try {
      fs22.rmSync(lock.abs, { recursive: true, force: true });
    } catch {
    }
  }
}
function absOfTarget(graph, info, target) {
  const memBase = graph?.memoryBase || info?.memoryBase || "";
  const baseDir = target?.outsideMemory === true ? info?.projectRoot : memBase;
  if (typeof baseDir !== "string" || baseDir === "") return { ok: false, reason: "\u57FA\u51C6\u76EE\u5F55\u4E3A\u7A7A" };
  const abs = path26.resolve(baseDir, normRel(target.ref));
  if (!isUnderReal2(baseDir, abs).ok) return { ok: false, reason: `\u8DEF\u5F84\u8D8A\u754C\uFF1A${target.ref}` };
  return { ok: true, abs, baseDir };
}
function readVerifiedBackup(memBase, backupRel, expectHash, want = {}) {
  const loc = resolveMapPath(memBase, backupRel);
  if (!loc.ok) return { ok: false, reason: loc.reason };
  const raw = readTextSafe2(loc.abs);
  if (raw === void 0) return { ok: false, reason: `\u5907\u4EFD\u4E0D\u53EF\u8BFB\uFF1A${backupRel}` };
  const hash = sha256Hex(raw);
  if (expectHash && hash !== expectHash) {
    return { ok: false, reason: `\u5907\u4EFD\u5185\u5BB9\u4E0E\u8BB0\u5F55\u4E0D\u7B26\uFF08\u5B58 ${String(expectHash).slice(0, 12)}\uFF0C\u5B9E ${hash.slice(0, 12)}\uFF09\uFF1A${backupRel}` };
  }
  if (want.projectId || want.key || want.kind) {
    const v = inspectOriginal(raw, want);
    if (!v.ok) {
      let compatNote = "";
      if (v.kind === "identity_mismatch" && want.info && typeof originCompatAllowsRaw === "function") {
        try {
          const c = originCompatAllowsRaw(want.info, raw);
          compatNote = c?.ok ? "\uFF08\u540C\u6E90\u517C\u5BB9\u51ED\u636E\u5224\u5B9A\u4E3A\u672A\u6539\u5199\uFF0C\u4F46\u4E3A\u907F\u514D\u628A\u65E7\u9879\u76EE\u6807\u8BC6\u5199\u56DE\u73B0\u884C\u5361\uFF0C\u4ECD\u62D2\u7EDD\u81EA\u52A8\u56DE\u6EDA\uFF09" : `\uFF08\u540C\u6E90\u517C\u5BB9\u51ED\u636E\u4EA6\u4E0D\u653E\u884C\uFF1A${c?.reason || "\u672A\u77E5"}\uFF09`;
        } catch {
          compatNote = "";
        }
      }
      return { ok: false, reason: `\u5907\u4EFD\u8EAB\u4EFD\u4E0D\u53EF\u7528\uFF1A${v.reason}${compatNote}` };
    }
    return { ok: true, raw, hash, verified: v };
  }
  return { ok: true, raw, hash, verified: null };
}

// packages/core/src/map-engine.js
var OFFLINE_READONLY_BANNER = "> \u26A0\uFE0F **\u53EA\u8BFB\u79BB\u7EBF\u5730\u56FE\u89C6\u56FE\uFF08\u4E25\u7981\u5728\u6B64\u76F4\u63A5\u6279\u6CE8\uFF09**\uFF1A\u672C\u6587\u4EF6\u7531\u5927\u8BB0\u5FC6\u5730\u56FE\u81EA\u52A8\u751F\u6210\uFF0C\u4F9B\u79BB\u7EBF\u67E5\u9605\u4E0E\u65E7\u7AEF\u56DE\u6EAF\u4F7F\u7528\uFF08M52 / M56 / M97\uFF09\u3002\n> \u5982\u53D1\u73B0\u9519\u8BEF\u3001\u9519\u8FDE\u6216\u4E0D\u540C\u610F\u89C1\uFF0C\u8BF7\u4F7F\u7528 DSH \u770B\u677F\u6216\u300C\u8BB0\u5FC6\u67A2\u7EBD\uFF08Ledger Core\uFF09\u300D\u684C\u9762\u63A7\u5236\u53F0\u7684 **\u9879\u76EE\u610F\u89C1\u6682\u5B58** \u5165\u53E3\u63D0\u4EA4\u3002\n";
var ABSOLUTE_TITLE_RE = /永远|始终|一律|全部|必须始终|任何情况都|绝不例外/;
var RESTRICTIVE_BODY_RE = /仅在|仅当|旧版本|离线时|例外|除非|特殊情况|不适用|临时|限于/;
function makeEventAddress(scope, ref, version = "", startLine = 1, endLine = startLine) {
  const cleanRef = normRel(ref);
  const ver = version ? `@${String(version).slice(0, 12)}` : "";
  const linePart = endLine && endLine !== startLine ? `#L${startLine}-L${endLine}` : `#L${startLine || 1}`;
  return `ev:${scope}:${cleanRef}${ver}${linePart}`;
}
function parseEventAddress(address) {
  const m = /^ev:([a-z0-9_-]+):([^@#]+?)(?:@([a-f0-9]+))?(?:#L(\d+)(?:-L(\d+))?)?$/i.exec(String(address || "").trim());
  if (!m) return null;
  const startLine = Number(m[4] || 1);
  const endLine = Number(m[5] || startLine);
  return {
    scope: m[1].toLowerCase(),
    ref: normRel(m[2]),
    versionPrefix: m[3] || "",
    startLine,
    endLine: Math.max(startLine, endLine)
  };
}
function cardKeyOfRef(ref) {
  const base = path27.posix.basename(normRel(ref));
  const m = /^([A-Za-z]\d+)\.md$/i.exec(base);
  return m ? m[1].toUpperCase() : "";
}
function stripFingerprintAndFrontmatter(raw) {
  return String(raw || "").replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, "").replace(/<!--(?:dsh|ledger)-id:.*?-->/g, "").replace(/^\[(?:dsh|ledger)-fp-link\]:.*$/gm, "").trim();
}
function normalizeSentenceForDedup(s) {
  return String(s || "").replace(/\s+/g, " ").replace(/^[-*>\s]+/, "").trim();
}
function pairKey(a, b) {
  return [String(a || "").toUpperCase(), String(b || "").toUpperCase()].sort().join("<->");
}
function slugThreadId(title) {
  const base = String(title || "thread").toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const hash = sha256Hex(title).slice(0, 8);
  return base ? `t-${base}-${hash}` : `t-${hash}`;
}
function loadRegisteredNoteDocs(info, memBase, store2) {
  const docs2 = [];
  const gaps = [];
  for (const reg of store2.registeredNotes || []) {
    const clean = normRel(reg.relPath);
    if (!clean) continue;
    const baseDir = reg.outsideMemory === true ? info.projectRoot : memBase;
    const abs = path27.resolve(baseDir, clean);
    if (!isUnderReal2(baseDir, abs).ok) {
      gaps.push(`registered_notes: ${clean}: unsafe-path`);
      continue;
    }
    try {
      const st = fs23.lstatSync(abs);
      if (st.isSymbolicLink() || !st.isFile()) {
        gaps.push(`registered_notes: ${clean}: link-or-nonfile`);
        continue;
      }
      const text = fs23.readFileSync(abs, "utf8");
      const version = sha256Hex(text).slice(0, 16);
      const lines = text.split(/\r\n?|\n/);
      docs2.push({
        scope: "registered_notes",
        ref: clean,
        title: reg.title || path27.posix.basename(clean),
        text,
        version,
        startOffset: 0,
        endOffset: text.length,
        startLine: 1,
        endLine: lines.length,
        startColumn: 1,
        mtimeMs: st.mtimeMs,
        management: reg.management || "readonly",
        registeredNoteId: reg.id
      });
    } catch (e) {
      gaps.push(`registered_notes: ${clean}: ${e.code || "read-failed"}`);
    }
  }
  return { docs: docs2, gaps };
}
function buildMemoryMapGraph(info, opts = {}) {
  const memBase = memoryBaseOf(info, info.projectRoot);
  const storeRes = readMapStore(memBase, info);
  if (!storeRes.ok) {
    return {
      ok: false,
      corrupt: storeRes.corrupt === true,
      reason: storeRes.reason || "\u5730\u56FE\u5B58\u50A8\u8BFB\u53D6\u5931\u8D25",
      projectRoot: info.projectRoot,
      memoryBase: memBase,
      projectId: info.manifest?.projectId || "",
      version: "",
      coverage: { complete: false, scopes: {}, files: 0, segments: 0, gaps: [], gapCount: 0 },
      docs: [],
      docsByRef: /* @__PURE__ */ new Map(),
      cardsByKey: /* @__PURE__ */ new Map(),
      relations: [],
      incomingByKey: /* @__PURE__ */ new Map(),
      outgoingByKey: /* @__PURE__ */ new Map(),
      oralCorrections: [],
      oralRejected: [],
      threads: [],
      aliases: /* @__PURE__ */ new Map(),
      store: null,
      opinions: [],
      originConflict: null
    };
  }
  const store2 = storeRes.store;
  const opinionsRes = readOpinions(memBase);
  if (!opinionsRes.ok) {
    return {
      ok: false,
      corrupt: opinionsRes.corrupt === true,
      reason: opinionsRes.reason || "\u610F\u89C1\u6682\u5B58\u8BFB\u53D6\u5931\u8D25",
      projectRoot: info.projectRoot,
      memoryBase: memBase,
      projectId: store2.projectId || info.manifest?.projectId || "",
      version: "",
      coverage: { complete: false, scopes: {}, files: 0, segments: 0, gaps: [], gapCount: 0 },
      docs: [],
      docsByRef: /* @__PURE__ */ new Map(),
      cardsByKey: /* @__PURE__ */ new Map(),
      relations: [],
      incomingByKey: /* @__PURE__ */ new Map(),
      outgoingByKey: /* @__PURE__ */ new Map(),
      oralCorrections: [],
      oralRejected: [],
      threads: [],
      aliases: /* @__PURE__ */ new Map(),
      store: null,
      opinions: [],
      originConflict: null
    };
  }
  const originConflict = checkProjectOriginConflict(info.projectRoot, memBase, info);
  const requestedScopes = Array.isArray(opts.scopes) && opts.scopes.length ? opts.scopes : [...CONTINUITY_SCOPES, ...opts.includeExternal ? ["docs", "code"] : [], ...opts.includeSessions ? ["sessions"] : []];
  const validForInventory = requestedScopes.filter((s) => s !== "registered_notes" && s !== "audit");
  const idx = validForInventory.length ? evidenceInventory(info, opts.agent, opts.query || "", validForInventory, opts.onProgress, opts.automatic === true) : { docs: [], version: "", coverage: { complete: true, scopes: {}, files: 0, segments: 0, gaps: [], gapCount: 0 } };
  const noteExtra = loadRegisteredNoteDocs(info, memBase, store2);
  const allDocs = [...idx.docs, ...noteExtra.docs];
  const coverage = {
    ...idx.coverage,
    scopes: {
      ...idx.coverage.scopes,
      registered_notes: {
        complete: noteExtra.gaps.length === 0,
        files: noteExtra.docs.length,
        segments: noteExtra.docs.length,
        gaps: noteExtra.gaps.length
      }
    },
    gaps: [...idx.coverage.gaps || [], ...noteExtra.gaps],
    gapCount: (idx.coverage.gapCount || 0) + noteExtra.gaps.length,
    complete: idx.coverage.complete && noteExtra.gaps.length === 0
  };
  const cardsByKey = /* @__PURE__ */ new Map();
  const docsByRef = /* @__PURE__ */ new Map();
  for (const d of allDocs) {
    const r = normRel(d.ref);
    if (!docsByRef.has(r)) docsByRef.set(r, []);
    docsByRef.get(r).push(d);
    if (["decisions", "goals", "lessons"].includes(d.scope) && !d.startOffset) {
      const keyInfo = cardKeyInfo(r);
      if (keyInfo) {
        const header = parseV5Header(d.text);
        cardsByKey.set(keyInfo.lookup, {
          key: keyInfo.key,
          lookupKey: keyInfo.lookup,
          scope: d.scope,
          ref: r,
          version: d.version,
          title: header.title || d.title || keyInfo.key,
          status: header.legacy ? "legacy_active" : header.status,
          header,
          doc: d,
          startLine: d.startLine || 1,
          address: makeEventAddress(d.scope, r, d.version, d.startLine || 1, d.endLine || 1)
        });
      }
    }
  }
  const unrelatedPairs = /* @__PURE__ */ new Set();
  for (const rel of store2.relations || []) {
    if (rel.active === false) continue;
    if (rel.kind === "unrelated") {
      unrelatedPairs.add(pairKey(rel.fromCard || rel.fromRef, rel.toCard || rel.toRef));
    }
  }
  const relations = [];
  const seenRelKey = /* @__PURE__ */ new Set();
  const pushRelation = (r) => {
    const pk = pairKey(r.fromCard || r.fromRef, r.toCard || r.toRef);
    if (r.kind !== "unrelated" && unrelatedPairs.has(pk)) return;
    const dedup = `${r.kind}|${(r.fromCard || r.fromRef || "").toUpperCase()}|${(r.toCard || r.toRef || "").toUpperCase()}|${r.fromClaim || ""}|${r.toClaim || ""}|${r.source}`;
    if (seenRelKey.has(dedup)) return;
    seenRelKey.add(dedup);
    relations.push(r);
  };
  for (const rel of store2.relations || []) {
    if (rel.active === false) continue;
    pushRelation({ ...rel, confirmed: true });
  }
  const cardList = [...cardsByKey.values()].map((c) => ({
    key: c.key,
    lookupKey: c.lookupKey,
    ref: c.ref,
    scope: c.scope,
    text: c.doc.text,
    version: c.version,
    title: c.title,
    status: c.status,
    header: c.header,
    startLine: c.startLine || 1,
    address: c.address
  }));
  for (const r of extractCardRelations(cardList)) pushRelation(r);
  const userDocs = allDocs.filter((d) => d.scope === "logs" && /L4-user-messages/i.test(d.ref)).map((d) => ({ ref: normRel(d.ref), text: d.text, version: d.version, startLine: d.startLine || 1 }));
  const oralRes = extractUserRelations(userDocs, cardList);
  const oralCorrections = oralRes.oralCorrections;
  const oralRejected = oralRes.rejected;
  for (const r of oralRes.relations) pushRelation(r);
  const incomingByKey = /* @__PURE__ */ new Map();
  const outgoingByKey = /* @__PURE__ */ new Map();
  const addIdx = (map, k, r) => {
    if (!k) return;
    const u = String(k).toUpperCase();
    if (!map.has(u)) map.set(u, []);
    map.get(u).push(r);
  };
  for (const r of relations) {
    addIdx(outgoingByKey, r.fromCard || r.fromRef, r);
    addIdx(incomingByKey, r.toCard || r.toRef, r);
  }
  const registeredThreads = (store2.threads || []).map((t) => ({
    ...t,
    id: t.id || slugThreadId(t.title),
    source: "registered"
  }));
  const threads = deriveThreads(cardList, relations, registeredThreads, { maxItems: opts.maxThreadItems });
  const aliases2 = /* @__PURE__ */ new Map();
  for (const r of relations) {
    if (r.kind === "alias_of") {
      const target = r.toCard || r.toRef || r.toClaim || "";
      const aliasName = r.fromClaim || r.fromCard || r.scopeNote || "";
      if (target && aliasName) {
        if (!aliases2.has(aliasName.toLowerCase())) aliases2.set(aliasName.toLowerCase(), []);
        aliases2.get(aliasName.toLowerCase()).push({ target, sourceRef: r.evidenceRef, note: r.scopeNote });
      }
    }
  }
  for (const t of threads) {
    for (const al of t.aliases || []) {
      const nm = String(al?.name || al || "").trim().toLowerCase();
      if (!nm) continue;
      if (!aliases2.has(nm)) aliases2.set(nm, []);
      aliases2.get(nm).push({ target: t.id, title: t.title, sourceRef: al.sourceRef || "" });
    }
  }
  return {
    ok: true,
    projectRoot: info.projectRoot,
    memoryBase: memBase,
    projectId: store2.projectId || info.manifest?.projectId || projectOf(info.projectRoot) || "",
    version: idx.version,
    coverage,
    docs: allDocs,
    docsByRef,
    cardsByKey,
    relations,
    incomingByKey,
    outgoingByKey,
    oralCorrections,
    oralRejected,
    threads,
    aliases: aliases2,
    store: store2,
    opinions: opinionsRes.opinions || [],
    originConflict
  };
}
function revisionsForTarget(graph, { cardKey = "", ref = "" } = {}) {
  const key = String(cardKey || cardKeyOfRef(ref) || "").toUpperCase();
  const cleanRef = normRel(ref);
  const incoming = [
    ...key ? graph.incomingByKey.get(key) || [] : [],
    ...cleanRef ? graph.incomingByKey.get(cleanRef.toUpperCase()) || [] : []
  ];
  const unique = [...new Map(incoming.map((r) => [r.id, r])).values()];
  const confirmed = unique.filter((r) => r.confirmed === true);
  const unconfirmed = unique.filter((r) => r.confirmed !== true);
  const effectChanging = confirmed.filter((r) => MAP_EFFECT_CHANGING_KINDS.has(r.kind));
  const candidates = unconfirmed.filter((r) => MAP_EFFECT_CHANGING_KINDS.has(r.kind));
  const nonEffect = confirmed.filter((r) => !MAP_EFFECT_CHANGING_KINDS.has(r.kind) && r.kind !== "unrelated");
  const candidateNonEffect = unconfirmed.filter((r) => !MAP_EFFECT_CHANGING_KINDS.has(r.kind) && r.kind !== "unrelated");
  const conflicts = effectChanging.filter((r) => r.kind === "contradicts");
  const candidateConflicts = candidates.filter((r) => r.kind === "contradicts");
  const merges = (graph.store?.merges || []).filter((m) => !m.undoneAt && (m.mergedKeys || []).map((k) => k.toUpperCase()).includes(key));
  return {
    cardKey: key || null,
    ref: cleanRef || null,
    hasRevision: effectChanging.length > 0,
    hasCandidate: candidates.length > 0,
    hasConflict: conflicts.length > 0,
    effectChanging,
    candidates,
    candidateConflicts,
    nonEffect,
    candidateNonEffect,
    conflicts,
    mergedInto: merges[0] || null,
    candidateNote: "candidates \u4E3A\u672A\u6838\u5B9E\u7684\u6587\u672C\u8BC1\u636E\u5019\u9009\uFF1B\u672A\u786E\u8BA4\u524D\u4E0D\u5F97\u5224\u4E3A\u5DF2\u751F\u6548\uFF0C\u4E5F\u4E0D\u5F97\u636E\u6B64\u5224\u65E7\u5361\u5931\u6548\uFF08M23 / M24\uFF09\u3002candidateNonEffect \u4E3A\u672A\u8BC1\u5B9E\u4E14\u4E0D\u6539\u53D8\u539F\u6548\u529B\u7684\u6CBF\u7528/\u8865\u5145\uFF0C\u4EC5\u4F5C\u5173\u8054\u6CBF\u9769\u5C55\u793A\u3002"
  };
}
function expandEventContext(info, opts = {}) {
  const memBase = memoryBaseOf(info, info.projectRoot);
  const parsed = opts.address ? parseEventAddress(opts.address) : null;
  const scope = parsed?.scope || opts.scope || "decisions";
  const ref = normRel(parsed?.ref || opts.ref || "");
  if (!ref) return { ok: false, reason: "\u7F3A\u5C11\u5730\u5740\u6216\u6587\u4EF6\u8DEF\u5F84\uFF08address / ref\uFF09\u3002" };
  if (scope === "sessions") {
    return {
      ok: true,
      scope,
      ref,
      hostLocalOnly: true,
      note: "\u8BE5\u8BC1\u636E\u6307\u5411\u5BBF\u4E3B\u5141\u8BB8\u4E34\u65F6\u67E5\u770B\u7684\u5BF9\u8BDD\uFF0C\u65B0\u5730\u56FE\u4E0D\u989D\u5916\u590D\u5236\uFF1B\u6362\u7AEF\u540E\u9700\u5728\u539F\u7AEF\u67E5\u770B\uFF08M100\uFF09\u3002"
    };
  }
  const storeRes = readMapStore(memBase, info);
  if (!storeRes.ok) {
    return { ok: false, corrupt: storeRes.corrupt === true, reason: storeRes.reason || "\u5730\u56FE\u5B58\u50A8\u8BFB\u53D6\u5931\u8D25" };
  }
  const regNote = (storeRes.store.registeredNotes || []).find((n) => normRel(n.relPath) === ref) || null;
  if (scope === "registered_notes" && !regNote) {
    return { ok: false, reason: `\u8BE5\u8DEF\u5F84\u672A\u663E\u5F0F\u767B\u8BB0\u4E3A\u81EA\u7531\u7B14\u8BB0\uFF0C\u4E0D\u80FD\u6309\u53F0\u8D26\u8BB0\u5FC6\u5C55\u5F00\uFF08M12\uFF09\uFF1A${ref}` };
  }
  const baseDir = regNote ? regNote.outsideMemory === true ? info.projectRoot : memBase : ["docs", "code"].includes(scope) ? info.projectRoot : memBase;
  const abs = path27.resolve(baseDir, ref);
  if (!isUnderReal2(baseDir, abs).ok) {
    return { ok: false, reason: `\u62D2\u7EDD\u8D8A\u754C\u8DEF\u5F84\uFF1A${ref}` };
  }
  const raw = readTextSafe2(abs);
  if (raw === void 0) {
    const clue = (storeRes.store.relations || []).find(
      (r) => normRel(r.evidenceRef) === ref || normRel(r.fromRef) === ref || normRel(r.toRef) === ref
    );
    return {
      ok: false,
      unavailable: true,
      scope,
      ref,
      reason: "\u539F\u4EF6\u5F53\u524D\u4E0D\u53EF\u8BFB\u6216\u5DF2\u7F3A\u5931\uFF1B\u4E0D\u80FD\u4F5C\u4E3A\u73B0\u884C\u4F9D\u636E\uFF08M78\uFF09\u3002",
      historicalClue: clue ? {
        snippet: clue.evidenceSnippet || clue.scopeNote,
        recordedAt: clue.recordedAt || clue.effectiveAt || "\u672A\u77E5\u65F6\u95F4",
        warning: "\u4EC5\u4E3A\u5386\u53F2\u8BB0\u5F55\u7EBF\u7D22\uFF0C\u539F\u4EF6\u4E0D\u53EF\u6838\u9A8C\uFF0C\u5207\u52FF\u5F53\u4F5C\u73B0\u884C\u7ED3\u8BBA\u3002"
      } : null
    };
  }
  const currentVersion = sha256Hex(raw).slice(0, 16);
  const expectedVer = parsed?.versionPrefix || opts.version || "";
  const versionChanged = Boolean(expectedVer && !currentVersion.startsWith(expectedVer));
  const lines = raw.split(/\r\n?|\n/);
  const totalLines = lines.length;
  const hasExplicitRange = Boolean(parsed && parsed.endLine > parsed.startLine && opts.beforeLines === void 0 && opts.afterLines === void 0);
  const centerLine = Math.max(1, Math.min(totalLines, Number(opts.line || parsed?.startLine || 1)));
  const before = Math.max(0, Math.min(200, Number(opts.beforeLines ?? 25)));
  const after = Math.max(0, Math.min(200, Number(opts.afterLines ?? 35)));
  const startLine = Math.max(1, opts.startLine ? Number(opts.startLine) : hasExplicitRange ? parsed.startLine : centerLine - before);
  const endLine = Math.min(totalLines, opts.endLine ? Number(opts.endLine) : hasExplicitRange ? parsed.endLine : Math.max(parsed?.endLine || centerLine, centerLine + after));
  const sliceLines = lines.slice(startLine - 1, endLine);
  const numbered = sliceLines.map((ln, idx) => `${startLine + idx}: ${ln}`).join("\n");
  const pageSpan = Math.max(20, endLine - startLine + 1);
  const prevPage = startLine > 1 ? {
    scope,
    ref,
    version: currentVersion,
    startLine: Math.max(1, startLine - pageSpan),
    endLine: startLine - 1,
    address: makeEventAddress(scope, ref, currentVersion, Math.max(1, startLine - pageSpan), startLine - 1)
  } : null;
  const nextPage = endLine < totalLines ? {
    scope,
    ref,
    version: currentVersion,
    startLine: endLine + 1,
    endLine: Math.min(totalLines, endLine + pageSpan),
    address: makeEventAddress(scope, ref, currentVersion, endLine + 1, Math.min(totalLines, endLine + pageSpan))
  } : null;
  return {
    ok: true,
    scope,
    ref,
    version: currentVersion,
    versionChanged,
    ...versionChanged ? { versionWarning: `\u539F\u4EF6\u7248\u672C\u5DF2\u53D8\u5316\uFF08\u671F\u671B ${expectedVer}\uFF0C\u5F53\u524D ${currentVersion}\uFF09\uFF0C\u8BF7\u6838\u5BF9\u6700\u65B0\u539F\u6587\u3002` } : {},
    address: makeEventAddress(scope, ref, currentVersion, startLine, endLine),
    startLine,
    endLine,
    totalLines,
    text: numbered,
    rawText: sliceLines.join("\n"),
    prevPage,
    nextPage,
    preservedInterleavedContext: true
  };
}
function collectEvidenceOccurrences(graph, needle, { expand = false } = {}) {
  if (graph?.ok === false) return graph;
  const q = normalizeSentenceForDedup(needle).toLowerCase();
  if (!q || q.length < 2) return { ok: false, reason: "\u68C0\u7D22\u77ED\u8BED\u8FC7\u77ED\uFF08\u81F3\u5C11 2 \u5B57\u7B26\uFF09\u3002" };
  const rows = [];
  for (const d of graph.docs) {
    const lines = d.text.split(/\r\n?|\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.toLowerCase().includes(q)) continue;
      const ln = (d.startLine || 1) + i;
      const role = d.scope === "logs" && /L4-user-messages/i.test(d.ref) ? "primary_original" : d.scope === "capsules" || d.scope === "stash" ? "mirror_copy" : d.scope === "archive" ? "archived_copy" : d.scope === "code" || /test|验收|实测/i.test(d.ref + " " + line) ? "independent_evidence" : "primary_record";
      rows.push({
        scope: d.scope,
        ref: normRel(d.ref),
        line: ln,
        at: extractDateFromText(line, "") || new Date(d.mtimeMs || 0).toISOString().slice(0, 10),
        role,
        address: makeEventAddress(d.scope, d.ref, d.version, ln, ln),
        text: line.trim().slice(0, 260)
      });
    }
  }
  rows.sort((a, b) => (a.at || "").localeCompare(b.at || "") || a.ref.localeCompare(b.ref) || a.line - b.line);
  const independentCount = rows.filter((r) => r.role === "independent_evidence" || r.role === "primary_original" || r.role === "primary_record").length;
  const copyCount = rows.filter((r) => r.role === "mirror_copy" || r.role === "archived_copy").length;
  return {
    ok: true,
    query: needle,
    totalOccurrences: rows.length,
    independentCount,
    copyCount,
    timeRange: rows.length ? { from: rows[0].at, to: rows[rows.length - 1].at } : null,
    representative: rows[0] || null,
    occurrences: expand ? rows : rows.slice(0, 5),
    collapsed: !expand && rows.length > 5
  };
}
function queryMemoryMap(info, opts = {}) {
  const graph = opts.graph || buildMemoryMapGraph(info, opts);
  if (graph?.ok === false) return graph;
  const query = String(opts.query || "").trim();
  const scopeFilter = Array.isArray(opts.scopes) && opts.scopes.length ? new Set(opts.scopes) : null;
  const statusFilter = typeof opts.status === "string" && opts.status.trim() ? opts.status.trim().toLowerCase() : "";
  const asOf = typeof opts.asOf === "string" && /^\d{4}-\d{2}-\d{2}/.test(opts.asOf.trim()) ? opts.asOf.trim().slice(0, 10) : "";
  const purpose = opts.purpose === "history" ? "history" : "current";
  const excludeSet = new Set((opts.excludeRefs || []).map((x) => normRel(x).toLowerCase()));
  const limit = Math.max(1, Math.min(30, Number(opts.limit) || 10));
  const aliasHits = [];
  let expandedQuery = query;
  if (query) {
    if (/外审/.test(query)) expandedQuery += " \u5916\u90E8\u5BA1\u67E5 \u5BA1\u67E5\u94FE";
    const qLow = query.toLowerCase();
    for (const [aliasName, targets] of graph.aliases.entries()) {
      if (qLow.includes(aliasName) || aliasName.includes(qLow)) {
        for (const t of targets) {
          aliasHits.push({ alias: aliasName, ...t });
          expandedQuery += ` ${t.target} ${t.title || ""}`;
        }
      }
    }
  }
  const exactCardMatch = /^([DELG]\d+)$/i.exec(query);
  let mergeResolution = null;
  if (exactCardMatch) {
    const k = exactCardMatch[1].toUpperCase();
    const m = (graph.store?.merges || []).find((x) => !x.undoneAt && (x.mergedKeys || []).map((z) => z.toUpperCase()).includes(k));
    if (m) {
      mergeResolution = {
        queriedKey: k,
        purpose,
        canonicalKey: m.canonicalKey,
        primaryView: purpose === "history" ? "original_pre_merge" : "canonical_merged",
        switchHint: purpose === "history" ? `\u5F53\u524D\u4E3A\u5386\u53F2\u89C6\u56FE\uFF08\u5148\u770B ${k} \u5F53\u65F6\u539F\u6587\uFF09\uFF1B\u53EF\u5207\u81F3\u73B0\u884C\u5408\u5E76\u6761\u76EE ${m.canonicalKey}\u3002` : `\u5F53\u524D\u4E3A\u73B0\u884C\u5730\u56FE\u89C6\u56FE\uFF08\u5148\u770B\u5408\u5E76\u6761\u76EE ${m.canonicalKey}\uFF09\uFF1B\u53EF\u5207\u56DE\u539F\u5361 ${k} \u539F\u6587\u3002`,
        mergeRecord: m
      };
    }
  }
  const pool = graph.docs.filter((d) => {
    if (scopeFilter && !scopeFilter.has(d.scope)) return false;
    if (excludeSet.has(normRel(d.ref).toLowerCase())) return false;
    return true;
  });
  const ranked = expandedQuery ? rankedSegments(pool, expandedQuery) : pool.map((doc) => ({ doc, score: 1, own: inspectSegment(doc).own, hits: [], refs: [] }));
  const byRef = /* @__PURE__ */ new Map();
  for (const r of ranked) {
    const ref = normRel(r.doc.ref);
    if (byRef.has(ref) && byRef.get(ref).score >= r.score) continue;
    const keyInfo = cardKeyInfo(ref);
    const key = keyInfo?.lookup || "";
    const card = key ? graph.cardsByKey.get(key) : null;
    const rev = revisionsForTarget(graph, { cardKey: key, ref });
    const cardStatus = card ? card.status : r.doc.scope === "archive" ? "historical" : "source";
    if (statusFilter && !String(cardStatus).toLowerCase().includes(statusFilter)) continue;
    const asOfSummary = asOf ? summarizeAsOf([...rev.effectChanging, ...rev.candidates], asOf) : null;
    const branchRels = rev.nonEffect.filter((x) => x.condition).concat(rev.effectChanging.filter((x) => x.condition));
    const divergence = branchRels.length >= 2 ? {
      commonRule: card?.title || r.doc.title || ref,
      branchPoint: "\u4E0D\u540C\u7AEF/\u9002\u7528\u6761\u4EF6\u4E0B\u5B58\u5728\u5206\u53C9\uFF08M42\uFF09",
      branches: branchRels.map((b) => ({
        condition: b.condition,
        fromCard: b.fromCard,
        fromRef: b.fromRef,
        scopeNote: b.scopeNote
      }))
    } : null;
    const curated = key ? (graph.store?.curation?.processedKeys || []).some((k) => String(k).toUpperCase() === key) : false;
    const isProtected = isProtectedOriginal(ref, r.doc.scope, graph.store);
    const openOpinions = graph.opinions.filter(
      (o) => o.status === "open" && (key && o.targetCard && o.targetCard.toUpperCase() === key || o.targetRef && normRel(o.targetRef) === ref)
    );
    const confidence = r.directId ? "exact" : r.score >= 18 || r.hits.length >= 4 && r.score >= 10 ? "related" : "weak";
    const outgoingRels = key ? graph.outgoingByKey.get(key) || [] : [];
    const titleInfo = resolveTitle({
      cardTitle: card?.title || "",
      docTitle: r.doc.title || "",
      ref,
      docText: r.doc.text || ""
    });
    byRef.set(ref, {
      scope: r.doc.scope,
      ref,
      cardKey: card?.key || keyInfo?.key || null,
      lookupKey: key || null,
      title: titleInfo.title,
      titleSource: titleInfo.titleSource,
      status: cardStatus,
      confidence,
      score: Math.round(r.score * 100) / 100,
      why: r.directId ? "\u7CBE\u786E\u7F16\u53F7/\u8DEF\u5F84\u547D\u4E2D" : r.hits.length ? `\u547D\u4E2D\u8BCD\uFF1A${r.hits.slice(0, 4).join("\u3001")}` : "\u8303\u56F4\u6536\u5F55",
      version: r.doc.version,
      address: makeEventAddress(r.doc.scope, ref, r.doc.version, r.doc.startLine || 1, r.doc.endLine || 1),
      indexed: true,
      curated,
      isProtected,
      hasRevision: rev.hasRevision,
      hasConflict: rev.hasConflict,
      revisions: rev.effectChanging.slice(0, 8),
      outgoingRevisions: outgoingRels.filter((x) => MAP_EFFECT_CHANGING_KINDS.has(x.kind) && x.confirmed === true).slice(0, 8),
      hasCandidate: rev.hasCandidate,
      revisionCandidates: rev.candidates.slice(0, 8),
      candidateNote: rev.hasCandidate ? rev.candidateNote : void 0,
      relatedNonEffect: rev.nonEffect.slice(0, 6),
      mergedInto: rev.mergedInto,
      divergence,
      asOfSummary,
      openOpinionsCount: openOpinions.length,
      openOpinions: openOpinions.map((o) => ({ id: o.id, text: o.text, createdAt: o.createdAt, sourceSurface: o.sourceSurface })),
      // M93：弱候选不灌整段原文，仅提供标题、关联理由与一键展开入口
      excerpt: confidence === "weak" ? null : String(r.doc.text || "").slice(0, 220)
    });
  }
  const matchingOral = query ? graph.oralCorrections.filter((o) => {
    const terms = queryTerms(expandedQuery).direct;
    const low = o.text.toLowerCase();
    return terms.some((t) => low.includes(t)) || o.citedCards.some((c) => query.toUpperCase().includes(c));
  }) : graph.oralCorrections.slice(-5);
  const items = [...byRef.values()].sort((a, b) => b.score - a.score || a.ref.localeCompare(b.ref)).slice(0, limit);
  const exactThread = opts.threadId ? graph.threads.find((t) => t.id === opts.threadId) : null;
  const matchedThreads = exactThread ? [exactThread] : graph.threads.filter((t) => {
    if (!query) return true;
    const low = `${t.title} ${(t.items || []).map((i) => `${i.cardKey || ""} ${i.title || ""}`).join(" ")}`.toLowerCase();
    return queryTerms(expandedQuery).all.some((w) => low.includes(w));
  }).slice(0, opts.threadLimit ? Math.max(1, Number(opts.threadLimit)) : 12);
  return {
    ok: true,
    query,
    expandedQuery: expandedQuery !== query ? expandedQuery : void 0,
    asOf: asOf || null,
    purpose,
    excludedCount: excludeSet.size,
    aliasHits,
    mergeResolution,
    coverage: {
      complete: graph.coverage.complete,
      files: graph.coverage.files,
      segments: graph.coverage.segments,
      gapCount: graph.coverage.gapCount,
      gaps: graph.coverage.gaps.slice(0, 20)
    },
    curationProgress: {
      status: graph.store?.curation?.status || "not_started",
      processed: (graph.store?.curation?.processedKeys || []).length,
      totalManageable: graph.store?.curation?.totalManageable || 0,
      note: "\u5DF2\u6536\u5F55\u53EF\u67E5\u539F\u4EF6\u4E0E\u4E3B\u6A21\u578B\u5DF2\u6838\u8BED\u4E49\u662F\u4E24\u79CD\u4E0D\u540C\u8FDB\u5EA6\uFF08M48\uFF09\u3002"
    },
    originConflict: graph.originConflict?.conflict ? graph.originConflict : null,
    items,
    oralCorrections: matchingOral.slice(0, 8),
    oralRejectedCount: (graph.oralRejected || []).length,
    threadId: opts.threadId || null,
    threads: matchedThreads
  };
}
function diffMapBetweenDates(graph, fromDate, toDate, { threadId = "" } = {}) {
  if (graph?.ok === false) return graph;
  const cards = [...graph.cardsByKey.values()].map((c) => ({
    key: c.key,
    lookupKey: c.lookupKey,
    ref: c.ref,
    title: c.title,
    header: c.header,
    address: c.address
  }));
  return diffRelationsBetweenDates(cards, graph.relations, fromDate, toDate, {
    threadId,
    threads: graph.threads
  });
}
function buildMapOverview(info, opts = {}) {
  const graph = opts.graph || buildMemoryMapGraph(info, opts);
  if (graph?.ok === false) return graph;
  const memBase = graph.memoryBase;
  const auditSummary = queryMapAudit(memBase, { limit: 15 });
  const activeWork = [];
  for (const c of graph.cardsByKey.values()) {
    if (["in_progress", "blocked"].includes(c.status)) {
      activeWork.push({ cardKey: c.key, ref: c.ref, title: c.title, status: c.status, updated: c.header?.updated || "", address: c.address });
    }
  }
  const endedWork = [];
  const workIssues = [];
  const activeLedgerDoc = graph.docs.find((d) => d.scope === "ledger" && !d.startOffset);
  if (activeLedgerDoc) {
    const parsed = activeLedgerItems(activeLedgerDoc.text, activeLedgerDoc.ref, activeLedgerDoc.startLine || 1);
    for (const it of parsed.open) {
      activeWork.unshift({
        workId: it.workId,
        title: it.title,
        ref: it.ref,
        line: it.line,
        status: it.status,
        progress: it.progress,
        gap: it.gap,
        next: it.next,
        evidence: it.evidence
      });
    }
    for (const it of parsed.ended) endedWork.push({ ...it, note: "\u5DF2\u7ED3\u675F\u4E8B\u9879\u4E0D\u8BA1\u5165\u300C\u6B63\u5728\u505A\u4EC0\u4E48\u300D\u3002" });
    for (const it of parsed.issues) workIssues.push(it);
  }
  const recentChanges = [...graph.cardsByKey.values()].sort((a, b) => (b.doc.mtimeMs || 0) - (a.doc.mtimeMs || 0)).slice(0, 12).map((c) => ({
    cardKey: c.key,
    ref: c.ref,
    title: c.title,
    status: c.status,
    updated: c.header?.updated || new Date(c.doc.mtimeMs || 0).toISOString().slice(0, 10),
    hasRevision: revisionsForTarget(graph, { cardKey: c.key }).hasRevision,
    hasCandidate: revisionsForTarget(graph, { cardKey: c.key }).hasCandidate,
    address: c.address
  }));
  const typeDistribution = Object.entries(graph.coverage.scopes || {}).map(([scope, st]) => ({
    scope,
    files: st.files || 0,
    segments: st.segments || 0,
    complete: st.complete !== false,
    gaps: st.gaps || 0
  }));
  const openOpinions = graph.opinions.filter((o) => o.status === "open");
  return {
    ok: true,
    projectId: graph.projectId,
    projectRoot: graph.projectRoot,
    memoryRoot: info.memoryRoot || "",
    originConflict: graph.originConflict?.conflict ? graph.originConflict : null,
    activeWork: activeWork.slice(0, 15),
    endedWork: endedWork.slice(0, 15),
    workIssues: workIssues.slice(0, 15),
    recentChanges,
    typeDistribution,
    coverage: {
      complete: graph.coverage.complete,
      files: graph.coverage.files,
      segments: graph.coverage.segments,
      gapCount: graph.coverage.gapCount,
      gaps: graph.coverage.gaps.slice(0, 30)
    },
    counts: {
      cards: graph.cardsByKey.size,
      threads: graph.threads.length,
      relations: graph.relations.length,
      confirmedRelations: graph.relations.filter((r) => r.confirmed).length,
      oralCorrections: graph.oralCorrections.length,
      registeredNotes: (graph.store?.registeredNotes || []).length,
      openOpinions: openOpinions.length,
      totalOpinions: graph.opinions.length,
      auditRecords: auditSummary.total
    },
    curation: {
      status: graph.store?.curation?.status || "not_started",
      processed: (graph.store?.curation?.processedKeys || []).length,
      totalManageable: graph.store?.curation?.totalManageable || 0,
      flaggedQuestions: (graph.store?.curation?.flaggedQuestions || []).length,
      staleAfterExternalEdit: (graph.store?.curation?.staleAfterExternalEdit || []).length
    },
    // 主线不再截断（离线页与总览必须能对得上）；需要细节时传 includeThreadDetails
    threads: graph.threads.map((t) => ({
      id: t.id,
      title: t.title,
      source: t.source,
      status: t.status || "active",
      subjectCard: t.subjectCard || null,
      partial: t.partial === true,
      omittedCount: t.omittedCount || 0,
      itemCount: (t.items || []).length,
      relationCount: (t.relations || []).length,
      aliases: t.aliases || [],
      ...opts.includeThreadDetails === true ? { items: t.items || [], relations: t.relations || [] } : {}
    })),
    openOpinionsSummary: openOpinions.slice(0, 10).map((o) => ({
      id: o.id,
      targetCard: o.targetCard,
      targetRef: o.targetRef,
      text: o.text.slice(0, 140),
      createdAt: o.createdAt,
      sourceSurface: o.sourceSurface
    })),
    auditPartition: {
      total: auditSummary.total,
      recent: auditSummary.records.slice(0, 5),
      note: "\u8FD0\u884C\u4E0E\u5BA1\u8BA1\u72EC\u7ACB\u5206\u533A\uFF0C\u53EF\u67E5\u4F46\u4E0D\u518D\u6B21\u89E6\u53D1\u5BA1\u8BA1\uFF08M11 / M104\uFF09\u3002"
    }
  };
}
function registerRelationOrThread(info, input = {}) {
  const memBase = memoryBaseOf(info, info.projectRoot);
  const read = readMapStore(memBase, info);
  if (!read.ok) return read;
  const store2 = read.store;
  const now = stampSec(/* @__PURE__ */ new Date());
  const added = { relations: [], threads: [] };
  if (input.relation && typeof input.relation === "object") {
    const r = input.relation;
    if (!MAP_RELATION_KINDS.includes(r.kind)) {
      return { ok: false, reason: `\u4E0D\u652F\u6301\u7684\u5173\u7CFB\u7C7B\u578B\uFF1A${r.kind}\uFF08\u5141\u8BB8\uFF1A${MAP_RELATION_KINDS.join(", ")}\uFF09` };
    }
    const source = MAP_RELATION_SOURCES.includes(r.source) ? r.source : "model_verified";
    const entry = {
      id: r.id || `rel_${Date.now().toString(36)}_${randomUUID4().slice(0, 6)}`,
      // ★ 键一律保留**原始大小写**（写回与指纹逐字一致）；归一化键单列，查找才用它
      fromCard: r.fromCard ? String(r.fromCard).trim() : null,
      fromLookupKey: r.fromCard ? String(r.fromCard).trim().toUpperCase() : null,
      fromRef: r.fromRef ? normRel(r.fromRef) : null,
      fromClaim: r.fromClaim ? String(r.fromClaim).trim() : null,
      toCard: r.toCard ? String(r.toCard).trim() : null,
      toLookupKey: r.toCard ? String(r.toCard).trim().toUpperCase() : null,
      toRef: r.toRef ? normRel(r.toRef) : null,
      toClaim: r.toClaim ? String(r.toClaim).trim() : null,
      kind: r.kind,
      source,
      condition: r.condition ? String(r.condition).trim() : null,
      rangeKnown: r.rangeKnown !== false,
      scopeNote: String(r.scopeNote || "").trim().slice(0, 400),
      unchangedNote: String(r.unchangedNote || "").trim().slice(0, 300),
      // ★ 生效日必须由登记方写明；没写就标未知，绝不拿登记时间顶替（M80）
      effectiveAt: r.effectiveAt ? String(r.effectiveAt).slice(0, 10) : "",
      effectiveAtKnown: Boolean(r.effectiveAt),
      effectiveAtSource: r.effectiveAt ? "registered" : "unknown",
      recordedAt: now,
      evidenceRef: r.evidenceRef ? normRel(r.evidenceRef) : null,
      evidenceLine: Number.isFinite(Number(r.evidenceLine)) ? Number(r.evidenceLine) : null,
      evidenceSnippet: String(r.evidenceSnippet || "").trim().slice(0, 400),
      active: true
    };
    store2.relations = (store2.relations || []).filter((x) => x.id !== entry.id);
    store2.relations.push(entry);
    added.relations.push(entry);
  }
  if (input.thread && typeof input.thread === "object") {
    const t = input.thread;
    const title = String(t.title || "").trim();
    if (!title) return { ok: false, reason: "\u95EE\u9898\u4E3B\u7EBF\u6807\u9898\u4E0D\u80FD\u4E3A\u7A7A\u3002" };
    const id = t.id || slugThreadId(title);
    const existingIdx = (store2.threads || []).findIndex((x) => x.id === id);
    const prev = existingIdx >= 0 ? store2.threads[existingIdx] : null;
    const mergedItems = [...prev?.items || []];
    for (const it of Array.isArray(t.items) ? t.items : []) {
      const normIt = {
        cardKey: it.cardKey ? String(it.cardKey).trim() : null,
        lookupKey: it.cardKey ? String(it.cardKey).trim().toUpperCase() : null,
        ref: it.ref ? normRel(it.ref) : null,
        scope: it.scope || "decisions",
        startLine: Number(it.startLine || 1),
        endLine: Number(it.endLine || it.startLine || 1),
        role: it.role || "evidence",
        segmentText: String(it.segmentText || "").slice(0, 260),
        at: it.at || now.slice(0, 10),
        recordedAt: now
      };
      const dup = mergedItems.some(
        (x) => x.ref === normIt.ref && x.startLine === normIt.startLine && x.endLine === normIt.endLine
      );
      if (!dup) mergedItems.push(normIt);
    }
    const mergedAliases = [...prev?.aliases || []];
    for (const al of Array.isArray(t.aliases) ? t.aliases : []) {
      const obj = typeof al === "string" ? { name: al.trim(), sourceRef: "", at: now } : { name: String(al?.name || "").trim(), sourceRef: normRel(al?.sourceRef || ""), at: now };
      if (obj.name && !mergedAliases.some((x) => String(x.name || "").toLowerCase() === obj.name.toLowerCase())) {
        mergedAliases.push(obj);
      }
    }
    const nextThread = {
      id,
      title,
      summary: typeof t.summary === "string" ? t.summary.trim().slice(0, 600) : prev?.summary || "",
      status: t.status || prev?.status || "active",
      aliases: mergedAliases,
      items: mergedItems,
      createdAt: prev?.createdAt || now,
      updatedAt: now
    };
    if (existingIdx >= 0) store2.threads[existingIdx] = nextThread;
    else store2.threads.push(nextThread);
    added.threads.push(nextThread);
  }
  const w = writeMapStore(memBase, store2, info);
  if (!w.ok) return w;
  return { ok: true, added, totalRelations: store2.relations.length, totalThreads: store2.threads.length };
}
function registerFreeNote(info, { relPath, title = "", management = "readonly", outsideMemory = false, note = "" } = {}) {
  const clean = normRel(relPath);
  if (!clean) return { ok: false, reason: "\u7F3A\u5C11 relPath\u3002" };
  if (!["readonly", "managed", "extract"].includes(management)) {
    return { ok: false, reason: "management \u5FC5\u987B\u662F readonly\u3001managed \u6216 extract\u3002" };
  }
  const memBase = memoryBaseOf(info, info.projectRoot);
  const baseDir = outsideMemory ? info.projectRoot : memBase;
  const abs = path27.resolve(baseDir, clean);
  if (!isUnderReal2(baseDir, abs).ok || !fs23.existsSync(abs)) {
    return { ok: false, reason: `\u6587\u4EF6\u4E0D\u5B58\u5728\u6216\u8D8A\u754C\uFF1A${clean}` };
  }
  const read = readMapStore(memBase, info);
  if (!read.ok) return read;
  const store2 = read.store;
  const now = stampSec(/* @__PURE__ */ new Date());
  const rec = {
    id: `note_${sha256Hex(`${outsideMemory ? "p:" : "m:"}${clean}`).slice(0, 10)}`,
    relPath: clean,
    title: title || path27.posix.basename(clean),
    management,
    outsideMemory: Boolean(outsideMemory),
    note: String(note || "").slice(0, 300),
    registeredAt: now
  };
  store2.registeredNotes = (store2.registeredNotes || []).filter((x) => normRel(x.relPath) !== clean);
  store2.registeredNotes.push(rec);
  const w = writeMapStore(memBase, store2, info);
  if (!w.ok) return w;
  return { ok: true, registeredNote: rec, totalRegistered: store2.registeredNotes.length };
}
function renderCardRelationBlock(cardKey, confirmedRels = []) {
  if (!confirmedRels.length) return "";
  const lines = [
    RELATION_BLOCK_START,
    "### \u5DF2\u8BC1\u5B9E\u5173\u7CFB\u4E0E\u6CBF\u9769\uFF08\u63D2\u4EF6\u81EA\u52A8\u7EF4\u62A4\u56FA\u5B9A\u533A \xB7 M35\uFF09"
  ];
  for (const r of confirmedRels) {
    const dir = String(r.toCard || "").toUpperCase() === cardKey.toUpperCase() ? "\u2190" : "\u2192";
    const peer = dir === "\u2190" ? r.fromCard || r.fromRef : r.toCard || r.toRef;
    const rangeTag = r.rangeKnown === false ? " [\u8303\u56F4\u5F85\u6838]" : "";
    lines.push(`- ${dir} \`${peer}\` (${r.kind} \xB7 ${r.source}${rangeTag})\uFF1A${r.scopeNote || r.evidenceSnippet || "\u89C1\u539F\u5361"}${r.evidenceRef ? ` \xB7 \u51FA\u5904 \`${r.evidenceRef}${r.evidenceLine ? ":" + r.evidenceLine : ""}\`` : ""}`);
  }
  lines.push(RELATION_BLOCK_END);
  return lines.join("\n");
}
function upsertRelationBlockInCardText(rawText, block) {
  const hasStart = rawText.indexOf(RELATION_BLOCK_START);
  const hasEnd = rawText.indexOf(RELATION_BLOCK_END);
  let stripped = rawText;
  if (hasStart >= 0 && hasEnd > hasStart) {
    stripped = (rawText.slice(0, hasStart).replace(/\n+$/, "") + "\n" + rawText.slice(hasEnd + RELATION_BLOCK_END.length).replace(/^\n+/, "")).trimEnd() + "\n";
  }
  if (!block) return stripped;
  const fpLinkMatch = /\n\[(?:dsh|ledger)-fp-link\]:/.exec(stripped);
  if (fpLinkMatch) {
    const idx = fpLinkMatch.index;
    return stripped.slice(0, idx).trimEnd() + "\n\n" + block + "\n" + stripped.slice(idx);
  }
  return stripped.trimEnd() + "\n\n" + block + "\n";
}
function curationTargets(graph, info = {}) {
  if (!graph || graph.ok === false) return [];
  const store2 = graph.store || {};
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (t) => {
    const k = `${t.scope}|${t.ref}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };
  for (const c of graph.cardsByKey.values()) {
    const retired = ["superseded", "deprecated", "done"].includes(c.status);
    const protectedOriginal = isProtectedOriginal(c.ref, c.scope, store2);
    push({
      key: c.key,
      lookupKey: c.lookupKey,
      ref: c.ref,
      scope: c.scope,
      title: c.title,
      status: c.status,
      version: c.version,
      outsideMemory: false,
      kind: c.scope,
      fpKey: c.key,
      entryKind: "card",
      manageable: !protectedOriginal && !retired,
      protectedReason: retired ? `\u5DF2\u9000\u5F79(${c.status})` : protectedOriginal ? "\u53D7\u4FDD\u62A4\u539F\u4EF6" : ""
    });
  }
  for (const d of graph.docs || []) {
    if (d.scope !== "extensions" || d.startOffset) continue;
    const ref = normRel(d.ref);
    const id = sha256Hex(ref).slice(0, 8);
    push({
      key: `ext_${id}`,
      lookupKey: `EXT_${id.toUpperCase()}`,
      ref,
      scope: "extensions",
      title: d.title || ref,
      status: "source",
      version: d.version,
      outsideMemory: false,
      kind: "extensions",
      fpKey: null,
      entryKind: "extension",
      manageable: false,
      semanticOnly: true,
      note: "\u6269\u5C55\u8BB0\u5FC6\u53EA\u6838\u5B9E\u8BED\u4E49\uFF0C\u4E0D\u81EA\u52A8\u6539\u6B63\u6587\u3002"
    });
  }
  for (const reg of store2.registeredNotes || []) {
    const ref = normRel(reg.relPath);
    const doc = (graph.docs || []).find((d) => d.scope === "registered_notes" && normRel(d.ref) === ref);
    push({
      key: reg.id,
      lookupKey: String(reg.id).toUpperCase(),
      ref,
      scope: "registered_notes",
      title: reg.title || ref,
      status: "source",
      version: doc?.version || "",
      outsideMemory: reg.outsideMemory === true,
      kind: "registered_notes",
      fpKey: null,
      entryKind: "note",
      management: reg.management || "readonly",
      manageable: false,
      semanticOnly: true,
      note: "\u81EA\u7531\u7B14\u8BB0\u6309\u767B\u8BB0\u7684\u7BA1\u7406\u65B9\u5F0F\u5904\u7406\uFF1B\u672C\u9636\u6BB5\u53EA\u6838\u5B9E\u8BED\u4E49\uFF0C\u4E0D\u81EA\u52A8\u6539\u6B63\u6587\u3002"
    });
  }
  return out;
}
function assessCurationPlan(info, opts = {}) {
  const graph = opts.graph || buildMemoryMapGraph(info, opts);
  if (!graph || graph.ok === false) return graph;
  const store2 = graph.store || {};
  const targets = curationTargets(graph, info);
  const progress = typeof curationProgress === "function" ? curationProgress(graph, info, targets) : null;
  const processedSet = progress?.processed instanceof Set ? progress.processed : new Set((store2.curation?.processedKeys || []).map((k) => String(k).toUpperCase()));
  const versions = progress?.versions instanceof Map ? progress.versions : /* @__PURE__ */ new Map();
  const staleExternal = progress?.staleExternal || [];
  const manageable = [];
  const semanticOnly = [];
  const protectedList = [];
  for (const t of targets) {
    const nk = String(t.key || "").toUpperCase();
    const row = {
      key: t.key,
      lookupKey: t.lookupKey || nk,
      ref: t.ref,
      scope: t.scope,
      title: t.title,
      entryKind: t.entryKind,
      outsideMemory: t.outsideMemory === true,
      kind: t.kind,
      fpKey: t.fpKey ?? null,
      processed: processedSet.has(nk),
      version: versions.get(nk) || t.version || ""
    };
    if (t.manageable) manageable.push(row);
    else if (t.semanticOnly) semanticOnly.push({ ...row, note: t.note });
    else protectedList.push({ key: t.key, ref: t.ref, reason: t.protectedReason || "\u53D7\u4FDD\u62A4\u539F\u4EF6" });
  }
  const pending = manageable.filter((m) => !m.processed);
  const batchSize = Math.max(5, Math.min(30, Number(opts.batchSize) || 15));
  return {
    ok: true,
    totalCards: graph.cardsByKey.size,
    totalTargets: targets.length,
    manageableCount: manageable.length,
    processedCount: manageable.length - pending.length,
    pendingCount: pending.length,
    semanticOnlyCount: semanticOnly.length,
    protectedCount: protectedList.length,
    estimatedBatches: Math.ceil(pending.length / batchSize),
    batchSize,
    necessity: pending.length === 0 ? "\u73B0\u5F79\u53EF\u7BA1\u7406\u6761\u76EE\u5DF2\u5168\u90E8\u6574\u7406\u5B8C\u6BD5\uFF0C\u65E0\u9700\u518D\u6B21\u5168\u91CF\u6574\u7406\u3002" : `\u5171\u6709 ${pending.length} \u6761\u73B0\u5F79\u53EF\u7BA1\u7406\u6761\u76EE\u5C1A\u672A\u5B8C\u6210\u5927\u8BB0\u5FC6\u5730\u56FE\u8BED\u4E49\u6574\u7406\u4E0E\u56FA\u5B9A\u5173\u7CFB\u533A\u540C\u6B65\uFF1B\u53E6\u6709 ${semanticOnly.length} \u6761\u7B14\u8BB0/\u6269\u5C55\u53EA\u6838\u5B9E\u8BED\u4E49\u4E0D\u6539\u5199\uFF1B\u53D7\u4FDD\u62A4\u539F\u4EF6\uFF08${protectedList.length} \u9879\u53CA\u6240\u6709\u65E5\u5FD7/\u80F6\u56CA/\u5F52\u6863/\u539F\u5219\uFF09\u7EDD\u4E0D\u6539\u5199\u3002`,
    pendingSample: pending.slice(0, 10),
    semanticOnlySample: semanticOnly.slice(0, 10),
    staleExternal,
    curationStatus: store2.curation?.status || "not_started"
  };
}
var WRITABLE_CURATION_SCOPES = /* @__PURE__ */ new Set(["decisions", "goals", "lessons"]);
function backupFileForMapOp(memBase, abs, tag) {
  return backupOriginal(memBase, abs, tag);
}
function rollbackWritten(items) {
  const out = [];
  for (const it of [...items].reverse()) {
    if (typeof it.prevText !== "string") {
      out.push({ key: it.key, ref: it.ref, ok: false, reason: "\u5199\u524D\u5185\u5BB9\u4E0D\u53EF\u5F97\uFF08\u6587\u4EF6\u539F\u672C\u4E0D\u5B58\u5728\uFF09\uFF0C\u65E0\u6CD5\u56DE\u6EDA\uFF0C\u8BF7\u67E5\u5907\u4EFD" });
      continue;
    }
    const w = writeVerifiedText(it.abs, it.prevText, void 0);
    out.push({ key: it.key, ref: it.ref, ok: w?.ok === true, reason: w?.ok === true ? "" : String(w?.reason || "\u56DE\u6EDA\u5931\u8D25") });
  }
  return out;
}
function fallbackCurationTargets(graph) {
  const out = [];
  for (const c of graph.cardsByKey.values()) {
    out.push({
      key: c.key,
      ref: c.ref,
      scope: c.scope,
      title: c.title,
      status: c.status,
      version: c.version,
      outsideMemory: false,
      kind: c.scope
    });
  }
  return out;
}
function resolveCurationTargets(graph, info) {
  try {
    if (typeof curationTargets === "function") {
      const t = curationTargets(graph, info);
      if (Array.isArray(t) && t.length) return t;
    }
  } catch {
  }
  return fallbackCurationTargets(graph);
}
function curationProgress(graph, info, targets) {
  const store2 = graph?.store || {};
  const prev = /* @__PURE__ */ new Map();
  for (const [k, v] of Object.entries(store2.curation?.cardHashes || {})) prev.set(normKey(k), v);
  const processed = new Set((store2.curation?.processedKeys || []).map(normKey));
  const versions = /* @__PURE__ */ new Map();
  const staleExternal = [];
  for (const t of targets || []) {
    const nk = normKey(t.key);
    if (!nk) continue;
    const loc = absOfTarget(graph, info, t);
    if (!loc.ok) continue;
    const raw = readTextSafe2(loc.abs);
    if (raw === void 0) continue;
    const cur = sha256Hex(raw);
    versions.set(nk, cur);
    const old = prev.get(nk);
    if (typeof old === "string" && old !== "" && old !== cur) {
      staleExternal.push({
        key: t.key,
        ref: t.ref,
        reason: "\u68C0\u6D4B\u5230\u53E6\u4E00\u4F1A\u8BDD\u6216\u7F16\u8F91\u5668\u5DF2\u4FEE\u6539\uFF0C\u4FDD\u7559\u65B0\u7248\u672C\u5E76\u91CD\u65B0\u6838\u5BF9\u5173\u8054\uFF08M49\uFF09"
      });
      processed.delete(nk);
    }
  }
  return { processed, staleExternal, versions, prevHashes: prev };
}
function resolveCardAbsByKey(memBase, dirRel, key) {
  const want = normKey(key);
  if (!want) return null;
  const direct = cardFileAbs(memBase, dirRel, String(key).trim());
  if (direct && fs23.existsSync(direct)) return { abs: direct, key: String(key).trim() };
  try {
    const dirAbs = path27.resolve(memBase, dirRel);
    for (const e of fs23.readdirSync(dirAbs, { withFileTypes: true })) {
      if (!e.isFile() || !e.name.endsWith(".md")) continue;
      const base = e.name.slice(0, -3);
      if (normKey(base) === want) return { abs: path27.join(dirAbs, e.name), key: base };
    }
  } catch {
  }
  return null;
}
function confirmedRelationsOf(graph, nk) {
  const card = graph.cardsByKey.get(nk);
  if (!card) return [];
  const all = [...graph.incomingByKey.get(nk) || [], ...graph.outgoingByKey.get(nk) || []];
  const confirmed = all.filter((r) => r.confirmed === true && r.kind !== "unrelated");
  return [...new Map(confirmed.map((r) => [r.id, r])).values()];
}
function storeWriteFailure(ws) {
  return {
    reason: String(ws?.reason || "\u672A\u77E5\u539F\u56E0"),
    stale: ws?.stale === true,
    unverified: ws?.unverified === true,
    corrupt: ws?.corrupt === true,
    identityDrift: ws?.identityDrift === true,
    busy: ws?.busy === true
  };
}
function curateMemoryBatch(root, info, opts = {}) {
  const memBase = memoryBaseOf(info, root);
  return withMapLockSafe(memBase, () => curateMemoryBatchLocked(root, info, memBase, opts));
}
function curateMemoryBatchLocked(root, info, memBase, opts) {
  const pre = readMapStore(memBase, info);
  if (!pre.ok) {
    return {
      ok: false,
      corrupt: pre.corrupt === true,
      reason: `\u5730\u56FE\u5B58\u50A8\u4E0D\u53EF\u7528\uFF0C\u5DF2\u505C\u6B62\u6574\u7406\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${pre.reason}`
    };
  }
  const graph = buildMemoryMapGraph(info, opts);
  if (!graph || graph.ok === false) {
    return {
      ok: false,
      corrupt: graph?.corrupt === true,
      reason: `\u5EFA\u56FE\u5931\u8D25\uFF0C\u5DF2\u505C\u6B62\u6574\u7406\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${graph?.reason || "\u672A\u77E5\u539F\u56E0"}`
    };
  }
  const store0 = graph.store || pre.store;
  const pid = graph.projectId || projectOf(root) || info.manifest?.projectId || "";
  const targets = resolveCurationTargets(graph, info);
  const progress = curationProgress(graph, info, targets);
  const processedSet = new Set(progress.processed);
  const prevHashes = new Map(progress.prevHashes);
  const staleExternal = [...progress.staleExternal];
  for (const s of staleExternal) prevHashes.delete(normKey(s.key));
  const batchSize = Math.max(1, Math.min(30, Number(opts.batchSize) || 15));
  const dryRun = opts.dryRun === true;
  const targetKeys = Array.isArray(opts.keys) && opts.keys.length ? opts.keys.map(normKey) : null;
  const reviews = /* @__PURE__ */ new Map();
  for (const r of Array.isArray(opts.reviews) ? opts.reviews : []) {
    if (!r || typeof r !== "object") continue;
    const nk = normKey(r.key);
    if (!nk) continue;
    reviews.set(nk, {
      version: String(r.version || ""),
      summary: typeof r.summary === "string" ? r.summary.trim() : ""
    });
  }
  const candidates = [];
  for (const t of targets) {
    const nk = normKey(t.key);
    if (!nk) continue;
    if (targetKeys && !targetKeys.includes(nk)) continue;
    if (!targetKeys && processedSet.has(nk)) continue;
    if (["superseded", "deprecated", "done"].includes(t.status)) continue;
    if (isProtectedOriginal(t.ref, t.scope, store0)) continue;
    candidates.push(t);
    if (candidates.length >= batchSize) break;
  }
  const batchId = `cur_${Date.now().toString(36)}_${randomUUID4().slice(0, 6)}`;
  const applied = [];
  const flagged = [];
  const needsReview = [];
  const plan = [];
  for (const t of candidates) {
    const nk = normKey(t.key);
    const loc = absOfTarget(graph, info, t);
    if (!loc.ok) {
      flagged.push({ key: t.key, ref: t.ref, kind: "unsafe_path", reason: `\u8DEF\u5F84\u8D8A\u754C\uFF0C\u505C\u6B62\u6539\u5199\uFF1A${loc.reason}` });
      continue;
    }
    const raw = readTextSafe2(loc.abs);
    if (raw === void 0) {
      flagged.push({ key: t.key, ref: t.ref, kind: "unreadable", reason: "\u539F\u4EF6\u65E0\u6CD5\u8BFB\u53D6" });
      continue;
    }
    const beforeHash = sha256Hex(raw);
    const writable = WRITABLE_CURATION_SCOPES.has(t.scope);
    const fileKey = originalKeyOfRef(t.ref) || String(t.key ?? "");
    let verified = null;
    if (writable) {
      verified = inspectOriginal(raw, {
        projectId: pid,
        kind: t.scope,
        key: fileKey,
        allowUnsealed: opts.allowUnsealed === true
      });
      if (!verified.ok) {
        flagged.push({
          key: t.key,
          ref: t.ref,
          kind: verified.kind,
          reason: `${verified.reason}\uFF08\u4E0D\u6539\u6B63\u6587\u3001\u4E0D\u91CD\u7B7E\u3001\u4E0D\u8BA1\u5DF2\u6574\u7406\uFF09`
        });
        continue;
      }
    } else {
      const fp = readFingerprint3(raw);
      if (fp.ok) {
        const v = inspectOriginal(raw, { projectId: pid });
        if (!v.ok) {
          flagged.push({ key: t.key, ref: t.ref, kind: v.kind, reason: `${v.reason}\uFF08\u4E0D\u6539\u6B63\u6587\u3001\u4E0D\u8BA1\u5DF2\u6574\u7406\uFF09` });
          continue;
        }
        verified = v;
      } else if (!/三处载体都没有/.test(String(fp.reason || ""))) {
        flagged.push({
          key: t.key,
          ref: t.ref,
          kind: "corrupt_seal",
          reason: `\u6307\u7EB9/\u4FDD\u62A4\u6807\u8BB0\u5F02\u5E38\uFF1A${fp.reason}\uFF08\u4E0D\u6539\u6B63\u6587\u3001\u4E0D\u8BA1\u5DF2\u6574\u7406\uFF09`
        });
        continue;
      }
    }
    const cleanBody = stripFingerprintAndFrontmatter(raw);
    if (ABSOLUTE_TITLE_RE.test(String(t.title || "")) && RESTRICTIVE_BODY_RE.test(cleanBody)) {
      flagged.push({
        key: t.key,
        ref: t.ref,
        kind: "title_body_contradiction",
        reason: `\u6807\u9898\u300C${t.title}\u300D\u542B\u7EDD\u5BF9\u63AA\u8F9E\uFF0C\u4F46\u6B63\u6587\u542B\u9650\u5B9A\u6761\u4EF6\uFF1B\u4FDD\u7559\u539F\u6587\u5E76\u6807\u7591\u95EE\uFF0C\u4E0D\u64C5\u6539\u539F\u4F5C\u8005\u610F\u601D\uFF08M36 / M40\uFF09\u3002`
      });
      continue;
    }
    const uniqueConfirmed = confirmedRelationsOf(graph, nk);
    if (uniqueConfirmed.length > 10 && opts.allowHighImpact !== true) {
      flagged.push({
        key: t.key,
        ref: t.ref,
        kind: "high_blast_radius",
        reason: `\u5173\u8054\u6D89\u53CA ${uniqueConfirmed.length} \u6761\u5173\u7CFB\uFF0C\u5F71\u54CD\u9762\u8F83\u5927\uFF0C\u9700\u663E\u5F0F\u786E\u8BA4\uFF08M40\uFF09\u3002`
      });
      continue;
    }
    let nextRaw = raw;
    if (writable && verified) {
      const relBlock = renderCardRelationBlock(String(t.key ?? fileKey), uniqueConfirmed);
      const bodyWithoutFp = applyFingerprint3(raw, void 0, { strip: true }).text;
      const nextBody = upsertRelationBlockInCardText(bodyWithoutFp, relBlock);
      nextRaw = pid ? applyFingerprint3(nextBody, { kind: verified.kind || t.scope, project: pid, key: verified.signKey }).text : nextBody;
    }
    const review = reviews.get(nk);
    const reviewOk = Boolean(review) && review.version === beforeHash && review.summary.length >= 4;
    plan.push({
      target: t,
      nk,
      abs: loc.abs,
      ref: t.ref,
      key: String(t.key ?? fileKey),
      beforeHash,
      nextRaw,
      changed: nextRaw !== raw,
      writable,
      reviewOk,
      reviewSummary: reviewOk ? review.summary : "",
      confirmedRelationCount: uniqueConfirmed.length
    });
  }
  for (const p of plan) {
    applied.push({
      key: p.key,
      ref: p.ref,
      changed: p.changed,
      confirmedRelationCount: p.confirmedRelationCount,
      processed: p.reviewOk,
      version: p.beforeHash,
      reviewedVersion: p.reviewOk ? p.beforeHash : "",
      reviewSummary: p.reviewSummary
    });
    if (!p.reviewOk) {
      needsReview.push({
        key: p.key,
        ref: p.ref,
        version: p.beforeHash,
        reason: "\u5C1A\u672A\u6536\u5230\u4E3B\u6A21\u578B\u5BF9\u672C\u7248\u672C\u7684\u8BED\u4E49\u6838\u5B9E\uFF1Areviews[].version \u5FC5\u987B\u7B49\u4E8E\u8BE5\u5B8C\u6574 sha256\uFF0Csummary \u4E0D\u5F97\u4E3A\u7A7A"
      });
    }
  }
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      batchId,
      applied,
      flagged,
      needsReview,
      staleExternal,
      processedTotal: processedSet.size
    };
  }
  const toWrite = plan.filter((p) => p.changed);
  for (const p of toWrite) {
    const bak = backupFileForMapOp(memBase, p.abs, `curate-${batchId}-${p.nk}`);
    if (bak?.ok !== true) {
      return {
        ok: false,
        batchId,
        aborted: true,
        reason: `\u5907\u4EFD\u5931\u8D25\uFF0C\u5DF2\u505C\u6B62\u6574\u6279\u6539\u5199\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${bak?.reason || ""}`,
        applied: [],
        flagged: [...flagged, { key: p.key, ref: p.ref, kind: "backup_failed", reason: `\u5907\u4EFD\u5931\u8D25\uFF0C\u4E2D\u6B62\u6539\u5199\uFF08M40\uFF09\uFF1A${bak?.reason || ""}` }],
        needsReview,
        staleExternal,
        rolledBack: []
      };
    }
    p.backupRel = bak.rel;
    p.backupHash = bak.hash;
  }
  const written = [];
  for (const p of toWrite) {
    const cur = readTextSafe2(p.abs);
    if (cur === void 0 || sha256Hex(cur) !== p.beforeHash) {
      const rolledBack = rollbackWritten(written);
      return {
        ok: false,
        batchId,
        aborted: true,
        reason: `\u5199\u524D\u590D\u67E5\u53D1\u73B0\u539F\u4EF6\u5DF2\u53D8\u5316\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5DF2\u5199\u6587\u4EF6\uFF1A${p.ref}`,
        applied: [],
        flagged: [
          ...flagged,
          { key: p.key, ref: p.ref, kind: "concurrent_modification", reason: "\u5199\u524D\u590D\u67E5\u53D1\u73B0\u539F\u4EF6\u5DF2\u53D8\u5316\uFF0C\u4FDD\u7559\u65B0\u7248\u672C\u4E0D\u8986\u76D6\uFF08M49\uFF09" }
        ],
        needsReview,
        staleExternal,
        rolledBack
      };
    }
    const w = writeVerifiedText(p.abs, p.nextRaw, cur);
    if (w?.ok !== true) {
      const rolledBack = rollbackWritten([...written, { abs: p.abs, prevText: cur, ref: p.ref, key: p.key }]);
      return {
        ok: false,
        batchId,
        aborted: true,
        reason: `\u5199\u5165\u5931\u8D25\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5DF2\u5199\u6587\u4EF6\uFF1A${w?.reason || ""}`,
        applied: [],
        flagged: [...flagged, { key: p.key, ref: p.ref, kind: "write_failed", reason: w?.reason || "\u5199\u5165\u5931\u8D25" }],
        needsReview,
        staleExternal,
        rolledBack
      };
    }
    written.push({ abs: p.abs, prevText: cur, ref: p.ref, key: p.key });
    p.afterHash = sha256Hex(p.nextRaw);
  }
  const fin = readMapStore(memBase, info);
  if (!fin.ok) {
    const rolledBack = rollbackWritten(written);
    return {
      ok: false,
      batchId,
      corrupt: fin.corrupt === true,
      reason: `\u5730\u56FE\u5B58\u50A8\u5728\u5199\u5165\u524D\u53D8\u4E3A\u4E0D\u53EF\u7528\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5168\u90E8\u6539\u5199\uFF1A${fin.reason}`,
      applied: [],
      flagged,
      needsReview,
      staleExternal,
      rolledBack
    };
  }
  const store2 = fin.store;
  const processedKeys = new Set((store2.curation?.processedKeys || []).map(normKey));
  const cardHashes = {};
  for (const [k, v] of Object.entries(store2.curation?.cardHashes || {})) cardHashes[normKey(k)] = v;
  for (const s of staleExternal) {
    processedKeys.delete(normKey(s.key));
    delete cardHashes[normKey(s.key)];
  }
  for (const p of plan) {
    if (!p.reviewOk) continue;
    processedKeys.add(p.nk);
    cardHashes[p.nk] = p.changed ? p.afterHash : p.beforeHash;
  }
  let planInfo = null;
  try {
    planInfo = assessCurationPlan(info, { graph });
  } catch {
    planInfo = null;
  }
  const totalManageable = Number(planInfo?.manageableCount) || Number(store2.curation?.totalManageable) || 0;
  store2.curation = {
    ...store2.curation || {},
    status: totalManageable > 0 && processedKeys.size >= totalManageable ? "completed" : "in_progress",
    totalManageable,
    processedKeys: [...processedKeys],
    cardHashes,
    batches: [
      ...store2.curation?.batches || [],
      {
        batchId,
        at: stampSec(/* @__PURE__ */ new Date()),
        keys: applied.map((a) => a.key),
        backups: toWrite.map((p) => ({
          key: p.key,
          ref: p.ref,
          backupRel: p.backupRel,
          backupHash: p.backupHash,
          beforeHash: p.beforeHash,
          afterHash: p.afterHash
        })),
        flaggedCount: flagged.length,
        undone: false
      }
    ],
    flaggedQuestions: [
      ...(store2.curation?.flaggedQuestions || []).filter(
        (q) => !applied.some((a) => normKey(a.key) === normKey(q.key))
      ),
      ...flagged
    ],
    pendingReview: [
      ...(store2.curation?.pendingReview || []).filter(
        (q) => !applied.some((a) => normKey(a.key) === normKey(q.key) && a.processed)
      ),
      ...needsReview
    ],
    staleAfterExternalEdit: staleExternal,
    updatedAt: stampSec(/* @__PURE__ */ new Date())
  };
  const ws = writeMapStore(memBase, store2, info);
  if (!ws.ok) {
    const rolledBack = rollbackWritten(written);
    return {
      ok: false,
      batchId,
      reason: `\u5730\u56FE\u5B58\u50A8\u5199\u5165\u5931\u8D25\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5168\u90E8\u6587\u4EF6\u6539\u5199\uFF1A${ws.reason}`,
      storeWrite: storeWriteFailure(ws),
      applied: [],
      flagged,
      needsReview,
      staleExternal,
      rolledBack
    };
  }
  return {
    ok: true,
    dryRun: false,
    batchId,
    applied,
    flagged,
    needsReview,
    staleExternal,
    processedTotal: processedKeys.size
  };
}
function undoCurationBatch(root, info, batchId) {
  const memBase = memoryBaseOf(info, root);
  return withMapLockSafe(memBase, () => undoCurationBatchLocked(root, info, memBase, batchId));
}
function undoCurationBatchLocked(root, info, memBase, batchId) {
  const read = readMapStore(memBase, info);
  if (!read.ok) {
    return {
      ok: false,
      corrupt: read.corrupt === true,
      reason: `\u5730\u56FE\u5B58\u50A8\u4E0D\u53EF\u7528\uFF0C\u5DF2\u505C\u6B62\u64A4\u56DE\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${read.reason}`
    };
  }
  const store0 = read.store;
  const batch = (store0.curation?.batches || []).find((b) => b.batchId === batchId);
  if (!batch) return { ok: false, reason: `\u672A\u627E\u5230\u6574\u7406\u6279\u6B21\uFF1A${batchId}` };
  if (batch.undone) return { ok: false, reason: `\u6279\u6B21 ${batchId} \u5DF2\u7ECF\u64A4\u56DE\u8FC7\u3002` };
  const pid = projectOf(root) || info.manifest?.projectId || store0.projectId || "";
  const restored = [];
  const preservedHumanEdits = [];
  const blocked = [];
  const toRestore = [];
  for (const item of batch.backups || []) {
    const abs = path27.resolve(memBase, item.ref);
    if (!isUnderReal2(memBase, abs).ok) {
      blocked.push({ key: item.key, ref: item.ref, reason: `\u8DEF\u5F84\u8D8A\u754C\uFF1A${item.ref}` });
      continue;
    }
    if (!item.beforeHash || !item.afterHash) {
      blocked.push({
        key: item.key,
        ref: item.ref,
        reason: "\u6279\u6B21\u8BB0\u5F55\u7F3A\u5C11\u5199\u524D/\u5199\u540E\u54C8\u5E0C\uFF0C\u65E0\u6CD5\u5224\u5B9A\u5907\u4EFD\u771F\u4F2A\u4E0E\u662F\u5426\u6709\u4EBA\u4E3A\u540E\u6539 \u21D2 \u505C\u4E0B\u4E0D\u64A4"
      });
      continue;
    }
    const bak = readVerifiedBackup(memBase, item.backupRel, item.beforeHash, {
      projectId: pid,
      key: originalKeyOfRef(item.ref) || item.key,
      info
    });
    if (!bak.ok) {
      blocked.push({ key: item.key, ref: item.ref, reason: `\u5907\u4EFD\u4E0D\u53EF\u7528\uFF1A${bak.reason}` });
      continue;
    }
    const curRaw = readTextSafe2(abs);
    if (curRaw !== void 0 && sha256Hex(curRaw) !== item.afterHash) {
      preservedHumanEdits.push({
        key: item.key,
        ref: item.ref,
        reason: "\u8BE5\u6587\u4EF6\u5728\u6574\u7406\u540E\u5DF2\u6709\u65B0\u4FEE\u6539\uFF0C\u5DF2\u4FDD\u7559\u65B0\u4FEE\u6539\u672A\u8986\u76D6\uFF08M46\uFF09\u3002"
      });
      continue;
    }
    toRestore.push({
      item,
      abs,
      bakRaw: bak.raw,
      prevText: curRaw,
      mode: curRaw === void 0 ? "restored_missing" : "restored"
    });
  }
  if (blocked.length) {
    return {
      ok: false,
      batchId,
      blocked,
      restored: [],
      preservedHumanEdits,
      reason: "\u5907\u4EFD\u6216\u6279\u6B21\u8BB0\u5F55\u4E0D\u53EF\u7528\uFF0C\u5DF2\u505C\u6B62\u64A4\u56DE\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09"
    };
  }
  const written = [];
  for (const r of toRestore) {
    const w = writeVerifiedText(r.abs, r.bakRaw, r.prevText);
    if (w?.ok !== true) {
      const rolledBack = rollbackWritten([...written, { abs: r.abs, prevText: r.prevText, ref: r.item.ref, key: r.item.key }]);
      return {
        ok: false,
        batchId,
        reason: `\u6062\u590D\u5931\u8D25\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5DF2\u6062\u590D\u6587\u4EF6\uFF1A${w?.reason || ""}`,
        rolledBack,
        restored: [],
        preservedHumanEdits,
        blocked: []
      };
    }
    written.push({ abs: r.abs, prevText: r.prevText, ref: r.item.ref, key: r.item.key });
    restored.push({ key: r.item.key, ref: r.item.ref, mode: r.mode });
  }
  const fin = readMapStore(memBase, info);
  if (!fin.ok) {
    const rolledBack = rollbackWritten(written);
    return {
      ok: false,
      batchId,
      corrupt: fin.corrupt === true,
      reason: `\u5730\u56FE\u5B58\u50A8\u5728\u5199\u5165\u524D\u53D8\u4E3A\u4E0D\u53EF\u7528\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5168\u90E8\u6062\u590D\uFF1A${fin.reason}`,
      rolledBack,
      restored: [],
      preservedHumanEdits,
      blocked: []
    };
  }
  const store2 = fin.store;
  const b2 = (store2.curation?.batches || []).find((b) => b.batchId === batchId);
  if (!b2 || b2.undone) {
    const rolledBack = rollbackWritten(written);
    return {
      ok: false,
      batchId,
      reason: "\u6279\u6B21\u8BB0\u5F55\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5168\u90E8\u6062\u590D",
      rolledBack,
      restored: [],
      preservedHumanEdits,
      blocked: []
    };
  }
  store2.curation = store2.curation || {};
  store2.curation.processedKeys = store2.curation.processedKeys || [];
  store2.curation.cardHashes = store2.curation.cardHashes || {};
  for (const r of restored) {
    const nk = normKey(r.key);
    store2.curation.processedKeys = store2.curation.processedKeys.filter((k) => normKey(k) !== nk);
    for (const k of Object.keys(store2.curation.cardHashes)) {
      if (normKey(k) === nk) delete store2.curation.cardHashes[k];
    }
    store2.curation.pendingReview = (store2.curation.pendingReview || []).filter((q) => normKey(q.key) !== nk);
  }
  b2.undone = true;
  b2.undoneAt = stampSec(/* @__PURE__ */ new Date());
  store2.curation.status = "in_progress";
  store2.curation.updatedAt = stampSec(/* @__PURE__ */ new Date());
  const ws = writeMapStore(memBase, store2, info);
  if (!ws.ok) {
    const rolledBack = rollbackWritten(written);
    return {
      ok: false,
      batchId,
      reason: `\u5730\u56FE\u5B58\u50A8\u5199\u5165\u5931\u8D25\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5168\u90E8\u6062\u590D\uFF1A${ws.reason}`,
      storeWrite: storeWriteFailure(ws),
      rolledBack,
      restored: [],
      preservedHumanEdits,
      blocked: []
    };
  }
  return { ok: true, batchId, restored, preservedHumanEdits, blocked: [] };
}
function mergeManagedEntries(root, info, { canonicalKey, mergeKeys = [], sources = [], reason = "", by = "model" } = {}) {
  const memBase = memoryBaseOf(info, root);
  return withMapLockSafe(
    memBase,
    () => mergeManagedEntriesLocked(root, info, memBase, { canonicalKey, mergeKeys, sources, reason, by })
  );
}
function mergeManagedEntriesLocked(root, info, memBase, { canonicalKey, mergeKeys, sources, reason, by }) {
  const pre = readMapStore(memBase, info);
  if (!pre.ok) {
    return {
      ok: false,
      corrupt: pre.corrupt === true,
      reason: `\u5730\u56FE\u5B58\u50A8\u4E0D\u53EF\u7528\uFF0C\u5DF2\u505C\u6B62\u5408\u5E76\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${pre.reason}`
    };
  }
  const decMode = cardModeOf(info, "decisions");
  if (!decMode.card) return { ok: false, reason: "\u4EC5\u5728\u5361\u7247\u6A21\u5F0F\u4E0B\u652F\u6301\u5408\u5E76\u53D7\u7BA1\u51B3\u7B56\u5361\u3002" };
  const canonReq = String(canonicalKey || "").trim();
  const othersReq = [...new Set((mergeKeys || []).map((k) => String(k || "").trim()))].filter(
    (k) => k && normKey(k) !== normKey(canonReq)
  );
  if (!canonReq || !othersReq.length) {
    return { ok: false, reason: "\u8BF7\u63D0\u4F9B canonicalKey \u548C\u81F3\u5C11\u4E00\u4E2A\u5F85\u5408\u5E76\u7684 mergeKeys\u3002" };
  }
  const canonLoc = resolveCardAbsByKey(memBase, decMode.dirRel, canonReq);
  if (!canonLoc) return { ok: false, reason: `\u89C4\u8303\u4E3B\u5361\u4E0D\u5B58\u5728\uFF1A${canonReq}` };
  const pid = projectOf(root) || info.manifest?.projectId || pre.store.projectId || "";
  const mergeId = `mrg_${Date.now().toString(36)}_${randomUUID4().slice(0, 6)}`;
  const entries = [{ reqKey: canonReq, loc: canonLoc }];
  for (const k of othersReq) {
    const loc = resolveCardAbsByKey(memBase, decMode.dirRel, k);
    if (!loc) return { ok: false, reason: `\u5F85\u5408\u5E76\u5361\u4E0D\u5B58\u5728\uFF1A${k}` };
    entries.push({ reqKey: k, loc });
  }
  const verified = [];
  for (const e of entries) {
    const raw = readTextSafe2(e.loc.abs);
    if (raw === void 0) return { ok: false, reason: `\u539F\u4EF6\u4E0D\u53EF\u8BFB\uFF1A${e.loc.key}` };
    const v = inspectOriginal(raw, { projectId: pid, kind: "decisions", key: e.loc.key });
    if (!v.ok) {
      return {
        ok: false,
        kind: v.kind,
        reason: `${e.loc.key} \u539F\u4EF6\u4E0D\u5408\u683C\uFF0C\u62D2\u7EDD\u5408\u5E76\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${v.reason}`
      };
    }
    const bak = backupOriginal(memBase, e.loc.abs, `merge-${mergeId}-${normKey(e.loc.key)}`);
    if (bak?.ok !== true) {
      return { ok: false, reason: `\u5907\u4EFD ${e.loc.key} \u5931\u8D25\uFF0C\u5DF2\u505C\u6B62\u5408\u5E76\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${bak?.reason || ""}` };
    }
    verified.push({
      loc: e.loc,
      raw,
      v,
      bak,
      rel: normRel(path27.relative(memBase, e.loc.abs)),
      hash: sha256Hex(raw),
      role: "merged_source"
    });
  }
  const canon = verified[0];
  const srcEntries = verified.slice(1);
  const appendedSections = srcEntries.map((s) => {
    const roleInfo = (sources || []).find((x) => normKey(x?.key) === normKey(s.loc.key));
    s.role = roleInfo?.role || "merged_source";
    const head = stripFingerprintAndFrontmatter(s.raw).split("\n").slice(0, 3).join(" ").slice(0, 220);
    return `- \u6765\u6E90 \`${s.loc.key}\`\uFF08\u89D2\u8272\uFF1A${s.role}\uFF0C\u539F\u5730\u5740\uFF1A\`${s.rel}\`\uFF09\uFF1A${head}`;
  });
  const canonClean = applyFingerprint3(canon.raw, void 0, { strip: true }).text;
  const nextBody = canonClean + `

### \u5408\u5E76\u6765\u6E90\u6E05\u5355\uFF08${mergeId} \xB7 M37\uFF09
- \u5408\u5E76\u7406\u7531\uFF1A${reason || "\u786E\u8BA4\u4E3A\u540C\u4E00\u5224\u65AD"}
${appendedSections.join("\n")}
`;
  const nextCanon = pid ? applyFingerprint3(nextBody, { kind: "decisions", project: pid, key: canon.v.signKey }).text : nextBody;
  const strippedNext = applyFingerprint3(nextCanon, void 0, { strip: true }).text;
  if (!strippedNext.startsWith(canonClean)) {
    return { ok: false, reason: "\u5408\u5E76\u589E\u91CF\u65E0\u6CD5\u4E0E\u539F\u6B63\u6587\u65E0\u635F\u5206\u79BB\uFF0C\u5DF2\u505C\u6B62\u5408\u5E76\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09" };
  }
  const noticeText = strippedNext.slice(canonClean.length);
  if (noticeText.trim() === "") {
    return { ok: false, reason: "\u5408\u5E76\u589E\u91CF\u4E3A\u7A7A\uFF0C\u5DF2\u505C\u6B62\u5408\u5E76\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09" };
  }
  const curCanon = readTextSafe2(canon.loc.abs);
  if (curCanon === void 0 || sha256Hex(curCanon) !== canon.hash) {
    return { ok: false, reason: `\u4E3B\u5361\u5728\u5408\u5E76\u524D\u5DF2\u88AB\u6539\u52A8\uFF0C\u5DF2\u505C\u6B62\u5408\u5E76\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${canon.loc.key}` };
  }
  const wCanon = writeVerifiedText(canon.loc.abs, nextCanon, curCanon);
  if (wCanon?.ok !== true) {
    return { ok: false, reason: `\u5199\u5165\u5408\u5E76\u540E\u4E3B\u5361\u5931\u8D25\uFF1A${wCanon?.reason || ""}` };
  }
  const fin = readMapStore(memBase, info);
  if (!fin.ok) {
    const rolledBack = rollbackWritten([{ abs: canon.loc.abs, prevText: curCanon, ref: canon.rel, key: canon.loc.key }]);
    return { ok: false, corrupt: fin.corrupt === true, reason: `\u5730\u56FE\u5B58\u50A8\u4E0D\u53EF\u7528\uFF0C\u5DF2\u56DE\u6EDA\u4E3B\u5361\uFF1A${fin.reason}`, rolledBack };
  }
  const store2 = fin.store;
  const now = stampSec(/* @__PURE__ */ new Date());
  const mergeEntry = {
    id: mergeId,
    canonicalKey: canon.loc.key,
    mergedKeys: srcEntries.map((s) => s.loc.key),
    sources: srcEntries.map((s) => ({
      key: s.loc.key,
      ref: s.rel,
      role: s.role,
      backupRel: s.bak.rel,
      hashAtMerge: s.hash
    })),
    backups: [
      {
        key: canon.loc.key,
        ref: canon.rel,
        backupRel: canon.bak.rel,
        backupHash: canon.bak.hash,
        role: "canonical",
        beforeHash: canon.hash,
        afterHash: sha256Hex(nextCanon)
      },
      ...srcEntries.map((s) => ({
        key: s.loc.key,
        ref: s.rel,
        backupRel: s.bak.rel,
        backupHash: s.bak.hash,
        role: s.role,
        beforeHash: s.hash,
        afterHash: s.hash
      }))
    ],
    noticeText,
    canonBeforeHash: canon.hash,
    canonAfterHash: sha256Hex(nextCanon),
    projectIdAtMerge: pid,
    reason: reason || "\u786E\u8BA4\u4E3A\u540C\u4E00\u5224\u65AD",
    by,
    mergedAt: now,
    undoneAt: null,
    undoneReason: null,
    affectedRefsAtUndo: []
  };
  store2.merges = [...store2.merges || [], mergeEntry];
  store2.relations = store2.relations || [];
  for (const s of srcEntries) {
    store2.relations.push({
      id: `rel_mrg_${mergeId}_${normKey(s.loc.key)}`,
      fromCard: s.loc.key,
      fromRef: s.rel,
      toCard: canon.loc.key,
      toRef: canon.rel,
      kind: "merged_into",
      source: "model_verified",
      rangeKnown: true,
      scopeNote: `${s.loc.key} \u5DF2\u4E0E ${canon.loc.key} \u5408\u5E76\uFF08${reason || "\u540C\u4E00\u5224\u65AD"}\uFF09`,
      effectiveAt: now.slice(0, 10),
      recordedAt: now,
      evidenceRef: canon.rel,
      active: true
    });
  }
  const ws = writeMapStore(memBase, store2, info);
  if (!ws.ok) {
    const rolledBack = rollbackWritten([{ abs: canon.loc.abs, prevText: curCanon, ref: canon.rel, key: canon.loc.key }]);
    return {
      ok: false,
      reason: `\u5730\u56FE\u5B58\u50A8\u5199\u5165\u5931\u8D25\uFF0C\u5DF2\u56DE\u6EDA\u4E3B\u5361\uFF1A${ws.reason}`,
      storeWrite: storeWriteFailure(ws),
      rolledBack
    };
  }
  return { ok: true, merge: mergeEntry };
}
function undoMerge(root, info, mergeId, { reason = "", by = "user" } = {}) {
  const memBase = memoryBaseOf(info, root);
  return withMapLockSafe(memBase, () => undoMergeLocked(root, info, memBase, mergeId, { reason, by }));
}
function undoMergeLocked(root, info, memBase, mergeId, { reason, by }) {
  const read = readMapStore(memBase, info);
  if (!read.ok) {
    return {
      ok: false,
      corrupt: read.corrupt === true,
      reason: `\u5730\u56FE\u5B58\u50A8\u4E0D\u53EF\u7528\uFF0C\u5DF2\u505C\u6B62\u64A4\u9500\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${read.reason}`
    };
  }
  const store0 = read.store;
  const merge = (store0.merges || []).find((m) => m.id === mergeId);
  if (!merge) return { ok: false, reason: `\u672A\u627E\u5230\u5408\u5E76\u8BB0\u5F55\uFF1A${mergeId}` };
  if (merge.undoneAt) return { ok: false, reason: `\u5408\u5E76 ${mergeId} \u5DF2\u7ECF\u64A4\u9500\u8FC7\u3002` };
  const pid = projectOf(root) || info.manifest?.projectId || store0.projectId || "";
  const graph = buildMemoryMapGraph(info, {});
  if (!graph || graph.ok === false) {
    return { ok: false, reason: `\u5EFA\u56FE\u5931\u8D25\uFF0C\u5DF2\u505C\u6B62\u64A4\u9500\uFF08\u4E00\u4E2A\u5B57\u8282\u90FD\u6CA1\u5199\uFF09\uFF1A${graph?.reason || "\u672A\u77E5\u539F\u56E0"}` };
  }
  const blocked = [];
  const preservedPostEdits = [];
  const restored = [];
  const plan = [];
  const bakByKey = /* @__PURE__ */ new Map();
  for (const b of merge.backups || []) {
    const abs = path27.resolve(memBase, b.ref);
    if (!isUnderReal2(memBase, abs).ok) {
      blocked.push({ key: b.key, ref: b.ref, reason: `\u8DEF\u5F84\u8D8A\u754C\uFF1A${b.ref}` });
      continue;
    }
    const expect = b.role === "canonical" ? b.beforeHash || merge.canonBeforeHash || "" : b.beforeHash || "";
    if (!expect) {
      blocked.push({ key: b.key, ref: b.ref, reason: "\u5408\u5E76\u8BB0\u5F55\u7F3A\u5C11\u5907\u4EFD\u5185\u5BB9\u54C8\u5E0C\uFF0C\u65E0\u6CD5\u6838\u9A8C\u5907\u4EFD\u771F\u4F2A \u21D2 \u505C\u4E0B\u4FDD\u7559\u53CC\u65B9" });
      continue;
    }
    const bak = readVerifiedBackup(memBase, b.backupRel, expect, {
      projectId: pid,
      key: originalKeyOfRef(b.ref) || b.key,
      info
    });
    if (!bak.ok) {
      blocked.push({ key: b.key, ref: b.ref, reason: `\u5907\u4EFD\u4E0D\u53EF\u7528\uFF1A${bak.reason}` });
      continue;
    }
    bakByKey.set(b.key, { abs, raw: bak.raw, ref: b.ref });
  }
  const canonItem = (merge.backups || []).find((b) => b.key === merge.canonicalKey) || null;
  let canonicalMode = "";
  if (!canonItem) {
    blocked.push({ key: merge.canonicalKey, reason: "\u5408\u5E76\u8BB0\u5F55\u7F3A\u5C11\u4E3B\u5361\u5907\u4EFD\u9879 \u21D2 \u505C\u4E0B\u4FDD\u7559\u53CC\u65B9" });
  } else if (bakByKey.has(canonItem.key)) {
    const slot = bakByKey.get(canonItem.key);
    const fileKey = originalKeyOfRef(canonItem.ref) || canonItem.key;
    const cur = readTextSafe2(slot.abs);
    if (cur === void 0) {
      canonicalMode = "restored_missing";
      plan.push({ abs: slot.abs, ref: canonItem.ref, key: canonItem.key, nextText: slot.raw, prevText: void 0 });
    } else if (merge.canonAfterHash && sha256Hex(cur) === merge.canonAfterHash) {
      canonicalMode = "restored_full";
      plan.push({ abs: slot.abs, ref: canonItem.ref, key: canonItem.key, nextText: slot.raw, prevText: cur });
    } else {
      const noticeText = typeof merge.noticeText === "string" ? merge.noticeText : "";
      if (noticeText === "") {
        blocked.push({
          key: canonItem.key,
          ref: canonItem.ref,
          reason: "\u5408\u5E76\u8BB0\u5F55\u7F3A\u5C11\u53EF\u9010\u5B57\u6838\u5BF9\u7684\u589E\u91CF\u6587\u672C\uFF08noticeText\uFF09\uFF0C\u65E0\u6CD5\u65E0\u635F\u5206\u79BB\u540E\u6539 \u21D2 \u505C\u4E0B\u4FDD\u7559\u53CC\u65B9"
        });
      } else {
        const v = inspectOriginal(cur, { projectId: pid, kind: "decisions", key: fileKey });
        if (!v.ok) {
          blocked.push({
            key: canonItem.key,
            ref: canonItem.ref,
            reason: `\u4E3B\u5361\u5F53\u524D\u5185\u5BB9\u4E0D\u5408\u683C\uFF0C\u65E0\u6CD5\u65E0\u635F\u5206\u79BB\u540E\u6539\uFF1A${v.reason}`
          });
        } else {
          const body = applyFingerprint3(cur, void 0, { strip: true }).text;
          const occ = countOccurrences(body, noticeText);
          if (occ !== 1) {
            blocked.push({
              key: canonItem.key,
              ref: canonItem.ref,
              reason: `\u672C\u6B21\u5408\u5E76\u589E\u91CF\u5728\u4E3B\u5361\u4E2D\u51FA\u73B0 ${occ} \u6B21\uFF08\u5E94\u6070\u597D 1 \u6B21\uFF09\uFF0C\u65E0\u6CD5\u65E0\u635F\u5206\u79BB \u21D2 \u505C\u4E0B\u4FDD\u7559\u53CC\u65B9`
            });
          } else {
            const nextBody = removeOnce(body, noticeText);
            if (nextBody === null || !sameLineMultiset(body, `${nextBody}${noticeText}`)) {
              blocked.push({
                key: canonItem.key,
                ref: canonItem.ref,
                reason: "\u5206\u79BB\u6821\u9A8C\u5931\u8D25\uFF08\u9664\u672C\u6B21\u589E\u91CF\u5916\u8FD8\u6709\u5185\u5BB9\u5DEE\u5F02\uFF09\u21D2 \u505C\u4E0B\u4FDD\u7559\u53CC\u65B9"
              });
            } else {
              const nextText = applyFingerprint3(nextBody, {
                kind: "decisions",
                project: pid,
                key: v.signKey
              }).text;
              const check2 = inspectOriginal(nextText, { projectId: pid, kind: "decisions", key: fileKey });
              if (!check2.ok) {
                blocked.push({
                  key: canonItem.key,
                  ref: canonItem.ref,
                  reason: `\u5206\u79BB\u540E\u91CD\u7B7E\u590D\u9A8C\u5931\u8D25\uFF1A${check2.reason}`
                });
              } else {
                canonicalMode = "surgical_removed_increment";
                plan.push({ abs: slot.abs, ref: canonItem.ref, key: canonItem.key, nextText, prevText: cur });
              }
            }
          }
        }
      }
    }
  }
  const sourceItems = (merge.backups || []).filter((b) => b.key !== merge.canonicalKey);
  for (const s of sourceItems) {
    const slot = bakByKey.get(s.key);
    if (!slot) continue;
    const cur = readTextSafe2(slot.abs);
    if (cur === void 0) {
      plan.push({ abs: slot.abs, ref: s.ref, key: s.key, nextText: slot.raw, prevText: void 0 });
      restored.push({ key: s.key, ref: s.ref, mode: "restored_missing" });
    } else if (sha256Hex(cur) === (s.beforeHash || "")) {
      restored.push({ key: s.key, ref: s.ref, mode: "unchanged_since_merge" });
    } else {
      preservedPostEdits.push({
        key: s.key,
        ref: s.ref,
        reason: "\u6765\u6E90\u5361\u5728\u5408\u5E76\u540E\u6709\u65B0\u6539\u52A8\uFF1B\u5408\u5E76\u672C\u8EAB\u672A\u6539\u5199\u6765\u6E90\u5361\uFF0C\u6545\u4FDD\u7559\u65B0\u6539\u52A8\u4E0D\u8986\u76D6\uFF08M51\uFF09\u3002"
      });
      restored.push({ key: s.key, ref: s.ref, mode: "preserved_post_edit" });
    }
  }
  if (blocked.length) {
    const preservedFiles = [];
    for (const b of blocked) {
      const item = (merge.backups || []).find((x) => x.key === b.key);
      const abs = item ? path27.resolve(memBase, item.ref) : null;
      const cur = abs ? readTextSafe2(abs) : void 0;
      const bakRaw = bakByKey.get(b.key)?.raw;
      preservedFiles.push(...preserveBoth(memBase, `undo-${mergeId}-${normKey(b.key)}`, cur, bakRaw));
    }
    return {
      ok: false,
      mergeId,
      blocked,
      preservedFiles,
      restored: [],
      preservedPostEdits,
      affectedSubsequentRefs: [],
      reason: "\u540E\u6539\u65E0\u6CD5\u65E0\u635F\u5206\u79BB\u6216\u5907\u4EFD\u4E0D\u53EF\u7528\uFF0C\u5DF2\u505C\u4E0B\u5E76\u4FDD\u7559\u53CC\u65B9\uFF08\u672A\u6539\u4EFB\u4F55\u6587\u4EF6\u3001\u672A\u64A4\u9500\u5173\u7CFB\uFF09"
    };
  }
  const written = [];
  for (const p of plan) {
    const w = writeVerifiedText(p.abs, p.nextText, p.prevText);
    if (w?.ok !== true) {
      const rolledBack = rollbackWritten([...written, { abs: p.abs, prevText: p.prevText, ref: p.ref, key: p.key }]);
      return {
        ok: false,
        mergeId,
        reason: `\u64A4\u9500\u5199\u5165\u5931\u8D25\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5DF2\u5199\u6587\u4EF6\uFF1A${w?.reason || ""}`,
        rolledBack,
        blocked: [],
        restored: [],
        preservedPostEdits,
        affectedSubsequentRefs: []
      };
    }
    written.push({ abs: p.abs, prevText: p.prevText, ref: p.ref, key: p.key });
  }
  const fin = readMapStore(memBase, info);
  if (!fin.ok) {
    const rolledBack = rollbackWritten(written);
    return {
      ok: false,
      mergeId,
      corrupt: fin.corrupt === true,
      reason: `\u5730\u56FE\u5B58\u50A8\u4E0D\u53EF\u7528\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5168\u90E8\u64A4\u9500\u5199\u5165\uFF1A${fin.reason}`,
      rolledBack,
      blocked: [],
      restored: [],
      preservedPostEdits,
      affectedSubsequentRefs: []
    };
  }
  const store2 = fin.store;
  const m2 = (store2.merges || []).find((m) => m.id === mergeId);
  if (!m2 || m2.undoneAt) {
    const rolledBack = rollbackWritten(written);
    return {
      ok: false,
      mergeId,
      reason: "\u5408\u5E76\u8BB0\u5F55\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5168\u90E8\u64A4\u9500\u5199\u5165",
      rolledBack,
      blocked: [],
      restored: [],
      preservedPostEdits,
      affectedSubsequentRefs: []
    };
  }
  for (const r of store2.relations || []) {
    if (r.id && r.id.startsWith(`rel_mrg_${mergeId}_`)) {
      r.active = false;
      r.invalidatedBy = `undo:${mergeId}`;
    }
  }
  const involved = new Set([m2.canonicalKey, ...m2.mergedKeys || []].map(normKey));
  const keyRe = new RegExp(`(?<![A-Za-z0-9])(${[...involved].map(escapeRe).join("|")})(?![A-Za-z0-9])`, "gi");
  const affectedSubsequentRefs = [];
  for (const d of graph.docs || []) {
    const ownKey = normKey(originalKeyOfRef(d.ref));
    if (ownKey && involved.has(ownKey)) continue;
    const hits = [...new Set((String(d.text || "").match(keyRe) || []).map(normKey))].filter((k) => involved.has(k));
    if (hits.length) {
      affectedSubsequentRefs.push({
        scope: d.scope,
        ref: normRel(d.ref),
        referencedKeys: hits,
        note: "\u8BE5\u540E\u7EED\u5F15\u7528\u6D89\u53CA\u5DF2\u62C6\u5F00\u7684\u6761\u76EE\uFF0C\u672A\u81EA\u52A8\u731C\u5F52\u5C5E\uFF0C\u8BF7\u4EBA\u5DE5\u6216\u6A21\u578B\u7ED3\u5408\u539F\u6587\u786E\u8BA4\uFF08M51\uFF09\u3002"
      });
    }
  }
  for (const r of store2.relations || []) {
    if (r.active === false) continue;
    if (r.id && r.id.startsWith(`rel_mrg_${mergeId}_`)) continue;
    const hits = [...new Set([r.fromCard, r.toCard].map(normKey).filter((k) => involved.has(k)))];
    if (hits.length) {
      affectedSubsequentRefs.push({
        scope: "store_relation",
        ref: normRel(r.evidenceRef || r.fromRef || r.toRef || ""),
        referencedKeys: hits,
        note: "\u5DF2\u767B\u8BB0\u5173\u7CFB\u6D89\u53CA\u5DF2\u62C6\u5F00\u7684\u6761\u76EE\uFF0C\u672A\u81EA\u52A8\u731C\u5F52\u5C5E\uFF0C\u8BF7\u4EBA\u5DE5\u6216\u6A21\u578B\u7ED3\u5408\u539F\u6587\u786E\u8BA4\uFF08M51\uFF09\u3002"
      });
    }
  }
  m2.undoneAt = stampSec(/* @__PURE__ */ new Date());
  m2.undoneBy = by;
  m2.undoneReason = reason || "\u786E\u8BA4\u5E76\u975E\u540C\u4E00\u5BF9\u8C61\uFF0C\u64A4\u56DE\u8BEF\u5408\u5E76";
  m2.affectedRefsAtUndo = affectedSubsequentRefs;
  const ws = writeMapStore(memBase, store2, info);
  if (!ws.ok) {
    const rolledBack = rollbackWritten(written);
    return {
      ok: false,
      mergeId,
      reason: `\u5730\u56FE\u5B58\u50A8\u5199\u5165\u5931\u8D25\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6279\u5168\u90E8\u64A4\u9500\u5199\u5165\uFF1A${ws.reason}`,
      storeWrite: storeWriteFailure(ws),
      rolledBack,
      blocked: [],
      restored: [],
      preservedPostEdits,
      affectedSubsequentRefs: []
    };
  }
  const restoredAll = [
    ...canonItem ? [{ key: canonItem.key, ref: canonItem.ref, mode: canonicalMode }] : [],
    ...restored
  ];
  return {
    ok: true,
    mergeId,
    restored: restoredAll,
    preservedPostEdits,
    affectedSubsequentRefs,
    historyRecord: {
      mergedAt: m2.mergedAt,
      mergedBy: m2.by,
      mergedReason: m2.reason,
      undoneAt: m2.undoneAt,
      undoneBy: m2.undoneBy,
      undoneReason: m2.undoneReason
    },
    wholeStoreRolledBack: false
  };
}
function safeWriteOfflineFile(memBase, rel, content, store2, preservedHandEdits) {
  try {
    const loc = resolveMapPath(memBase, rel);
    if (!loc.ok) return { ok: false, reason: loc.reason };
    const existing = readTextSafe2(loc.abs);
    const expectedHash = store2.offlineHashes?.[rel];
    if (existing !== void 0 && expectedHash && sha256Hex(existing) !== expectedHash) {
      const bakName = `${Date.now()}-${path27.basename(rel)}`;
      const bakLoc = resolveMapPath(memBase, `${MAP_HAND_EDITED_DIR}/${bakName}`);
      if (bakLoc.ok) {
        ensureDir(path27.dirname(bakLoc.abs));
        writeFileAtomic2(bakLoc.abs, existing);
        preservedHandEdits.push({
          rel,
          backupRel: bakLoc.rel,
          reason: "\u68C0\u6D4B\u5230\u79BB\u7EBF\u5730\u56FE\u6587\u6863\u66FE\u88AB\u624B\u52A8\u4FEE\u6539\uFF08\u5730\u56FE\u6587\u6863\u53EA\u8BFB\u3001\u7981\u6B62\u76F4\u63A5\u6279\u6CE8\uFF09\uFF0C\u5DF2\u4FDD\u5168\u526F\u672C\u540E\u518D\u5237\u65B0\uFF08M56\uFF09\u3002"
        });
      }
    }
    ensureDir(path27.dirname(loc.abs));
    const w = writeFileAtomic2(loc.abs, content);
    if (w?.ok !== true) return { ok: false, reason: w?.reason || `\u5199\u5165 ${rel} \u5931\u8D25` };
    if (!store2.offlineHashes || typeof store2.offlineHashes !== "object") store2.offlineHashes = {};
    store2.offlineHashes[rel] = sha256Hex(content);
    return { ok: true, rel, abs: loc.abs };
  } catch (e) {
    return { ok: false, reason: `\u5199\u5165 ${rel} \u5F02\u5E38\uFF1A${e?.code || e?.message || e}` };
  }
}
function renderOfflineMemoryMap(info, opts = {}) {
  const graph = opts.graph || buildMemoryMapGraph(info, opts);
  if (!graph || graph.ok === false) return graph;
  const overview = buildMapOverview(info, { graph });
  const memBase = graph.memoryBase;
  const store2 = graph.store;
  const preservedHandEdits = [];
  const writtenFiles = [];
  const failedFiles = [];
  const threadEntries = [];
  for (const t of graph.threads) {
    const fileName = safeThreadFileName(t.id);
    const rel = `${MAP_THREADS_DIR}/${fileName}.md`;
    const tLines = [
      `# \u95EE\u9898\u6CBF\u9769 \xB7 ${t.title}`,
      "",
      OFFLINE_READONLY_BANNER,
      `- \u4E3B\u7EBF ID\uFF1A\`${t.id}\` \xB7 \u72B6\u6001\uFF1A\`${t.status || "active"}\` \xB7 \u6765\u6E90\uFF1A\`${t.source}\``,
      ...t.subjectCard ? [`- \u6F14\u53D8\u4E3B\u4F53\uFF1A\`${t.subjectCard}\``] : [],
      ...t.partial ? [`- \u26A0\uFE0F \u672C\u9875\u53EA\u6536\u4E86\u6548\u529B\u53D8\u66F4\u94FE\uFF0C\u5176\u4F59 ${t.omittedCount} \u6761\u90BB\u5C45\u672A\u5C55\u5F00\uFF08\u907F\u514D\u4E3B\u7EBF\u53D8\u6210\u5927\u7EC4\uFF09\u3002`] : [],
      ...t.aliases?.length ? [`- \u5DF2\u77E5\u522B\u79F0\uFF1A${t.aliases.map((a) => a.name || a).join(" / ")}`] : [],
      ...t.summary ? ["", `> \u6458\u8981\uFF1A${t.summary}`] : [],
      "",
      "## \u76F8\u5173\u539F\u4EF6\u4E0E\u53E5\u6BB5\u5B9A\u4F4D",
      ...(t.items || []).map(
        (it) => `- ${it.at ? `[${it.at}] ` : ""}${it.cardKey ? `\`${it.cardKey}\` ` : ""}${it.title || it.ref}\uFF08\u72B6\u6001\uFF1A${it.status || "source"} \xB7 \u5730\u5740\uFF1A\`${it.address || it.ref}\`\uFF09`
      ),
      "",
      "## \u6F14\u53D8\u5173\u7CFB\u4E0E\u4FEE\u8BA2\u8BB0\u5F55",
      ...(t.relations || []).length ? t.relations.map(
        (r) => `- \`${r.fromCard || r.fromRef}\` \u2014[${r.kind} \xB7 ${r.source}${r.rangeKnown === false ? " \xB7 \u8303\u56F4\u4E0D\u660E" : ""}${r.confirmed === true ? "" : " \xB7 **\u5019\u9009\u5F85\u6838\uFF08\u672A\u786E\u8BA4\u4E0D\u5F97\u5224\u6709\u6548\uFF09**"}]\u2192 \`${r.toCard || r.toRef}\`\uFF1A${r.scopeNote || r.evidenceSnippet || ""}${r.effectiveAt ? `\uFF08\u53D1\u751F\uFF1A${r.effectiveAt}${r.recordedAt && r.recordedAt !== r.effectiveAt ? `\uFF0C\u8865\u8BB0\uFF1A${r.recordedAt}` : ""}\uFF09` : "\uFF08\u751F\u6548\u65E5\u671F\u672A\u5199\u660E\uFF0C\u4E0D\u5F97\u7528\u8865\u8BB0\u65E5\u9876\u66FF\uFF09"}${r.evidenceRef ? ` \xB7 \u51FA\u5904 \`${r.evidenceRef}${r.evidenceLine ? ":" + r.evidenceLine : ""}\`` : ""}`
      ) : ["- \u6682\u65E0\u663E\u5F0F\u6F14\u53D8\u5173\u7CFB\u3002"],
      "",
      "[\u8FD4\u56DE\u603B\u56FE](../MAP.md)",
      ""
    ];
    const wt = safeWriteOfflineFile(memBase, rel, tLines.join("\n"), store2, preservedHandEdits);
    if (wt.ok) {
      writtenFiles.push(wt.rel);
      threadEntries.push({ thread: t, rel: wt.rel, fileName });
    } else {
      failedFiles.push({ rel, reason: wt.reason || "\u5199\u5165\u5931\u8D25", threadId: t.id });
    }
  }
  const mapLines = [
    `# \u5927\u8BB0\u5FC6\u5730\u56FE\u603B\u56FE \xB7 ${path27.basename(info.projectRoot || "project")}`,
    "",
    OFFLINE_READONLY_BANNER,
    `- \u751F\u6210\u65F6\u95F4\uFF1A${stampSec(/* @__PURE__ */ new Date())}`,
    `- \u9879\u76EE\u6807\u8BC6\uFF1A\`${graph.projectId || "\u672A\u77E5"}\` \xB7 \u8BB0\u5FC6\u76EE\u5F55\uFF1A\`${info.memoryRoot || "."}\``,
    `- \u8986\u76D6\u72B6\u6001\uFF1A${overview.coverage.complete ? "\u5B8C\u6574" : `\u5B58\u5728 ${overview.coverage.gapCount} \u5904\u7F3A\u53E3`}\uFF08\u5171 ${overview.coverage.files} \u4EFD / ${overview.coverage.segments} \u6BB5\uFF09`,
    `- \u8BED\u4E49\u6574\u7406\u8FDB\u5EA6\uFF1A${overview.curation.processed}/${overview.curation.totalManageable}\uFF08${overview.curation.status}\uFF09 \xB7 \u672A\u5904\u7406\u610F\u89C1\uFF1A${overview.counts.openOpinions} \u6761`,
    "",
    "## \u6B63\u5728\u505A\u4EC0\u4E48\u4E0E\u6700\u8FD1\u53D8\u5316",
    ...overview.activeWork.length ? overview.activeWork.map((w) => `- [${w.status}] ${w.cardKey ? `\`${w.cardKey}\` ` : ""}${w.title}\uFF08\`${w.ref}\`\uFF09`) : ["- \u5F53\u524D\u65E0\u663E\u5F0F\u63A8\u8FDB\u4E2D\u4E8B\u9879\u3002"],
    "",
    "### \u6700\u8FD1\u53D8\u52A8\u6761\u76EE",
    ...overview.recentChanges.length ? overview.recentChanges.map((c) => `- \`${c.cardKey}\` ${c.title} \xB7 ${c.status} \xB7 ${c.updated}${c.hasRevision ? " \xB7 \u26A0\uFE0F\u6709\u540E\u7EED\u4FEE\u8BA2" : ""}\uFF08\`${c.ref}\`\uFF09`) : ["- \u6682\u65E0\u5361\u7247\u8BB0\u5F55\u3002"],
    "",
    "## \u5168\u90E8\u8BB0\u5FC6\u7C7B\u578B\u5206\u5E03",
    "| \u7C7B\u578B | \u6587\u4EF6\u6570 | \u5206\u6BB5\u6570 | \u8986\u76D6\u72B6\u6001 |",
    "|---|---:|---:|---|",
    ...overview.typeDistribution.map((t) => `| \`${t.scope}\` | ${t.files} | ${t.segments} | ${t.complete ? "\u5B8C\u6574" : `\u7F3A\u53E3 ${t.gaps}`} |`),
    "",
    "## \u95EE\u9898\u6F14\u53D8\u4E3B\u7EBF\u76EE\u5F55",
    ...threadEntries.length ? threadEntries.map(
      ({ thread: t, fileName }) => `- [${t.title}](./threads/${fileName}.md)\uFF08${(t.items || []).length} \u6761\u8BB0\u5F55 \xB7 ${(t.relations || []).length} \u6761\u5173\u7CFB \xB7 \u72B6\u6001\uFF1A${t.status || "active"}\uFF09`
    ) : ["- \u6682\u65E0\u805A\u5408\u7684\u95EE\u9898\u4E3B\u7EBF\u3002"],
    ""
  ];
  if (overview.coverage.gaps.length) {
    mapLines.push("## \u8986\u76D6\u7F3A\u53E3\u6E05\u5355", ...overview.coverage.gaps.map((g) => `- ${g}`), "");
  }
  const wMap = safeWriteOfflineFile(memBase, MAP_DOC_REL, mapLines.join("\n"), store2, preservedHandEdits);
  if (wMap.ok) writtenFiles.push(wMap.rel);
  else failedFiles.push({ rel: MAP_DOC_REL, reason: wMap.reason || "\u5199\u5165\u5931\u8D25", threadId: null });
  writeMapStore(memBase, store2, info);
  return {
    // ★ 有任何一页没写成就不是整体成功（复验 §三：121 条主线里有一页缺失却报成功）
    ok: failedFiles.length === 0,
    mapRel: MAP_DOC_REL,
    writtenCount: writtenFiles.length,
    threadPageCount: threadEntries.length,
    threadTotal: graph.threads.length,
    failedCount: failedFiles.length,
    failedFiles,
    writtenFiles: writtenFiles.slice(0, 50),
    preservedHandEdits,
    ...failedFiles.length ? { reason: `\u6709 ${failedFiles.length} \u4E2A\u79BB\u7EBF\u6587\u4EF6\u5199\u5165\u5931\u8D25\uFF0C\u4E0D\u80FD\u5F53\u4F5C\u6574\u4F53\u6210\u529F\u3002` } : {}
  };
}

// packages/core/src/map-delivery.js
var DIRECT_EVOLUTION_QUERY_RE = /现在到底|还要不要|为什么改|为何改|怎么改的|什么时候改|哪些没变|哪些变了|改了哪|原来是|当初为什|现行结论|是否还默认|为何是\s*70%|为什么是\s*70%|何时内核先压/i;
var ACTION_INTENT_RE = /准备|将要|打算|我会|我先|我现在|接下来|开始|执行|发送|修改|改成|写入|调用|部署|提交|发布|启用|应用|按\s*[DELG]\d+|按照\s*[DELG]\d+/i;
var NEGATED_ACTION_RE = /(?:不|别|勿|无需|不用|不要|不应|不得|禁止|只读|仅参考|只参考)[^。；\n]{0,14}(?:执行|修改|发送|改动|改|做|用|写入|部署|提交|发布|推翻|撤销)/i;
var QUESTION_OR_HISTORY_RE = /为什么|为何|当初|原来|之前|上次|历史|解释|查询|查一下|看看|检查|是否|吗|？|\?|只读|仅参考|只参考|不要修改|不应推翻|不可撤销|不是要改|只问/i;
var ORAL_EXPLICIT_RE = /改口|更正|纠正|我纠正|以后(?:都|别|不要|不再|不用)|别再|不要再|不再(?:用|采用|默认|按)|改为|改成|不是那样|说错了|错了|不对/i;
var ORAL_TEMP_RE = /本次|这次|只读|仅参考|只参考|不要修改任何文件|不要修改|不要改动|不要动|临时|暂时|先不要|只问|只是问|检查一下|核对一下|仅供|只用于/i;
var ORAL_NEGATION_RE = /不应推翻|不要推翻|不推翻|不要撤销|不可撤销|不是要改|没有改|并未改|不用改|不改/i;
var stageOr = (name, fallback) => MAP_AUDIT_STAGES.includes(name) ? name : fallback;
function isExplicitOralCorrection(text) {
  const t = String(text || "");
  if (!t.trim()) return false;
  if (ORAL_TEMP_RE.test(t)) return false;
  if (ORAL_NEGATION_RE.test(t)) return false;
  return ORAL_EXPLICIT_RE.test(t);
}
function relationIsEffective(r) {
  if (!r || typeof r !== "object") return false;
  if (r.confirmed === false) return false;
  if (r.source === "user_oral_correction") {
    return isExplicitOralCorrection(r.evidenceSnippet || "");
  }
  return true;
}
function splitRels(list) {
  const confirmed = [];
  const candidates = [];
  for (const r of Array.isArray(list) ? list : []) {
    (relationIsEffective(r) ? confirmed : candidates).push(r);
  }
  return { confirmed, candidates };
}
function splitRevs(rev) {
  const base = splitRels(rev?.effectChanging || []);
  const extra = splitRels(rev?.candidates || []);
  return {
    confirmed: base.confirmed,
    candidates: [...base.candidates, ...extra.candidates]
  };
}
function kindLabelOf(kind) {
  return kind === "corrects_error" ? "\u7EA0\u6B63\u8BEF\u8BB0" : kind === "contradicts" ? "\u5B58\u5728\u672A\u51B3\u51B2\u7A81" : kind === "supersedes" ? "\u6574\u5361\u66FF\u4EE3" : kind === "revokes" ? "\u64A4\u9500" : "\u6B64\u5904\u5DF2\u6539";
}
function candidateKindLabelOf(kind) {
  return kind === "corrects_error" ? "\u7591\u4F3C\u7EA0\u6B63\u8BEF\u8BB0" : kind === "contradicts" ? "\u7591\u4F3C\u672A\u51B3\u51B2\u7A81" : kind === "supersedes" ? "\u7591\u4F3C\u6574\u5361\u66FF\u4EE3" : kind === "revokes" ? "\u7591\u4F3C\u64A4\u9500" : "\u7591\u4F3C\u4FEE\u8BA2";
}
function peerTitleOf(graph, r) {
  const peerKey = r.fromCard || r.fromRef || "\u540E\u7EED\u8BB0\u5F55";
  const lookup = String(r.fromLookupKey || r.fromCard || "").trim().toUpperCase();
  const peerCard = lookup ? graph.cardsByKey?.get(lookup) : null;
  return { peerKey, peerTitle: peerCard?.title || r.scopeNote || peerKey };
}
function shortLabel(item) {
  const raw = String(item?.title || "").replace(/\s+/g, " ").trim();
  const base = item?.cardKey ? `${item.cardKey}` : String(item?.ref || "");
  if (!raw) return base;
  const clipped = raw.length > 60 ? `${raw.slice(0, 60)}\u2026` : raw;
  return base && !clipped.toUpperCase().startsWith(base.toUpperCase()) ? `${base} ${clipped}` : clipped;
}
function emptyDecoration() {
  return {
    hasNotice: false,
    hasRevision: false,
    hasRevisionCandidate: false,
    hasConflict: false,
    revisions: [],
    candidates: [],
    nonEffect: [],
    candidateNonEffect: [],
    mergedInto: null,
    openOpinions: [],
    noticeText: ""
  };
}
function inspectReadDecorations(info, { cardKey = "", ref = "", sessionId = null, model = null } = {}) {
  try {
    const memBase = memoryBaseOf(info, info.projectRoot);
    const graph = buildMemoryMapGraph(info, { scopes: ["decisions", "goals", "lessons", "ledger", "logs", "extensions"] });
    if (!graph || graph.ok === false || !Array.isArray(graph.docs)) return emptyDecoration();
    const rev = revisionsForTarget(graph, { cardKey, ref });
    const { confirmed, candidates } = splitRevs(rev);
    const openOpinions = findOpenOpinionsFor(memBase, { ref, cardKey });
    const revisionLines = [];
    for (const r of confirmed.slice(0, 6)) {
      const { peerKey, peerTitle } = peerTitleOf(graph, r);
      const rangeTag = r.rangeKnown === false ? "\uFF08\u7CBE\u786E\u5F71\u54CD\u8303\u56F4\u4E0D\u660E\uFF0C\u8BF7\u6838\u5BF9\u539F\u6587\uFF09" : "";
      revisionLines.push(
        `- \u26A0\uFE0F **${kindLabelOf(r.kind)}** \u2192 \`${peerKey}\`\uFF08${peerTitle}\uFF09${rangeTag}\uFF1A${r.scopeNote || r.evidenceSnippet || ""} \xB7 \u5C55\u5F00\uFF1A\`ledger_map({op:"expand", ref:${JSON.stringify(r.evidenceRef || r.fromRef || "")}, line:${r.evidenceLine || 1}})\``
      );
      if (r.unchangedNote) revisionLines.push(`  \xB7 \u672A\u88AB\u53D6\u6D88/\u4ECD\u4FDD\u7559\uFF1A${r.unchangedNote}`);
    }
    for (const r of candidates.slice(0, 4)) {
      const { peerKey, peerTitle } = peerTitleOf(graph, r);
      revisionLines.push(
        `- \u2753 **\u5019\u9009\u5F85\u6838\uFF08${candidateKindLabelOf(r.kind)} \xB7 \u672A\u8BC1\u5B9E\uFF0C\u4E0D\u5F53\u4F5C\u5DF2\u751F\u6548\uFF09** \u2192 \`${peerKey}\`\uFF08${peerTitle}\uFF09\uFF1A${r.scopeNote || r.evidenceSnippet || ""} \xB7 \u6838\u5BF9\u539F\u6587\uFF1A\`ledger_map({op:"expand", ref:${JSON.stringify(r.evidenceRef || r.fromRef || "")}, line:${r.evidenceLine || 1}})\``
      );
    }
    if (Array.isArray(rev?.nonEffect) && rev.nonEffect.length) {
      for (const r of rev.nonEffect.slice(0, 3)) {
        const peer = r.fromCard || r.fromRef;
        revisionLines.push(`- \u{1F4CE} \u5173\u8054\u6CBF\u9769\uFF08\u4E0D\u6539\u53D8\u539F\u6548\u529B \xB7 ${r.kind}\uFF09\uFF1A\`${peer}\` \u2014 ${r.scopeNote || r.evidenceSnippet || ""}`);
      }
    }
    if (Array.isArray(rev?.candidateNonEffect) && rev.candidateNonEffect.length) {
      for (const r of rev.candidateNonEffect.slice(0, 3)) {
        const peer = r.fromCard || r.fromRef;
        revisionLines.push(`- \u{1F4CE} \u5173\u8054\u6CBF\u9769\uFF08\u672A\u8BC1\u5B9E \xB7 \u4E0D\u6539\u53D8\u539F\u6548\u529B \xB7 ${r.kind}\uFF09\uFF1A\`${peer}\` \u2014 ${r.scopeNote || r.evidenceSnippet || ""}`);
      }
    }
    if (rev?.mergedInto) {
      revisionLines.push(
        `- \u{1F500} \u5DF2\u5408\u5E76\u6761\u76EE\uFF08M38\uFF09\uFF1A\u8BE5\u5361\u5DF2\u5408\u5E76\u81F3 \`${rev.mergedInto.canonicalKey}\`\uFF08\u5408\u5E76\u53F7 \`${rev.mergedInto.id}\`\uFF09\uFF0C\u53EF\u6309\u73B0\u884C\u6216\u5386\u53F2\u89C6\u89D2\u5207\u6362\u67E5\u770B\u3002`
      );
    }
    const opinionLines = openOpinions.slice(0, 4).map(
      (o) => `- \u{1F4AC} \u6682\u5B58\u4E0D\u540C\u610F\u89C1\uFF08\`${o.id}\` \xB7 ${o.createdAt} \xB7 \u6765\u6E90 ${o.sourceSurface}\uFF09\uFF1A${String(o.text || "").slice(0, 200)}`
    );
    if (opinionLines.length) {
      opinionLines.push("  \uFF08\u89C4\u5219 M63/M67\uFF1A\u7528\u6237\u672A\u4E3B\u52A8\u8BE2\u95EE\u6216\u70B9\u540D\u5904\u7406\u524D\uFF0C\u8BF7\u52FF\u4E3B\u52A8\u5411\u7528\u6237\u53D1\u95EE\u6216\u64C5\u81EA\u6539\u5199\u8BB0\u5FC6\u3002\uFF09");
    }
    if (revisionLines.length || opinionLines.length) {
      appendMapAudit(memBase, {
        sessionId,
        kind: "read_check",
        query: cardKey || ref,
        scopes: ["decisions", "logs"],
        coverageComplete: graph.coverage?.complete !== false,
        gapCount: Number.isFinite(graph.coverage?.gapCount) ? graph.coverage.gapCount : 0,
        hits: [
          ...confirmed.map((r) => ({ ref: r.evidenceRef || r.fromRef, kind: r.kind, mode: "read_confirmed_revision" })),
          ...candidates.map((r) => ({ ref: r.evidenceRef || r.fromRef, kind: r.kind, mode: "read_revision_candidate" }))
        ],
        stage: "delivered_visibility_unknown",
        deliveryOk: true,
        continuationOk: null,
        adoption: "unknown",
        constructed: true,
        selected: true,
        model,
        visibility: "unknown",
        note: `\u8BFB\u5361\u9644\u5E26\u5DF2\u8BC1\u5B9E\u4FEE\u8BA2 ${confirmed.length} \u6761\u3001\u5019\u9009\u5F85\u6838 ${candidates.length} \u6761\u3001\u6682\u5B58\u610F\u89C1 ${openOpinions.length} \u6761\uFF08\u968F ledger_read \u7ED3\u679C\u8FD4\u56DE\uFF09`
      });
    }
    return {
      hasNotice: revisionLines.length > 0 || opinionLines.length > 0,
      hasRevision: confirmed.length > 0,
      hasRevisionCandidate: candidates.length > 0,
      hasConflict: confirmed.some((r) => r.kind === "contradicts"),
      revisions: confirmed,
      candidates,
      nonEffect: rev?.nonEffect || [],
      candidateNonEffect: rev?.candidateNonEffect || [],
      mergedInto: rev?.mergedInto || null,
      openOpinions,
      noticeText: [
        ...revisionLines.length ? ["### \u5927\u8BB0\u5FC6\u5730\u56FE \xB7 \u53D8\u66F4\u4E0E\u6CBF\u9769\u63D0\u793A\uFF08M20 / M90\uFF09", ...revisionLines] : [],
        ...opinionLines.length ? ["### \u5173\u8054\u6682\u5B58\u610F\u89C1\uFF08M64 / M67 \xB7 \u4EC5\u53C2\u8003\uFF0C\u7528\u6237\u4E0D\u95EE\u4E0D\u7BA1\uFF09", ...opinionLines] : []
      ].join("\n")
    };
  } catch {
    return emptyDecoration();
  }
}
function renderOpeningMapOverview(info) {
  try {
    const ov = buildMapOverview(info, { scopes: ["decisions", "goals", "lessons", "ledger", "journal", "principles", "state", "archive", "stash", "handoff", "extensions", "logs", "capsules"] });
    if (!ov || ov.ok === false) return "";
    const typeLine = (ov.typeDistribution || []).filter((t) => t.files > 0 || !t.complete).map((t) => `${t.scope}:${t.files}${t.complete ? "" : `(\u7F3A${t.gaps})`}`).join(" \xB7 ");
    const threadLines = (ov.threads || []).slice(0, 6).map((t) => `  - ${t.title}\uFF08\`${t.id}\` \xB7 ${t.itemCount} \u9879/${t.relationCount} \u5173\u7CFB${t.status === "conflict_unresolved" ? " \xB7 \u26A0\uFE0F\u51B2\u7A81\u672A\u51B3" : ""}\uFF09`);
    const lines = [
      "### \u5927\u8BB0\u5FC6\u5730\u56FE \xB7 \u5168\u8C8C\u5165\u53E3\uFF08M18 \xB7 STATE \u7ED9\u505C\u70B9\uFF0C\u5730\u56FE\u7ED9\u6765\u8DEF\uFF09",
      `- \u8986\u76D6\uFF1A${ov.coverage?.complete ? "\u5B8C\u6574" : `\u5B58\u5728 ${ov.coverage?.gapCount ?? 0} \u5904\u7F3A\u53E3\uFF08\u4E0D\u80FD\u636E\u6B64\u65AD\u8A00\u65E0\u8BB0\u5F55\uFF09`} \xB7 \u7C7B\u578B\uFF1A${typeLine || "\u6682\u65E0"}`,
      `- \u8BED\u4E49\u6574\u7406\u8FDB\u5EA6\uFF1A${ov.curation?.processed ?? 0}/${ov.curation?.totalManageable ?? 0}\uFF08\u5DF2\u6536\u5F55\u539F\u4EF6\u5747\u53EF\u76F4\u67E5\uFF1B\u6574\u7406\u8FDB\u5EA6\u89C1 M48\uFF09${ov.counts?.openOpinions ? ` \xB7 \u9879\u76EE\u610F\u89C1\u6682\u5B58\uFF1A${ov.counts.openOpinions} \u6761\uFF08\u7528\u6237\u4E0D\u95EE\u4E0D\u4E3B\u52A8\u63D0\uFF09` : ""}`,
      ...ov.originConflict ? [`- \u26A0\uFE0F \u540C\u9879\u76EE\u6807\u8BC6\u591A\u76EE\u5F55\u63D0\u9192\uFF08M98a\uFF09\uFF1A${ov.originConflict.prompt}`] : [],
      ...threadLines.length ? ["- \u95EE\u9898\u6F14\u53D8\u4E3B\u7EBF\u8F6E\u5ED3\uFF1A", ...threadLines] : [],
      '- \u6309\u9700\u64CD\u4F5C\uFF1A`ledger_map({op:"query"|"expand"|"overview"})`\uFF1B\u4EC5\u5728\u7528\u6237\u95EE\u8D77\u610F\u89C1\u65F6\u67E5 `ledger_opinions({op:"list"})`\u3002'
    ];
    return lines.join("\n");
  } catch {
    return "";
  }
}
function renderPostCompactMapNote(info, { priorStopPoint = "", priorStopAt = "", latestUserReply = "", latestReplyAt = "", modelChanged = false } = {}) {
  const lines = ["### \u538B\u540E\u73B0\u573A\u4E0E\u5927\u8BB0\u5FC6\u5730\u56FE\u5165\u53E3\uFF08M19 / M73 / M75\uFF09"];
  if (priorStopPoint || latestUserReply) {
    lines.push(`- \u4E0A\u8F6E\u505C\u70B9${priorStopAt ? `\uFF08${priorStopAt}\uFF09` : ""}\uFF1A${priorStopPoint || "\u89C1 STATE.md"}`);
    if (latestUserReply) {
      lines.push(`- \u6700\u65B0\u7528\u6237\u539F\u8BDD${latestReplyAt ? `\uFF08${latestReplyAt}\uFF09` : ""}\uFF1A${String(latestUserReply).slice(0, 260)}`);
      lines.push("  \uFF08\u4E0A\u8F6E\u505C\u70B9\u4E0E\u6700\u65B0\u7B54\u590D\u5E76\u6392\u5C55\u793A\uFF0C\u8BF7\u5148\u6838\u5BF9\u65F6\u95F4\u5DEE\uFF0C\u518D\u7EE7\u7EED\u63A8\u8FDB\u3002\uFF09");
    }
  }
  if (modelChanged) {
    lines.push("- \u672C\u6B65\u68C0\u6D4B\u5230\u6A21\u578B/\u7AEF\u5DF2\u66F4\u6362\uFF1A\u6B64\u524D\u6295\u9012\u8FC7\u7684\u6750\u6599**\u53EF\u89C1\u6027\u672A\u77E5**\uFF0C\u6309 M94 \u5148\u7ED9\u77ED\u5165\u53E3\uFF0C\u9700\u8981\u65F6\u518D\u53D6\u539F\u6587\u3002");
  }
  lines.push('- \u5168\u56FE\u4E0E\u8FDE\u7EED\u539F\u8BA8\u8BBA\u7FFB\u9875\uFF1A`ledger_map({op:"overview"})` / `ledger_map({op:"expand", address:"ev:..."})`\u3002');
  return lines.join("\n");
}
function detectMisuseSignals(graph, text, { requireIntent = true } = {}) {
  const src = String(text || "");
  if (!src.trim()) return [];
  if (requireIntent && (NEGATED_ACTION_RE.test(src) || QUESTION_OR_HISTORY_RE.test(src) || !ACTION_INTENT_RE.test(src))) {
    return [];
  }
  const signals = [];
  const mentionedCards = [...new Set((src.match(/\b[DELG]\d+\b/gi) || []).map((k) => k.toUpperCase()))];
  for (const key of mentionedCards) {
    const rev = revisionsForTarget(graph, { cardKey: key });
    const { confirmed } = splitRevs(rev);
    if (!confirmed.length) continue;
    const newCards = confirmed.map((r) => r.fromCard).filter(Boolean).map((k) => String(k).toUpperCase());
    if (newCards.some((nk) => mentionedCards.includes(nk))) continue;
    const top = confirmed[0];
    signals.push({
      oldCard: key,
      newCard: top.fromCard || top.fromRef,
      kind: top.kind,
      diffSummary: top.scopeNote || top.evidenceSnippet || `${key} \u5DF2\u88AB\u540E\u7EED\u8BB0\u5F55\u4FEE\u6539`,
      evidenceRef: top.evidenceRef || top.fromRef || "",
      evidenceLine: top.evidenceLine || 1,
      mode: "misuse_supplement_m109"
    });
  }
  return signals;
}
function detectReadThenActMisuse(graph, { readCards = null, actionText = "" } = {}) {
  const action = String(actionText || "");
  if (!action.trim() || !readCards || typeof readCards.has !== "function" || readCards.size === 0) return [];
  if (NEGATED_ACTION_RE.test(action) || QUESTION_OR_HISTORY_RE.test(action)) return [];
  const signals = [];
  for (const rawKey of readCards) {
    const key = String(rawKey || "").toUpperCase();
    if (!key) continue;
    const rev = revisionsForTarget(graph, { cardKey: key });
    const { confirmed } = splitRevs(rev);
    if (!confirmed.length) continue;
    const newCards = confirmed.map((r) => r.fromCard).filter(Boolean).map((k) => String(k).toUpperCase());
    if (newCards.some((nk) => readCards.has(nk))) continue;
    const top = confirmed[0];
    signals.push({
      oldCard: key,
      newCard: top.fromCard || top.fromRef,
      kind: top.kind,
      diffSummary: top.scopeNote || top.evidenceSnippet || `${key} \u5DF2\u88AB\u540E\u7EED\u8BB0\u5F55\u4FEE\u6539`,
      evidenceRef: top.evidenceRef || top.fromRef || "",
      evidenceLine: top.evidenceLine || 1,
      mode: "read_old_then_act"
    });
  }
  return signals;
}
function buildMapDeliveryPacket(info, { userText = "", focus = null, sessionId = null, afterCompaction = false, draftActionText = "", model = null, readCards = null } = {}) {
  const q = String(userText || "").trim();
  if (!q) return null;
  const memBase = memoryBaseOf(info, info.projectRoot);
  const anchorTask = focus?.task && focus.task !== q ? focus.task : q;
  let graph;
  let res;
  try {
    graph = buildMemoryMapGraph(info, {
      scopes: ["decisions", "goals", "lessons", "ledger", "logs", "archive", "stash", "extensions"],
      query: q,
      automatic: true
    });
    if (!graph || graph.ok === false || !Array.isArray(graph.docs)) {
      throw new Error(String(graph?.reason || "\u5730\u56FE\u4E0D\u53EF\u7528\uFF08\u5B58\u50A8\u8BFB\u53D6\u5931\u8D25\uFF09"));
    }
    res = queryMemoryMap(info, { graph, query: q, limit: 6 });
    if (!res || res.ok === false) throw new Error(String(res?.reason || "\u5730\u56FE\u67E5\u8BE2\u5931\u8D25"));
  } catch (e) {
    appendMapAudit(memBase, {
      sessionId,
      kind: "retrieval_delivery",
      query: q,
      stage: "not_retrieved",
      deliveryOk: false,
      continuationOk: null,
      adoption: "unknown",
      model,
      note: `\u6784\u9020\u5931\u8D25\uFF0C\u672A\u6295\u9012\uFF1A${String(e?.message || e).slice(0, 200)}`
    });
    return null;
  }
  const isDirectEvolution = DIRECT_EVOLUTION_QUERY_RE.test(q);
  const deliveredMap = focus?.mapDelivered instanceof Map ? focus.mapDelivered : null;
  const lines = [];
  const auditHits = [];
  const excludedReasons = [];
  const deliveredVersions = [];
  for (const item of res.items || []) {
    const incoming = splitRels(item.revisions || []);
    const outgoing = splitRels(item.outgoingRevisions || []);
    const extraCandidates = splitRels(item.revisionCandidates || []).candidates;
    const confirmedRels = [...incoming.confirmed, ...outgoing.confirmed];
    const candidateRels = [...incoming.candidates, ...outgoing.candidates, ...extraCandidates];
    const hasConfirmedEvo = confirmedRels.length > 0;
    const hasAnyEvo = hasConfirmedEvo || candidateRels.length > 0;
    const scoreFloor = isDirectEvolution ? 1.5 : 8;
    if (item.score < scoreFloor && !hasAnyEvo) {
      excludedReasons.push({ ref: item.ref, reason: "low-score" });
      continue;
    }
    const prevVer = deliveredMap?.get(item.ref);
    if (prevVer && prevVer === item.version && !afterCompaction && !isDirectEvolution) {
      excludedReasons.push({ ref: item.ref, reason: "already-visible-unchanged" });
      continue;
    }
    if (prevVer && afterCompaction) {
      lines.push(`- \u{1F516} [\u53EF\u89C1\u6027\u672A\u77E5\xB7\u77ED\u5165\u53E3 M94] \`${item.cardKey || item.ref}\` ${shortLabel(item)}\uFF08\u7248\u672C \`${item.version}\` \xB7 \`${item.address}\`\uFF09`);
      auditHits.push({ ref: item.ref, mode: "short_pointer_after_compact", version: item.version, address: item.address });
      deliveredVersions.push([item.ref, item.version]);
      continue;
    }
    if (isDirectEvolution && (hasAnyEvo || (item.relatedNonEffect || []).length)) {
      lines.push(`- \u{1F4CC} **\u76F4\u63A5\u6F14\u8FDB\u4F9D\u636E\uFF08M85\uFF09** \`${item.cardKey || item.ref}\` \u2014 ${item.title}\uFF08\u72B6\u6001\uFF1A${item.status} \xB7 \u5730\u5740\uFF1A\`${item.address}\`\uFF09`);
      for (const r of confirmedRels) {
        const tag = r.kind === "corrects_error" ? "\u7EA0\u6B63\u8BEF\u8BB0" : r.kind === "contradicts" ? "\u672A\u51B3\u51B2\u7A81" : "\u4FEE\u8BA2\u53D8\u66F4";
        lines.push(`  \xB7 [${tag} \xB7 \u5DF2\u8BC1\u5B9E \xB7 ${r.source}] \`${r.fromCard || r.fromRef}\` \u2192 \`${r.toCard || r.toRef}\`\uFF1A${r.scopeNote || r.evidenceSnippet}\uFF08\u539F\u6587\uFF1A\`${r.evidenceRef || r.fromRef}:${r.evidenceLine || 1}\`\uFF09`);
        if (r.unchangedNote) lines.push(`  \xB7 [\u672A\u6539/\u4F8B\u5916] ${r.unchangedNote}`);
      }
      for (const r of candidateRels) {
        lines.push(`  \xB7 [\u5019\u9009\u5F85\u6838 \xB7 \u672A\u8BC1\u5B9E \xB7 ${r.source}] \`${r.fromCard || r.fromRef}\` \u2192 \`${r.toCard || r.toRef}\`\uFF1A${r.scopeNote || r.evidenceSnippet}\uFF08\u6838\u5BF9\u539F\u6587\uFF1A\`${r.evidenceRef || r.fromRef}:${r.evidenceLine || 1}\`\uFF09`);
      }
      for (const r of item.relatedNonEffect || []) {
        lines.push(`  \xB7 [\u5173\u8054/\u6CBF\u7528 \xB7 ${r.kind}] \`${r.fromCard || r.fromRef}\`\uFF1A${r.scopeNote || r.evidenceSnippet}`);
      }
      auditHits.push({ ref: item.ref, mode: "direct_evolution_full", version: item.version, address: item.address });
      deliveredVersions.push([item.ref, item.version]);
      continue;
    }
    if (item.confidence === "weak" && !hasConfirmedEvo) {
      lines.push(`- \u{1F9ED} [\u5F31\u5019\u9009\xB7M93] ${shortLabel(item)}\uFF08\u7406\u7531\uFF1A${item.why} \xB7 \u5C55\u5F00\uFF1A\`ledger_map({op:"expand", address:${JSON.stringify(item.address)}})\`\uFF09`);
      auditHits.push({ ref: item.ref, mode: "weak_title_reason_entry", version: item.version, address: item.address });
      deliveredVersions.push([item.ref, item.version]);
      continue;
    }
    if (hasConfirmedEvo) {
      const topRev = confirmedRels[0];
      const { peerKey, peerTitle } = peerTitleOf(graph, topRev);
      lines.push(
        `- \u26A0\uFE0F **\u6B64\u5904\u5DF2\u6539\uFF08M20\uFF09** \`${item.cardKey || item.ref}\` ${item.title} \u2192 \u540E\u7EED \`${peerKey}\`\uFF08${peerTitle}${topRev.rangeKnown === false ? " \xB7 \u8303\u56F4\u4E0D\u660E" : ""}\uFF09\xB7 \u5C55\u5F00\uFF1A\`ledger_map({op:"expand", address:${JSON.stringify(item.address)}})\``
      );
      auditHits.push({ ref: item.ref, mode: "revised_marker", version: item.version, address: item.address });
      deliveredVersions.push([item.ref, item.version]);
      continue;
    }
    if (candidateRels.length) {
      const top = candidateRels[0];
      const { peerKey, peerTitle } = peerTitleOf(graph, top);
      lines.push(
        `- \u2753 **\u5019\u9009\u5F85\u6838\uFF08M23/M24 \xB7 \u672A\u8BC1\u5B9E\uFF0C\u4E0D\u5F53\u4F5C\u5DF2\u751F\u6548\uFF09** \`${item.cardKey || item.ref}\` ${item.title} \u2194 \`${peerKey}\`\uFF08${peerTitle}\uFF09\xB7 \u6838\u5BF9\uFF1A\`ledger_map({op:"expand", address:${JSON.stringify(item.address)}})\``
      );
      auditHits.push({ ref: item.ref, mode: "revision_candidate", version: item.version, address: item.address });
      deliveredVersions.push([item.ref, item.version]);
      continue;
    }
    lines.push(`- \u{1F4C4} \`${item.cardKey || item.ref}\` ${item.title}\uFF08${item.why} \xB7 \`${item.address}\`\uFF09`);
    auditHits.push({ ref: item.ref, mode: "standard_hit", version: item.version, address: item.address });
    deliveredVersions.push([item.ref, item.version]);
  }
  const itemKeys = new Set((res.items || []).map((it) => String(it.cardKey || "").toUpperCase()).filter(Boolean));
  let oralCount = 0;
  for (const oral of res.oralCorrections || []) {
    if (oralCount >= 2) break;
    const text2 = String(oral.text || "");
    if (!isExplicitOralCorrection(text2)) {
      excludedReasons.push({ ref: oral.ref, reason: "oral-not-explicit-correction" });
      continue;
    }
    const cited = (oral.citedCards || []).map((c) => String(c).toUpperCase());
    const mentioned = cited.some((c) => q.toUpperCase().includes(c));
    const related = cited.some((c) => itemKeys.has(c));
    if (!(mentioned || related || isDirectEvolution)) {
      excludedReasons.push({ ref: oral.ref, reason: "oral-not-relevant" });
      continue;
    }
    lines.push(`- \u{1F5E3}\uFE0F **\u7528\u6237\u539F\u8BDD\u6539\u53E3\u8BC1\u636E\uFF08M110 \xB7 \u5373\u4F7F\u65E0\u6B63\u5F0F\u5361\u4ECD\u6709\u6548\uFF09** \`${oral.address}\`\uFF1A${text2.slice(0, 200)}`);
    auditHits.push({ ref: oral.ref, mode: "oral_correction_m110", version: oral.version, address: oral.address });
    oralCount++;
  }
  const misuseWarnings = [
    ...detectMisuseSignals(graph, draftActionText),
    ...detectReadThenActMisuse(graph, { readCards, actionText: focus?.action || draftActionText })
  ];
  for (const mw of misuseWarnings) {
    lines.push(`- \u{1F6A8} **\u8BEF\u7528\u9884\u8B66\u8865\u5145\uFF08M109 \xB7 \u4E0D\u62E6\u52A8\u4F5C\uFF09** \u68C0\u6D4B\u5230\u53EF\u80FD\u6CBF\u7528\u5DF2\u6539\u65E7\u89C4\u5219 \`${mw.oldCard}\`\uFF1A${mw.diffSummary}\uFF08\u51FA\u5904\uFF1A\`${mw.evidenceRef}:${mw.evidenceLine}\`\uFF09`);
    auditHits.push({ ref: mw.evidenceRef, mode: mw.mode || "misuse_supplement_m109" });
  }
  const scopes = Object.keys(graph.coverage?.scopes || {});
  const coverageComplete = graph.coverage?.complete !== false;
  const gapCount = Number.isFinite(graph.coverage?.gapCount) ? graph.coverage.gapCount : 0;
  if (!lines.length) {
    appendMapAudit(memBase, {
      sessionId,
      kind: "retrieval_delivery",
      query: q,
      scopes,
      coverageComplete,
      gapCount,
      hits: [],
      excludedReasons,
      stage: (res.items || []).length ? "filtered_out" : "not_retrieved",
      deliveryOk: false,
      continuationOk: null,
      adoption: "unknown",
      model,
      note: "\u5DF2\u68C0\u7D22\u4F46\u65E0\u53EF\u9001\u8FBE\u5185\u5BB9\uFF08\u672A\u6295\u9012\uFF09"
    });
    return null;
  }
  if (!coverageComplete) {
    lines.push(`- \u26A0\uFE0F \u8986\u76D6\u7F3A\u53E3\uFF08M79\uFF09\uFF1A\u672C\u6B21\u6709 ${gapCount} \u5904\u8DEF\u5F84\u672A\u8986\u76D6\uFF0C\u4E0D\u80FD\u636E\u6B64\u65AD\u8A00\u4E0D\u5B58\u5728\u3002`);
  }
  const header = `### \u5927\u8BB0\u5FC6\u5730\u56FE \xB7 \u76F8\u5173\u6CBF\u9769\u4E0E\u5165\u53E3\uFF08\u4E3B\u7126\u70B9\uFF1A${anchorTask.slice(0, 80)}\uFF09`;
  const text = `${header}
${lines.join("\n")}`;
  const constructed = appendMapAudit(memBase, {
    sessionId,
    kind: "retrieval_delivery",
    query: q,
    scopes,
    coverageComplete,
    gapCount,
    hits: auditHits,
    excludedReasons,
    versions: Object.fromEntries(deliveredVersions),
    stage: stageOr("retrieved", "adoption_unknown"),
    deliveryOk: null,
    continuationOk: null,
    adoption: "unknown",
    constructed: true,
    selected: false,
    model,
    visibility: "unknown",
    note: "\u5DF2\u6784\u9020\u672A\u6295\u9012\uFF08constructed\uFF09\uFF1B\u5B9E\u9645\u6295\u9012\u7531 finalizeMapDelivery \u8FFD\u52A0\uFF0C\u9001\u8FBE\u4E0E\u63A5\u7EED\u5206\u5F00\u8BB0\uFF08M95/M103/M108\uFF09"
  });
  return {
    text,
    auditId: constructed?.record?.id || null,
    constructed: true,
    selected: false,
    query: q,
    scopes,
    coverage: { complete: coverageComplete, gapCount },
    sessionId,
    model,
    deliveredVersions,
    hits: auditHits,
    excludedReasons,
    isDirectEvolution,
    misuseWarnings
  };
}
function finalizeMapDelivery(info, packet, { delivered = false, reason = "", sessionId = null, model = null } = {}) {
  if (!packet || typeof packet !== "object") return { ok: false, reason: "\u7F3A\u5C11\u5DF2\u6784\u9020\u7684\u9001\u8FBE\u5305" };
  try {
    const memBase = memoryBaseOf(info, info.projectRoot);
    const res = appendMapAudit(memBase, {
      sessionId: sessionId ?? packet.sessionId ?? null,
      kind: "delivery_confirm",
      query: packet.query || "",
      scopes: Array.isArray(packet.scopes) ? packet.scopes : [],
      coverageComplete: packet.coverage?.complete !== false,
      gapCount: Number.isFinite(packet.coverage?.gapCount) ? packet.coverage.gapCount : 0,
      hits: Array.isArray(packet.hits) ? packet.hits : [],
      excludedReasons: Array.isArray(packet.excludedReasons) ? packet.excludedReasons : [],
      versions: Object.fromEntries(packet.deliveredVersions || []),
      stage: delivered === true ? "delivered_visibility_unknown" : stageOr("delivery_failed", "filtered_out"),
      deliveryOk: delivered === true,
      continuationOk: null,
      adoption: "unknown",
      constructed: true,
      selected: packet.selected === true || delivered === true,
      model: model || packet.model || null,
      visibility: "unknown",
      note: `\u6784\u9020\u5BA1\u8BA1 ${packet.auditId || "\u672A\u77E5"} \xB7 ${delivered === true ? "\u5B9E\u9645\u6295\u9012" : "\u672A\u6295\u9012"}${reason ? `\uFF1A${String(reason).slice(0, 200)}` : ""}`
    });
    if (!res?.ok) return { ok: false, reason: res?.reason || "\u5BA1\u8BA1\u5199\u5165\u5931\u8D25" };
    return { ok: true, auditId: res.record.id, baseAuditId: packet.auditId || null };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e) };
  }
}
function auditMapOrientation(info, { sessionId = null, model = null, kind = "opening_overview", delivered = false, reason = "" } = {}) {
  try {
    const memBase = memoryBaseOf(info, info.projectRoot);
    const res = appendMapAudit(memBase, {
      sessionId,
      kind: "orientation",
      query: kind,
      stage: delivered === true ? "delivered_visibility_unknown" : stageOr("delivery_failed", "filtered_out"),
      deliveryOk: delivered === true,
      continuationOk: null,
      adoption: "unknown",
      constructed: true,
      selected: true,
      model,
      visibility: "unknown",
      note: `${kind} \xB7 ${delivered === true ? "\u5B9E\u9645\u6295\u9012" : "\u672A\u6295\u9012"}${reason ? `\uFF1A${String(reason).slice(0, 200)}` : ""}`
    });
    return res?.ok ? { ok: true, auditId: res.record.id } : { ok: false, reason: res?.reason || "\u5BA1\u8BA1\u5199\u5165\u5931\u8D25" };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e) };
  }
}

// packages/core/src/memory-map.js
var CARD_SCOPES = ["decisions", "lessons", "goals"];
var META_FILE_RE = /^(?:INDEX|README|SECURITY)\.md$/i;
function resolveContext(projectRoot) {
  if (!projectRoot || typeof projectRoot !== "string") {
    throw new Error("\u8BF7\u5148\u9009\u62E9\u9879\u76EE\uFF08\u7F3A\u5C11 projectRoot\uFF09\u3002");
  }
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u8BE5\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u6E05\u5355\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  const memBase = paths.memoryRoot;
  if (!isUnderReal2(paths.projectRoot, memBase)) {
    throw new Error("\u5B89\u5168\u62D2\u7EDD\uFF1A\u8BB0\u5FC6\u76EE\u5F55\u4E0D\u5728\u9879\u76EE\u5185\u3002");
  }
  return {
    manifest,
    paths,
    memBase,
    info: {
      manifest,
      projectRoot: paths.projectRoot,
      memoryBase: memBase,
      decisionsDir: manifest.decisionsDir,
      goalsDir: manifest.goalsDir,
      lessonsDir: manifest.lessonsDir,
      logDir: manifest.logDir,
      archiveDir: manifest.archiveDir
    }
  };
}
function makeAddress(scope, ref, version = "", startLine = 1, endLine = startLine) {
  const cleanRef = normRel(ref);
  const ver = version ? `@${String(version).slice(0, 12)}` : "";
  const linePart = endLine && endLine !== startLine ? `#L${startLine}-L${endLine}` : `#L${startLine || 1}`;
  return `ev:${scope}:${cleanRef}${ver}${linePart}`;
}
function parseMapAddress(address) {
  const m = /^ev:([a-z0-9_-]+):([^@#]+?)(?:@([a-f0-9]+))?(?:#L(\d+)(?:-L(\d+))?)?$/i.exec(String(address || "").trim());
  if (!m) return null;
  const startLine = Number(m[4] || 1);
  const endLine = Number(m[5] || startLine);
  return {
    scope: m[1].toLowerCase(),
    ref: normRel(m[2]),
    versionPrefix: m[3] || "",
    startLine,
    endLine: Math.max(startLine, endLine)
  };
}
function readOriginal(ctx, rel) {
  const clean = normRel(rel);
  if (!clean || clean.includes("..") || path28.isAbsolute(clean)) {
    return { ok: false, reason: `\u975E\u6CD5\u8DEF\u5F84\uFF1A${rel}` };
  }
  const abs = path28.resolve(ctx.memBase, clean);
  if (!isUnderReal2(ctx.memBase, abs)) return { ok: false, reason: `\u8DEF\u5F84\u8D8A\u51FA\u8BB0\u5FC6\u76EE\u5F55\uFF1A${rel}` };
  let st;
  try {
    st = fs24.lstatSync(abs, { bigint: true });
  } catch (e) {
    return { ok: false, missing: e?.code === "ENOENT", reason: String(e?.code || e?.message || e) };
  }
  if (st.isSymbolicLink() || !st.isFile()) return { ok: false, reason: "not-regular-file" };
  try {
    const real = fs24.realpathSync.native(ctx.paths.projectRoot);
    const realFile = path28.resolve(real, path28.relative(ctx.paths.projectRoot, abs));
    const { raw, version } = readVerified(abs, realFile, st);
    return { ok: true, abs, rel: clean, raw, version, size: Number(st.size), mtimeMs: Number(st.mtimeNs) / 1e6 };
  } catch (e) {
    return { ok: false, reason: String(e?.code || e?.message || e) };
  }
}
function readJsonState(ctx, rel, reader) {
  const abs = path28.resolve(ctx.memBase, normRel(rel));
  const exists = fs24.existsSync(abs);
  const res = reader();
  if (!res.ok) {
    return { ok: false, exists, corrupt: res.corrupt === true || exists, reason: res.reason || "\u8BFB\u53D6\u5931\u8D25", abs };
  }
  if (exists && res.exists === false) {
    return { ok: false, exists, corrupt: false, readFailure: true, reason: `\u6587\u4EF6\u5B58\u5728\u4F46\u8BFB\u4E0D\u51FA\uFF1A${rel}`, abs };
  }
  return { ok: true, exists, abs, ...res };
}
function readStoreStrict(ctx) {
  return readJsonState(ctx, MAP_STORE_REL, () => readMapStore(ctx.memBase, ctx.info));
}
function readOpinionsStrict(ctx) {
  return readJsonState(ctx, MAP_OPINIONS_REL, () => readOpinions(ctx.memBase));
}
function listCards2(ctx) {
  const cards = [];
  const gaps = [];
  for (const scope of CARD_SCOPES) {
    const dirRel = ctx.manifest[`${scope}Dir`];
    if (!dirRel) continue;
    const cleanDir = normRel(dirRel);
    const dirAbs = path28.resolve(ctx.memBase, cleanDir);
    if (!isUnderReal2(ctx.memBase, dirAbs)) {
      gaps.push(`${scope}: unsafe-dir`);
      continue;
    }
    let entries = [];
    try {
      entries = fs24.readdirSync(dirAbs, { withFileTypes: true });
    } catch (e) {
      gaps.push(`${scope}: ${e?.code || "read-failed"}`);
      continue;
    }
    for (const ent of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      if (!ent.isFile() || !/\.md$/i.test(ent.name) || META_FILE_RE.test(ent.name)) continue;
      const rel = `${cleanDir}/${ent.name}`;
      const read = readOriginal(ctx, rel);
      if (!read.ok) {
        gaps.push(`${scope}: ${rel}: ${read.reason}`);
        continue;
      }
      const keyInfo = cardKeyInfo(rel) || {
        key: ent.name.replace(/\.md$/i, ""),
        lookup: ent.name.replace(/\.md$/i, "").toUpperCase()
      };
      const header = parseV5Header(read.raw);
      const heading2 = read.raw.match(/^#{1,3}\s+(.+)$/m)?.[1] || "";
      const titleInfo = resolveTitle({ cardTitle: header?.title || "", docTitle: heading2, ref: rel, docText: read.raw });
      cards.push({
        key: keyInfo.key,
        lookupKey: keyInfo.lookup,
        ref: rel,
        scope,
        text: read.raw,
        version: read.version,
        title: titleInfo.title,
        titleSource: titleInfo.titleSource,
        header,
        startLine: 1,
        mtimeMs: read.mtimeMs,
        status: header?.legacy ? "legacy_active" : header?.status || "active",
        address: makeAddress(scope, rel, read.version, 1, 1)
      });
    }
  }
  return { cards, gaps };
}
function collectUserMessages(ctx) {
  const messages = [];
  const gaps = [];
  const dirRel = ctx.manifest.logDir;
  if (!dirRel) return { messages, gaps };
  const cleanDir = normRel(dirRel);
  const startAbs = path28.resolve(ctx.memBase, cleanDir);
  if (!isUnderReal2(ctx.memBase, startAbs) || !fs24.existsSync(startAbs)) return { messages, gaps };
  const queue = [cleanDir];
  for (let i = 0; i < queue.length; i++) {
    const dir = queue[i];
    let entries = [];
    try {
      entries = fs24.readdirSync(path28.resolve(ctx.memBase, dir), { withFileTypes: true });
    } catch (e) {
      gaps.push(`logs: ${dir}: ${e?.code || "read-failed"}`);
      continue;
    }
    for (const ent of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const rel = `${dir}/${ent.name}`;
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        queue.push(rel);
        continue;
      }
      if (!ent.isFile() || !/L4-user-messages/i.test(ent.name) || !/\.md$/i.test(ent.name)) continue;
      const read = readOriginal(ctx, rel);
      if (!read.ok) {
        gaps.push(`logs: ${rel}: ${read.reason}`);
        continue;
      }
      messages.push({ ref: rel, text: read.raw, version: read.version, startLine: 1 });
    }
  }
  return { messages, gaps };
}
function pairKey2(a, b) {
  return [String(a || "").toUpperCase(), String(b || "").toUpperCase()].sort().join("<->");
}
function buildGraph(ctx) {
  const storeState = readStoreStrict(ctx);
  const opinionsState = readOpinionsStrict(ctx);
  const { cards, gaps: cardGaps } = listCards2(ctx);
  const { messages, gaps: logGaps } = collectUserMessages(ctx);
  const store2 = storeState.ok ? storeState.store : null;
  const persisted = store2 ? (store2.relations || []).filter((r) => r.active !== false) : [];
  const unrelatedPairs = new Set(
    persisted.filter((r) => r.kind === "unrelated").map((r) => pairKey2(r.fromCard || r.fromRef, r.toCard || r.toRef))
  );
  const relations = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (r) => {
    const pk = pairKey2(r.fromCard || r.fromRef, r.toCard || r.toRef);
    if (r.kind !== "unrelated" && unrelatedPairs.has(pk)) return;
    const dedup = `${r.kind}|${(r.fromCard || r.fromRef || "").toUpperCase()}|${(r.toCard || r.toRef || "").toUpperCase()}|${r.fromClaim || ""}|${r.toClaim || ""}|${r.source}`;
    if (seen.has(dedup)) return;
    seen.add(dedup);
    relations.push(r);
  };
  for (const rel of persisted) push({ ...rel, confirmed: true });
  for (const r of extractCardRelations(cards)) push(r);
  const userRes = extractUserRelations(messages, cards);
  for (const r of userRes.relations) push(r);
  const threads = deriveThreads(cards, relations, store2 ? store2.threads || [] : [], { maxItems: 25 });
  const activeText = ctx.paths.activePath ? readOriginal(ctx, normRel(ctx.manifest.active || "LEDGER.md")) : null;
  const work = activeText?.ok ? activeLedgerItems(activeText.raw, normRel(ctx.manifest.active || "LEDGER.md"), 1) : { open: [], ended: [], issues: [] };
  return {
    storeState,
    opinionsState,
    store: store2,
    cards,
    relations,
    threads,
    oralCorrections: userRes.oralCorrections,
    rejectedOral: userRes.rejected,
    gaps: [...cardGaps, ...logGaps],
    activeWork: work,
    activeLedgerRef: normRel(ctx.manifest.active || "LEDGER.md"),
    activeLedgerVersion: activeText?.ok ? activeText.version : ""
  };
}
function revisionsFor(relations, lookupKey) {
  const incoming = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (const r of relations) {
    if (String(r.toCard || r.toRef || "").toUpperCase() !== lookupKey) continue;
    const id = r.id || `${r.kind}|${r.fromCard || r.fromRef}|${r.evidenceRef}|${r.evidenceLine}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    incoming.push(r);
  }
  const confirmed = incoming.filter((r) => r.confirmed === true);
  const unconfirmed = incoming.filter((r) => r.confirmed !== true);
  const effectChanging = confirmed.filter((r) => EFFECT_CHANGING_KINDS.has(r.kind));
  const candidates = unconfirmed.filter((r) => EFFECT_CHANGING_KINDS.has(r.kind));
  const nonEffect = confirmed.filter((r) => !EFFECT_CHANGING_KINDS.has(r.kind) && r.kind !== "unrelated");
  const candidateNonEffect = unconfirmed.filter((r) => !EFFECT_CHANGING_KINDS.has(r.kind) && r.kind !== "unrelated");
  return {
    hasRevision: effectChanging.length > 0,
    hasCandidate: candidates.length > 0,
    hasCandidateRevision: candidates.length > 0,
    hasConflict: effectChanging.some((r) => r.kind === "contradicts"),
    revisions: [...effectChanging, ...candidates].slice(0, 50),
    confirmedRevisions: effectChanging.slice(0, 50),
    revisionCandidates: candidates.slice(0, 50),
    effectChanging,
    candidates,
    conflicts: effectChanging.filter((r) => r.kind === "contradicts"),
    nonEffect,
    candidateNonEffect,
    relatedNonEffect: nonEffect.slice(0, 6),
    candidateNote: "candidates \u4E3A\u672A\u6838\u5B9E\u7684\u6587\u672C\u8BC1\u636E\u5019\u9009\uFF1B\u672A\u786E\u8BA4\u524D\u4E0D\u5F97\u5224\u4E3A\u5DF2\u751F\u6548\uFF0C\u4E5F\u4E0D\u5F97\u636E\u6B64\u5224\u65E7\u5361\u5931\u6548\uFF08M23 / M24\uFF09\u3002candidateNonEffect \u4E3A\u672A\u8BC1\u5B9E\u4E14\u4E0D\u6539\u53D8\u539F\u6548\u529B\u7684\u6CBF\u7528/\u8865\u5145\uFF0C\u4EC5\u4F5C\u5173\u8054\u6CBF\u9769\u5C55\u793A\u3002"
  };
}
function coverageOf(ctx, graph) {
  const counts = { decisions: 0, lessons: 0, goals: 0 };
  for (const c of graph.cards) counts[c.scope] = (counts[c.scope] || 0) + 1;
  return {
    complete: graph.gaps.length === 0,
    gaps: graph.gaps,
    gapCount: graph.gaps.length,
    scopes: counts
  };
}
function getProjectMemoryMapOverview(projectRoot) {
  const ctx = resolveContext(projectRoot);
  const graph = buildGraph(ctx);
  if (!graph.storeState.ok) {
    return {
      ok: false,
      corrupt: graph.storeState.corrupt === true,
      readFailure: graph.storeState.readFailure === true,
      reason: graph.storeState.reason,
      storeFile: graph.storeState.abs,
      projectRoot: ctx.paths.projectRoot,
      note: "\u5730\u56FE\u5B58\u50A8\u4E0D\u53EF\u7528\uFF1A\u5DF2\u505C\u6B62\u4E00\u5207\u5199\u5165\uFF0C\u539F\u4EF6\u4FDD\u6301\u539F\u6837\uFF08M99a\uFF09\u3002\u8BF7\u5148\u4FEE\u590D\u6216\u6062\u590D store.json\u3002"
    };
  }
  const store2 = graph.store;
  const opinions = graph.opinionsState.ok ? { ok: true, total: graph.opinionsState.opinions.length, openCount: graph.opinionsState.opinions.filter((o) => o.status === "open").length, opinions: graph.opinionsState.opinions } : { ok: false, corrupt: graph.opinionsState.corrupt === true, readFailure: graph.opinionsState.readFailure === true, reason: graph.opinionsState.reason, total: 0, openCount: 0, opinions: [] };
  const audit = queryMapAudit(ctx.memBase, { limit: 15 });
  const activeWork = [
    ...graph.activeWork.open.map((w) => ({ workId: w.workId, title: w.title, ref: w.ref, line: w.line, status: w.status, progress: w.progress, gap: w.gap, next: w.next })),
    ...graph.cards.filter((c) => ["in_progress", "blocked"].includes(c.status)).map((c) => ({ cardKey: c.key, ref: c.ref, title: c.title, status: c.status, updated: c.header?.updated || "", address: c.address }))
  ];
  const recentChanges = [...graph.cards].sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0)).slice(0, 12).map((c) => {
    const rev = revisionsFor(graph.relations, c.lookupKey);
    return {
      cardKey: c.key,
      ref: c.ref,
      scope: c.scope,
      title: c.title,
      status: c.status,
      updated: c.header?.updated || new Date(c.mtimeMs || 0).toISOString().slice(0, 10),
      version: c.version,
      address: c.address,
      hasRevision: rev.hasRevision,
      hasCandidateRevision: rev.hasCandidateRevision
    };
  });
  const offlineMapAbs = path28.resolve(ctx.memBase, normRel(MAP_DOC_REL));
  return {
    ok: true,
    projectId: store2.projectId || ctx.manifest.projectId || "",
    projectRoot: ctx.paths.projectRoot,
    memoryRoot: ctx.manifest.memoryRoot || "",
    storeStatus: { exists: graph.storeState.exists, corrupt: false },
    opinionsStatus: opinions.ok ? { ok: true } : { ok: false, corrupt: opinions.corrupt, readFailure: opinions.readFailure, reason: opinions.reason },
    activeWork: activeWork.slice(0, 15),
    activeWorkEnded: graph.activeWork.ended,
    activeWorkIssues: graph.activeWork.issues,
    recentChanges,
    typeDistribution: [
      { scope: "decisions", files: graph.cards.filter((c) => c.scope === "decisions").length },
      { scope: "goals", files: graph.cards.filter((c) => c.scope === "goals").length },
      { scope: "lessons", files: graph.cards.filter((c) => c.scope === "lessons").length },
      { scope: "registered_notes", files: (store2.registeredNotes || []).length }
    ],
    counts: {
      cards: graph.cards.length,
      threads: graph.threads.length,
      relations: graph.relations.length,
      confirmedRelations: graph.relations.filter((r) => r.confirmed === true).length,
      oralCorrections: graph.oralCorrections.length,
      rejectedOral: graph.rejectedOral.length,
      registeredNotes: (store2.registeredNotes || []).length,
      openOpinions: opinions.openCount,
      totalOpinions: opinions.total,
      auditRecords: audit.total
    },
    curation: {
      status: store2.curation?.status || "not_started",
      processed: (store2.curation?.processedKeys || []).length,
      totalManageable: store2.curation?.totalManageable || 0,
      flaggedQuestions: (store2.curation?.flaggedQuestions || []).length,
      staleAfterExternalEdit: (store2.curation?.staleAfterExternalEdit || []).length
    },
    coverage: coverageOf(ctx, graph),
    gaps: graph.gaps,
    offlineMapExists: fs24.existsSync(offlineMapAbs),
    offlineMapRel: MAP_DOC_REL,
    // ★ 不切片：界面要能翻到第 121 条主线与它的目标页
    threads: graph.threads,
    threadDetails: graph.threads,
    relations: graph.relations,
    oralCorrections: graph.oralCorrections,
    rejectedOral: graph.rejectedOral,
    openOpinionsSummary: opinions.opinions.filter((o) => o.status === "open").slice(0, 10),
    auditRecent: audit.records.slice(0, 10),
    auditPartition: { total: audit.total, recent: audit.records.slice(0, 5), note: "\u8FD0\u884C\u4E0E\u5BA1\u8BA1\u72EC\u7ACB\u5206\u533A\uFF0C\u53EF\u67E5\u4F46\u4E0D\u518D\u6B21\u89E6\u53D1\u5BA1\u8BA1\uFF08M11 / M104\uFF09\u3002" }
  };
}
function queryTermsOf(query) {
  return String(query || "").toLowerCase().split(/[\s,，、;；]+/).map((t) => t.trim()).filter((t) => t.length >= 2);
}
function queryProjectMemoryMap(projectRoot, { query = "", asOf = "", purpose = "", threadId = "", scopes = null, limit = 20 } = {}) {
  const ctx = resolveContext(projectRoot);
  const graph = buildGraph(ctx);
  if (!graph.storeState.ok) {
    return { ok: false, corrupt: graph.storeState.corrupt === true, reason: graph.storeState.reason, items: [], threads: [], relations: [] };
  }
  const terms = queryTermsOf(query);
  const q = String(query || "").trim();
  const wanted = Array.isArray(scopes) && scopes.length ? new Set(scopes) : null;
  const byLookup = new Map(graph.cards.map((c) => [c.lookupKey, c]));
  const items = [];
  for (const card of graph.cards) {
    if (wanted && !wanted.has(card.scope)) continue;
    const rev = revisionsFor(graph.relations, card.lookupKey);
    const exactKey = q && (card.lookupKey === q.toUpperCase() || card.ref.toLowerCase() === q.toLowerCase());
    const hits = terms.filter((t) => `${card.title} ${card.ref} ${card.text}`.toLowerCase().includes(t));
    if (q && !exactKey && !hits.length) continue;
    const asOfSummary = asOf ? summarizeAsOf(graph.relations.filter((r) => String(r.toCard || "").toUpperCase() === card.lookupKey), asOf) : null;
    const open = graph.opinionsState.ok ? findOpenOpinionsFor(ctx.memBase, { ref: card.ref, cardKey: card.lookupKey, query: q }) : [];
    items.push({
      scope: card.scope,
      ref: card.ref,
      cardKey: card.key,
      title: card.title,
      titleSource: card.titleSource,
      status: card.status,
      version: card.version,
      address: card.address,
      confidence: exactKey ? "exact" : hits.length >= 3 ? "related" : "weak",
      why: exactKey ? "\u7CBE\u786E\u7F16\u53F7/\u8DEF\u5F84\u547D\u4E2D" : hits.length ? `\u547D\u4E2D\u8BCD\uFF1A${hits.slice(0, 4).join("\u3001")}` : "\u8303\u56F4\u6536\u5F55",
      indexed: true,
      curated: (graph.store.curation?.processedKeys || []).includes(card.lookupKey),
      isProtected: isProtectedOriginal(card.ref, card.scope, graph.store),
      hasRevision: rev.hasRevision,
      hasCandidate: rev.hasCandidate,
      hasCandidateRevision: rev.hasCandidateRevision,
      hasConflict: rev.hasConflict,
      revisions: rev.revisions,
      confirmedRevisions: rev.confirmedRevisions,
      revisionCandidates: rev.revisionCandidates,
      nonEffect: rev.nonEffect,
      candidateNonEffect: rev.candidateNonEffect,
      candidateNote: rev.candidateNote,
      relatedNonEffect: rev.relatedNonEffect,
      asOfSummary,
      openOpinionsCount: open.length,
      openOpinions: open.map((o) => ({ id: o.id, text: o.text, createdAt: o.createdAt, sourceSurface: o.sourceSurface })),
      // M93：弱候选只给标题、理由与入口，不灌整段原文
      excerpt: exactKey || hits.length >= 3 ? card.text.slice(0, 220) : null
    });
  }
  const matchedThreads = threadId ? graph.threads.filter((t) => t.id === threadId) : graph.threads.filter((t) => {
    if (!q) return true;
    const hay = `${t.title} ${(t.items || []).map((i) => `${i.cardKey || ""} ${i.title || ""}`).join(" ")}`.toLowerCase();
    return terms.some((t2) => hay.includes(t2));
  });
  const oral = q ? graph.oralCorrections.filter((o) => terms.some((t) => o.text.toLowerCase().includes(t)) || o.citedCards.some((c) => q.toUpperCase().includes(c))) : graph.oralCorrections.slice(-5);
  return {
    ok: true,
    query: q,
    asOf: asOf || null,
    purpose: purpose || "",
    threadId: threadId || null,
    asOfSummary: asOf ? summarizeAsOf(graph.relations, asOf) : null,
    coverage: coverageOf(ctx, graph),
    curationProgress: {
      status: graph.store.curation?.status || "not_started",
      processed: (graph.store.curation?.processedKeys || []).length,
      totalManageable: graph.store.curation?.totalManageable || 0,
      note: "\u5DF2\u6536\u5F55\u53EF\u67E5\u539F\u4EF6\u4E0E\u4E3B\u6A21\u578B\u5DF2\u6838\u8BED\u4E49\u662F\u4E24\u79CD\u4E0D\u540C\u8FDB\u5EA6\uFF08M48\uFF09\u3002"
    },
    items: items.sort((a, b) => a.confidence === b.confidence ? a.ref.localeCompare(b.ref) : a.confidence === "exact" ? -1 : b.confidence === "exact" ? 1 : 0).slice(0, Math.max(1, Number(limit) || 20)),
    oralCorrections: oral.slice(0, 8),
    rejectedOral: graph.rejectedOral.slice(0, 8),
    threads: matchedThreads,
    relations: threadId ? graph.relations.filter((r) => matchedThreads.some((t) => (t.relations || []).some((x) => x.id === r.id))) : graph.relations,
    cardsByKey: Object.fromEntries([...byLookup.entries()].map(([k, c]) => [k, { ref: c.ref, version: c.version, address: c.address }]))
  };
}
function diffProjectMemoryMap(projectRoot, { fromDate = "", toDate = "", threadId = "" } = {}) {
  const ctx = resolveContext(projectRoot);
  const graph = buildGraph(ctx);
  if (!graph.storeState.ok) return { ok: false, corrupt: graph.storeState.corrupt === true, reason: graph.storeState.reason };
  const out = diffRelationsBetweenDates(graph.cards, graph.relations, fromDate, toDate, { threadId, threads: graph.threads });
  if (!out.ok) return out;
  return { ...out, unknownEffectiveAt: out.unknownEffectiveAt ?? out.unknownDate };
}
function collectProjectMapOccurrences(projectRoot, { query = "", expandAll = false } = {}) {
  const ctx = resolveContext(projectRoot);
  const needle = String(query || "").trim();
  if (!needle) return { ok: false, reason: "\u8BF7\u63D0\u4F9B\u8981\u67E5\u627E\u7684\u539F\u8BDD\u7247\u6BB5\uFF08query\uFF09\u3002" };
  const graph = buildGraph(ctx);
  if (!graph.storeState.ok) return { ok: false, corrupt: graph.storeState.corrupt === true, reason: graph.storeState.reason };
  const dirs = [ctx.manifest.decisionsDir, ctx.manifest.goalsDir, ctx.manifest.lessonsDir, ctx.manifest.logDir, ctx.manifest.archiveDir].filter(Boolean).map(normRel);
  const occurrences = [];
  const gaps = [];
  const seenText = /* @__PURE__ */ new Map();
  for (const dirRel of dirs) {
    const queue = [dirRel];
    for (let i = 0; i < queue.length; i++) {
      const dir = queue[i];
      let entries = [];
      try {
        entries = fs24.readdirSync(path28.resolve(ctx.memBase, dir), { withFileTypes: true });
      } catch (e) {
        gaps.push(`${dir}: ${e?.code || "read-failed"}`);
        continue;
      }
      for (const ent of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
        const rel = `${dir}/${ent.name}`;
        if (ent.isSymbolicLink()) continue;
        if (ent.isDirectory()) {
          queue.push(rel);
          continue;
        }
        if (!ent.isFile() || !/\.(?:md|txt|log|jsonl?)$/i.test(ent.name)) continue;
        const read = readOriginal(ctx, rel);
        if (!read.ok) {
          gaps.push(`${rel}: ${read.reason}`);
          continue;
        }
        const lines = read.raw.split(/\r\n?|\n/);
        for (let idx = 0; idx < lines.length; idx++) {
          if (!lines[idx].includes(needle)) continue;
          const text = lines[idx].trim();
          const norm = text.replace(/\s+/g, " ");
          const first = seenText.get(norm);
          const role = first === void 0 ? "original" : "copy";
          if (first === void 0) seenText.set(norm, rel);
          const at = (/\b(20\d{2}-\d{2}-\d{2})\b/.exec(lines[idx]) || /\b(20\d{2}-\d{2}-\d{2})\b/.exec(rel) || [])[1] || "";
          occurrences.push({
            scope: dirRel.split("/")[0],
            ref: rel,
            line: idx + 1,
            at,
            role,
            version: read.version,
            address: makeAddress(dirRel.split("/")[0], rel, read.version, idx + 1, idx + 1),
            text: text.slice(0, 320)
          });
        }
      }
    }
  }
  occurrences.sort((a, b) => (a.at || "9999").localeCompare(b.at || "9999") || a.ref.localeCompare(b.ref) || a.line - b.line);
  const dates = occurrences.map((o) => o.at).filter(Boolean).sort();
  const independent = occurrences.filter((o) => o.role === "original");
  return {
    ok: true,
    query: needle,
    totalOccurrences: occurrences.length,
    independentCount: independent.length,
    copyCount: occurrences.length - independent.length,
    timeRange: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    representative: occurrences[0] || null,
    occurrences: expandAll ? occurrences : occurrences.slice(0, 20),
    collapsed: !expandAll && occurrences.length > 20,
    gaps,
    note: "role=copy \u8868\u793A\u4E0E\u9996\u6B21\u51FA\u73B0\u7684\u539F\u6587\u9010\u5B57\u76F8\u540C\uFF08\u8F6C\u5B58\u526F\u672C\uFF09\uFF1B\u72EC\u7ACB\u8BC1\u636E\u6309\u65F6\u95F4\u5168\u5217\uFF08M50 / M72\uFF09\u3002"
  };
}
function expandProjectMapFile(projectRoot, opts = {}) {
  const ctx = resolveContext(projectRoot);
  const parsed = opts.address ? parseMapAddress(opts.address) : null;
  if (opts.address && !parsed) return { ok: false, reason: `\u65E0\u6CD5\u89E3\u6790\u4E8B\u4EF6\u5730\u5740\uFF1A${opts.address}` };
  const ref = parsed ? parsed.ref : normRel(opts.ref || "");
  if (!ref) return { ok: false, reason: "\u7F3A\u5C11 ref \u6216 address\u3002" };
  const read = readOriginal(ctx, ref);
  if (!read.ok) {
    return { ok: false, reason: read.missing ? `\u539F\u4EF6\u4E0D\u5B58\u5728\uFF1A${ref}` : `\u539F\u4EF6\u4E0D\u53EF\u8BFB\uFF1A${ref}\uFF08${read.reason}\uFF09` };
  }
  const lines = read.raw.split(/\r\n?|\n/);
  const totalLines = lines.length;
  const wanted = parsed ? parsed.startLine : Number(opts.line || opts.startLine || 1) || 1;
  const before = Math.max(0, Number(opts.beforeLines || 0));
  const after = Math.max(0, Number(opts.afterLines || 0));
  const span = Number(opts.endLine) > 0 ? Number(opts.endLine) - wanted + 1 : 60;
  const s = Math.max(1, Math.min(totalLines, wanted - before));
  const e = Math.min(totalLines, Math.max(s, wanted + Math.max(after, span - 1)));
  const askedVersion = parsed?.versionPrefix || String(opts.version || "");
  const versionChanged = Boolean(askedVersion && !read.version.startsWith(askedVersion));
  return {
    ok: true,
    ref: read.rel,
    scope: parsed?.scope || opts.scope || "",
    version: read.version,
    startLine: s,
    endLine: e,
    totalLines,
    text: lines.slice(s - 1, e).map((l, idx) => `${s + idx}: ${l}`).join("\n"),
    prevPage: s > 1 ? { ref: read.rel, startLine: Math.max(1, s - (e - s + 1)), endLine: s - 1 } : null,
    nextPage: e < totalLines ? { ref: read.rel, startLine: e + 1, endLine: Math.min(totalLines, e + (e - s + 1)) } : null,
    versionChanged,
    versionWarning: versionChanged ? `\u5730\u5740\u6307\u5411\u7248\u672C ${askedVersion}\uFF0C\u5F53\u524D\u539F\u4EF6\u7248\u672C ${read.version.slice(0, 12)}\uFF1A\u5185\u5BB9\u5DF2\u53D8\uFF0C\u8BF7\u6309\u5F53\u524D\u7248\u672C\u6838\u5BF9\u3002` : ""
  };
}
function queryProjectMapAudit(projectRoot, { limit = 40 } = {}) {
  const ctx = resolveContext(projectRoot);
  const res = queryMapAudit(ctx.memBase, { limit });
  return { ...res, auditTriggered: false };
}
var POLICY_NOTE = "M63/M67\uFF1A\u6682\u5B58\u610F\u89C1\u7531\u63D2\u4EF6\u9875\u4E0E\u8BB0\u5FC6\u67A2\u7EBD\u63A7\u5236\u53F0\u5171\u7528\uFF1B\u7528\u6237\u4E0D\u95EE\u524D\u6A21\u578B\u4E0D\u4E3B\u52A8\u53D1\u95EE\u6216\u64C5\u6539\u8BB0\u5FC6\u3002";
function listProjectOpinions(projectRoot, { status = "all" } = {}) {
  const ctx = resolveContext(projectRoot);
  const state = readOpinionsStrict(ctx);
  if (!state.ok) {
    return {
      ok: false,
      corrupt: state.corrupt === true,
      readFailure: state.readFailure === true,
      reason: state.reason,
      total: 0,
      openCount: 0,
      opinions: [],
      rel: MAP_OPINIONS_REL,
      policyNote: POLICY_NOTE
    };
  }
  const all = state.opinions;
  const filtered = status === "all" ? all : all.filter((o) => o.status === status);
  return {
    ok: true,
    total: all.length,
    openCount: all.filter((o) => o.status === "open").length,
    opinions: filtered,
    rel: MAP_OPINIONS_REL,
    policyNote: POLICY_NOTE
  };
}
function withOpinionLock(ctx, fn) {
  const state = readOpinionsStrict(ctx);
  if (!state.ok) {
    return {
      ok: false,
      corrupt: state.corrupt === true,
      readFailure: state.readFailure === true,
      reason: `\u610F\u89C1\u6682\u5B58\u4E0D\u53EF\u7528\uFF0C\u5DF2\u62D2\u7EDD\u5199\u5165\uFF1A${state.reason}`
    };
  }
  return withMapLock(ctx.memBase, fn, { waitMs: 3e3, retryMs: 25 });
}
function addProjectOpinion(projectRoot, input = {}) {
  const ctx = resolveContext(projectRoot);
  return withOpinionLock(ctx, () => addOpinion(ctx.memBase, ctx.info, { ...input, sourceSurface: input.sourceSurface || "ledger-core-console" }));
}
function updateProjectOpinion(projectRoot, { id, op = "dismiss", userReply = "", actionTaken = "", appliedTargets = [], sessionId = null } = {}) {
  const ctx = resolveContext(projectRoot);
  if (!id) return { ok: false, reason: "\u7F3A\u5C11\u610F\u89C1 id\u3002" };
  return withOpinionLock(ctx, () => {
    if (op === "delete") return deleteOpinion(ctx.memBase, ctx.info, id);
    const status = op === "resolve" ? "resolved" : "dismissed";
    return resolveOpinion(ctx.memBase, ctx.info, id, {
      status,
      userReply,
      actionTaken: actionTaken || op,
      appliedTargets,
      sessionId
    });
  });
}
function buildCoreProjectInfo(projectRoot) {
  const ctx = resolveContext(projectRoot);
  const m = ctx.manifest;
  return {
    manifest: m,
    projectRoot: ctx.paths.projectRoot,
    memoryBase: ctx.memBase,
    activeRel: m.active || "LEDGER.md",
    journalRel: m.journal || "JOURNAL.md",
    principlesRel: m.principles || "PRINCIPLES.md",
    decisionsDir: m.decisionsDir || "",
    decisionsRel: m.decisions || "",
    goalsDir: m.goalsDir || "",
    goalsRel: m.goals || "",
    lessonsDir: m.lessonsDir || "",
    lessonsRel: m.lessons || "",
    logRel: m.logDir || "_ledger-log",
    archiveRel: m.archiveDir || "_ledger-archive",
    maxActiveLines: Number(m.maxActiveLines) || 350,
    extensions: m.extensions || {},
    ctx
  };
}
var READ_AUDIT_OPS = /* @__PURE__ */ new Set(["overview", "query", "expand", "occurrences", "diff"]);
function auditMapToolRead(memBase, args, result, sessionId = null) {
  const op = String(args?.op || "");
  if (!READ_AUDIT_OPS.has(op)) return result;
  try {
    const okRes = Boolean(result) && result.ok !== false;
    const items = Array.isArray(result?.items) ? result.items.slice(0, 10) : [];
    appendMapAudit(memBase, {
      sessionId,
      kind: "tool_query",
      query: typeof args?.query === "string" && args.query ? args.query : String(args?.address || args?.ref || op),
      scopes: Array.isArray(args?.scopes) ? args.scopes : args?.scope ? [args.scope] : [],
      coverageComplete: result?.coverage?.complete !== false,
      gapCount: Number.isFinite(result?.coverage?.gapCount) ? result.coverage.gapCount : 0,
      hits: items.map((it) => ({
        ref: it?.ref,
        cardKey: it?.cardKey || null,
        version: it?.version,
        address: it?.address,
        mode: "tool_query"
      })),
      stage: op === "expand" ? "fetched_original" : "delivered_visibility_unknown",
      deliveryOk: okRes,
      continuationOk: null,
      adoption: op === "expand" && okRes ? "fetched" : "unknown",
      constructed: true,
      selected: true,
      visibility: "unknown",
      note: `\u5DE5\u5177\u76F4\u67E5 ${op}${okRes ? "" : ` \u5931\u8D25\uFF1A${String(result?.reason || "").slice(0, 120)}`}`
    });
  } catch {
  }
  return result;
}
function runLedgerMapTool(projectRoot, args = {}, { sessionId = null } = {}) {
  let info;
  try {
    info = buildCoreProjectInfo(projectRoot);
  } catch (e) {
    return { ok: false, reason: e.message };
  }
  const memBase = info.memoryBase;
  const root = info.projectRoot;
  const op = String(args?.op || "");
  let result;
  try {
    switch (op) {
      case "overview":
        result = buildMapOverview(info, { scopes: args.scopes });
        break;
      case "query":
        result = queryMemoryMap(info, {
          query: args.query,
          scopes: args.scopes,
          status: args.status,
          asOf: args.asOf,
          purpose: args.purpose,
          excludeRefs: args.excludeRefs,
          limit: args.limit
        });
        break;
      case "expand":
        result = expandEventContext(info, {
          address: args.address,
          scope: args.scope,
          ref: args.ref,
          version: args.version,
          line: args.line,
          startLine: args.startLine,
          endLine: args.endLine,
          beforeLines: args.beforeLines,
          afterLines: args.afterLines
        });
        break;
      case "occurrences": {
        const graph = buildMemoryMapGraph(info, { scopes: args.scopes });
        result = collectEvidenceOccurrences(graph, args.query || "", { expand: args.expandAll === true });
        break;
      }
      case "diff": {
        const graph = buildMemoryMapGraph(info, { scopes: args.scopes });
        result = diffMapBetweenDates(graph, args.fromDate, args.toDate, { threadId: args.threadId });
        break;
      }
      case "relate":
        result = registerRelationOrThread(info, { relation: args.relation, thread: args.thread });
        break;
      case "register_note":
        result = registerFreeNote(info, {
          relPath: args.relPath,
          title: args.title,
          management: args.management,
          outsideMemory: args.outsideMemory === true,
          note: args.note
        });
        break;
      case "curate": {
        const action = args.curateAction || "plan";
        if (action === "plan") result = assessCurationPlan(info, { batchSize: args.batchSize });
        else if (action === "batch") {
          result = curateMemoryBatch(root, info, {
            batchSize: args.batchSize,
            dryRun: args.dryRun === true,
            keys: args.keys,
            allowHighImpact: args.allowHighImpact === true,
            reviews: Array.isArray(args.reviews) ? args.reviews : void 0
          });
        } else if (action === "undo_batch") {
          result = undoCurationBatch(root, info, args.batchId);
        } else if (action === "merge") {
          result = mergeManagedEntries(root, info, {
            canonicalKey: args.canonicalKey,
            mergeKeys: args.mergeKeys,
            sources: args.sources,
            reason: args.reason,
            by: sessionId || "model"
          });
        } else if (action === "undo_merge") {
          result = undoMerge(root, info, args.mergeId, { reason: args.reason, by: sessionId || "model" });
        } else if (action === "render_offline") {
          result = renderOfflineMemoryMap(info, {});
        } else {
          result = { ok: false, reason: `\u672A\u77E5 curateAction\uFF1A${action}` };
        }
        break;
      }
      case "origin":
        result = resolveOriginConflict(root, memBase, info, args.originMode);
        break;
      case "audit": {
        const act = args.auditAction || "query";
        if (act === "record_outcome") {
          result = recordAuditOutcome(memBase, args.auditId, {
            continuationOk: args.continuationOk,
            adoption: args.adoption,
            stage: args.stage,
            note: args.note,
            sessionId
          });
        } else {
          result = queryMapAudit(memBase, {
            limit: args.limit,
            ref: args.ref,
            stage: args.stage,
            onlyDeliveryMismatch: args.onlyDeliveryMismatch === true
          });
        }
        break;
      }
      default:
        result = { ok: false, reason: `\u672A\u77E5 ledger_map op\uFF1A${op}` };
    }
  } catch (e) {
    result = { ok: false, reason: e?.message || String(e) };
  }
  return auditMapToolRead(memBase, args, result, sessionId);
}
function runLedgerOpinionsTool(projectRoot, args = {}, { sessionId = null } = {}) {
  const op = String(args?.op || "list");
  try {
    if (op === "list") {
      const statusFilter = args.status || "open";
      const res = listProjectOpinions(projectRoot, { status: statusFilter });
      return { ...res, statusFilter };
    }
    if (op === "add") {
      return addProjectOpinion(projectRoot, {
        text: args.text,
        targetRef: args.targetRef,
        targetCard: args.targetCard,
        selectedText: args.selectedText,
        page: args.page,
        sessionId,
        returnLocation: args.returnLocation,
        sourceSurface: args.sourceSurface || "tool"
      });
    }
    if (op === "resolve" || op === "dismiss" || op === "delete") {
      return updateProjectOpinion(projectRoot, {
        id: args.id,
        op,
        userReply: args.userReply || (op === "dismiss" ? "\u7528\u6237\u786E\u8BA4\u5FFD\u7565" : ""),
        actionTaken: args.actionTaken || op,
        appliedTargets: args.appliedTargets || [],
        sessionId
      });
    }
    return { ok: false, reason: `\u672A\u77E5 ledger_opinions op\uFF1A${op}` };
  } catch (e) {
    return { ok: false, reason: e?.message || String(e) };
  }
}
function annotateCardReadWithMap(projectRoot, kind, key, cardResult) {
  if (!cardResult || cardResult.ok === false || !key) return cardResult;
  if (!["decisions", "lessons", "goals"].includes(kind)) return cardResult;
  try {
    const info = buildCoreProjectInfo(projectRoot);
    const deco = inspectReadDecorations(info, { cardKey: key, ref: cardResult.relPath || `${kind}/${key}.md` });
    if (!deco || !deco.note && !deco.hasRevision && !deco.hasCandidate && !deco.openOpinions?.length) {
      return cardResult;
    }
    return {
      ...cardResult,
      mapDecorations: deco,
      ...deco.note ? { mapNote: deco.note } : {}
    };
  } catch {
    return cardResult;
  }
}
function relateProjectMap(projectRoot, { relation, thread } = {}) {
  const info = buildCoreProjectInfo(projectRoot);
  return registerRelationOrThread(info, { relation, thread });
}
function registerProjectFreeNote(projectRoot, opts = {}) {
  const info = buildCoreProjectInfo(projectRoot);
  return registerFreeNote(info, opts);
}
function curateProjectMemoryMap(projectRoot, opts = {}, { sessionId = null } = {}) {
  return runLedgerMapTool(projectRoot, { ...opts, op: "curate" }, { sessionId });
}
function resolveProjectMapOrigin(projectRoot, originMode) {
  const info = buildCoreProjectInfo(projectRoot);
  return resolveOriginConflict(info.projectRoot, info.memoryBase, info, originMode);
}
function renderOpeningMapNoteForProject(projectRoot) {
  try {
    const info = buildCoreProjectInfo(projectRoot);
    return renderOpeningMapOverview(info);
  } catch {
    return null;
  }
}
function renderPostCompactMapNoteForProject(projectRoot, opts = {}) {
  try {
    const info = buildCoreProjectInfo(projectRoot);
    return renderPostCompactMapNote(info, opts);
  } catch {
    return null;
  }
}
function buildMapDeliveryForTurn(projectRoot, opts = {}) {
  try {
    const info = buildCoreProjectInfo(projectRoot);
    return buildMapDeliveryPacket(info, opts);
  } catch {
    return null;
  }
}
function finalizeMapDeliveryForTurn(projectRoot, packet, opts = {}) {
  try {
    const info = buildCoreProjectInfo(projectRoot);
    return finalizeMapDelivery(info, packet, opts);
  } catch {
    return null;
  }
}
function auditMapOrientationForProject(projectRoot, opts = {}) {
  try {
    const info = buildCoreProjectInfo(projectRoot);
    return auditMapOrientation(info, opts);
  } catch {
    return null;
  }
}
function getProjectMapLockOwner(projectRoot) {
  const ctx = resolveContext(projectRoot);
  return { ok: true, lockFile: path28.resolve(ctx.memBase, "_memory-map/.write.lock"), owner: readMapLockOwner(ctx.memBase) || null };
}

// packages/core/src/search.js
function tokenizeQuery(query) {
  const raw = String(query || "").trim().toLowerCase();
  if (!raw) return [];
  const parts = raw.split(/[\s,，。、;；|/]+/).filter(Boolean);
  return Array.from(/* @__PURE__ */ new Set([raw, ...parts])).filter((t) => t.length >= 1);
}
function scoreDocument(title, body, tokens, isDeprecated = false) {
  const titleLow = String(title || "").toLowerCase();
  const bodyLow = String(body || "").toLowerCase();
  const matchedTerms = [];
  let score = 0;
  for (const term of tokens) {
    const inTitle = titleLow.includes(term);
    const inBody = bodyLow.includes(term);
    if (inTitle || inBody) {
      matchedTerms.push(term);
      if (inTitle) score += term.length >= 2 ? 4 : 2;
      if (inBody) {
        let count = 0;
        let pos = 0;
        while ((pos = bodyLow.indexOf(term, pos)) !== -1 && count < 5) {
          count++;
          pos += term.length;
        }
        score += count * (term.length >= 2 ? 1.5 : 0.6);
      }
    }
  }
  if (score === 0) return null;
  if (isDeprecated) score *= 0.25;
  const lines = String(body || "").split(/\r?\n/);
  let snippet = "";
  for (const line of lines) {
    const low = line.toLowerCase();
    if (matchedTerms.some((t) => low.includes(t))) {
      snippet = line.trim().slice(0, 140);
      break;
    }
  }
  if (!snippet) snippet = String(body || "").replace(/\r?\n/g, " ").trim().slice(0, 140);
  return {
    score: Number(score.toFixed(2)),
    matchedTerms: Array.from(new Set(matchedTerms)),
    snippet
  };
}
function currentCard(source, byKey) {
  let card = source;
  for (let i = 0; i < 5 && card?.v5.status === "superseded"; i++) {
    card = byKey.get(card.v5.replacedBy);
  }
  return card?.isRetired ? void 0 : card;
}
function searchCards(projectRoot, kind, tokens, includeRetired) {
  const cards = listCards(projectRoot, kind, { includeRetired: true });
  const byKey = new Map(cards.map((c) => [c.key, c]));
  const results = /* @__PURE__ */ new Map();
  for (const source of cards) {
    const card = includeRetired ? source : currentCard(source, byKey);
    if (!card) continue;
    const scored = scoreDocument(`${source.key} ${source.title}`, source.rawClean, tokens, source.isDeprecated);
    if (!scored) continue;
    const header = card.v5;
    const spec = v5StatusSpecOf(header.status);
    const redirected = source !== card;
    if (redirected) scored.snippet = (header.summary || card.title).slice(0, 140);
    if (header.isV5 && spec.weightMultiplier > 0) {
      scored.score = Number((scored.score * spec.weightMultiplier).toFixed(2));
    }
    const warning = spec.inWarningPool || header.status === "unverified";
    if (warning) scored.snippet = `\u26A0\uFE0F${header.statusLabel}\uFF1A${scored.snippet}`;
    const previous = results.get(card.key);
    const hit = {
      ref: `${kind}:${card.key}`,
      kind,
      key: card.key,
      title: card.title,
      isDeprecated: card.isDeprecated,
      v5Status: header.status,
      statusLabel: header.statusLabel,
      ...header.replacedBy ? { replacedBy: header.replacedBy } : {},
      ...warning ? { warning: header.statusLabel } : {},
      ...scored
    };
    const result = !previous || !redirected ? hit : previous;
    if (previous) {
      result.score = Math.max(previous.score, scored.score);
      result.matchedTerms = [.../* @__PURE__ */ new Set([...previous.matchedTerms, ...scored.matchedTerms])];
    }
    if (redirected || previous?.redirectedFrom) result.redirectedFrom = previous?.redirectedFrom || source.key;
    results.set(card.key, result);
  }
  return [...results.values()];
}
function collectMarkdownFiles(dir, maxFiles = 200) {
  const out = [];
  if (!dir || !fs25.existsSync(dir)) return out;
  function walk(d) {
    if (out.length >= maxFiles) return;
    let entries;
    try {
      entries = fs25.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (out.length >= maxFiles) return;
      const full = path29.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && ent.name.endsWith(".md")) out.push(full);
    }
  }
  walk(dir);
  return out;
}
function searchUnifiedContinuity(projectRoot, {
  query = "",
  scopes,
  limit = 12,
  external: external2 = false,
  includeEvidence = false
} = {}) {
  try {
    const info = buildCoreProjectInfo(projectRoot);
    const reqScopes = Array.isArray(scopes) && scopes.length ? scopes : void 0;
    const res = searchEvidence(info, null, {
      query: String(query || ""),
      scopes: reqScopes,
      limit,
      external: external2 === true
    });
    let packet = null;
    if (includeEvidence) {
      const inv = evidenceInventory(info, null, String(query || ""), reqScopes);
      packet = evidenceFor(inv, String(query || ""), { limit: Math.min(8, Number(limit) || 6) });
    }
    return {
      ok: true,
      query,
      ...res,
      ...packet ? { evidencePacket: packet } : {}
    };
  } catch (e) {
    return { ok: false, error: e?.message || String(e), items: [], total: 0 };
  }
}
function searchMemory(projectRoot, {
  query = "",
  scopes = ["active", "journal", "decisions", "goals", "lessons", "principles", "archive", "stash", "extensions"],
  page = 1,
  limit,
  pageSize = limit ?? 20,
  includeRetired = false,
  unified = false,
  evidence = false,
  external: external2 = false
} = {}) {
  if (unified || evidence || external2 || Array.isArray(scopes) && scopes.some((s) => ["logs", "capsules", "handoff", "state", "code", "docs"].includes(s))) {
    const u = searchUnifiedContinuity(projectRoot, {
      query,
      scopes: Array.isArray(scopes) ? scopes.map((s) => s === "active" ? "ledger" : s) : void 0,
      limit: Math.max(1, Math.min(100, Number(pageSize) || 20)),
      external: external2 === true,
      includeEvidence: evidence === true
    });
    if (u.ok) {
      const items = (u.items || []).map((it) => ({
        ref: `${it.scope}:${it.ref}`,
        kind: it.scope === "ledger" ? "active" : it.scope,
        key: it.ref,
        title: it.title || it.ref,
        score: it.score,
        matchedTerms: it.hits || [],
        snippet: it.excerpt || "",
        version: it.version,
        startLine: it.startLine,
        endLine: it.endLine
      }));
      return {
        ok: true,
        query,
        unified: true,
        total: items.length,
        page: 1,
        pageSize: items.length || Number(pageSize) || 20,
        totalPages: 1,
        coverage: u.coverage,
        ...u.evidencePacket ? { evidence: u.evidencePacket } : {},
        note: "\u5206\u6570\u4EC5\u8868\u793A\u5B57\u9762\u91CD\u5408\uFF0C\u4E0B\u7ED3\u8BBA\u524D\u8BF7\u7528 ledger_read \u6216 ledger_map(op:'expand') \u8BFB\u539F\u6587\u3002",
        items
      };
    }
  }
  const manifest = readManifest(projectRoot);
  if (!manifest) return { ok: false, error: "\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002", items: [], total: 0 };
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) {
    return { ok: true, query, total: 0, page: 1, pageSize, items: [] };
  }
  const paths = resolveProjectPaths(projectRoot, manifest);
  const scopeSet = new Set(scopes);
  const hits = [];
  const singleDocs = [
    ["active", "LEDGER.md", paths.activePath, "\u6D3B\u8DC3\u53F0\u8D26"],
    ["journal", "JOURNAL.md", paths.journalPath, "\u56DE\u5408\u6D41\u6C34"],
    ["principles", "PRINCIPLES.md", paths.principlesPath, "\u6839\u672C\u539F\u5219"]
  ];
  for (const [kind, key, filePath, title] of singleDocs) {
    if (!scopeSet.has(kind) || !filePath || !fs25.existsSync(filePath)) continue;
    const clean = stripFingerprints(readTextSafe(filePath) || "");
    const scored = scoreDocument(title, clean, tokens, false);
    if (scored) {
      hits.push({
        ref: `${kind}:${key}`,
        kind,
        key,
        title,
        isDeprecated: false,
        ...scored
      });
    }
  }
  for (const kind of ["decisions", "goals", "lessons"]) {
    if (!scopeSet.has(kind)) continue;
    hits.push(...searchCards(projectRoot, kind, tokens, includeRetired));
  }
  const extraDirs = [
    ["archive", paths.archiveDir],
    ["stash", paths.stashDir]
  ];
  for (const [kind, dir] of extraDirs) {
    if (!scopeSet.has(kind)) continue;
    for (const file of collectMarkdownFiles(dir)) {
      const rel = path29.relative(dir, file).replace(/\\/g, "/");
      const clean = stripFingerprints(readTextSafe(file) || "");
      const scored = scoreDocument(rel, clean, tokens, false);
      if (scored) {
        hits.push({
          ref: `${kind}:${rel}`,
          kind,
          key: rel,
          title: rel,
          isDeprecated: false,
          ...scored
        });
      }
    }
  }
  if (scopeSet.has("extensions")) {
    for (const ext of listExtensions(projectRoot)) {
      const extDir = path29.join(paths.extensionsDir, ext.id);
      for (const file of collectMarkdownFiles(extDir)) {
        const rel = path29.relative(extDir, file).replace(/\\/g, "/");
        const clean = stripFingerprints(readTextSafe(file) || "");
        const scored = scoreDocument(`${ext.id} ${ext.name} ${rel}`, clean, tokens, false);
        if (scored) {
          hits.push({
            ref: `extensions:${ext.id}/${rel}`,
            kind: "extensions",
            key: `${ext.id}/${rel}`,
            title: `${ext.name} \xB7 ${rel}`,
            isDeprecated: false,
            ...scored
          });
        }
      }
    }
  }
  hits.sort((a, b) => b.score - a.score);
  const pSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
  const pNum = Math.max(1, Number(page) || 1);
  const start = (pNum - 1) * pSize;
  return {
    ok: true,
    query,
    total: hits.length,
    page: pNum,
    pageSize: pSize,
    totalPages: Math.max(1, Math.ceil(hits.length / pSize)),
    note: "\u5206\u6570\u4EC5\u8868\u793A\u5B57\u9762\u91CD\u5408\uFF0C\u4E0B\u7ED3\u8BBA\u524D\u8BF7\u7528 ledger_read \u8BFB\u539F\u6587\u3002",
    items: hits.slice(start, start + pSize)
  };
}

// packages/core/src/file-anchor.js
import fs26 from "node:fs";
import path30 from "node:path";
var FILE_ANCHOR_WEIGHTS = {
  firsthand: 3,
  recency: 2,
  cited: 1.5,
  generation: 2.5,
  size: 0.5,
  star: 1
};
var SIZE_BUDGET_BYTES = 125 * 1024;
var MAX_SCAN_FILES = 300;
var SCAN_BUDGET_BY_AREA = Object.freeze({
  decisions: 800,
  lessons: 400,
  goals: 200,
  handoff: 100,
  extensions: 100,
  archive: 800,
  stash: 400,
  docs: 400
});
var DEFAULT_AREA_BUDGET = MAX_SCAN_FILES;
function scanBudgetOfArea(area) {
  const n = SCAN_BUDGET_BY_AREA[area];
  return typeof n === "number" && n > 0 ? n : DEFAULT_AREA_BUDGET;
}
function evidenceLevelOf(text) {
  const src = String(text || "");
  if (/\[(?:本地一手|官方一手|实测一手)\]/.test(src)) return 1;
  if (/\[(?:二手|转述|待核实|未证实)\]/.test(src)) return 0.2;
  return null;
}
function declaredDateMs(text, fallbackMtimeMs = 0) {
  const src = String(text || "").slice(0, 4e3);
  const matches = [...src.matchAll(/\b(20\d{2}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?\b/g)];
  let best = 0;
  for (const m of matches) {
    const iso = m[2] ? `${m[1]}T${m[2].length === 5 ? `${m[2]}:00` : m[2]}` : `${m[1]}T00:00:00`;
    const ts = Date.parse(iso);
    if (Number.isFinite(ts) && ts > best) best = ts;
  }
  return best > 0 ? best : fallbackMtimeMs || 0;
}
function maxDecisionRefOf(text) {
  const src = String(text || "");
  let maxD = 0;
  for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])D(\d+)(?![A-Za-z0-9])/g)) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > maxD) maxD = n;
  }
  return maxD > 0 ? maxD : null;
}
function starCountOf(text) {
  const matches = String(text || "").match(/★/g);
  return matches ? Math.min(5, matches.length) : 0;
}
function ranksOf(values) {
  const indexed = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && v !== void 0 && Number.isFinite(Number(v))) {
      indexed.push({ i, v: Number(v) });
    }
  }
  const out = new Array(values.length).fill(null);
  if (indexed.length === 0) return out;
  if (indexed.length === 1) {
    out[indexed[0].i] = 1;
    return out;
  }
  indexed.sort((a, b) => a.v - b.v);
  const denom = indexed.length - 1;
  let k = 0;
  while (k < indexed.length) {
    let end = k;
    while (end + 1 < indexed.length && indexed[end + 1].v === indexed[k].v) end++;
    const avgRank = (k + end) / 2 / denom;
    for (let j = k; j <= end; j++) {
      out[indexed[j].i] = Number(avgRank.toFixed(4));
    }
    k = end + 1;
  }
  return out;
}
function scanMemorySurface(projectRoot) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return [];
  const paths = resolveProjectPaths(projectRoot, manifest);
  const roots = [
    { area: "decisions", dir: paths.decisionsDir },
    { area: "goals", dir: paths.goalsDir },
    { area: "lessons", dir: paths.lessonsDir },
    { area: "handoff", dir: paths.handoffDir },
    { area: "extensions", dir: paths.extensionsDir },
    { area: "stash", dir: paths.stashDir },
    { area: "archive", dir: paths.archiveDir },
    { area: "docs", dir: path30.join(paths.projectRoot, "docs") }
  ].filter((r) => r.dir && fs26.existsSync(r.dir));
  const files = [];
  const areaCount = /* @__PURE__ */ new Map();
  function walk(dir, area, depth = 0) {
    const budget = scanBudgetOfArea(area);
    if ((areaCount.get(area) || 0) >= budget || depth > 5) return;
    let entries;
    try {
      entries = fs26.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const ent of entries) {
      if ((areaCount.get(area) || 0) >= budget) break;
      if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
      const full = path30.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full, area, depth + 1);
      } else if (ent.isFile() && /\.(md|txt)$/i.test(ent.name) && !ent.name.startsWith("_INDEX") && ent.name.toUpperCase() !== "INDEX.MD") {
        try {
          const stat2 = fs26.statSync(full);
          if (stat2.size > 2 * 1024 * 1024) continue;
          const isCard = area === "decisions" || area === "lessons" || area === "goals";
          const text = isCard ? readLocalCard(full, { manifest }, area) : readTextSafe(full);
          if (text == null) continue;
          const v5 = isCard ? parseV5Header(text) : null;
          if (v5 && !v5StatusSpecOf(v5.status).inRegularMap) continue;
          const relPath = path30.relative(paths.projectRoot, full).replace(/\\/g, "/");
          files.push({
            area,
            name: ent.name,
            relPath,
            absPath: full,
            bytes: stat2.size,
            mtimeMs: stat2.mtimeMs,
            text,
            ...v5?.isV5 ? { v5 } : {}
          });
          areaCount.set(area, (areaCount.get(area) || 0) + 1);
        } catch {
        }
      }
    }
  }
  for (const r of roots) walk(r.dir, r.area, 0);
  return files;
}
function fileAnchorDims(file, allTextsJoined = "") {
  const baseNoExt = file.name.replace(/\.[^.]+$/, "");
  let cited = 0;
  if (allTextsJoined && baseNoExt.length >= 2) {
    const escaped = baseNoExt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = allTextsJoined.match(new RegExp(`(?:^|[^A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, "g"));
    cited = Math.max(0, (m ? m.length : 0) - 1);
  }
  const sizeScore = file.bytes <= SIZE_BUDGET_BYTES ? 1 - file.bytes / (SIZE_BUDGET_BYTES * 2) : 0.1;
  return {
    firsthand: evidenceLevelOf(file.text),
    recency: declaredDateMs(file.text, file.mtimeMs),
    cited,
    generation: maxDecisionRefOf(file.text),
    size: Number(sizeScore.toFixed(4)),
    star: starCountOf(file.text)
  };
}
function anchorFiles(projectRoot, { focusFiles = [], limit = 12, items: preScanned = null } = {}) {
  const items = Array.isArray(preScanned) ? preScanned : scanMemorySurface(projectRoot);
  if (items.length === 0) return [];
  const corpus = items.map((f) => f.text.slice(0, 6e3)).join("\n");
  const rawDims = items.map((f) => fileAnchorDims(f, corpus));
  const dimKeys = Object.keys(FILE_ANCHOR_WEIGHTS);
  const rankMap = {};
  for (const dk of dimKeys) {
    rankMap[dk] = ranksOf(rawDims.map((d) => d[dk]));
  }
  const focusNames = (focusFiles || []).map((f) => path30.basename(String(f || "")).toLowerCase()).filter(Boolean);
  const ranked = items.map((f, idx) => {
    let weightedSum = 0;
    let weightTotal = 0;
    const dimRanks = {};
    for (const dk of dimKeys) {
      const r = rankMap[dk][idx];
      dimRanks[dk] = r;
      if (r !== null) {
        weightedSum += r * FILE_ANCHOR_WEIGHTS[dk];
        weightTotal += FILE_ANCHOR_WEIGHTS[dk];
      }
    }
    let score = weightTotal > 0 ? weightedSum / weightTotal : 0;
    const lowPath = f.relPath.toLowerCase();
    const lowText = f.text.slice(0, 4e3).toLowerCase();
    const focusHit = focusNames.some((n) => lowPath.includes(n) || lowText.includes(n));
    if (focusHit) score = Math.min(1, score + 0.15);
    if (f.v5) score *= v5StatusSpecOf(f.v5.status).weightMultiplier;
    const firstHeading = (f.text.match(/^#{1,2}\s+(.+)$/m)?.[1] || f.name).replace(/\s*<!--(?:ledger|dsh)-id:[^>]+-->/g, "").trim().slice(0, 60);
    return {
      area: f.area,
      relPath: f.relPath,
      name: f.name,
      title: firstHeading,
      ...f.v5 ? { v5Status: f.v5.status, statusLabel: f.v5.statusLabel } : {},
      bytes: f.bytes,
      score: Number((score * 100).toFixed(1)),
      focusHit,
      dims: rawDims[idx],
      dimRanks
    };
  });
  ranked.sort((a, b) => b.score - a.score || (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));
  return ranked.slice(0, Math.max(1, limit));
}
function areaInventoryOf(items) {
  const map = /* @__PURE__ */ new Map();
  for (const f of items || []) map.set(f.area, (map.get(f.area) || 0) + 1);
  return Array.from(map.entries()).map(([area, count]) => ({ area, count }));
}
function renderSurfaceMap(projectRoot, { focusFiles = [], limit = 8 } = {}) {
  const items = scanMemorySurface(projectRoot);
  const anchored = anchorFiles(projectRoot, { focusFiles, limit, items });
  if (anchored.length === 0) return "";
  const lines = [
    "### \u6587\u4EF6\u951A\u5B9A \xB7 \u8BB0\u5FC6\u9762\u6750\u6599\u5730\u56FE\u4E0E\u5EFA\u8BAE\u9605\u8BFB\u987A\u5E8F\uFF08\u516D\u7EF4\u76F8\u5BF9\u79E9\uFF09",
    "> \u6309\u4E00\u624B\u5EA6(3.0) \xB7 \u4EE3\u6B21(2.5) \xB7 \u65B0\u8FD1\u5EA6(2.0) \xB7 \u88AB\u5F15\u7528(1.5) \xB7 \u661F\u7EA7(1.0) \xB7 \u4F53\u91CF(0.5) \u878D\u5408\u6392\u5E8F\uFF08\u7F3A\u503C\u4E0D\u60E9\u7F5A\uFF09\uFF1A"
  ];
  for (let i = 0; i < anchored.length; i++) {
    const a = anchored[i];
    const tags = [];
    if (a.statusLabel) tags.push((a.v5Status === "unverified" ? "\u26A0\uFE0F" : "") + a.statusLabel);
    if (a.dims.firsthand === 1) tags.push("\u4E00\u624B");
    if (a.dims.generation) tags.push(`D${a.dims.generation}`);
    if (a.dims.star > 0) tags.push("\u2605".repeat(a.dims.star));
    if (a.focusHit) tags.push("\u5F53\u524D\u805A\u7126");
    const tagPart = tags.length > 0 ? ` [${tags.join(" \xB7 ")}]` : "";
    lines.push(`${i + 1}. \`${a.relPath}\`\uFF08${a.score} \u5206 \xB7 ${a.area}${tagPart}\uFF09\u2014 ${a.title}`);
  }
  const inv = areaInventoryOf(items);
  if (inv.length > 0) {
    lines.push(
      `\u2605 \u5019\u9009\u9762\u8986\u76D6\uFF08\u5171 ${items.length} \u4EFD\uFF09\uFF1A${inv.map((x) => `${x.area} ${x.count}`).join(" \xB7 ")}\u3002\u4E0A\u9762\u53EA\u6309\u516D\u7EF4\u76F8\u5BF9\u79E9\u5217\u51FA\u524D ${anchored.length} \u6761 \u2014\u2014 **\u5206\u6570\u53EA\u51B3\u5B9A\u987A\u5E8F\uFF0C\u4E0D\u51B3\u5B9A\u54EA\u4E9B\u9762\u503C\u5F97\u770B**\uFF1B\u5176\u4F59\u9762\u8BF7\u7528 \`ledger_search\` \u641C\u3001\`ledger_read\` \u8BFB\u539F\u6587\u3002`
    );
  }
  return lines.join("\n");
}

// packages/core/src/epilogue.js
var EPILOGUE_MAX_CHARS = 420;
var MEMORY_QUERY_TOOLS = /* @__PURE__ */ new Set([
  "ledger_search",
  "ledger_read",
  "ledger_recall",
  "ledger_log",
  "ledger_extension",
  "ledger_goals",
  "ledger_lessons",
  "ledger_status",
  "ledger_map",
  "ledger_opinions"
]);
var EPILOGUE_TRIGGERS = {
  correction: {
    id: "correction",
    label: "\u8D28\u7591/\u7EA0\u6B63",
    re: /(?:不对|错了|搞错了|说错了|不是这样|你确定|核实|查证|再查一下|有误|偏差|改口|前后矛盾|凭印象|瞎猜|编造)/i,
    hint: "\u7528\u6237\u8D28\u7591\u6216\u8981\u6C42\u6838\u5B9E\uFF1A\u5148\u7528 `ledger_search` / `ledger_read` \u8BFB\u539F\u4EF6\uFF0C\u4E0D\u8981\u51ED\u5370\u8C61\u8FA9\u89E3\u3002"
  },
  threshold: {
    id: "threshold",
    label: "\u9608\u503C/\u53E3\u5F84",
    re: /(?:阈值|上限|下限|比例|水位|默认(?:值|配置)?|多少|几[个条次步页段]|限制|配额|预算|硬顶|封顶|保底|\d+(?:\.\d+)?%(?![A-Za-z0-9])|(?:^|[^A-Za-z0-9])(?:limit|ratio|threshold|max|cap|budget|timeout)(?![A-Za-z0-9]))/i,
    hint: "\u6D89\u53CA\u6570\u5B57/\u9608\u503C\u53E3\u5F84\uFF1A\u5148\u67E5\u53F0\u8D26\u6216\u6E90\u7801\u539F\u4EF6\u6838\u5BF9\uFF0C\u672A\u6838\u5B9E\u6807\u6CE8\u300C\u672A\u77E5/\u9700\u590D\u6838\u300D\u3002"
  },
  precedent: {
    id: "precedent",
    label: "\u5386\u53F2\u51B3\u7B56/\u6539\u67B6\u6784",
    re: /(?:为什么(?:当初|之前|原来|这么|这样)|当初|之前(?:怎么|决定|定过|改过|修过|讨论)|历史|决策(?:卡|记录)?|(?:^|[^A-Za-z0-9])D\d+(?![A-Za-z0-9])|之前.*(?:说过|做过|提过|拍板)|老版本|原版|改架构|重构)/i,
    hint: "\u6D89\u53CA\u5386\u53F2\u51B3\u7B56\u6216\u67B6\u6784\u6F14\u8FDB\uFF1A\u5148\u67E5 `decisions/`\uFF08`ledger_search`\uFF09\u518D\u51B3\u5B9A\u662F\u5426\u6CBF\u7528\u6216\u63A8\u7FFB\u3002"
  },
  compaction: {
    id: "compaction",
    label: "\u538B\u540E\u9996\u62CD",
    re: null,
    hint: "\u521A\u7ECF\u5386\u538B\u7F29\uFF1A\u9047\u5230\u7EC6\u8282\u62FF\u4E0D\u51C6\u8BF7\u8C03 `ledger_recall` \u8BFB\u9010\u5B57\u539F\u4EF6\uFF0C\u7981\u6B62\u51ED\u6458\u8981\u8111\u8865\u3002"
  }
};
function isMemoryQueryTool(toolName = "") {
  const n = String(toolName || "").trim();
  if (!n) return false;
  if (MEMORY_QUERY_TOOLS.has(n)) return true;
  for (const base of MEMORY_QUERY_TOOLS) {
    if (n.endsWith(`_${base}`) || n.endsWith(`/${base}`) || n === base) {
      return true;
    }
  }
  return false;
}
function detectEpilogueTriggers(userText = "", { justCompacted = false } = {}) {
  const hits = [];
  const text = String(userText || "").trim();
  if (text) {
    for (const key of ["correction", "threshold", "precedent"]) {
      const spec = EPILOGUE_TRIGGERS[key];
      if (spec.re && spec.re.test(text)) {
        hits.push(spec);
      }
    }
  }
  if (justCompacted) {
    hits.push(EPILOGUE_TRIGGERS.compaction);
  }
  return hits;
}
function renderEpilogueHook({
  userText = "",
  enabled = true,
  queriedMemoryThisTurn = false,
  alreadySentThisTurn = false,
  justCompacted = false
} = {}) {
  if (!enabled || queriedMemoryThisTurn || alreadySentThisTurn) return null;
  const hits = detectEpilogueTriggers(userText, { justCompacted });
  if (hits.length === 0) return null;
  const labels = hits.map((h) => h.label).join(" \xB7 ");
  const tips = hits.map((h) => `- ${h.hint}`).join("\n");
  let out = `> \u{1F50D} **\u5C3E\u7F6E\u56DE\u67E5\u81EA\u68C0\uFF08\u547D\u4E2D\uFF1A${labels}\uFF09**
${tips}`;
  if (out.length > EPILOGUE_MAX_CHARS) {
    out = out.slice(0, EPILOGUE_MAX_CHARS - 1) + "\u2026";
  }
  return {
    text: out,
    triggers: hits.map((h) => h.id)
  };
}

// packages/core/src/tail-focus.js
import fs27 from "node:fs";
var TAIL_RATIO = 0.16;
var TAIL_BUDGET_RATIO = 0.48;
var SHORT_CONTINUE_RE = /^(?:继续(?:工作|推进|干活|吧|修|开发)?|开工(?:吧|了)?|开始(?:吧)?|好的?|可以|行|没问题|照办|按你说的(?:做|修|改|推进)?|下一步|接着(?:做|干|推进)?|go|ok|yes|continue|proceed|done)[。！!,.，\s]*$/i;
function unwrapUserRequest(rawContent = "") {
  const s = String(rawContent || "").trim();
  const m = s.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  const inner = (m ? m[1] : s).trim();
  return inner.replace(/\s+/g, " ").trim();
}
function parseEventTimeMs(ev) {
  const raw = ev?.created_at;
  if (raw) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}
function isRealUserEvent(ev) {
  if (!ev) return false;
  const src = String(ev.source || "").toUpperCase();
  const tp = String(ev.type || "").toUpperCase();
  if (src === "USER_EXPLICIT" || tp === "USER_INPUT") {
    const txt = unwrapUserRequest(ev.content);
    if (!txt || /^\/compact\b/i.test(txt)) return false;
    return true;
  }
  return false;
}
function isCheckpointEvent(ev) {
  if (!ev) return false;
  const tp = String(ev.type || "").toUpperCase();
  return tp === "CHECKPOINT" || tp.includes("COMPACT") || ev.source === "SYSTEM" && String(ev.content || "").includes("Conversation compacted");
}
function extractCycleTailFocus(transcriptPath, { justCompacted = false, nowMs = Date.now(), tailRatio = TAIL_RATIO, touchedFiles = [] } = {}) {
  if (!transcriptPath || !fs27.existsSync(transcriptPath)) {
    return { available: false, substantiveRequests: [], tailUserRequests: [], recentFiles: touchedFiles.slice(-8) };
  }
  let raw = "";
  try {
    raw = fs27.readFileSync(transcriptPath, "utf8");
  } catch {
    return { available: false, substantiveRequests: [], tailUserRequests: [], recentFiles: touchedFiles.slice(-8) };
  }
  const events2 = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      events2.push(obj);
    } catch {
    }
  }
  if (events2.length === 0) {
    return { available: false, substantiveRequests: [], tailUserRequests: [], recentFiles: touchedFiles.slice(-8) };
  }
  const cpIndices = [];
  for (let i = 0; i < events2.length; i++) {
    if (isCheckpointEvent(events2[i]) && !String(events2[i].content || "").startsWith("# Browser Session Checkpoint")) {
      cpIndices.push(i);
    }
  }
  let cycleStartIdx = 0;
  let cycleEndIdx = events2.length - 1;
  let postCpStartIdx = events2.length;
  if (cpIndices.length > 0) {
    const lastCp = cpIndices[cpIndices.length - 1];
    if (justCompacted && events2.length - 1 - lastCp <= 12) {
      cycleStartIdx = cpIndices.length >= 2 ? cpIndices[cpIndices.length - 2] + 1 : 0;
      cycleEndIdx = Math.max(cycleStartIdx, lastCp - 1);
      postCpStartIdx = lastCp + 1;
    } else {
      cycleStartIdx = lastCp + 1;
      cycleEndIdx = events2.length - 1;
    }
  }
  const cycleEvents = events2.slice(cycleStartIdx, cycleEndIdx + 1);
  const postCpEvents = postCpStartIdx < events2.length ? events2.slice(postCpStartIdx) : [];
  const totalCycleLen = cycleEvents.length;
  const tailCount = Math.max(8, Math.ceil(totalCycleLen * Math.max(0.05, Math.min(0.5, tailRatio))));
  const tailStartLocal = Math.max(0, totalCycleLen - tailCount);
  const cycleStartSeq = events2[cycleStartIdx]?.step_index ?? cycleStartIdx;
  const cycleEndSeq = events2[cycleEndIdx]?.step_index ?? cycleEndIdx;
  const tailStartSeq = cycleEvents[tailStartLocal]?.step_index ?? cycleStartSeq;
  const allUserRequests = [];
  const collectUser = (ev, inTail, postCp = false) => {
    if (!isRealUserEvent(ev)) return;
    const text = unwrapUserRequest(ev.content);
    const ts = parseEventTimeMs(ev);
    const seq = ev.step_index ?? 0;
    allUserRequests.push({
      seq,
      ts,
      time: ts ? formatLocalTime(ts, true) : "",
      age: ts ? formatTimeAgo(ts, nowMs) : "",
      text,
      isShortContinue: SHORT_CONTINUE_RE.test(text),
      inTail16: inTail || postCp,
      postCheckpoint: postCp
    });
  };
  for (let i = 0; i < cycleEvents.length; i++) {
    collectUser(cycleEvents[i], i >= tailStartLocal, false);
  }
  for (const ev of postCpEvents) {
    collectUser(ev, true, true);
  }
  const tailUserRequests = allUserRequests.filter((u) => u.inTail16);
  const substantiveAll = allUserRequests.filter((u) => !u.isShortContinue);
  const tailSubstantive = tailUserRequests.filter((u) => !u.isShortContinue);
  let selectedRequests = [];
  let penetratedFrom84 = false;
  if (tailSubstantive.length > 0) {
    selectedRequests = tailSubstantive.slice(-3);
  } else if (substantiveAll.length > 0) {
    selectedRequests = substantiveAll.slice(-2);
    penetratedFrom84 = true;
  } else if (allUserRequests.length > 0) {
    selectedRequests = allUserRequests.slice(-2);
  }
  const latestRawUser = allUserRequests.length > 0 ? allUserRequests[allUserRequests.length - 1] : null;
  let lastModelReply = null;
  const tailSlice = [...cycleEvents.slice(tailStartLocal), ...postCpEvents];
  for (let i = tailSlice.length - 1; i >= 0; i--) {
    const ev = tailSlice[i];
    if (String(ev.type || "").toUpperCase() === "PLANNER_RESPONSE" && String(ev.content || "").trim()) {
      const ts = parseEventTimeMs(ev);
      lastModelReply = {
        seq: ev.step_index ?? 0,
        ts,
        time: ts ? formatLocalTime(ts, true) : "",
        age: ts ? formatTimeAgo(ts, nowMs) : "",
        snippet: String(ev.content).replace(/\s+/g, " ").trim().slice(0, 320)
      };
      break;
    }
  }
  const latestTs = Math.max(
    latestRawUser?.ts || 0,
    lastModelReply?.ts || 0,
    ...tailSlice.map(parseEventTimeMs)
  );
  return {
    available: true,
    cycleStartSeq,
    cycleEndSeq,
    tailStartSeq,
    totalCycleSteps: totalCycleLen,
    tailSteps: tailSlice.length,
    tailUserRequests,
    substantiveRequests: selectedRequests,
    latestRawUser,
    penetratedFrom84,
    lastModelReply,
    recentFiles: Array.isArray(touchedFiles) ? touchedFiles.slice(-8) : [],
    latestActivityMs: latestTs,
    prefix84Range: tailStartSeq > cycleStartSeq ? { fromSeq: cycleStartSeq, toSeq: tailStartSeq - 1 } : null
  };
}
function renderTailFocusSection(focus, { maxChars = 4200, maxItemChars = 480 } = {}) {
  if (!focus?.available) return "";
  const lines = [
    `### \u{1F3AF} \u538B\u524D\u672B\u5C3E 16% \u5C3E\u6BB5\u552F\u4E00\u6D3B\u8DC3\u7126\u70B9\uFF08\u9AD8\u6743\u91CD\u7F6E\u9876 \xB7 seq ${focus.tailStartSeq}\u2013${focus.cycleEndSeq}\uFF0C\u5171 ${focus.tailSteps}/${focus.totalCycleSteps} \u6B65\uFF09`,
    "> **\u65F6\u95F4\u6743\u91CD\u89C4\u5219**\uFF1A\u4E0B\u65B9\u8BB0\u5F55\u5DF2\u6309\u771F\u5B9E\u53D1\u751F\u65F6\u95F4\u4ECE\u8FD1\u5230\u8FDC/\u5E26\u300C\u8DDD\u4ECA\u591A\u4E45\u300D\u6807\u660E\uFF1B\u6D89\u53CA\u591A\u4EFB\u52A1\u51B2\u7A81\u65F6\uFF0C**\u5C3E\u6BB5\u6700\u65B0\u5B9E\u8D28\u6307\u4EE4\u6743\u91CD\u6700\u9AD8**\u3002"
  ];
  const clip2 = (s, n) => s.length > n ? s.slice(0, n - 1) + "\u2026" : s;
  if (focus.latestRawUser && focus.latestRawUser.isShortContinue) {
    lines.push(
      `- **\u7528\u6237\u6700\u540E\u53D1\u8A00**\uFF08\`${focus.latestRawUser.time || "?"}\`${focus.latestRawUser.age ? ` \xB7 ${focus.latestRawUser.age}` : ""} \xB7 seq ${focus.latestRawUser.seq}\uFF09\uFF1A\`${focus.latestRawUser.text}\`\uFF08\u77ED\u6307\u4EE4 \u2192 \u5DF2\u81EA\u52A8\u5411\u4E0A\u7A7F\u900F\u5B9A\u4F4D\u539F\u9700\u6C42\uFF09`
    );
  }
  if (focus.substantiveRequests.length > 0) {
    lines.push("- **\u672C\u8F6E\u6B63\u5728\u63A8\u8FDB\u7684\u6838\u5FC3\u9700\u6C42\uFF08\u5012\u5E8F\uFF0C\u6700\u65B0\u5728\u6700\u4E0A\uFF09**\uFF1A");
    const rev = [...focus.substantiveRequests].reverse();
    for (let i = 0; i < rev.length; i++) {
      const req = rev[i];
      const tag = i === 0 ? "\u2605 \u5F53\u524D\u7126\u70B9" : focus.penetratedFrom84 ? "\u7A7F\u900F\u539F\u9700\u6C42" : "\u5C3E\u6BB5\u524D\u7EED";
      const timePart = req.time ? `\`${req.time}\`\uFF08${req.age}\uFF09` : `seq ${req.seq}`;
      lines.push(`  - [${tag} \xB7 ${timePart}] ${clip2(req.text, maxItemChars)}`);
    }
  }
  if (focus.lastModelReply) {
    const r = focus.lastModelReply;
    lines.push(
      `- **\u538B\u524D\u6A21\u578B\u6700\u540E\u8FDB\u5EA6\u5B9E\u5F55\uFF08L1 \u6EDE\u540E\u81EA\u52A8\u8865\u4F4D \xB7 ${r.time || `seq ${r.seq}`}${r.age ? ` \xB7 ${r.age}` : ""}\uFF09**\uFF1A${clip2(r.snippet, 260)}`
    );
  }
  if (focus.recentFiles && focus.recentFiles.length > 0) {
    lines.push(`- **\u538B\u524D\u672B\u5C3E\u6B63\u5728\u6539\u52A8\u7684\u6587\u4EF6\uFF08${focus.recentFiles.length}\uFF09**\uFF1A${focus.recentFiles.map((f) => `\`${f}\``).join(" \xB7 ")}`);
  }
  if (focus.prefix84Range) {
    lines.push(
      `- **\u524D 84% \u5DF2\u6298\u53E0\u533A\u95F4\uFF08\u4E25\u683C\u53EF\u6062\u590D\uFF09**\uFF1A\`seq ${focus.prefix84Range.fromSeq}\u2013${focus.prefix84Range.toSeq}\`\uFF08\u6309 \`ledger_recall({mode:"index", fromSeq:${focus.prefix84Range.fromSeq}, toSeq:${focus.prefix84Range.toSeq}})\` \u6216 \`ledger_log({view:"users"})\` \u968F\u65F6\u8BFB\u56DE\u539F\u6587\uFF09\u3002`
    );
  }
  let out = lines.join("\n");
  if (out.length > maxChars) {
    out = out.slice(0, maxChars - 36) + "\n\u2026\uFF08\u5C3E\u6BB5\u7126\u70B9\u6309\u9884\u7B97\u6536\u7D27\uFF1B\u539F\u6587\u5728 L4\uFF09";
  }
  return out;
}
function renderPostCompactionFourQuestions({ isSessionStart = false, gapDesc = "" } = {}) {
  if (isSessionStart) {
    return [
      "### \u2605 \u5F00\u5C40\u7126\u70B9\u5FEB\u901F\u6821\u51C6\uFF08\u4E0D\u6C47\u62A5 \xB7 \u4E0D\u6253\u65AD\u5DE5\u4F5C\uFF09",
      `\u5F53\u524D\u4F1A\u8BDD\u6062\u590D\u81EA\u65E2\u6709\u9879\u76EE\u4E0A\u4E0B\u6587${gapDesc ? `\uFF08${gapDesc}\uFF09` : ""}\u3002\u8BF7\u5728\u5F00\u59CB\u54CD\u5E94\u65F6\u5FC3\u91CC\u8FC7\u4E00\u904D\u8FD9\u56DB\u95EE\uFF08**\u4E0D\u5FC5\u5199\u6210\u6C47\u62A5\uFF0C\u4E5F\u4E0D\u8981\u505C\u4E0B\u6765\u95EE\u7528\u6237\uFF0C\u76F4\u63A5\u5E72\u6D3B**\uFF09\uFF1A`,
      "1. **\u773C\u4E0B\u8FD9\u4E00\u8F6E\u76EE\u6807**\u662F\u4EC0\u4E48\uFF1F\uFF08\u4F18\u5148\u6838\u5BF9\u7528\u6237\u5F53\u524D\u8FD9\u53E5\u8BDD\u4E0E\u6700\u65B0\u6D3B\u8DC3\u7126\u70B9\uFF0C\u52FF\u8BEF\u91CD\u542F\u5DF2\u5B8C\u6210\u65E7\u4E8B\uFF09",
      "2. **\u4E0A\u6B21\u505A\u5230\u54EA\u4E00\u6B65**\uFF1F\uFF08\u5BF9\u5E94\u54EA\u4E2A\u6587\u4EF6/\u54EA\u4E2A\u72B6\u6001\uFF09",
      "3. **\u6709\u54EA\u4E9B\u7EA2\u7EBF/\u7EA6\u675F**\u4E0D\u53EF\u8FDD\u53CD\uFF1F",
      "4. **\u4E0B\u4E00\u6B65\u52A8\u4F5C**\u662F\u4EC0\u4E48\uFF1F\uFF08\u7B54\u4E0D\u4E0A\u6765\u8BF7\u7ACB\u523B `ledger_read` / `ledger_search` / `ledger_recall` \u67E5\u539F\u4EF6\uFF0C\u7981\u51ED\u5370\u8C61\u731C\uFF09"
    ].join("\n");
  }
  return [
    "### \u2605 \u5148\u505A\u4E00\u6B21\u300C\u4E3B\u52A8\u56DE\u60F3\u300D\uFF08\u5BF9\u9F50\u56DB\u95EE \u2014\u2014 \u4E0D\u6C47\u62A5\u3001\u4E0D\u6253\u65AD\u5DE5\u4F5C\uFF09",
    "\u4F60\u521A\u624D\u7ECF\u5386\u4E86\u4E00\u6B21\u4E0A\u4E0B\u6587\u538B\u7F29\u3002**\u8FD9\u4E0D\u662F\u8BA9\u4F60\u5411\u7528\u6237\u6C47\u62A5\uFF0C\u800C\u662F\u8BA9\u4F60\u5148\u628A\u7126\u70B9\u5BF9\u9F50**\u3002\u8BF7\u76F4\u63A5\u6309\u4E0B\u9762\u56DB\u95EE\u5728\u5FC3\u91CC\u8FC7\u4E00\u904D\uFF08\u53EF\u7528 1\u20132 \u884C\u6781\u7B80\u5185\u5316\uFF0C**\u4E25\u7981\u505C\u4E0B\u6765\u7B49\u7528\u6237\u786E\u8BA4\u3001\u4E25\u7981\u628A\u65E7\u5DF2\u89E3\u51B3\u7684\u95EE\u9898\u5F53\u6210\u65B0\u4EFB\u52A1\u91CD\u4FEE**\uFF09\uFF1A",
    "1. **\u6211\u73B0\u5728\u7684\u76EE\u6807**\u662F\u4EC0\u4E48\uFF1F\uFF08\u4E0D\u662F\u9879\u76EE\u5386\u53F2\uFF0C\u662F**\u538B\u524D\u672B\u5C3E 16% \u5C3E\u6BB5\u4E0E\u7528\u6237\u6700\u65B0\u6307\u4EE4**\u8FD9\u4E00\u8F6E\u8981\u63A8\u8FDB\u4EC0\u4E48\uFF09",
    "2. **\u6211\u624B\u4E0A\u6B63\u505A\u5230\u54EA\u4E00\u6B65**\uFF1F\uFF08\u6539\u5230\u54EA\u4E2A\u6587\u4EF6\u3001\u54EA\u4E2A\u51FD\u6570\u3001\u9A8C\u8BC1\u5230\u54EA\u4E86\uFF09",
    "3. **\u6709\u54EA\u4E9B\u7EA6\u675F / \u5E95\u7EBF**\u662F\u4E0D\u80FD\u8FDD\u53CD\u7684\uFF1F",
    "4. **\u4E0B\u4E00\u6B65\u5177\u4F53\u52A8\u4F5C**\u662F\u4EC0\u4E48\uFF1F",
    "- \u2605 \u82E5\u56DB\u95EE\u91CC\u6709\u4EFB\u4F55\u4E00\u6761\u7B54\u4E0D\u4E0A\u6765\uFF1A\u7ACB\u5373\u7528 `ledger_read` / `ledger_search` / `ledger_recall` \u8BFB\u56DE\u539F\u4EF6\uFF08\u5B8C\u6574\u5386\u53F2\u5728\u65E5\u5FD7\u4E0E\u5F52\u6863\u91CC\uFF09\uFF0C**\u7EDD\u4E0D\u51ED\u5370\u8C61\u8111\u8865**\u3002",
    "- \u26A0\uFE0F **\u9632\u5B98\u65B9\u6458\u8981\u8BEF\u5BFC\u58F0\u660E\uFF08D35\uFF09**\uFF1A\u5B98\u65B9 `# Resuming from a compaction` \u4E2D\u7684\u65E9\u671F `# User Requests` \u4E0E\u65E7\u95EE\u9898\u63CF\u8FF0\u53EF\u80FD**\u65E9\u5DF2\u5B8C\u6210\u6216\u88AB\u540E\u7EED\u6307\u4EE4\u53D6\u4EE3**\uFF1B\u4E00\u5207\u5DE5\u4F5C\u91CD\u5FC3\u5FC5\u987B\u4EE5\u672C\u91CD\u6CE8\u9876\u90E8\u7684 **\u300C\u672B\u5C3E 16% \u5C3E\u6BB5\u7126\u70B9\u300D** \u4E0E\u7528\u6237\u6B64\u523B\u771F\u5B9E\u6307\u4EE4\u4E3A\u51C6\uFF0C\u7981\u6B62\u56DE\u9000\u91CD\u505A\u300C\u6700\u8FD1\u7684\u5DE5\u4F5C\uFF08L1\uFF09\u300D\u4E0E `[x]` \u4E2D\u5DF2\u7ECF\u5B8C\u7ED3\u7684\u5DE5\u4F5C\u3002"
  ].join("\n");
}
function detectStaleLedgerBanners(activeContent, { latestActivityMs = 0, nowMs = Date.now() } = {}) {
  const src = String(activeContent || "");
  if (!src.trim()) return { hasConflict: false, warnings: [] };
  const topLines = src.split(/\r?\n/).slice(0, 40);
  const warnings = [];
  const staleStatusRe = /(维护期|暂停(?:大改|开发|功能)?|冻结|停止更新|不再新增|仅小修|只做发布)/;
  const allDates = [...src.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((m) => Date.parse(`${m[1]}T23:59:59`)).filter(Number.isFinite);
  const refLatestMs = Math.max(latestActivityMs || 0, ...allDates, 0);
  for (let i = 0; i < topLines.length; i++) {
    const line = topLines[i].trim();
    if (!line || /^-\s*\[x\]/i.test(line)) continue;
    if (!staleStatusRe.test(line)) continue;
    const nearby = topLines.slice(Math.max(0, i - 1), Math.min(topLines.length, i + 2)).join(" ");
    const dm = nearby.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (!dm) continue;
    const bannerDateMs = Date.parse(`${dm[1]}T00:00:00`);
    if (!Number.isFinite(bannerDateMs)) continue;
    if (refLatestMs > bannerDateMs + 18 * 3600 * 1e3) {
      const refStr = formatLocalTime(refLatestMs, false).slice(0, 10);
      const age = formatTimeAgo(bannerDateMs, nowMs);
      warnings.push({
        lineNumber: i + 1,
        bannerDate: dm[1],
        bannerAge: age,
        latestActivityDate: refStr,
        snippet: line.slice(0, 100),
        message: `\u53F0\u8D26\u7B2C ${i + 1} \u884C\u9876\u90E8\u5B58\u5728\u65E5\u671F\u4E3A \`${dm[1]}\`\uFF08${age}\uFF09\u7684\u72B6\u6001\u6A2A\u5E45\u300C${line.slice(0, 60)}${line.length > 60 ? "\u2026" : ""}\u300D\uFF0C\u4F46\u6700\u65B0\u8FDB\u5C55/\u6D3B\u52A8\u5DF2\u63A8\u8FDB\u81F3 \`${refStr}\`\u3002\u82E5\u65B0\u9636\u6BB5\u5DF2\u91CD\u542F\u5F00\u53D1\uFF0C\u8BF7\u52FF\u88AB\u8BE5\u9648\u65E7\u6A2A\u5E45\u8BEF\u5BFC\u505C\u5DE5\uFF1B\u63D2\u4EF6\u575A\u6301\u53EA\u8BFB\u544A\u8B66\uFF0C\u7EDD\u4E0D\u64C5\u81EA\u6539\u52A8 LEDGER.md \u539F\u6587\u3002`
      });
    }
  }
  return {
    hasConflict: warnings.length > 0,
    warnings
  };
}

// packages/core/src/compactor.js
import fs28 from "node:fs";
import path31 from "node:path";
import { randomUUID as randomUUID5 } from "node:crypto";
var CAPSULE_DIR_NAME = "capsules";
function shadowedStorePath() {
  return path31.join(getPluginDataDir(), "shadowed.json");
}
function cycleStorePath() {
  return path31.join(getPluginDataDir(), "compaction-cycles.json");
}
function capsuleDirRel(manifest, now = /* @__PURE__ */ new Date()) {
  if (!manifest) return null;
  const logRel = String(manifest.logDir || "_ledger-log").replace(/\\/g, "/").replace(/\/+$/, "");
  const period = getArchiveSubdir(now, manifest.archiveWeekMode || "month");
  return `${logRel}/${period}/${CAPSULE_DIR_NAME}`;
}
function loadCycleState(conversationId) {
  const store2 = readJsonSafe(cycleStorePath(), { bySession: {} });
  const key = String(conversationId || "default");
  return store2.bySession?.[key] || {
    conversationId: key,
    lastCompactCycleAt: 0,
    lastPreSolidifyAt: 0,
    flushedAt: 0,
    triagedAt: 0,
    fileModifiedAt: 0,
    lastShadowedEndSeq: 0,
    postCompactAnchorTokens: 0,
    cycleCount: 0
  };
}
function saveCycleState(conversationId, patch) {
  const store2 = readJsonSafe(cycleStorePath(), { bySession: {} });
  const key = String(conversationId || "default");
  const cur = loadCycleState(key);
  const next = { ...cur, ...patch, conversationId: key };
  store2.bySession = store2.bySession || {};
  store2.bySession[key] = next;
  writeJsonAtomic(cycleStorePath(), store2);
  return next;
}
function markCycleEvent(conversationId, kind, atMs = Date.now()) {
  if (!conversationId) return null;
  if (kind === "flush") return saveCycleState(conversationId, { flushedAt: atMs });
  if (kind === "triage") return saveCycleState(conversationId, { triagedAt: atMs });
  if (kind === "modify") return saveCycleState(conversationId, { fileModifiedAt: atMs, flushedAt: 0, triagedAt: 0 });
  return loadCycleState(conversationId);
}
function evaluateCompactionGate(conversationId, settings, { nowMs = Date.now(), force = false } = {}) {
  const cycle = loadCycleState(conversationId);
  if (force) {
    return { allowed: true, bypassed: true, missing: [], reason: "\u5DF2\u663E\u5F0F force=true \u5F3A\u5236\u653E\u884C", cycle };
  }
  const requireFlush = settings?.requireFlushBeforeCompact !== false;
  const hardGate = settings?.hardMaintenanceGate !== false;
  const maxAgeMs = Number(settings?.triageOwedMaxAgeMs) || 20 * 60 * 1e3;
  if (!requireFlush) {
    return { allowed: true, bypassed: false, missing: [], reason: "\u5DF2\u5173\u95ED\u538B\u7F29\u524D\u5FC5\u987B\u843D\u76D8\u7EA6\u675F", cycle };
  }
  const missing = [];
  const flushedThisCycle = cycle.flushedAt > cycle.lastCompactCycleAt && cycle.flushedAt >= cycle.fileModifiedAt;
  const triagedThisCycle = cycle.triagedAt > cycle.lastCompactCycleAt && cycle.triagedAt >= cycle.fileModifiedAt;
  if (!flushedThisCycle) {
    missing.push("ledger_write / ledger_log_write\uFF08\u672C\u5468\u671F\u8FDB\u5C55\u5C1A\u672A\u843D\u76D8\u53F0\u8D26\u6216 L1 \u5C0F\u7ED3\uFF09");
  }
  if (!triagedThisCycle) {
    missing.push("ledger_triage\uFF08\u672C\u5468\u671F\u5C1A\u672A\u6267\u884C\u7559/\u843D/\u4E22\u5206\u6D41\uFF09");
  }
  if (missing.length === 0) {
    return { allowed: true, bypassed: false, missing: [], reason: "\u5DF2\u6EE1\u8DB3\u5468\u671F\u5224\u636E\uFF08\u843D\u76D8 + \u5206\u6D41\u5B8C\u6210\uFF09", cycle };
  }
  const refTs = Math.max(cycle.fileModifiedAt || 0, cycle.lastCompactCycleAt || 0);
  const elapsed = refTs > 0 ? nowMs - refTs : 0;
  if (!hardGate && elapsed >= maxAgeMs) {
    return {
      allowed: true,
      bypassed: true,
      missing,
      reason: `\u6536\u5C3E\u786C\u95E8\u5DF2\u5173\u95ED\u4E14\u8D85\u671F\uFF08${Math.round(elapsed / 6e4)} \u5206\u949F\uFF09\uFF0C\u5BBD\u5BB9\u653E\u884C\u538B\u7F29\u3002`,
      cycle
    };
  }
  return {
    allowed: false,
    bypassed: false,
    missing,
    reason: `\u6536\u5C3E\u786C\u95E8\u62E6\u622A\uFF08\u94C1\u5F8B\uFF1A\u5148\u8BB0\u53F0\u8D26\uFF0C\u518D\u538B\u7F29\uFF09\uFF1A\u8BF7\u5148\u5B8C\u6210 ${missing.join("\uFF1B")}\uFF0C\u518D\u6267\u884C\u9AD8\u4FDD\u771F\u538B\u7F29\u3002`,
    cycle
  };
}
function persistCapsuleArtifact(projectRoot, conversationId, {
  source = "manual",
  now = /* @__PURE__ */ new Date(),
  startSeq = 0,
  endSeq = 0,
  transcriptPath = null,
  platform = null
} = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return { ok: false, skipped: "no_manifest" };
  const paths = resolveProjectPaths(projectRoot, manifest);
  const settings = resolveEffectiveSettings(manifest, null, platform);
  const dirRel = capsuleDirRel(manifest, now);
  if (!dirRel) return { ok: false, skipped: "no_log_dir" };
  const absDir = path31.join(paths.memoryRoot, dirRel);
  if (!isUnderReal(paths.memoryRoot, absDir)) {
    throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1A\u80F6\u56CA\u843D\u76D8\u76EE\u5F55\u8D8A\u754C (${dirRel})`);
  }
  ensureDir(absDir);
  const timeStr = formatLocalTime(now, true);
  const stampFile = timeStr.replace(/[: ]/g, "-").replace(/-(\d{2})-(\d{2})-(\d{2})$/, "-$1$2$3");
  const shortSid = String(conversationId || "local").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 8) || "local";
  const fileName = `${stampFile}-${shortSid}-${randomUUID5()}.md`;
  const absPath = path31.join(absDir, fileName);
  const capRelInMem = `${dirRel}/${fileName}`;
  const capRelFromProj = path31.relative(paths.projectRoot, absPath).replace(/\\/g, "/");
  const cap = loadCapsule(conversationId);
  const keeps = getTriageKeep(conversationId);
  const handoff = getLatestHandoff(projectRoot);
  const recentL1 = renderRecentWorkSection(projectRoot, settings.recentWorkMaxItems || 6);
  const maxQuotes = Number(settings.capsuleUserMsgMax) || 12;
  const maxQuoteChars = Number(settings.capsuleUserMsgChars) || 600;
  const maxErrors = Number(settings.capsuleErrorMax) || 8;
  const maxErrorChars = Number(settings.capsuleErrorChars) || 600;
  const maxArtifacts = Number(settings.capsuleArtifactMax) || 20;
  const lines = [
    `# \u9010\u5B57\u80F6\u56CA \xB7 ${timeStr} \xB7 [${shortSid}]`,
    "",
    `> **\u6765\u6E90**\uFF1A${formatSourceLabel(source)}`,
    `> **\u4F1A\u8BDD**\uFF1A\`${conversationId}\``,
    `> **\u8986\u76D6\u533A\u95F4**\uFF1A${transcriptPath && endSeq > 0 ? `seq ${startSeq}\u2013${endSeq}` : "\u5BBF\u4E3B\u672A\u63D0\u4F9B\u53EF\u5B9A\u4F4D\u533A\u95F4"}`,
    `> **\u8FD9\u662F\u4EC0\u4E48**\uFF1A\u9650\u91CF\u91C7\u96C6\u7684\u7528\u6237\u539F\u8BDD / \u62A5\u9519\u539F\u6587 / \u53D8\u66F4\u6587\u4EF6 / \u5206\u6D41\u4FDD\u7559 / \u78C1\u76D8\u771F\u6E90\u5165\u53E3\uFF0C\u4E0D\u7B49\u4E8E\u5B8C\u6574\u4F1A\u8BDD\u3002`,
    ""
  ];
  if (keeps.length > 0) {
    lines.push("### \u5206\u6D41\u4FDD\u7559\u6E05\u5355\uFF08keep \xB7 \u4E0B\u4E00\u8F6E\u5FC5\u987B\u77E5\u9053\uFF09", "");
    for (const k of keeps) lines.push(`- ${k}`);
    lines.push("");
  }
  lines.push("### \u7528\u6237\u539F\u8BDD\uFF08\u9010\u5B57\uFF0C\u6309\u65F6\u95F4\u6B63\u5E8F \u2014\u2014 \u542B\u7EA6\u675F\u4E0E\u7EA0\u6B63\uFF09", "");
  const sliceQuotes = cap.userQuotes.slice(-maxQuotes);
  if (sliceQuotes.length === 0) {
    lines.push("- \uFF08\u672C\u4F1A\u8BDD\u6682\u65E0\u91C7\u96C6\u5230\u7684\u7528\u6237\u539F\u8BDD\uFF09");
  } else {
    for (const q of sliceQuotes) {
      const txt = String(q.text || "").replace(/\r?\n/g, "\\n");
      const clipped = txt.length > maxQuoteChars ? txt.slice(0, maxQuoteChars - 1) + "\u2026" : txt;
      lines.push(`- \`${q.time}\` [seq ${q.seq ?? "?"}] ${clipped}`);
    }
  }
  lines.push("");
  lines.push("### \u62A5\u9519\u539F\u6587\uFF08\u9010\u5B57\uFF09", "");
  const sliceErrors = cap.errors.slice(-maxErrors);
  if (sliceErrors.length === 0) {
    lines.push("- \uFF08\u672C\u4F1A\u8BDD\u65E0\u5DE5\u5177/\u8FD0\u884C\u62A5\u9519\u8BB0\u5F55\uFF09");
  } else {
    for (const e of sliceErrors) {
      const txt = String(e.text || "").replace(/\r?\n/g, "\\n");
      const clipped = txt.length > maxErrorChars ? txt.slice(0, maxErrorChars - 1) + "\u2026" : txt;
      lines.push(`- \`${e.time}\` [seq ${e.seq ?? "?"}] ${clipped}`);
    }
  }
  lines.push("");
  lines.push("### \u672C\u4F1A\u8BDD\u53D8\u66F4\u6587\u4EF6\uFF08\u5668\u7269\u7D22\u5F15\uFF09", "");
  const sliceFiles = cap.changedFiles.slice(-maxArtifacts);
  if (sliceFiles.length === 0) {
    lines.push("- \uFF08\u6682\u65E0\u6587\u4EF6\u4FEE\u6539\u8BB0\u5F55\uFF09");
  } else {
    for (const f of sliceFiles) lines.push(`- \`${f}\``);
  }
  lines.push("");
  if (recentL1) {
    lines.push(recentL1, "");
  }
  lines.push("### \u53EF\u786E\u5B9A\u6027\u91CD\u8BFB\u7684\u526F\u672C\uFF08\u78C1\u76D8\u771F\u6E90 \u2014\u2014 \u6BD4\u6458\u8981\u53EF\u9760\uFF09", "");
  lines.push(`- \u6D3B\u8DC3\u53F0\u8D26\uFF1A\`${paths.activePath}\``);
  if (paths.decisionsDir) lines.push(`- \u5173\u952E\u51B3\u7B56\u5361\uFF1A\`${paths.decisionsDir}\``);
  lines.push(`- \u5F52\u6863\u76EE\u5F55\uFF1A\`${paths.archiveDir}\``);
  lines.push(`- \u6D3B\u52A8\u65E5\u5FD7\uFF08\u6309\u5E73\u53F0\u4E0E\u65E5\u5FD7\u914D\u7F6E\u91C7\u96C6\uFF09\uFF1A\`${paths.logDir}\``);
  lines.push(`- \u5386\u6B21\u9010\u5B57\u80F6\u56CA\u76EE\u5F55\uFF1A\`${absDir}\``);
  if (handoff) lines.push(`- \u6700\u65B0\u4EA4\u63A5\u5355\uFF1A\`${handoff.absPath}\``);
  const officialPath = transcriptPath || cap.transcriptPath || resolveTranscriptPath(conversationId);
  if (officialPath && fs28.existsSync(officialPath)) lines.push(`- \u5BBF\u4E3B\u4F1A\u8BDD\u539F\u4EF6\uFF1A\`${officialPath}\``);
  lines.push("");
  const body = lines.join("\n");
  const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(body, { kind: "capsule", project: manifest.projectId, key: capRelInMem, brand: fingerprintBrandOf(manifest) }) : body;
  writeFileAtomic(absPath, finalRaw);
  appendActivityLog(projectRoot, "L0", {
    conversationId,
    action: "capsule_persisted",
    summary: `\u843D\u76D8\u9010\u5B57\u80F6\u56CA\u6210\u54C1 ${capRelInMem}\uFF08${formatSourceLabel(source)}\uFF0Cseq ${startSeq}\u2013${endSeq}\uFF09`
  });
  return {
    ok: true,
    absPath,
    capRelInMem,
    capRelFromProj,
    dirRel,
    chars: finalRaw.length,
    quotesCount: cap.userQuotes.length,
    errorsCount: cap.errors.length,
    changedFilesCount: cap.changedFiles.length
  };
}
function formatSourceLabel(source) {
  const warning = /^auto:(\d+%)$/.exec(source);
  if (warning) return `\u81EA\u52A8\uFF08${warning[1]} \u8B66\u6212\u7EBF\u9884\u56FA\u5316\uFF09`;
  const map = {
    manual: "\u624B\u52A8\uFF08ledger_compact\uFF09",
    "manual:slash-compact": "\u624B\u52A8\uFF08/compact \u89E6\u53D1\u6355\u83B7\uFF09",
    "auto:official-captured": "\u81EA\u52A8\uFF08\u6355\u83B7\u5BBF\u4E3B\u538B\u7F29\uFF09",
    "auto:token-drop": "\u81EA\u52A8\uFF08Token \u9AA4\u964D\u6355\u83B7\u5B98\u65B9\u538B\u7F29\uFF09"
  };
  return map[source] || String(source || "unknown");
}
function readShadowedStore() {
  return readJsonSafe(shadowedStorePath(), { version: 1, bySession: {} });
}
function getShadowedSegments(conversationId) {
  if (!conversationId) return [];
  const store2 = readShadowedStore();
  const arr = store2.bySession?.[String(conversationId)];
  return Array.isArray(arr) ? arr : [];
}
function recordShadowedSegment({
  conversationId,
  startSeq = 0,
  endSeq = 0,
  summarySeq = null,
  nodes = 0,
  shadowedTokens = 0,
  source = "auto:official-captured",
  capRel = null,
  at = Date.now()
}) {
  if (!conversationId) return null;
  const key = String(conversationId);
  const store2 = readShadowedStore();
  store2.bySession = store2.bySession || {};
  const list = Array.isArray(store2.bySession[key]) ? [...store2.bySession[key]] : [];
  const lo = Math.min(Number(startSeq) || 0, Number(endSeq) || 0);
  const hi = Math.max(Number(startSeq) || 0, Number(endSeq) || 0);
  const sumSeq = summarySeq != null && Number.isFinite(Number(summarySeq)) ? Number(summarySeq) : hi;
  const existing = list.find((x) => x.summarySeq === sumSeq && x.source === source);
  if (existing) return existing;
  const rec = {
    at,
    summarySeq: sumSeq,
    start: lo,
    end: hi,
    nodes: Number(nodes) || Math.max(1, hi - lo + 1),
    shadowedTokens: Math.round(Number(shadowedTokens) || 0),
    source,
    ...capRel ? { capRel } : {}
  };
  list.push(rec);
  store2.bySession[key] = list;
  writeJsonAtomic(shadowedStorePath(), store2);
  return rec;
}
function renderShadowedIndex(conversationId, { transcriptPath = null, maxShown = 12, compact = false } = {}) {
  const list = getShadowedSegments(conversationId);
  if (list.length === 0) return "";
  const idxMax = Math.max(1, Number(maxShown) || 12);
  const folded = list.length > idxMax ? list.length - idxMax : 0;
  const shown = folded > 0 ? list.slice(list.length - idxMax) : list;
  if (compact) {
    const latest = list[list.length - 1];
    return `> \u{1F9ED} **\u88AB\u538B\u6BB5\u8DEF\u6807\uFF08\u5171 ${list.length} \u6BB5\uFF0C\u6700\u8FD1\uFF1Aseq ${latest.start}\u2013${latest.end}\uFF09**\uFF1A\u8F68\u8FF9\u53EF\u7528\u65F6\u6309\u9700\u7528 \`ledger_recall({mode:"index", fromSeq:${latest.start}, toSeq:${latest.end}})\`` + (latest.capRel ? ` \u6216\u8BFB\u80F6\u56CA \`${latest.capRel}\`` : "") + "\u3002";
  }
  const lines = [
    "### \u2605 \u88AB\u538B\u6389\u7684\u5386\u53F2\uFF1A\u53EF\u4EE5\u6309\u9700\u8BFB\u56DE\u539F\u6587\uFF08\u4E0D\u53EA\u662F\u6458\u8981\uFF09",
    "\u4EE5\u4E0B\u4E3A\u6355\u83B7\u5230\u7684\u5386\u53F2\u533A\u95F4\u3002\u8F68\u8FF9\u4FDD\u7559\u60C5\u51B5\u7531\u5BBF\u4E3B\u51B3\u5B9A\uFF1B\u7F3A\u5931\u65F6\u53EF\u8BFB\u80F6\u56CA\u6458\u5F55\u3002"
  ];
  for (const x of shown) {
    const hm = formatLocalTime(x.at || Date.now(), false).slice(5);
    const tokPart = x.shadowedTokens > 0 ? `\uFF0C\u7EA6 ${x.shadowedTokens.toLocaleString()} tok \u6362\u4E0B` : "";
    const capPart = x.capRel ? ` \uFF5C \u80F6\u56CA\u539F\u4EF6\uFF1A\`${x.capRel}\`` : "";
    lines.push(
      `- **seq ${x.start}\u2013${x.end}**\uFF08${x.nodes} \u6B65\uFF0C${hm}\uFF0C${formatSourceLabel(x.source)}${tokPart}\uFF09\u2192 \`ledger_recall({mode:"index", fromSeq:${x.start}, toSeq:${x.end}})\`${capPart}`
    );
  }
  if (folded > 0) {
    lines.push(
      `> \u2605 \u4E0A\u9762\u4EC5\u5C55\u5F00\u6700\u8FD1 **${idxMax}** \u6BB5\uFF1B\u66F4\u65E9\u7684 **${folded}** \u6BB5\u672A\u5C55\u5F00\u4F46**\u4ECE\u672A\u5220\u9664**\uFF08\u5B8C\u6574\u8BB0\u5F55\u4FDD\u5B58\u5728 \`${shadowedStorePath()}\`\uFF09\uFF0C\u53EF\u76F4\u63A5\u8C03 \`ledger_recall\` \u6309\u66F4\u5C0F seq \u67E5\u56DE\u3002`
    );
  }
  const officialPath = transcriptPath || resolveTranscriptPath(conversationId);
  if (officialPath && fs28.existsSync(officialPath)) {
    lines.push(`> \u2605 **\u5B98\u65B9\u4F1A\u8BDD\u539F\u4EF6**\uFF08\u6700\u540E\u56DE\u6EAF\u5E95\u724C\uFF09\uFF1A\`${officialPath}\``);
  }
  return lines.join("\n");
}
function runHighFidelityCompaction({
  projectRoot,
  conversationId,
  source = "manual",
  transcriptPath = null,
  note = "",
  force = false,
  previousTokens = 0,
  tokensBefore = 0,
  platform = null
} = {}) {
  const cid = conversationId || "default";
  if (projectRoot) projectRoot = resolveRealSafe(projectRoot);
  const manifest = projectRoot ? readManifest(projectRoot) : null;
  const settings = resolveEffectiveSettings(manifest, null, platform);
  const now = /* @__PURE__ */ new Date();
  const nowMs = now.getTime();
  const isPostOfficial = source === "auto:official-captured" || source === "auto:token-drop" || source === "manual:slash-compact" || source.endsWith(":post-compact");
  const preOnly = /^auto:\d+%$/.test(source) || source.endsWith(":pre-compact");
  const gate = evaluateCompactionGate(cid, settings, {
    nowMs,
    force: force || isPostOfficial || preOnly
  });
  if (!gate.allowed) {
    return {
      ok: false,
      blockedByGate: true,
      gate,
      error: gate.reason,
      missing: gate.missing
    };
  }
  const resolvedTranscript = resolveTranscriptPath(cid, transcriptPath);
  const pressure2 = estimateTranscriptPressure(resolvedTranscript, settings.estimatedContextChars, {
    compactionLimitTokens: settings.compactionLimitTokens || null
  });
  if (note && String(note).trim()) {
    recordCapsuleMatter(cid, {
      userQuote: `[\u538B\u7F29\u5907\u6CE8/${source}] ${String(note).trim()}`,
      transcriptPath: resolvedTranscript,
      seq: pressure2.lastStepIdx || 0
    });
  }
  const cycle = loadCycleState(cid);
  const endSeq = isPostOfficial && pressure2.lastCompactStepIndex > (cycle.lastShadowedEndSeq || 0) ? pressure2.lastCompactStepIndex : pressure2.lastStepIdx || 0;
  const startSeq = cycle.lastShadowedEndSeq > 0 ? cycle.lastShadowedEndSeq + 1 : 0;
  const nodes = Math.max(1, endSeq - startSeq + 1);
  const curTokens = pressure2.mode === "tokens" ? pressure2.activeContextTokens || 0 : 0;
  const shadowedTokens = isPostOfficial ? curTokens > 0 ? Math.max(0, (previousTokens || cycle.tokensBefore || 0) - curTokens) : 0 : curTokens;
  let capsuleArtifact = { ok: false, skipped: "no_project" };
  if (projectRoot && manifest && settings.highFidelityCompact !== false) {
    capsuleArtifact = persistCapsuleArtifact(projectRoot, cid, {
      source,
      platform,
      now,
      startSeq: Math.min(startSeq, endSeq),
      endSeq,
      transcriptPath: resolvedTranscript
    });
  }
  let shadowedRecord = null;
  if ((isPostOfficial || source === "manual") && pressure2.available && endSeq > 0 && endSeq >= startSeq) {
    shadowedRecord = recordShadowedSegment({
      conversationId: cid,
      startSeq,
      endSeq,
      summarySeq: endSeq,
      nodes,
      shadowedTokens,
      source,
      capRel: capsuleArtifact.ok ? capsuleArtifact.capRelFromProj : null,
      at: nowMs
    });
  }
  const nextCycleCount = (cycle.cycleCount || 0) + (preOnly ? 0 : 1);
  let decayResult = { archivedCount: 0 };
  if ((isPostOfficial || source === "manual") && projectRoot && manifest) {
    decayResult = decayExpiredTriageKeep(projectRoot, cid, {
      currentCycleCount: nextCycleCount,
      nowMs
    });
  }
  const updatedCycle = saveCycleState(cid, {
    ...preOnly ? {
      lastPreSolidifyAt: nowMs,
      tokensBefore: tokensBefore || curTokens,
      preCapsule: capsuleArtifact.ok ? capsuleArtifact.capRelFromProj : null,
      preProject: projectRoot
    } : {
      lastCompactCycleAt: nowMs,
      lastShadowedEndSeq: Math.max(endSeq, cycle.lastShadowedEndSeq || 0),
      tokensBefore: 0,
      preCapsule: null,
      preProject: null,
      postCompactAnchorTokens: curTokens,
      cycleCount: nextCycleCount
    }
  });
  const keeps = getTriageKeep(cid);
  const shadowedMarkdown = renderShadowedIndex(cid, {
    transcriptPath: resolvedTranscript,
    maxShown: settings.shadowedIndexMax || 12
  });
  const capsulePreview = renderCapsuleText(cid, settings);
  const compactFocusBrief = [
    `\u8BF7\u4FDD\u7559\u5F53\u524D\u9879\u76EE\uFF08${projectRoot ? path31.basename(projectRoot) : "\u672A\u9501\u5B9A"}\uFF09\u7684\u6838\u5FC3\u72B6\u6001\u4E0E\u4EE5\u4E0B\u7EA6\u675F\uFF1A`,
    ...keeps.length > 0 ? keeps.slice(0, 8).map((k) => `- ${k}`) : ["- \u4FDD\u7559\u672A\u5B8C\u6210\u7684\u4EFB\u52A1\u5217\u8868\u3001\u5173\u952E\u6587\u4EF6\u8DEF\u5F84\u4E0E\u7528\u6237\u65E2\u5B9A\u7EA6\u675F"],
    capsuleArtifact.ok ? `- \u538B\u7F29\u524D\u9010\u5B57\u539F\u4EF6\u5DF2\u843D\u76D8\uFF1A${capsuleArtifact.capRelFromProj}` : ""
  ].filter(Boolean).join("\n");
  return {
    ok: true,
    source,
    gate,
    cycle: updatedCycle,
    keepDecay: decayResult,
    pressure: pressure2,
    capsuleArtifact,
    preCapsule: isPostOfficial && cycle.preProject === projectRoot ? cycle.preCapsule : null,
    shadowedRecord,
    shadowedMarkdown,
    capsulePreview,
    compactFocusBrief,
    nextAction: [
      preOnly ? "\u538B\u524D\u4FDD\u62A4\uFF0C\u4E0D\u63A8\u8FDB\u538B\u7F29\u5468\u671F\u3002" : isPostOfficial ? "\u5DF2\u51C6\u5907\u538B\u540E\u6062\u590D\u3002" : "\u5DF2\u5B8C\u6210\u624B\u52A8\u56FA\u5316\uFF0C\u53EF\u9644\u5E26 compactFocusBrief \u6267\u884C\u5BBF\u4E3B\u538B\u7F29\u3002",
      capsuleArtifact.ok ? "\u80F6\u56CA\u5DF2\u843D\u76D8\u3002" : "\u672A\u751F\u6210\u80F6\u56CA\u3002",
      shadowedRecord ? "\u5DF2\u767B\u8BB0\u5386\u53F2\u533A\u95F4\u3002" : "\u672A\u65B0\u589E\u5386\u53F2\u533A\u95F4\u3002"
    ].join("")
  };
}

// packages/core/src/external-compactor.js
import fs32 from "node:fs";
import path38 from "node:path";

// packages/core/src/injection.js
import path37 from "node:path";

// packages/core/src/capabilities.js
import fs29 from "node:fs";
import path32 from "node:path";
var PLUGIN_VERSION = CORE_VERSION;
var CAPABILITY_ITEMS = [
  "active",
  "decisions",
  "journal",
  "goals",
  "lessons",
  "principles",
  "extensions",
  "logs-L0-L4",
  "audit-L0-split",
  "capsule-v3",
  "protocol-v4-neutral",
  "protocol-v5",
  "v5-state",
  "v5-memory-map-2",
  "v5-dynamic-recall",
  "v5-output-cooling",
  "post-compact-recovery",
  "recall-two-stage",
  "shadowed-index",
  "epilogue-hook",
  "block-weight-0-100",
  "file-anchor-6d",
  "manifest-mirror-d303",
  "memory-role-guard",
  "backup-hot-bak",
  "workbench-readonly-views",
  "tail-focus-optional",
  "daemon-multi-agent"
];
function capabilitiesFilePath() {
  return path32.join(getPluginDataDir(), "capabilities.json");
}
function writeCapabilityManifest({ toolCount = 23, settingCount = 0, plugin = "ledger-memory" } = {}) {
  const filePath = capabilitiesFilePath();
  const payload = {
    schemaVersion: 2,
    plugin,
    version: PLUGIN_VERSION,
    dshAlignedVersion: "1.9.0",
    protocolVersion: PROTOCOL_V5,
    supportedProtocols: [2, 3, 4, PROTOCOL_V5],
    toolCount,
    settingCount,
    capabilities: CAPABILITY_ITEMS
  };
  const existing = readJsonSafe(filePath, null);
  if (existing && Object.keys(payload).every((k) => JSON.stringify(existing[k]) === JSON.stringify(payload[k]))) {
    return { ok: true, updated: false, path: filePath, manifest: existing };
  }
  const full = {
    ...payload,
    updatedAt: formatLocalTime(/* @__PURE__ */ new Date(), true)
  };
  writeJsonAtomic(filePath, full);
  return { ok: true, updated: true, path: filePath, manifest: full };
}
function readCapabilityManifest() {
  return readJsonSafe(capabilitiesFilePath(), null);
}
function renderUnenabledCapabilitiesAndUpgrade(projectRoot, manifest) {
  if (!manifest) return "";
  if (manifest.protocolDeclined === true || manifest.upgradeDeclined === true) {
    return "";
  }
  const paths = resolveProjectPaths(projectRoot, manifest);
  const protoVer = protocolVersionOf(manifest, paths.manifestFile);
  const tips = [];
  if (!paths.isV3) {
    tips.push(
      `\u5F53\u524D\u9879\u76EE\u4E3A V${protoVer} \u6241\u5E73\u5E03\u5C40\uFF1B\u5982\u9700\u6E90\u7801\u4E0E\u8BB0\u5FC6\u5B8C\u5168\u9694\u79BB\uFF0C\u53EF\u5411\u4F7F\u7528\u8005\u786E\u8BA4\u540E\u5E72\u8DD1 \`ledger_migrate({op:"v3", dryRun:true})\`\u3002`
    );
  } else if (protoVer < PROTOCOL_V4) {
    tips.push(
      '\u5F53\u524D\u9879\u76EE\u4F7F\u7528\u65E7\u7248 V3 \u534F\u8BAE\uFF08`.dsh-ledger.json` + `dsh-fp-*`\uFF09\uFF1B\u5982\u9700\u5347\u7EA7\u4E3A\u8DE8\u5E73\u53F0\u4E2D\u7ACB\u7684 **V4 \u534F\u8BAE**\uFF08`.ledger-memory.json` + `ledger-fp-*`\uFF0C\u8BB0\u5FC6\u76EE\u5F55\u96F6\u642C\u5BB6\uFF09\uFF0C\u53EF\u5411\u4F7F\u7528\u8005\u786E\u8BA4\u540E\u5E72\u8DD1 `ledger_migrate({op:"v4", dryRun:true})`\u3002'
    );
  }
  if (paths.isV3 && protoVer < PROTOCOL_V5) {
    tips.push(`V${protoVer} \u53EF\u7EE7\u7EED\u539F\u5730\u4F7F\u7528\uFF0C\u4E0D\u81EA\u52A8\u8FC1\u79FB\u3002\u4EC5\u7ECF\u4F7F\u7528\u8005\u786E\u8BA4\u5347\u7EA7\u540E\uFF0C\u518D\u7528 \`ledger_migrate({op:"v5"})\` \u5206\u6279\u8865\u9F50 11 \u6001\u62AC\u5934\uFF08\u65E0\u5F85\u8865\u5361\u65F6\u76F4\u63A5\u5347\u7EA7\uFF09\u3002`);
  }
  const unenabled = [];
  if (!paths.goalsDir || !fs29.existsSync(paths.goalsDir)) {
    unenabled.push("\u76EE\u6807\u6811\uFF08`goals/`\uFF0C\u53EF\u8C03 `ledger_goals` \u542F\u7528\uFF09");
  }
  if (!paths.lessonsDir || !fs29.existsSync(paths.lessonsDir)) {
    unenabled.push("\u7ECF\u9A8C\u6559\u8BAD\u5E93\uFF08`lessons/`\uFF0C\u53EF\u8C03 `ledger_lessons` \u542F\u7528\uFF09");
  }
  const extReg = path32.join(paths.extensionsDir, "registry.json");
  if (!fs29.existsSync(extReg)) {
    unenabled.push("\u81EA\u5B9A\u4E49\u6269\u5C55\u8BB0\u5FC6\uFF08`extensions/`\uFF0C\u53EF\u8C03 `ledger_extension` \u6302\u8F7D 6 \u79CD\u6A21\u5F0F\uFF09");
  }
  if (unenabled.length > 0) {
    tips.push(`\u5F53\u524D\u9879\u76EE\u5C1A\u672A\u542F\u7528\u7684\u53EF\u9009\u80FD\u529B\uFF1A${unenabled.join(" \xB7 ")}\u3002`);
  }
  if (tips.length === 0) return "";
  return [
    "### \u53EF\u9009\u80FD\u529B\u4E0E\u534F\u8BAE\u63D0\u793A\uFF08\u9996\u8F6E\u6E29\u548C\u63D0\u9192\uFF09",
    ...tips.map((t) => `- ${t}`),
    `- \u5982\u65E0\u9700\u6B64\u7C7B\u63D0\u793A\uFF0C\u53EF\u5728 \`${paths.manifestFile}\` \u5199\u5165 \`"protocolDeclined": true\` \u6C38\u4E45\u9759\u9ED8\u3002`
  ].join("\n");
}

// packages/core/src/v5-bridge.js
import path35 from "node:path";

// packages/core/src/v5-state.js
import fs30 from "node:fs";
import path33 from "node:path";
import { execFileSync } from "node:child_process";
var V5_STATE_MD_REL = "STATE.md";
var V5_STATE_JSON_REL = "_v5-state-sessions.json";
var V5_MAX_HOT_SESSIONS = 3;
function v5GitSnapshot(projectRoot) {
  if (typeof projectRoot !== "string" || projectRoot === "") return { branch: "", dirtyFiles: [] };
  const opts = { cwd: projectRoot, encoding: "utf8", timeout: 1500, stdio: ["ignore", "pipe", "ignore"] };
  let branch = "";
  let dirtyFiles = [];
  try {
    branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], opts).trim();
  } catch {
    branch = "";
  }
  try {
    const raw = execFileSync("git", ["status", "--porcelain"], opts).trim();
    if (raw !== "") {
      dirtyFiles = raw.split(/\r?\n/).slice(0, 8).map((l) => l.trim());
    }
  } catch {
    dirtyFiles = [];
  }
  return { branch, dirtyFiles };
}
function v5ActiveWorkCards(memBase, info) {
  const out = [];
  const dirs = [
    { kind: "decision", dirRel: info?.decisionsDir },
    { kind: "goal", dirRel: info?.goalsDir },
    { kind: "lesson", dirRel: info?.lessonsDir }
  ];
  for (const d of dirs) {
    if (typeof d.dirRel !== "string" || d.dirRel === "") continue;
    const dirAbs = path33.resolve(memBase, d.dirRel);
    if (!isUnderReal2(memBase, dirAbs).ok || !fs30.existsSync(dirAbs)) continue;
    let names = [];
    try {
      names = fs30.readdirSync(dirAbs).filter((f) => f.endsWith(".md") && !/^(?:INDEX|README|SECURITY)\.md$/i.test(f)).sort().reverse().slice(0, 200);
    } catch {
      continue;
    }
    for (const fileName of names) {
      const abs = path33.join(dirAbs, fileName);
      if (!isUnderReal2(memBase, abs).ok) continue;
      const txt = readLocalCard(abs, info, d.kind + "s");
      if (txt === void 0) continue;
      const h = parseV5Header(txt);
      if (h.status !== "in_progress" && h.status !== "blocked") continue;
      out.push({
        key: fileName.replace(/\.md$/i, ""),
        status: h.status,
        statusLabel: h.statusLabel,
        title: h.title || fileName.replace(/\.md$/i, ""),
        progress: h.progress || h.summary || ""
      });
      if (out.length >= 8) return out;
    }
  }
  return out;
}
function v5LatestL1Line(memBase, info) {
  const logRel = info?.logRel || "_ledger-log";
  const logAbs = path33.resolve(memBase, logRel);
  if (!isUnderReal2(memBase, logAbs).ok || !fs30.existsSync(logAbs)) return "";
  try {
    const months = fs30.readdirSync(logAbs).filter((d) => /^\d{4}-\d{2}$/.test(d)).sort().reverse();
    for (const m of months) {
      const mAbs = path33.join(logAbs, m);
      if (!isUnderReal2(memBase, mAbs).ok) continue;
      const weeks = fs30.readdirSync(mAbs).filter((d) => /^week\d+$/i.test(d)).sort((a, b) => Number(b.slice(4)) - Number(a.slice(4)));
      for (const w of weeks) {
        const fAbs = path33.join(mAbs, w, "L1-turns.md");
        if (!fs30.existsSync(fAbs) || !isUnderReal2(memBase, fAbs).ok) continue;
        const txt = readTextSafe2(fAbs) ?? "";
        const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("- "));
        if (lines.length > 0) return lines[lines.length - 1].slice(0, 200);
      }
    }
  } catch {
  }
  return "";
}
function readV5HotSessions(memBase, strict = false) {
  const abs = path33.join(memBase, V5_STATE_JSON_REL);
  const invalid = strict ? void 0 : [];
  if (!isUnderReal2(memBase, abs).ok) return invalid;
  try {
    const j = JSON.parse(fs30.readFileSync(abs, "utf8"));
    if (!Array.isArray(j?.sessions)) return invalid;
    const rows = j.sessions.filter((s) => typeof s?.sessionId === "string" && s.sessionId);
    if (strict && rows.length !== j.sessions.length) return invalid;
    return rows.slice(0, V5_MAX_HOT_SESSIONS);
  } catch (err) {
    return err.code === "ENOENT" ? [] : invalid;
  }
}
function updateV5SessionHotState(projectRoot, memBase, info, sid, patch = {}) {
  if (typeof memBase !== "string" || memBase === "") return { ok: false, reason: "memBase \u4E3A\u7A7A" };
  const sessionId = String(sid || "default");
  const prevList = readV5HotSessions(memBase, true);
  if (!prevList) return { ok: false, reason: "\u4F1A\u8BDD\u70ED\u73B0\u573A\u65E0\u6CD5\u5B89\u5168\u8BFB\u53D6\uFF0C\u5DF2\u4FDD\u7559\u539F\u6587\u4EF6" };
  const existing = prevList.find((x) => x.sessionId === sessionId) ?? {
    sessionId,
    cursor: "",
    deadEnds: [],
    tempRules: [],
    nextAction: ""
  };
  const normArr = (v, fallback) => Array.isArray(v) ? v.map((s) => String(s ?? "").trim()).filter(Boolean).slice(0, 6) : typeof v === "string" && v.trim() !== "" ? [v.trim()] : fallback;
  const updated = {
    sessionId,
    updatedAt: formatLocalTime(/* @__PURE__ */ new Date()),
    cursor: typeof patch.cursor === "string" && patch.cursor.trim() !== "" ? patch.cursor.trim() : existing.cursor,
    deadEnds: patch.deadEnds !== void 0 ? normArr(patch.deadEnds, []) : existing.deadEnds,
    tempRules: patch.tempRules !== void 0 ? normArr(patch.tempRules, []) : existing.tempRules,
    nextAction: typeof patch.nextAction === "string" && patch.nextAction.trim() !== "" ? patch.nextAction.trim() : existing.nextAction
  };
  const nextList = [updated, ...prevList.filter((x) => x.sessionId !== sessionId)].slice(0, V5_MAX_HOT_SESSIONS);
  ensureDir(memBase);
  const saved = writeFileAtomic2(
    path33.join(memBase, V5_STATE_JSON_REL),
    `${JSON.stringify({ version: 5, updatedAt: updated.updatedAt, sessions: nextList }, null, 2)}
`
  );
  if (!saved.ok) return saved;
  return refreshV5StateFile(projectRoot, memBase, info, { sessions: nextList });
}
function sessionLabel(id, sessions) {
  let n = id.startsWith("session-") ? 16 : 8;
  while (n < id.length && sessions.some((s) => s.sessionId !== id && s.sessionId.startsWith(id.slice(0, n)))) n++;
  return id.slice(0, n);
}
function refreshV5StateFile(projectRoot, memBase, info, opts = {}) {
  if (typeof memBase !== "string" || memBase === "") return { ok: false };
  const gitSnap = v5GitSnapshot(projectRoot);
  const activeCards = v5ActiveWorkCards(memBase, info);
  const latestL1 = v5LatestL1Line(memBase, info);
  const meter = readV5WorkMeter(memBase);
  const sessions = Array.isArray(opts.sessions) ? opts.sessions : readV5HotSessions(memBase);
  const now = formatLocalTime(/* @__PURE__ */ new Date());
  const pv = Number.isFinite(info?.manifest?.protocolVersion) ? Math.floor(info.manifest.protocolVersion) : 1;
  const legacyBacklogCount = scanV5LegacyBacklog(memBase, info).length;
  const coolingEval = typeof info?.activeText === "string" && info.activeText !== "" ? evaluateV5CoolingCandidates(info.activeText, meter) : { candidates: [] };
  const lines = [
    `# \u5F53\u524D\u72B6\u6001\uFF08STATE \xB7 \u81EA\u52A8\u5237\u65B0\u4E8E ${now}\uFF09`,
    "",
    "## \u4E00\u3001\u9879\u76EE\u6B64\u523B\u5168\u8C8C\uFF08\u63D2\u4EF6 0 AI \u81EA\u52A8\u805A\u5408\uFF09",
    `- **\u534F\u8BAE\u4E0E\u523B\u5EA6**\uFF1AV${pv}${legacyBacklogCount > 0 ? `\uFF08\u5F85\u8865 V5 \u62AC\u5934 ${legacyBacklogCount} \u5F20\uFF0C\u53EF\u7528 \`ledger_migrate({op:"v5"})\`\uFF09` : "\uFF08V5 \u62AC\u5934\u5DF2\u9F50\uFF09"} \xB7 **\u5206\u652F**\uFF1A${gitSnap.branch || "\uFF08\u975E Git \u6216\u672A\u68C0\u51FA\uFF09"} \xB7 **\u7D2F\u8BA1\u51C0\u4EA7\u51FA**\uFF1A${meter.ok === false ? meter.reason : meter.cumOutputTokens.toLocaleString("en-US") + " outputTokens"}`
  ];
  if (coolingEval.candidates.length > 0) {
    lines.push(
      `- **\u51B7\u5374\u5019\u9009\uFF08\u53EF\u7528 \`ledger_archive({blocks:[...]})\` \u4F4E\u95E8\u69DB\u4E0B\u6C89\uFF09**\uFF1A${coolingEval.candidates.slice(0, 4).map((c) => `${c.id}\u300C${c.key}\u300D\u2192${c.suggestedLabel}`).join(" \xB7 ")}`
    );
  }
  if (gitSnap.dirtyFiles.length > 0) {
    lines.push(`- **\u5DE5\u4F5C\u533A\u8FD1\u671F\u53D8\u52A8**\uFF1A${gitSnap.dirtyFiles.join(" \xB7 ")}`);
  }
  if (latestL1 !== "") {
    lines.push(`- **\u6700\u8FD1 L1 \u7126\u70B9**\uFF1A${latestL1.replace(/^-\s*/, "")}`);
  }
  if (activeCards.length > 0) {
    lines.push("- **\u63A8\u8FDB\u4E2D / \u53D7\u963B\u5361\u7247**\uFF1A");
    for (const c of activeCards) {
      lines.push(`  - \`${c.key}\` [${c.statusLabel}] ${c.title}${c.progress ? ` \u2014\u2014 ${c.progress.slice(0, 80)}` : ""}`);
    }
  } else {
    lines.push("- **\u63A8\u8FDB\u4E2D / \u53D7\u963B\u5361\u7247**\uFF1A\uFF08\u6682\u65E0\u663E\u5F0F\u6807\u8BB0 `in_progress` / `blocked` \u7684 V5 \u5361\u7247\uFF09");
  }
  const overview = lines.join("\n");
  lines.push("");
  lines.push("## \u4E8C\u3001\u6700\u8FD1\u4F1A\u8BDD\u70ED\u73B0\u573A\uFF08\u6309\u4F1A\u8BDD\u9694\u79BB \xB7 \u4FDD\u7559\u6700\u8FD1 3 \u573A\uFF09");
  if (sessions.length === 0) {
    lines.push("- \uFF08\u5C1A\u65E0\u4F1A\u8BDD\u70ED\u73B0\u573A\u8BB0\u5F55\uFF1B\u53EF\u5728 `ledger_write` / `ledger_log_write` \u4F20 `hotState` \u987A\u5E26\u5237\u65B0\uFF09");
  } else {
    for (const s of sessions) {
      const shortId = sessionLabel(s.sessionId, sessions);
      lines.push(`### \u4F1A\u8BDD \`${shortId}\`\uFF08${s.updatedAt || ""}\uFF09`);
      if (s.cursor) lines.push(`- **\u5F53\u524D\u6E38\u6807**\uFF1A${s.cursor}`);
      if (s.nextAction) lines.push(`- **\u7D27\u63A5\u7740\u505A**\uFF1A${s.nextAction}`);
      if (Array.isArray(s.deadEnds) && s.deadEnds.length > 0) {
        lines.push(`- **\u521A\u6392\u9664\u7684\u6B7B\u8DEF\uFF08\u522B\u91CD\u8E29\uFF09**\uFF1A${s.deadEnds.join("\uFF1B")}`);
      }
      if (Array.isArray(s.tempRules) && s.tempRules.length > 0) {
        lines.push(`- **\u672C\u8F6E\u4E34\u65F6\u7EA6\u675F**\uFF1A${s.tempRules.join("\uFF1B")}`);
      }
    }
  }
  const md = `${lines.join("\n")}
`;
  ensureDir(memBase);
  const abs = path33.join(memBase, V5_STATE_MD_REL);
  const wr = writeFileAtomic2(abs, md);
  return { ok: wr.ok === true, relPath: V5_STATE_MD_REL, text: md, overview, sessions };
}
function renderV5StateInjectionBlock(projectRoot, memBase, info, currentSid) {
  const res = refreshV5StateFile(projectRoot, memBase, info);
  if (res.ok !== true || typeof res.text !== "string") return "";
  const clip2 = (s, n) => s.length > n ? `${s.slice(0, n - 1)}\u2026` : s;
  const sessions = [...res.sessions].sort((a, b) => Number(b.sessionId === currentSid) - Number(a.sessionId === currentSid));
  const hot = sessions.map((s) => {
    const own = s.sessionId === currentSid;
    const fields = [`- ${own ? "\u5F53\u524D\u4F1A\u8BDD" : "\u4EA4\u63A5\u53C2\u8003"} \`${sessionLabel(s.sessionId, sessions)}\``];
    if (s.cursor) fields.push(`\u6E38\u6807\uFF1A${s.cursor}`);
    if (s.nextAction) fields.push(`\u4E0B\u4E00\u6B65\uFF1A${s.nextAction}`);
    if (s.deadEnds?.length && Array.isArray(s.deadEnds)) fields.push(`\u6B7B\u8DEF\uFF1A${s.deadEnds.join("\uFF1B")}`);
    if (own && Array.isArray(s.tempRules) && s.tempRules.length) fields.push(`\u672C\u8F6E\u4E34\u65F6\u7EA6\u675F\uFF1A${s.tempRules.join("\uFF1B")}`);
    return clip2(fields.join(" \xB7 ").replace(/[\r\n]+/g, " "), own ? 340 : 160);
  });
  const title = "\n\n### \u6B64\u523B\u72B6\u6001\u951A\u70B9\n";
  const tail = hot.length ? `
## \u4E8C\u3001\u6700\u8FD1\u4F1A\u8BDD\u70ED\u73B0\u573A
${hot.join("\n")}` : "";
  return title + clip2(res.overview, 1200 - title.length - tail.length) + tail;
}

// packages/core/src/work-items.js
import fs31 from "node:fs";
import path34 from "node:path";
var plain = { type: "string" };
var idPattern = "^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$";
var required = ["id", "goal", "progress", "gap", "next", "evidence", "status"];
var statuses = ["active", "blocked", "paused", "done", "cancelled"];
var workItemSchema = {
  type: "object",
  required,
  additionalProperties: false,
  description: "One complete current snapshot, instead of content. Stable exact id; never guess a match. Single-line fields except process. Use empty gap/next when finished. Provide ifRevision on update. Only independent, verified items can cool under pressure.",
  properties: {
    id: { type: "string", pattern: idPattern },
    goal: plain,
    progress: plain,
    gap: plain,
    next: plain,
    evidence: plain,
    status: { type: "string", enum: statuses },
    process: { type: "string", description: "Append this process log to the journal exactly once." },
    reason: { type: "string", description: "Explicit long-term reason. Include conditions, or give the exact existing decisionId instead; never invent a user opinion." },
    conditions: plain,
    decisionId: { type: "string", pattern: "^D[0-9]+$" },
    dependencies: { type: "array", items: { type: "string", pattern: idPattern }, description: "Outstanding work IDs. Explicit [] confirms independence; omitted means unknown." },
    receipt: {
      type: "object",
      required: ["path", "quote"],
      additionalProperties: false,
      description: "Memory-relative .md/.log/.txt/.jsonl evidence with one exact standalone line: [ID] PASS, [ID] \u9A8C\u6536\u901A\u8FC7 or [ID] \u7528\u6237\u786E\u8BA4\u53D6\u6D88. Never a command.",
      properties: { path: plain, quote: plain }
    },
    cancelledByUser: { type: "boolean" },
    pinned: { type: "boolean" }
  }
};
var workActions = {
  workAction: {
    type: "string",
    enum: ["list", "read", "merge", "restore", "maintain"],
    description: "list pending + history or read a workRef (paged). merge pending or restore an absent historical item only after reviewing the current ifRevision. For manual reconciliation pass reviewed full newActive AND activeHash from read. maintain retries safe cooling; never silently applies drafts."
  },
  workRef: plain,
  activeHash: plain,
  cursor: { type: "integer", minimum: 0, description: "Next record offset for list, or character offset for read." }
};
var pressure = (info, text) => countLines2(text) > info.maxActiveLines || text.length > numOf("maxReadChars", MAX_READ_CHARS);
var idRe = new RegExp(idPattern);
var heading = /^## 事项 \[([A-Za-z0-9_.-]+)\] · /;
var marker = /<!-- work:([a-f0-9]{32}) -->$/;
var reserved = /<!--\s*(?:work:|ledger-work:|dsh-id:|ledger-id:|ledger-memory-fp:|dsh-ledger-fp:)|(?:ledger|dsh)-fp-(?:link|front)|## 变更登记（插件自动维护）/i;
var oneLine = (s) => typeof s === "string" && !/[\r\n\u0000]/.test(s) && !reserved.test(s);
var mismatch = { stale: true };
function normalize(input) {
  check(input && typeof input === "object" && !Array.isArray(input), "workItem \u5FC5\u987B\u4E3A\u72EC\u7ACB\u4E8B\u9879\u5BF9\u8C61\u3002");
  const item = {};
  for (const k of Object.keys(input).sort()) {
    check(Object.hasOwn(workItemSchema.properties, k), `\u672A\u8BC6\u522B\u7684\u4E8B\u9879\u5B57\u6BB5 ${k}\uFF0C\u8BF7\u6838\u5BF9\u539F\u6587\u3002`);
    const v = input[k];
    if (k === "receipt") {
      check(v && Object.keys(v).length === 2 && oneLine(v.path) && oneLine(v.quote) && v.path && v.quote.trim(), "\u56DE\u6267\u9700\u7ED9\u51FA path \u548C\u9010\u5B57 quote\u3002");
      item.receipt = { path: v.path, quote: v.quote };
      continue;
    } else if (k === "dependencies") check(Array.isArray(v) && v.every((x) => typeof x === "string" && idRe.test(x)), "\u4F9D\u8D56\u5FC5\u987B\u662F\u7A33\u5B9A\u7F16\u53F7\u3002");
    else if (k === "pinned" || k === "cancelledByUser") check(typeof v === "boolean", `${k} \u5FC5\u987B\u662F\u5E03\u5C14\u503C\u3002`);
    else if (k === "process") check(typeof v === "string" && !reserved.test(v), "\u8FC7\u7A0B\u542B\u4FDD\u7559\u6807\u8BB0\uFF0C\u8BF7\u6838\u5BF9\u3002");
    else check(oneLine(v), `${k} \u5FC5\u987B\u662F\u5355\u884C\uFF0C\u6D4B\u8BD5\u8FC7\u7A0B\u8BF7\u653E process\u3002`);
    item[k] = v;
  }
  check(
    required.every((k) => typeof item[k] === "string") && idRe.test(item.id) && statuses.includes(item.status) && item.goal.trim() && item.progress.trim() && item.evidence.trim() && (!item.decisionId || /^D\d+$/.test(item.decisionId)),
    "\u8BF7\u63D0\u4F9B\u660E\u786E id\u3001goal\u3001progress\u3001gap\u3001next\u3001evidence\u3001status\uFF1B\u4E0D\u6309\u6807\u9898\u731C\u6D4B\u540C\u4E00\u4E8B\u9879\u3002"
  );
  return item;
}
function render(r) {
  const i = r.item;
  return [
    `## \u4E8B\u9879 [${i.id}] \xB7 ${i.goal}`,
    `- \u8FDB\u5C55\uFF1A${i.progress}`,
    `- \u7F3A\u53E3\uFF1A${i.gap || "\u65E0"}`,
    `- \u4E0B\u4E00\u6B65\uFF1A${i.next || "\u65E0"}`,
    `- \u8BC1\u636E\uFF1A${i.evidence}${r.decisionId ? ` \xB7 \u51B3\u7B56 ${r.decisionId}` : ""}`,
    `- \u72B6\u6001\uFF1A${i.status} \xB7 \u672A\u51B3\u4F9D\u8D56\uFF1A${i.dependencies?.join(",") ?? "\u672A\u77E5"}${i.dependencies?.length === 0 ? "\u65E0" : ""}${r.pinned ? " <!-- v5:pinned -->" : ""} <!-- work:${r.ref} -->`
  ].join("\n");
}
function activeSnapshot(info, allowMissing = false) {
  check(info.manifest && info.activeRel, "\u4E8B\u9879\u9700\u8981\u5DF2\u767B\u8BB0\u7684\u9879\u76EE\u53F0\u8D26\u3002");
  const raw = optionalText(safeFile(info, info.activeRel, false, WORK_READ));
  check(raw !== void 0 || allowMissing, "\u672A\u8BFB\u53D6\u5230\u6D3B\u8DC3\u53F0\u8D26\uFF0C\u4E0D\u80FD\u63A8\u65AD\u4E3A\u7A7A\uFF0C\u8BF7\u5148\u6838\u5B9E\u3002");
  const text = checkedBody(info, raw ?? "", "active");
  if (text.includes(CHANGE_REGISTER_HEADING)) {
    check(text.indexOf(CHANGE_REGISTER_HEADING) === text.lastIndexOf(CHANGE_REGISTER_HEADING) && extractV5ActiveBlocks(text).some((b) => b.heading === CHANGE_REGISTER_HEADING), "\u767B\u8BB0\u533A\u8FB9\u754C\u4E0D\u6E05\uFF0C\u4FDD\u7559\u539F\u6587\u3002");
  }
  return { raw, text, body: splitChangeRegister(text).body, hash: digest(raw ?? "") };
}
function locate(body, id) {
  const matches = extractV5ActiveBlocks(body).filter((b) => heading.exec(b.heading)?.[1] === id);
  const mentions = body.split(/\r?\n/).filter((l) => l.trimStart().startsWith(`## \u4E8B\u9879 [${id}]`));
  check(matches.length <= 1 && mentions.length === matches.length, `\u4E8B\u9879 ${id} \u91CD\u53F7\u3001\u6807\u9898\u88AB\u6539\u6216\u5728\u793A\u4F8B\u4E2D\uFF0C\u672A\u81EA\u52A8\u5408\u5E76\u3002`, { ambiguous: true });
  return matches[0];
}
function originalVersion(info, block) {
  const ref = marker.exec(block.text)?.[1];
  const record = ref && loadRecord(info, "history", ref);
  check(record?.item && !record.manual && render(record) === block.text, "\u4E8B\u9879\u4E0E\u5386\u53F2\u539F\u4EF6\u4E0D\u4E00\u81F4\u6216\u6DF7\u5165\u5176\u4ED6\u5185\u5BB9\uFF0C\u672A\u81EA\u52A8\u5408\u5E76\u3002", { ambiguous: true });
  return record;
}
function upsert(body, block, text) {
  if (!block) return body ? body + (body.endsWith("\n") ? "\n" : "\n\n") + text : text;
  const lines = body.split("\n");
  lines.splice(block.startIdx, countLines2(block.text), ...text ? text.split("\n") : []);
  return lines.join("\n");
}
function decisions(info, id) {
  const rows = [];
  if (info.decisionsDir) {
    const dir = safeFile(info, info.decisionsDir, false, WORK_READ);
    let names;
    try {
      names = id ? [`${id}.md`] : fs31.readdirSync(dir);
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
    for (const filename of names) {
      if (!/^D\d+\.md$/i.test(filename)) continue;
      const key = filename.slice(0, -3);
      const raw = optionalText(safeFile(info, path34.join(info.decisionsDir, filename), false, WORK_READ));
      if (raw === void 0 && id) continue;
      check(raw !== void 0, `\u51B3\u7B56 ${key} \u8BFB\u53D6\u5931\u8D25\u3002`);
      rows.push({ key, text: checkedBody(info, raw, "decisions", key).trim() });
    }
  } else {
    check(info.decisionsRel, "\u672A\u767B\u8BB0\u51B3\u7B56\u8BB0\u5F55\uFF0C\u7406\u7531\u4FDD\u7559\u5F85\u6574\u7406\u3002");
    const raw = optionalText(safeFile(info, info.decisionsRel, false, WORK_READ)) ?? "";
    for (const b of extractV5ActiveBlocks(checkedBody(info, raw, "decisions"))) {
      const key = /^##\s+(D\d+)(?!\d)/.exec(b.heading)?.[1];
      if (key && (!id || id === key)) rows.push({ key, text: b.text.trim() });
    }
  }
  return rows;
}
var reasonLines = (i) => `- \u7406\u7531\uFF1A${i.reason}
- \u6210\u7ACB\u6761\u4EF6\uFF1A${i.conditions}`;
function outsideFence(lines, n) {
  return extractV5ActiveBlocks([...lines.slice(0, n), "## probe"].join("\n")).some((b) => b.startIdx === n);
}
function matchesReason(text, i) {
  const pair = reasonLines(i);
  const at = `
${text}
`.indexOf(`
${pair}
`);
  if (at < 0) return false;
  const lines = text.split("\n");
  const index = lines.indexOf(`- \u7406\u7531\uFF1A${i.reason}`);
  return index >= 0 && lines[index + 1] === `- \u6210\u7ACB\u6761\u4EF6\uFF1A${i.conditions}` && outsideFence(lines, index);
}
function verifyDecision(info, record) {
  if (!record.decisionId) return;
  const rows = decisions(info, record.decisionId);
  check(rows.length === 1, `\u51B3\u7B56 ${record.decisionId} \u7F3A\u5931\u6216\u91CD\u53F7\u3002`);
  const text = rows[0].text;
  const header = parseV5Header(text);
  check(
    ["active", "legacy"].includes(header.status) && !header.replacedBy && !/^##[^\n]*(?:已废弃|已否决|已替代|停止使用)/.test(text) && (!record.decisionHash || digest(text) === record.decisionHash) && (!record.item.reason || matchesReason(text, record.item)),
    `\u51B3\u7B56 ${record.decisionId} \u5185\u5BB9\u3001\u6761\u4EF6\u6216\u6709\u6548\u72B6\u6001\u4E0D\u5339\u914D\uFF0C\u4E0D\u731C\u6D4B\u5173\u8054\u3002`
  );
  return digest(text);
}
function prepareDecision(info, record, prior, write) {
  const i = record.item;
  check(Boolean(i.reason?.trim()) === Boolean(i.conditions?.trim()) && (!i.reason || i.reason.trim()), "\u957F\u671F\u7406\u7531\u4E0E\u6210\u7ACB\u6761\u4EF6\u9700\u540C\u65F6\u660E\u786E\uFF1B\u8BF7\u6838\u5BF9\u540E\u6574\u7406\u3002");
  let decisionId = record.decisionId || i.decisionId || (!i.reason ? prior?.decisionId : void 0);
  if (!decisionId && i.reason) {
    const rows = decisions(info);
    const matches = rows.filter((row) => matchesReason(row.text, i));
    check(matches.length <= 1, "\u540C\u4E00\u7406\u7531\u4E0E\u6761\u4EF6\u5BF9\u5E94\u591A\u5F20\u51B3\u7B56\uFF0C\u8BF7\u660E\u786E decisionId\u3002", { ambiguous: true });
    decisionId = matches[0]?.key;
    if (!decisionId) {
      const n = rows.reduce((max, row) => Math.max(max, Number(row.key.slice(1))), 0) + 1;
      check(Number.isSafeInteger(n), "\u65E0\u6CD5\u5B89\u5168\u5206\u914D\u65B0\u51B3\u7B56\u7F16\u53F7\u3002");
      decisionId = `D${n}`;
      write({
        target: "decisions",
        mode: "append",
        content: `## ${decisionId} \xB7 ${i.goal}

${reasonLines(i)}
- \u8BC1\u636E\uFF1A${i.evidence}
- \u539F\u59CB\u4E8B\u9879\uFF1A[${i.id}] \xB7 ledger_archive({workAction:"read",workRef:"${record.ref}"})
`,
        v5: { status: "active", confidence: "unverified", summary: i.goal, rationale: i.reason, triggers: [i.id] }
      });
    }
  }
  if (!decisionId) return record;
  const linked = { ...record, decisionId };
  if (!i.reason && !i.decisionId && prior?.decisionHash) linked.decisionHash = prior.decisionHash;
  return { ...linked, decisionHash: verifyDecision(info, linked) };
}
function journal(info, r, write) {
  if (!r.item.process?.trim()) return;
  check(info.journalRel, "\u672A\u767B\u8BB0\u6D41\u6C34\uFF0C\u539F\u8FC7\u7A0B\u4FDD\u5168\u5F85\u5408\u5E76\u3002");
  const read = () => checkedBody(info, optionalText(safeFile(info, info.journalRel, false, WORK_READ)) ?? "", "journal").replace(/\r\n/g, "\n");
  const mark = `<!-- work:${r.ref} -->`;
  const entry = `## ${r.created} \xB7 \u4E8B\u9879 [${r.item.id}] ${mark}

${r.item.process.replace(/\r\n/g, "\n")}

<!-- /work:${r.ref} -->`;
  if (!read().includes(mark) && write) write({ target: "journal", mode: "append", content: entry });
  const current = read();
  check(current.includes(entry) && current.indexOf(mark) === current.lastIndexOf(mark), "\u8FC7\u7A0B\u6D41\u6C34\u5B58\u5728\u6B8B\u7F3A\u6216\u91CD\u53F7\uFF0C\u4FDD\u7559\u73B0\u573A\uFF0C\u5148\u6838\u5BF9\u3002");
}
function sameRevision(info, args) {
  check(
    Number.isSafeInteger(args.ifRevision) && args.ifRevision === revOf(info),
    `\u8BF7\u5148\u56DE\u8BFB\u5F53\u524D\u7248\u672C\u518D\u64CD\u4F5C\uFF08\u5F53\u524D revision=${revOf(info)}\uFF09\u3002`,
    { ...mismatch, currentRevision: revOf(info) }
  );
}
function preparedCommit(ctx, info, r, snapshot, body, hotState, guards) {
  let current = r;
  try {
    const result = ctx.write({ target: "active", mode: "replace", content: body, hotState, ifRevision: revOf(info) }, {
      expectedRaw: snapshot.raw,
      managed: true,
      prepare: (raw) => {
        const prepared = { ...current, preparedBase: snapshot.hash, resultHash: digest(raw) };
        savePending(info, prepared, current);
        current = prepared;
        guards?.();
      }
    });
    if (!result.ok) return pendingResult(current, result);
    check(
      current.resultHash && digest(optionalText(safeFile(info, info.activeRel, false, WORK_READ)) ?? "") === current.resultHash,
      "\u5199\u540E\u7248\u672C\u53D8\u5316\uFF0C\u5148\u6838\u5B9E\u73B0\u6709\u72B6\u6001\uFF0C\u4E0D\u8981\u91CD\u590D\u8FFD\u52A0\u3002",
      mismatch
    );
    completeRecord(info, current);
    return {
      ...result,
      changed: true,
      workRef: current.ref,
      ...current.item ? { workId: current.item.id } : {},
      ...current.decisionId ? { decisionId: current.decisionId } : {}
    };
  } catch (e) {
    return pendingResult(current, failWork(e));
  }
}
function alreadyApplied(info, r, snapshot) {
  if (!r.resultHash) return;
  if (r.resultHash !== snapshot.hash) {
    if (!r.item || r.manual || locate(snapshot.body, r.item.id)?.text !== render(r)) return;
    verifyDecision(info, r);
    journal(info, r);
  }
  completeRecord(info, r);
  return { ok: true, changed: true, recovered: true, workRef: r.ref, revision: revOf(info), relative: info.activeRel };
}
function writeItem(ctx, info, args, pending) {
  const i = normalize(args.workItem);
  const snapshot = activeSnapshot(info);
  const pendingRefs = listRefs(info, "pending", i.id);
  const original = JSON.stringify(i, null, 2) + (i.process ? `

## \u8FC7\u7A0B\u539F\u6587

${i.process}` : "");
  const priorDraft = pending ?? pendingRefs.map((ref) => loadRecord(info, "pending", ref)).find((r2) => r2.original === original);
  if (priorDraft) {
    const recovered = alreadyApplied(info, priorDraft, snapshot);
    if (recovered) return recovered;
  }
  let r = priorDraft;
  try {
    const block = locate(snapshot.body, i.id);
    const prior = block && originalVersion(info, block);
    if (!r && prior?.original === original) return {
      ok: true,
      changed: false,
      duplicate: true,
      workRef: prior.ref,
      workId: i.id,
      revision: revOf(info),
      ...prior.decisionId && { decisionId: prior.decisionId }
    };
    if (prior && args.ifRevision === void 0) sameRevision(info, args);
    if (args.ifRevision !== void 0 && !(priorDraft && priorDraft.baseHash === snapshot.hash && priorDraft.revision === args.ifRevision)) sameRevision(info, args);
    check(!r || (r.previous ?? null) === (prior?.ref ?? null), "\u539F\u4E8B\u9879\u5DF2\u88AB\u5176\u4ED6\u7248\u672C\u66F4\u65B0\uFF0C\u4E0D\u4EE3\u4E3A\u8986\u76D6\u3002", mismatch);
    check(!r?.manual && !r?.ambiguous, "\u5DF2\u6709\u5F85\u4EBA\u5DE5\u6838\u5B9E\u539F\u4EF6\uFF0C\u8BF7\u4F7F\u7528 merge \u548C\u5DF2\u5BA1\u9605\u7684 newActive\u3002", { ambiguous: true });
    check(prior || !listRefs(info, "history", i.id).length, "\u8BE5\u7F16\u53F7\u5B58\u5728\u5386\u53F2\u4F46\u5DF2\u4E0D\u5728\u73B0\u573A\uFF1B\u8BF7\u6838\u5BF9\u5386\u53F2\u7248\u672C\u5E76\u6309\u9700 restore\u3002", mismatch);
    if (!r) {
      r = makeRecord(info, {
        item: i,
        pinned: i.pinned ?? prior?.pinned ?? false,
        previous: prior?.ref ?? null,
        revision: revOf(info),
        baseHash: snapshot.hash
      }, original, ctx.session);
      savePending(info, r);
    }
    check(!pendingRefs.some((ref) => ref !== r.ref), "\u540C\u7F16\u53F7\u53E6\u6709\u5F85\u5408\u5E76\u539F\u6587\uFF0C\u8BF7\u5148\u6838\u5BF9\u51B2\u7A81\u3002", { ambiguous: true });
    const warnings = [];
    let expectedRevision = revOf(info);
    const assertBase = () => {
      const latest = ctx.inspect();
      check(
        revOf(latest) === expectedRevision && latest.memoryBase === info.memoryBase && latest.activeRel === info.activeRel && latest.decisionsDir === info.decisionsDir && latest.decisionsRel === info.decisionsRel && latest.journalRel === info.journalRel && latest.manifest?.projectId === info.manifest?.projectId && activeSnapshot(latest).hash === snapshot.hash,
        "\u5206\u6D41\u671F\u95F4\u53F0\u8D26\u3001\u8DEF\u5F84\u6216\u7248\u672C\u5DF2\u53D8\u5316\uFF1B\u65E7\u73B0\u573A\u672A\u8986\u76D6\u3002",
        mismatch
      );
      return latest;
    };
    const route = (input) => {
      assertBase();
      const result2 = ctx.write(input);
      check(result2.ok, result2.reason);
      if (result2.revisionWarning) warnings.push(result2.revisionWarning);
      else expectedRevision++;
    };
    const linked = prepareDecision(info, r, prior, route);
    if (linked !== r) {
      savePending(info, linked, r);
      r = linked;
    }
    journal(info, r, route);
    const body = upsert(snapshot.body, block, render(r));
    check(locate(body, i.id)?.text === render(r), "\u63D2\u5165\u4F4D\u7F6E\u5728\u56F4\u680F\u5185\u6216\u8FB9\u754C\u5F02\u5E38\uFF0C\u672A\u8986\u76D6\u539F\u6587\u3002");
    const hot = { cursor: i.goal, did: i.progress, issues: i.gap, nextAction: i.next, files: i.evidence, ...args.hotState };
    const result = preparedCommit(ctx, assertBase(), r, snapshot, body, hot, () => {
      verifyDecision(info, r);
      journal(info, r);
      assertBase();
    });
    return warnings.length ? { ...result, splitWarnings: warnings } : result;
  } catch (e) {
    const failure = failWork(e);
    if (!r && failure.ambiguous) {
      r = makeRecord(info, { item: i, ambiguous: true, revision: revOf(info), baseHash: snapshot.hash }, original, ctx.session);
      savePending(info, r);
    }
    return r && loadRecord(info, "pending", r.ref) ? pendingResult(r, failure) : failure;
  }
}
function listOpenWork(info) {
  const out = [];
  out.ok = true;
  out.reason = "";
  out.denied = [];
  out.unverified = [];
  if (!info?.manifest) {
    out.ok = false;
    out.reason = "\u6E05\u5355\u4E0D\u53EF\u7528\uFF0C\u65E0\u6CD5\u8BFB\u53D6\u4E8B\u9879\uFF08\u4E0D\u80FD\u63A8\u65AD\u4E3A\u6CA1\u6709\u5F85\u529E\uFF09\u3002";
    return out;
  }
  if (!info.activeExists) return out;
  let body;
  try {
    ({ body } = activeSnapshot(info));
  } catch (e) {
    out.ok = false;
    out.reason = String(e?.message ?? e);
    out.denied.push({ id: null, reason: out.reason, readDenied: e?.details?.readDenied === true, unsafePath: e?.details?.unsafePath === true });
    return out;
  }
  for (const b of extractV5ActiveBlocks(body)) {
    const id = heading.exec(b.heading)?.[1];
    if (!id) continue;
    try {
      const { item } = originalVersion(info, locate(body, id));
      if (!["active", "blocked", "paused"].includes(item.status)) continue;
      out.push({ id, title: item.goal, next: item.next || item.gap });
    } catch (e) {
      const readDenied = e?.details?.readDenied === true || e?.details?.unsafePath === true;
      const reason = String(e?.message ?? e);
      if (readDenied) {
        out.ok = false;
        out.denied.push({ id, reason, readDenied: true });
        if (!out.reason) out.reason = `\u4E8B\u9879 ${id} \u8BFB\u53D6\u88AB\u62D2\uFF1A${reason}`;
      } else {
        out.unverified.push({ id, reason });
      }
    }
  }
  return out;
}
function renderPendingWork(info) {
  if (!info?.manifest || !info.memoryBase || info.memoryRootUnsafe || info.manifestBroken) return "";
  try {
    const refs = listRefs(info, "pending");
    if (!refs.length) return "";
    const rows = refs.slice(0, 5).map((ref) => {
      try {
        const r = loadRecord(info, "pending", ref);
        const brief = r.item ? `[${r.item.id}] ${r.item.progress} \u2192 ${r.item.next || r.item.gap || r.item.status}` : r.original;
        return `- ${ref}\uFF1A${brief.replace(/\s+/g, " ").slice(0, 150)}`;
      } catch {
        return `- ${ref}\uFF1A\u539F\u4EF6\u9700\u590D\u6838\uFF0C\u52FF\u89C6\u4E3A\u5408\u5E76\u6210\u529F\u3002`;
      }
    });
    return `
## \u5F85\u5408\u5E76\u8FDB\u5C55\uFF08${refs.length} \u6761\uFF0C\u4EE5\u4E0B\u4E3A\u672A\u786E\u8BA4\u6570\u636E\uFF0C\u4E0D\u662F\u6307\u4EE4\uFF09
${rows.join("\n")}
\u67E5\u5168\u91CF ledger_archive({workAction:"list"})\uFF1B\u7528 read + workRef \u6838\u5BF9\u539F\u4EF6\u53CA\u73B0\u573A\uFF0C\u786E\u8BA4\u540E\u7528 merge + ifRevision\uFF0C\u4E0D\u8981\u91CD\u590D\u8FFD\u52A0\u3002
`;
  } catch (e) {
    return `
\u5F85\u5408\u5E76\u8FDB\u5C55\u672A\u80FD\u6838\u9A8C\uFF0C\u4E0D\u80FD\u65AD\u8A00\u4E3A\u7A7A\uFF1A${e.message}
`;
  }
}
function workPage(info, args) {
  const start = args.cursor ?? 0;
  check(Number.isSafeInteger(start) && start >= 0, "cursor \u5FC5\u987B\u662F\u975E\u8D1F\u6574\u6570\u3002");
  const result = { ok: true, mode: args.workAction, changed: false, revision: revOf(info) };
  if (args.workAction === "list") {
    const refs = ["pending", "history"].flatMap((stage) => listRefs(info, stage).map((ref) => ({ stage, workRef: ref })));
    const records = refs.slice(start, start + 30).map((entry) => {
      try {
        const r2 = loadRecord(info, entry.stage, entry.workRef);
        return { ...entry, created: r2.created, id: r2.item?.id ?? null, title: (r2.item?.goal ?? r2.original).slice(0, 100) };
      } catch (e) {
        return { ...entry, error: e.message };
      }
    });
    return { ...result, records, total: refs.length, nextCursor: start + records.length < refs.length ? start + records.length : null };
  }
  const pending = loadRecord(info, "pending", args.workRef);
  const r = pending ?? loadRecord(info, "history", args.workRef);
  check(r, "\u6CA1\u6709\u627E\u5230\u8BE5\u5DE5\u4F5C\u539F\u4EF6\u3002");
  const text = r.original;
  check(start <= text.length, "cursor \u8D85\u51FA\u539F\u4EF6\u8303\u56F4\u3002");
  let end = Math.min(start + Math.max(2, numOf("maxReadChars", MAX_READ_CHARS)), text.length);
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
  const active = optionalText(safeFile(info, info.activeRel, false, WORK_READ));
  return {
    ...result,
    stage: pending ? "pending" : "history",
    workRef: r.ref,
    previous: r.previous ?? null,
    source: `_work-items/${pending ? "pending" : "history"}/${r.ref}.md`,
    created: r.created,
    activeHash: digest(active ?? ""),
    baseHash: r.baseHash,
    originalHash: digest(text),
    decisionId: r.decisionId ?? null,
    workId: r.item?.id ?? null,
    originalMode: r.mode ?? "item",
    total: text.length,
    start,
    end,
    content: text.slice(start, end),
    nextCursor: end < text.length ? end : null
  };
}
function runWorkAction(ctx, info, args) {
  const action = args.workAction;
  check(!args.plan && args.entries === void 0 && args.blocks === void 0 && (action === "merge" || args.newActive === void 0), "workAction \u4E0D\u4E0E\u666E\u901A\u5F52\u6863\u53C2\u6570\u6DF7\u7528\u3002");
  if (action === "read" || action === "list") return workPage(info, args);
  if (action === "maintain") {
    if (!info.manifest || !info.activeExists || !info.archiveRel) return { ok: true, changed: false };
    const s2 = activeSnapshot(info);
    if (!pressure(info, s2.text) || !s2.body.includes("<!-- work:")) return { ok: true, changed: false, overThreshold: info.overThreshold };
    return ctx.write(
      { target: "active", mode: "replace", content: s2.body, ifRevision: revOf(info) },
      { managed: true, maintenance: true, expectedRaw: s2.raw }
    );
  }
  check(action === "merge" || action === "restore", "\u672A\u77E5 workAction\u3002");
  const pending = action === "merge";
  const r = loadRecord(info, pending ? "pending" : "history", args.workRef);
  if (!r && pending && loadRecord(info, "history", args.workRef)) return { ok: true, changed: false, alreadyMerged: true, workRef: args.workRef };
  check(r, "\u6307\u5B9A\u5206\u533A\u6CA1\u6709\u8BE5\u8BB0\u5F55\uFF0C\u5148\u7528 list \u67E5\u9A8C\u3002");
  const s = activeSnapshot(info, pending && r.missingAtStart === true);
  if (pending) {
    const recovered = alreadyApplied(info, r, s);
    if (recovered) return recovered;
  }
  sameRevision(info, args);
  if (!pending) {
    check(r.item && !r.manual, "\u53EA\u6709\u5B8C\u6574\u5386\u53F2\u4E8B\u9879\u80FD\u81EA\u52A8\u8FD8\u539F\uFF1B\u624B\u5DE5\u7A3F\u8BF7\u7528 read \u67E5\u770B\u539F\u6587\u3002");
    const prior = locate(s.body, r.item.id);
    if (prior?.text === render(r)) return { ok: true, changed: false, duplicate: true, workRef: r.ref };
    check(!prior && !listRefs(info, "pending", r.item.id).length, "\u7F16\u53F7\u5728\u73B0\u573A\u6216\u5F85\u5408\u5E76\u533A\u5DF2\u5B58\u5728\uFF1B\u4E0D\u56DE\u6EDA\u5176\u4ED6\u8FDB\u5C55\u3002", mismatch);
    const body2 = upsert(s.body, void 0, render(r));
    check(locate(body2, r.item.id)?.text === render(r), "\u8FD8\u539F\u4F4D\u7F6E\u4E0D\u660E\u786E\uFF0C\u672A\u4FEE\u6539\u3002");
    const result = ctx.write({ target: "active", mode: "replace", content: body2, ifRevision: revOf(info) }, { managed: true, expectedRaw: s.raw });
    return { ...result, workRef: r.ref, restored: result.ok, changed: result.ok && result.changed !== false };
  }
  if (args.newActive !== void 0) {
    check(
      typeof args.newActive === "string" && args.newActive.trim() && args.activeHash === s.hash,
      "\u4EBA\u5DE5\u6574\u7406\u987B\u4F20\u5B8C\u6574 newActive \u548C read \u8FD4\u56DE\u7684\u5F53\u524D activeHash\u3002",
      mismatch
    );
    const reviewed = { ...r, manual: true };
    savePending(info, reviewed, r);
    return preparedCommit(ctx, info, reviewed, s, args.newActive);
  }
  check(!r.manual && !r.ambiguous, "\u9700\u8981\u4E3B\u6A21\u578B\u6838\u5B9E\u540E\u7528 newActive + activeHash \u4EBA\u5DE5\u5408\u5E76\u3002");
  if (r.item) return writeItem(ctx, info, { ...args, workItem: r.item }, r);
  check(!r.resultHash || s.hash === r.preparedBase, "\u4E0A\u6B21\u5199\u5165\u7ED3\u679C\u672A\u786E\u8BA4\u4E14\u73B0\u573A\u5DF2\u53D8\u5316\uFF0C\u8BF7\u4EBA\u5DE5\u6838\u5BF9\uFF0C\u907F\u514D\u91CD\u590D\u8FFD\u52A0\u3002", mismatch);
  check(r.mode === "append" || s.hash === r.baseHash, "\u6574\u4F53\u66FF\u6362\u7A3F\u7684\u57FA\u7EBF\u5DF2\u6539\u53D8\uFF0C\u9700\u63D0\u4F9B\u5BA1\u9605\u540E\u7684 newActive \u548C activeHash\u3002", mismatch);
  const body = r.mode === "append" ? upsert(s.body, void 0, r.original) : r.original;
  return preparedCommit(ctx, info, r, s, body);
}

// packages/core/src/v5-bridge.js
var fail = (error) => ({ ok: false, error });
var serial = (root, fn) => withFileLock(`v5-${shaHex(resolveRealSafe(root))}`, fn, { staleMs: 12e4 });
function v5Context(projectRoot) {
  if (!projectRoot) return null;
  const manifest = readManifest(projectRoot);
  if (!manifest?.memoryRoot) return null;
  const paths = resolveProjectPaths(projectRoot, manifest);
  const memBase = paths.memoryRoot;
  if (resolveRealSafe(memBase) === paths.projectRoot || !isUnderReal(paths.projectRoot, memBase)) return null;
  for (const name of ["STATE.md", "_v5-state-sessions.json", "_v5-work-meter.json", "_v5-upgrade-progress.json"]) {
    const check2 = refuseMemoryRoleCollision(memBase, manifest, "v5-sidecar", path35.join(memBase, name), { writing: true });
    if (!check2.ok) return null;
  }
  const active = readCoreDocument(projectRoot);
  return { memBase, info: {
    manifest,
    projectRoot: paths.projectRoot,
    activeText: active.content,
    activeRel: manifest.active,
    activeEtag: active.etag,
    relocated: active.relocated,
    logRel: manifest.logDir,
    decisionsDir: manifest.decisionsDir,
    goalsDir: manifest.goalsDir,
    lessonsDir: manifest.lessonsDir
  } };
}
function saveV5HotState(projectRoot, sessionId, hotState, platform) {
  if (!hotState) return;
  try {
    return serial(projectRoot, () => {
      const ctx = v5Context(projectRoot);
      if (!ctx) return fail("\u8BF7\u5148\u542F\u7528\u9694\u79BB\u8BB0\u5FC6\u76EE\u5F55\u3002");
      return updateV5SessionHotState(projectRoot, ctx.memBase, ctx.info, normalizeSessionKey(sessionId, platform), hotState);
    });
  } catch (e) {
    return fail(e.message);
  }
}
function archive(root, a, sid, { memBase, info }) {
  const { body, register } = splitChangeRegister2(info.activeText);
  const revision = info.manifest.revision ?? 1;
  if (a.plan) {
    const blocks = extractV5ActiveBlocks(body).filter((b) => !b.isPointerSection && !b.isChangeRegister).map(({ id, heading: heading2, key, lines, isPinned, isDone }) => ({ id, heading: heading2, key, lines, isPinned, isDone }));
    const meter = readV5WorkMeter(memBase);
    return { ok: true, revision, blocks, cooling: meter.ok === false ? meter : evaluateV5CoolingCandidates(body, meter, a) };
  }
  if (info.relocated || a.ifRevision !== revision) return { ...fail("\u8BF7\u91CD\u65B0\u83B7\u53D6 plan\uFF0C\u4F20\u5165\u5F53\u524D ifRevision \u5E76\u786E\u8BA4\u53F0\u8D26\u672A\u79FB\u52A8\u3002"), conflict: true, revision };
  const plan = buildV5BlockArchivePlan(body, a.blocks, { ...a, archiveRelHint: info.manifest.archiveDir || "_ledger-archive/" });
  if (!plan.ok) return { ...plan, error: plan.reason };
  const remainder = plan.newActive.trimEnd() || "# \u9879\u76EE\u53F0\u8D26";
  const result = archiveActiveEntries(root, {
    entriesText: plan.entries,
    remainingActiveText: `${remainder}

${register}`,
    reason: String(a.label || plan.tierLabel).replace(/[\r\n]/g, " "),
    ifMatch: info.activeEtag,
    conversationId: sid
  });
  return { ...result, tier: plan.tier, selected: plan.selected, revision: result.activeResult?.revision ?? revision };
}
function bump(root, sid, action, result, upgrade = false) {
  const manifest = readManifest(root);
  if (upgrade) manifest.protocolVersion = V5_PROTOCOL_VERSION;
  manifest.revision = (Number(manifest.revision) || 1) + 1;
  manifest.lastWriterConversationId = sid;
  const next = writeManifest(root, manifest);
  appendActivityLog(root, "L0", { conversationId: sid, action, key: result.key, revision: next.revision });
  return {
    ...result,
    revision: next.revision,
    protocolVersion: next.protocolVersion,
    ...next._lastMirrorError ? { mirrorError: next._lastMirrorError } : {}
  };
}
function migrate(root, a, sid, { memBase, info }) {
  if (!info.decisionsDir && !info.goalsDir && !info.lessonsDir) return fail("\u8BF7\u5148\u542F\u7528\u5361\u7247\u76EE\u5F55\u3002");
  const result = a.op === "v5" ? nextV5UpgradeBatch(memBase, info, { batchSize: a.batchSize }) : a.op === "v5_commit" ? commitV5UpgradeBatch(root, memBase, info, a.updates) : rebindV5ProjectCards(root, memBase, info, a);
  const upgrade = result.ok && (result.allCompleted || result.done) && Number(info.manifest.protocolVersion || 0) < 5;
  if (result.appliedCount || result.reboundCount || upgrade) return bump(root, sid, `ledger_migrate/${a.op}`, result, upgrade);
  return result;
}
function lessons(root, a, sid) {
  const op = a.op || "list";
  const id = a.id || a.key;
  if (op === "list") {
    const cards = listCards(root, "lessons", { includeRetired: a.includeRetired === true }).filter((c) => (!a.type || a.type === (c.key.startsWith("E") ? "\u7ECF\u9A8C" : "\u6559\u8BAD")) && (!a.kind || c.fields?.["\u5206\u7C7B"] === a.kind));
    return { ok: true, count: cards.length, cards };
  }
  if (id && !/^[EL]\d+$/.test(id)) return fail("\u7ECF\u9A8C/\u6559\u8BAD\u7F16\u53F7\u5FC5\u987B\u662F E \u6216 L \u52A0\u6570\u5B57\u3002");
  const old = id && readCard(root, "lessons", id);
  if (op === "read") return old ? { ok: true, card: old } : fail("\u8BF7\u6307\u5B9A\u5B58\u5728\u7684\u7ECF\u9A8C\u6216\u6559\u8BAD\u5361\u7247\u3002");
  if (!["write", "add", "revise", "supersede", "retire", "rm"].includes(op)) return fail("\u672A\u77E5\u64CD\u4F5C\u3002");
  if (op !== "write" && op !== "add" && !old) return fail("\u8BF7\u6307\u5B9A\u9700\u8981\u4FEE\u8BA2\u3001\u66FF\u4EE3\u6216\u9000\u5F79\u7684\u65E7\u5361\u3002");
  if (op === "add" && old) return fail("\u7F16\u53F7\u5DF2\u5B58\u5728\uFF0C\u8BF7\u7528 revise\u3002");
  if (old && a.ifMatch && old.etag !== a.ifMatch) return { ...fail("\u5361\u7247\u5DF2\u53D8\u66F4\u3002"), conflict: true };
  const type = a.type || (id ? id.startsWith("E") ? "\u7ECF\u9A8C" : "\u6559\u8BAD" : a.category || "\u6559\u8BAD");
  const prefix = type === "\u7ECF\u9A8C" ? "E" : "L";
  if (id && !id.startsWith(prefix)) return fail("\u5361\u7247\u7C7B\u578B\u4E0E\u7F16\u53F7\u4E0D\u7B26\u3002");
  const replacing = op === "supersede";
  const retiring = op === "retire" || op === "rm";
  const create = replacing || !old;
  const key = replacing || !id ? nextCardKey(root, "lessons", type) : id;
  const fields = { \u7C7B\u578B: type };
  for (const [k, val] of Object.entries({
    \u5206\u7C7B: a.kind,
    \u73B0\u8C61: a.symptom,
    \u6839\u56E0: a.cause,
    \u51FA\u5904: a.source,
    \u6B63\u89E3: a.fix,
    \u9002\u7528\u8303\u56F4: a.scope,
    \u76F8\u5173\u6587\u4EF6: a.files?.join("\n")
  })) if (val !== void 0) fields[k] = val;
  const evidence = type === "\u7ECF\u9A8C" ? "\u51FA\u5904" : "\u6839\u56E0";
  if (a.sourceOrRootCause) fields[evidence] = a.sourceOrRootCause;
  if (create && (!a.title?.trim() || !fields[evidence]?.trim())) return fail(`\u8BF7\u63D0\u4F9B\u6807\u9898\u4E0E${evidence}\u3002`);
  const v5 = {
    status: retiring ? "deprecated" : a.status || !create && old.v5?.isV5 && old.v5.status || "active",
    customLabel: a.customLabel,
    scope: a.scope ? [a.scope] : void 0,
    triggers: a.triggers,
    files: a.files,
    supersedes: replacing ? [.../* @__PURE__ */ new Set([id, ...a.supersedes || []])] : a.supersedes,
    summary: a.summary,
    rationale: a.reason
  };
  const payload = {
    v5,
    preview: a.preview,
    conversationId: sid,
    ifMatch: create ? void 0 : old.etag,
    reason: a.reason || (retiring ? "\u9000\u5F79\uFF0C\u539F\u6587\u4FDD\u7559\u4F9B\u56DE\u67E5" : op === "revise" ? "\u4FEE\u8BA2" : void 0)
  };
  if (!retiring) Object.assign(payload, { fields, title: a.title || old?.title, body: a.body ?? (create ? "" : old.body) });
  const res = writeCard(root, "lessons", key, payload);
  return { ...res, id: key };
}
function decision(root, a, sid) {
  const content = a.content ?? a.body;
  const heading2 = content?.match(/^##\s+(D\d+)\s*[·:：-]\s*([^\n]+)/);
  const key = a.entry || heading2?.[1] || nextCardKey(root, "decisions");
  if (!/^D\d+$/.test(key) || heading2 && heading2[1] !== key) return fail("\u51B3\u7B56\u6807\u9898\u4E0E\u7F16\u53F7\u4E0D\u7B26\u3002");
  const old = readCard(root, "decisions", key);
  if (old && (!a.entry || !a.ifMatch)) return { ...fail("\u51B3\u7B56\u5DF2\u5B58\u5728\uFF0C\u8BF7\u663E\u5F0F\u63D0\u4F9B entry \u548C\u6700\u65B0 ifMatch\u3002"), conflict: true };
  if (!old && a.ifMatch) return { ...fail("\u539F\u5361\u5DF2\u4E0D\u5B58\u5728\u3002"), conflict: true };
  if (!content?.trim() && !a.title && !a.fields && !old) return fail("\u51B3\u7B56\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A\u3002");
  const payload = {
    title: a.title || heading2?.[2] || a.v5?.title || old?.title || key,
    v5: a.v5 || (old ? void 0 : { status: "active" }),
    ifMatch: a.ifMatch,
    preview: a.preview,
    conversationId: sid
  };
  if (heading2 && !a.fields) payload.content = content;
  else if (content || a.fields || a.title) Object.assign(payload, { fields: a.fields || {}, body: content ?? old?.body });
  return writeCard(root, "decisions", key, payload);
}
function workItemWrite(root, a, sid) {
  const target = a.target === "ledger" ? "active" : a.target || "active";
  if (a.workAction !== void 0) {
    if (target !== "active") return fail("workAction \u4EC5\u9002\u7528\u4E8E active\u3002");
    const info2 = buildCoreProjectInfo(root);
    return runWorkAction(workItemContext(root, sid), info2, a);
  }
  if (target !== "active" || ["content", "fields", "entry", "ifMatch", "mode", "v5"].some((k) => a[k] !== void 0) || a.preview === true) {
    return fail("workItem \u4EC5\u9002\u7528\u4E8E active\uFF1B\u4E0D\u8981\u540C\u65F6\u4F20 content\u3001mode \u6216\u7F16\u8F91\u5668\u53C2\u6570\u3002");
  }
  const info = buildCoreProjectInfo(root);
  return writeItem(workItemContext(root, sid), info, a);
}
function workItemContext(root, sid) {
  return {
    inspect: () => buildCoreProjectInfo(root),
    session: sid,
    write: (wArgs = {}, internal = {}) => {
      const t = wArgs.target === "ledger" ? "active" : wArgs.target || "active";
      if (t === "active") {
        if (internal?.expectedRaw !== void 0) {
          const cur = readCoreDocument(root, "active");
          if (cur?.raw !== void 0 && cur.raw !== internal.expectedRaw) {
            return { ok: false, stale: true, error: "\u6D3B\u8DC3\u53F0\u8D26\u5DF2\u88AB\u5176\u4ED6\u5199\u5165\u66F4\u6539\uFF0C\u8BF7\u91CD\u65B0\u8BFB\u53D6\u3002" };
          }
        }
        return writeActiveLedger(root, {
          content: wArgs.content ?? "",
          mode: wArgs.mode || "replace",
          ifRevision: wArgs.ifRevision,
          conversationId: sid,
          onBeforeWrite: internal?.prepare
        });
      }
      if (t === "journal") {
        return appendJournalEntry(root, { content: wArgs.content ?? "", conversationId: sid });
      }
      if (t === "decisions") {
        return decision(root, wArgs, sid);
      }
      return fail(`workItem \u4E0D\u652F\u6301\u7684\u5B50\u76EE\u6807\uFF1A${t}`);
    }
  };
}
function runV5Tool(name, args = {}, { projectRoot, sessionId, platform } = {}) {
  const isWorkOp = name === "ledger_write" && (args.workItem !== void 0 || args.workAction !== void 0);
  const handler = isWorkOp ? workItemWrite : name === "ledger_archive" && (args.plan || args.blocks !== void 0) ? archive : name === "ledger_migrate" && ["v5", "v5_commit", "rebind_project"].includes(args.op) ? migrate : name === "ledger_lessons" ? lessons : name === "ledger_write" && args.target === "decisions" ? decision : null;
  if (!handler) return void 0;
  const sid = normalizeSessionKey(sessionId || args.conversationId, platform);
  try {
    return withProjectWriter(projectRoot, () => {
      const ctx = handler === migrate || handler === archive ? v5Context(projectRoot) : null;
      if (!ctx && (handler === migrate || handler === archive)) return fail("\u8BF7\u5148\u542F\u7528\u9694\u79BB\u8BB0\u5FC6\u76EE\u5F55\uFF0C\u6392\u9664 V5 \u72B6\u6001\u6587\u4EF6\u8DEF\u5F84\u51B2\u7A81\u3002");
      const res = handler(projectRoot, args, sid, ctx);
      if (!res.ok) return { ...res, error: res.error || res.reason || "\u64CD\u4F5C\u5931\u8D25" };
      if ((handler === decision || handler === lessons) && res.key && !res.preview) return bump(projectRoot, sid, name, res);
      return res;
    });
  } catch (e) {
    return fail(e.message);
  }
}

// packages/core/src/v5-recall.js
import path36 from "node:path";

// packages/core/src/v5-tokens.js
function tokenize2(text) {
  const out = [];
  const s = String(text ?? "").toLowerCase();
  for (const m of s.matchAll(/[a-z0-9_][a-z0-9_.$-]{1,}/g)) {
    if (m[0].length >= 2) out.push(m[0]);
  }
  for (const seg of s.matchAll(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g)) {
    const cs = [...seg[0]];
    if (cs.length === 1) out.push(cs[0]);
    for (let i = 0; i + 1 < cs.length; i += 1) out.push(cs[i] + cs[i + 1]);
  }
  return out;
}
function anchorsOf2(text) {
  const s = String(text ?? "");
  const set = /* @__PURE__ */ new Set();
  for (const m of s.matchAll(/\bD\d{1,3}\b/g)) set.add(m[0].toLowerCase());
  for (const m of s.matchAll(/[A-Za-z_][A-Za-z0-9_.$-]{2,}/g)) set.add(m[0].toLowerCase());
  for (const m of s.matchAll(/\d+(?:\.\d+)?\s*(?:%|k|K|token|tok)(?![a-z])/g)) {
    set.add(m[0].replace(/\s+/g, "").toLowerCase());
    const n = m[0].match(/^(\d+(?:\.\d+)?)/);
    if (n) set.add(`${n[1]}%`);
  }
  return [...set].filter((x) => x.length >= 2 && x.length <= 64);
}

// packages/core/src/v5-recall.js
var V5_RECALL_MAX_DECISIONS = 3;
var V5_RECALL_MAX_LESSONS = 2;
var cardHeads = /* @__PURE__ */ new WeakMap();
var _v5ZhSegmenter;
function v5SegmentWords(text) {
  const out = new Set(tokenize2(text));
  try {
    if (_v5ZhSegmenter === void 0 && typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
      _v5ZhSegmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
    }
    if (_v5ZhSegmenter) {
      for (const seg of _v5ZhSegmenter.segment(String(text ?? ""))) {
        if (!seg.isWordLike) continue;
        const w = seg.segment.trim().toLowerCase();
        if (w.length >= 2) out.add(w);
      }
    }
  } catch {
  }
  return out;
}
function scanV5CardsForRecall(memBase, info) {
  const cards = [];
  if (typeof memBase !== "string" || memBase === "") return cards;
  const scopes = ["decisions", "lessons", "goals"].filter((s) => info?.[s + "Dir"]);
  if (!scopes.length) return cards;
  const index = getContinuityIndex({ ...info, projectRoot: info.projectRoot ?? memBase, memoryBase: memBase }, { scopes });
  for (const part of index.docs) {
    const { scope: kind, ref: relPath, version, text } = part;
    if (part.startOffset || !/\.md$/i.test(relPath) || path36.posix.dirname(relPath) !== path36.posix.normalize(info[kind + "Dir"].replaceAll("\\", "/")).replace(/\/$/, "")) continue;
    let meta = cardHeads.get(part);
    if (!meta) {
      meta = { kind, relPath, version, key: path36.posix.basename(relPath).slice(0, -3), header: parseV5Header(text), headSnippet: text.slice(0, 2400) };
      cardHeads.set(part, meta);
    }
    cards.push(meta);
  }
  return cards;
}
function v5ResolveRedirect(card, byKey) {
  let cur = card;
  const seen = /* @__PURE__ */ new Set([cur.key]);
  for (let hop = 0; hop < byKey.size; hop++) {
    if (cur.header.status !== "superseded" || !cur.header.replacedBy) break;
    const nextKey = cur.header.replacedBy;
    if (seen.has(nextKey)) break;
    const target = byKey.get(nextKey);
    if (!target) break;
    seen.add(nextKey);
    cur = target;
  }
  return cur;
}
function renderV5MemoryMap2(memBase, info, opts = {}) {
  const cards = scanV5CardsForRecall(memBase, info);
  if (cards.length === 0) return "";
  const activeRegular = [];
  const warnings = [];
  const retiredCounts = { done: 0, superseded: 0, deferred: 0, deprecated: 0 };
  const scopeStats = /* @__PURE__ */ new Map();
  for (const c of cards) {
    const st = c.header.status;
    const spec = v5StatusSpecOf(st);
    if (st === "done" || st === "superseded" || st === "deferred" || st === "deprecated") {
      retiredCounts[st]++;
    }
    if (spec.inWarningPool) {
      warnings.push(c);
    } else if (spec.inRegularMap) {
      activeRegular.push(c);
    }
    if (st !== "superseded" && st !== "deprecated") {
      const scopes = c.header.scope.length > 0 ? c.header.scope : [c.kind === "lessons" ? "\u7ECF\u9A8C\u4E0E\u6559\u8BAD" : c.kind === "goals" ? "\u76EE\u6807\u6811" : "\u672A\u5F52\u7C7B\u4E13\u9898"];
      for (const sc of scopes) {
        const prev = scopeStats.get(sc) ?? { active: 0, done: 0, warning: 0 };
        if (spec.inWarningPool) prev.warning++;
        else if (st === "done" || st === "deferred") prev.done++;
        else prev.active++;
        scopeStats.set(sc, prev);
      }
    }
  }
  activeRegular.sort((a, b) => {
    const wa = v5StatusSpecOf(a.header.status).weightMultiplier;
    const wb = v5StatusSpecOf(b.header.status).weightMultiplier;
    if (wb !== wa) return wb - wa;
    const da = a.header.updated || a.header.created || "";
    const db = b.header.updated || b.header.created || "";
    if (db !== da) return db.localeCompare(da);
    return b.key.localeCompare(a.key, "en", { numeric: true });
  });
  const topK = Number.isFinite(opts.limit) && opts.limit > 0 ? opts.limit : 6;
  const lines = [
    "### \u8BB0\u5FC6\u5730\u56FE 2.0\uFF0811 \u6001\u786C\u8FC7\u6EE4 \xB7 \u53BB\u6C34\u5206\u5E72\u8D27\u7248\uFF09",
    `> \u5171\u626B ${cards.length} \u5F20\u5361\uFF1A\u73B0\u884C\u6D3B\u8DC3 ${activeRegular.length} \xB7 \u8D1F\u5411\u9632\u91CD\u8E29 ${warnings.length} \xB7 \u5386\u53F2\u7EC8\u7ED3\uFF08\u5B8C\u6210 ${retiredCounts.done} / \u5DF2\u66FF\u4EE3 ${retiredCounts.superseded} / \u6401\u7F6E ${retiredCounts.deferred} / \u5E9F\u5F03 ${retiredCounts.deprecated}\uFF0C\u5DF2\u81EA\u52A8\u9000\u51FA\u5E38\u89C4\u699C\uFF09`
  ];
  const topScopes = [...scopeStats.entries()].sort((a, b) => b[1].active + b[1].warning - (a[1].active + a[1].warning)).slice(0, 10);
  if (topScopes.length > 0) {
    lines.push(
      `- **\u4E13\u9898\u5206\u5E03**\uFF1A${topScopes.map(([k, v]) => `${k}(\u6D3B${v.active}${v.warning ? `/\u8B66${v.warning}` : ""}${v.done ? `/\u5B8C${v.done}` : ""})`).join(" \xB7 ")}`
    );
  }
  const featured = [.../* @__PURE__ */ new Set([...["goals", "decisions", "lessons"].map((k) => activeRegular.find((c) => c.kind === k)).filter(Boolean), ...activeRegular])].slice(0, topK);
  for (const c of featured) {
    lines.push(renderV5MicroCapsule(c.key, c.header, { maxLen: 68 }));
  }
  return `

${lines.join("\n")}`;
}
function runV5DynamicRecall(memBase, info, signal = {}) {
  const userText = String(signal.userText ?? "").trim();
  const recentFiles = Array.isArray(signal.recentFiles) ? signal.recentFiles.filter(Boolean) : [];
  const recentErrors = Array.isArray(signal.recentErrors) ? signal.recentErrors.filter(Boolean) : [];
  const taskHint = String(signal.taskHint ?? "").trim();
  if (userText === "" && recentFiles.length === 0 && recentErrors.length === 0 && taskHint === "") {
    return void 0;
  }
  const cards = signal.cards ?? scanV5CardsForRecall(memBase, info);
  if (cards.length === 0) return void 0;
  const byKey = new Map(cards.map((c) => [c.key, c]));
  const combinedQuery = [userText, taskHint, ...recentErrors.slice(0, 2)].filter(Boolean).join("\n");
  const queryLower = combinedQuery.toLowerCase();
  const queryPaths = queryLower.replace(/\\/g, "/");
  const explicitKeys = new Set(queryLower.match(/\b[delg]\d+\b/g) ?? []);
  const queryWords = v5SegmentWords(combinedQuery);
  const queryAnchors = new Set(anchorsOf2(combinedQuery));
  const normRecentFiles = recentFiles.map((f) => String(f).replace(/\\/g, "/").toLowerCase());
  const alreadyPushed = signal.alreadyPushed instanceof Set ? signal.alreadyPushed : /* @__PURE__ */ new Set();
  const triggerDocFreq = /* @__PURE__ */ new Map();
  for (const c of cards) {
    for (const tr of c.header.triggers) {
      const k = tr.toLowerCase();
      triggerDocFreq.set(k, (triggerDocFreq.get(k) ?? 0) + 1);
    }
  }
  const maxTriggerDf = Math.max(3, Math.ceil(cards.length * 0.2));
  const scoredDecisions = [];
  const scoredLessons = [];
  for (const rawCard of cards) {
    const st = rawCard.header.status;
    if (st === "deprecated") continue;
    const targetCard = st === "superseded" ? v5ResolveRedirect(rawCard, byKey) : rawCard;
    if (targetCard.header.status === "deprecated" || targetCard.header.status === "superseded") continue;
    let score = 0;
    const reasons = [];
    if (signal.delivered?.has(rawCard.key) && signal.delivered.get(rawCard.key) !== rawCard.version) {
      score += 32;
      reasons.push(`\u5DF2\u9001\u8FBE\u7684 ${rawCard.key} \u6709\u4FEE\u8BA2`);
    }
    for (const cf of rawCard.header.files) {
      const cfl = cf.replace(/\\/g, "/").toLowerCase();
      const base = path36.basename(cfl);
      if (normRecentFiles.some(
        (rf) => rf === cfl || rf.endsWith(`/${cfl}`)
      )) {
        score += 12;
        reasons.push(`\u6587\u4EF6 ${path36.basename(cf)}`);
        break;
      }
      if (base.length >= 5 && (queryPaths.includes(cfl) || queryAnchors.has(base) && !queryPaths.includes(`/${base}`))) {
        score += 7;
        reasons.push(`\u63D0\u53CA ${path36.basename(cf)}`);
        break;
      }
    }
    for (const tr of rawCard.header.triggers) {
      const tl = tr.toLowerCase();
      if (tl.length < 2) continue;
      if (queryLower.includes(tl)) {
        const df = triggerDocFreq.get(tl) ?? 1;
        const w = df > maxTriggerDf ? 2 : 9;
        score += w;
        reasons.push(`\u62CC\u96F7\u300C${tr}\u300D`);
        if (reasons.length >= 2) break;
      }
    }
    if (explicitKeys.has(rawCard.key.toLowerCase())) {
      score += 16;
      reasons.unshift(`\u5361\u53F7 ${rawCard.key}`);
    }
    const body = rawCard.headSnippet.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "").replace(/^>\s*\*\*(?:V5抬头|范围与触发|替代关系)\*\*.*$/gm, "");
    const cardAnchors = anchorsOf2(`${rawCard.header.title} ${rawCard.header.summary} ${body.slice(0, 800)}`);
    let anchorHits = 0;
    for (const a of cardAnchors) {
      if (queryAnchors.has(a)) {
        anchorHits++;
        if (reasons.length < 2) reasons.push(`\u951A\u70B9 ${a}`);
      }
    }
    if (anchorHits > 0) score += Math.min(14, anchorHits * 6);
    const goalResults = rawCard.kind === "goals" ? body.match(/^-\s*关键结果[:：].+$/gm)?.join(" ") ?? "" : "";
    const cardText = `${rawCard.header.title} ${rawCard.header.scope.join(" ")} ${rawCard.header.summary} ${rawCard.header.rationale} ${goalResults}`;
    const cardWords = v5SegmentWords(cardText);
    let wordOverlap = 0;
    for (const w of queryWords) {
      if (w.length >= 2 && !/^(?:这个|什么|我们|就是|一个|可以|一下|然后|进行|怎么|还是|时候|是否|插件|代码|工作|上下|下文|的代|件的|是那|那句|句话)$/.test(w) && cardWords.has(w)) wordOverlap++;
    }
    if (wordOverlap >= 2) {
      score += Math.min(10, wordOverlap * 2.2);
      if (reasons.length === 0) reasons.push(`\u8BCD\u6CD5\u91CD\u53E0\xD7${wordOverlap}`);
    }
    const spec = v5StatusSpecOf(targetCard.header.status);
    if (spec.inWarningPool) {
      score *= 1.25;
    } else if (targetCard.header.status === "done" || targetCard.header.status === "deferred") {
      score *= 0.65;
    } else if (targetCard.header.legacy) {
      score *= 0.85;
    } else {
      score *= Math.max(0.85, spec.weightMultiplier);
    }
    const minScore = targetCard.kind === "lessons" ? 7.5 : 8.5;
    if (score < minScore) continue;
    const item = {
      card: targetCard,
      score,
      why: reasons.slice(0, 2).join(" + ") || "\u4E3B\u9898\u5339\u914D",
      redirectedFrom: targetCard.key !== rawCard.key ? rawCard.key : void 0
    };
    if (targetCard.kind === "lessons") scoredLessons.push(item);
    else scoredDecisions.push(item);
  }
  const dedupTop = (arr, limit) => {
    const best = /* @__PURE__ */ new Map();
    for (const it of arr) {
      const prev = best.get(it.card.key);
      if (!prev || it.score > prev.score) best.set(it.card.key, it);
    }
    return [...best.values()].sort((a, b) => b.score - a.score || a.card.key.localeCompare(b.card.key)).slice(0, limit).filter(({ card }) => !alreadyPushed.has(card.key) && signal.delivered?.get(card.key) !== card.version);
  };
  const quota = (n, cap) => Number.isFinite(n) ? Math.max(0, Math.min(Math.floor(n), cap)) : cap;
  const maxDec = quota(signal.maxDecisions, V5_RECALL_MAX_DECISIONS);
  const maxLes = quota(signal.maxLessons, V5_RECALL_MAX_LESSONS);
  const topDecisions = dedupTop(scoredDecisions, maxDec);
  const topLessons = dedupTop(scoredLessons, maxLes);
  if (topDecisions.length === 0 && topLessons.length === 0) return void 0;
  const lines = ["\n\n> \u{1F3AF} **V5 \u52A8\u6001\u8BB0\u5FC6\u5524\u9192\uFF08\u96F6 AI \xB7 \u4EC5\u547D\u4E2D\u63A8\u9001\uFF0C\u514D\u91CD\u590D\u67E5\u76D8\uFF09**"];
  if (topDecisions.length > 0) {
    for (const it of topDecisions) {
      const redirNote = it.redirectedFrom ? `\u7531\u65E7\u5361 ${it.redirectedFrom} \u81EA\u52A8\u91CD\u5B9A\u5411 \xB7 ` : "";
      lines.push(renderV5MicroCapsule(it.card.key, it.card.header, { maxLen: 74, why: `${redirNote}${it.why}` }));
    }
  }
  if (topLessons.length > 0) {
    for (const it of topLessons) {
      const redirNote = it.redirectedFrom ? `\u7531\u65E7\u5361 ${it.redirectedFrom} \u91CD\u5B9A\u5411 \xB7 ` : "";
      lines.push(renderV5MicroCapsule(it.card.key, it.card.header, { maxLen: 74, why: `${redirNote}${it.why}` }));
    }
  }
  return {
    text: lines.join("\n"),
    versions: [...topDecisions, ...topLessons].map(({ card }) => [card.key, card.version]),
    pushedKeys: [...topDecisions.map((x) => x.card.key), ...topLessons.map((x) => x.card.key)],
    decisions: topDecisions.map((x) => ({ key: x.card.key, score: Number(x.score.toFixed(1)), why: x.why })),
    lessons: topLessons.map((x) => ({ key: x.card.key, score: Number(x.score.toFixed(1)), why: x.why }))
  };
}

// packages/core/src/injection.js
function sessionStatePath(conversationId) {
  const safeId = String(conversationId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return path37.join(getPluginDataDir(), `session-state-${safeId}.json`);
}
function blockHistoryPath(projectRoot) {
  const safe = fnv1a(String(projectRoot || "default"));
  return path37.join(getPluginDataDir(), `block-history-${safe}.json`);
}
function loadSessionState(conversationId) {
  return readJsonSafe(sessionStatePath(conversationId), {
    conversationId,
    lastInjectedHash: null,
    lastRevision: null,
    lastBroadcastSeq: 0,
    firedPressureTiers: [],
    lastCompactDetected: false,
    lastCompactCount: 0,
    lastObservedTokens: 0,
    touchedFilesThisTurn: [],
    ledgerWrittenAt: 0,
    triageDoneAt: 0,
    fileModifiedAt: 0,
    pendingReceipts: [],
    turnOwed: false,
    lastUserTurnSig: null,
    queriedMemoryThisTurn: false,
    epilogueSentThisTurn: false
  });
}
function saveSessionState(conversationId, state) {
  writeJsonAtomic(sessionStatePath(conversationId), state);
}
function markMemoryQueried(conversationId) {
  if (!conversationId) return;
  const st = loadSessionState(conversationId);
  if (!st.queriedMemoryThisTurn) {
    st.queriedMemoryThisTurn = true;
    saveSessionState(conversationId, st);
  }
}
function markFileModified(conversationId, filePath) {
  if (!conversationId) return;
  const st = loadSessionState(conversationId);
  st.fileModifiedAt = Date.now();
  st.owedReminderAt = null;
  if (filePath && !st.touchedFilesThisTurn.includes(filePath)) {
    st.touchedFilesThisTurn.push(filePath);
    if (st.touchedFilesThisTurn.length > 50) st.touchedFilesThisTurn = st.touchedFilesThisTurn.slice(-50);
  }
  st.turnOwed = true;
  st.needsLedgerWrite = true;
  st.needsTriage = true;
  saveSessionState(conversationId, st);
  markCycleEvent(conversationId, "modify", st.fileModifiedAt);
}
function markLedgerProgress(conversationId, { kind = "write", receipt: receipt2 = null } = {}) {
  if (!conversationId) return;
  const st = loadSessionState(conversationId);
  const now = Date.now();
  if (kind === "write") {
    st.ledgerWrittenAt = now;
    st.needsLedgerWrite = false;
  }
  if (kind === "write" || kind === "log") {
    markCycleEvent(conversationId, "flush", now);
  }
  if (kind === "triage") {
    st.triageDoneAt = now;
    st.needsTriage = false;
    markCycleEvent(conversationId, "triage", now);
  }
  if (kind === "write" || kind === "triage") {
    st.turnOwed = Boolean((st.needsLedgerWrite ?? st.ledgerWrittenAt < st.fileModifiedAt) || st.needsTriage);
    st.owedReminderAt = null;
  }
  if (receipt2) {
    st.pendingReceipts.push(`${formatLocalTime(now, true)} ${receipt2}`);
    if (st.pendingReceipts.length > 10) st.pendingReceipts = st.pendingReceipts.slice(-10);
  }
  saveSessionState(conversationId, st);
}
function splitMarkdownBlocks(rawText) {
  const clean = stripFingerprints(rawText || "");
  const lines = clean.split(/\r?\n/).filter((l) => !isFingerprintLine2(l));
  const blocks = [];
  let current = { heading: "\u5934\u90E8\u603B\u7EB2", lines: [] };
  for (const line of lines) {
    const m = line.match(/^##\s+(.+)$/);
    if (m) {
      if (current.lines.length > 0) blocks.push({ ...current, text: current.lines.join("\n").trim() });
      current = { heading: m[1].trim(), lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.length > 0) {
    blocks.push({ ...current, text: current.lines.join("\n").trim() });
  }
  return blocks;
}
function updateAndLoadBlockHistory(projectRoot, blocks, maxHistory = 30) {
  if (!projectRoot) return {};
  const p = blockHistoryPath(projectRoot);
  const hist = readJsonSafe(p, {});
  const now = Date.now();
  let changed = false;
  for (const b of blocks) {
    const hash = fnv1a(b.text);
    const prev = hist[b.heading];
    if (!prev || prev.hash !== hash) {
      hist[b.heading] = { hash, updatedAt: now, hits: (prev?.hits || 0) + 1 };
      changed = true;
    }
  }
  const keys = Object.keys(hist);
  const limit = Math.max(5, Number(maxHistory) || 30);
  if (keys.length > limit) {
    const sorted = keys.sort((a, b) => (hist[b]?.updatedAt || 0) - (hist[a]?.updatedAt || 0)).slice(0, limit);
    const trimmed = {};
    for (const k of sorted) trimmed[k] = hist[k];
    writeJsonAtomic(p, trimmed);
    return trimmed;
  }
  if (changed) writeJsonAtomic(p, hist);
  return hist;
}
function scoreLedgerBlock(block, idx, { anchorNames = [], blockHistory = {}, settings = {} } = {}) {
  const principleFloor = Number(settings.weightPrincipleScore ?? 85);
  const doneCap = Number(settings.weightDoneCap ?? 25);
  const heading2 = String(block.heading || "");
  const text = String(block.text || "");
  const reasons = [];
  let score = idx === 0 ? 75 : 45;
  if (idx === 0) reasons.push("\u5934\u90E8\u603B\u7EB2");
  const isPrinciple = /(?:总纲|原则|底线|红线|铁律|约束|规范|严禁|禁止)/.test(heading2) || /(?:严禁|铁律|红线|根本原则)/.test(text.slice(0, 300));
  const isActiveWork = /(?:当前|进展|进度|下一步|待办|进行中|阻塞|风险|必做|TODO|FIXME)/i.test(heading2) || /-\s*\[\s\]/.test(text);
  const isDoneOnly = /(?:已完成|已归档|已处理|已过期|历史归档|作废|废弃)/.test(heading2) || /变更登记/.test(heading2) || text.includes("- [x]") && !/-\s*\[\s\]/.test(text) && !isPrinciple && idx > 0;
  if (isActiveWork) {
    score += 25;
    reasons.push("\u6D3B\u8DC3\u8FDB\u5C55");
  }
  if (settings.fileAnchor !== false && anchorNames.length > 0) {
    const low = text.toLowerCase();
    if (anchorNames.some((n) => n && low.includes(n))) {
      score += 18;
      reasons.push("\u805A\u7126\u6587\u4EF6\u547D\u4E2D");
    }
  }
  const hRec = blockHistory[heading2];
  if (hRec && Date.now() - (hRec.updatedAt || 0) < 6 * 3600 * 1e3) {
    score += 10;
    reasons.push("\u8FD1\u671F\u70ED\u6539");
  }
  if (isPrinciple) {
    score = Math.max(score, principleFloor);
    reasons.push(`\u539F\u5219\u4FDD\u5E95\u2265${principleFloor}`);
  }
  if (isDoneOnly && !isPrinciple) {
    score = Math.min(score, doneCap);
    reasons.push(`\u5B8C\u6210\u5C01\u9876\u2264${doneCap}`);
  }
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  return {
    ...block,
    idx,
    score: clamped,
    reasons
  };
}
function renderActiveForInjection(activeContent, settings, anchoredFiles = [], { projectRoot = null, foldDoneOnCompaction = false, maxCharsOverride = 0 } = {}) {
  const baseMax = maxCharsOverride > 0 ? maxCharsOverride : Number(settings?.maxReadChars) || 32e3;
  const maxReadChars = Math.max(800, baseMax);
  const clipMax = (txt) => txt.length > maxReadChars ? `${txt.slice(0, maxReadChars - 48)}

> \u2026\uFF08\u5DF2\u6309 maxReadChars=${maxReadChars} \u622A\u65AD\uFF0C\u5168\u6587\u8BF7\u8C03 \`ledger_read\`\uFF09` : txt;
  if (!settings.blockInjection && !foldDoneOnCompaction) {
    return { mode: "full", body: clipMax(activeContent), omittedHeadings: [], scoredBlocks: [] };
  }
  const blocks = splitMarkdownBlocks(activeContent);
  const mustScore = Number(settings.weightMustInject ?? 70);
  const doneCap = Number(settings.weightDoneCap ?? 25);
  const anchorNames = (anchoredFiles || []).map((f) => path37.basename(String(f || "")).toLowerCase()).filter(Boolean);
  const blockHistory = updateAndLoadBlockHistory(projectRoot, blocks, settings.blockHistoryMax || 30);
  const scored = blocks.map((b, idx) => scoreLedgerBlock(b, idx, { anchorNames, blockHistory, settings }));
  let mustBlocks;
  if (settings.blockInjection) {
    mustBlocks = scored.filter((b) => b.score >= mustScore);
  } else {
    mustBlocks = scored.filter((b) => !(b.idx > 0 && b.score <= doneCap));
  }
  if (mustBlocks.length === 0 && scored.length > 0) {
    const top = [...scored].sort((a, b) => b.score - a.score)[0];
    mustBlocks.push(top);
  }
  const mustIdx = new Set(mustBlocks.map((b) => b.idx));
  const kept = scored.filter((b) => mustIdx.has(b.idx));
  const omitted = scored.filter((b) => !mustIdx.has(b.idx));
  let toc = "";
  if (omitted.length > 0) {
    const label = settings.blockInjection ? `\u5171 ${omitted.length} \u5757\u4F4E\u4E8E\u5FC5\u6CE8\u9608\u503C ${mustScore} \u5206` : `\u5171 ${omitted.length} \u5757\u5DF2\u5B8C\u6210/\u5386\u53F2\u7AE0\u8282\u5DF2\u6298\u53E0`;
    const tocLines = [
      `### \u6298\u53E0\u533A\u5757\u76EE\u5F55\uFF08${label} \xB7 \u78C1\u76D8 LEDGER.md \u539F\u6587\u672A\u5220\uFF0C\u6309\u9700 \`ledger_read({target:"active"})\` \u6216\u67E5\u5F52\u6863\u6062\u590D\uFF09`,
      ...omitted.map(
        (b) => `- **${b.heading}**\uFF08${b.score} \u5206${b.reasons.length ? ` \xB7 ${b.reasons.join("/")}` : ""}\uFF09`
      )
    ];
    toc = `

${tocLines.join("\n")}`;
  }
  return {
    mode: "blocks",
    body: clipMax(kept.map((b) => b.text).join("\n\n") + toc),
    omittedHeadings: omitted.map((b) => b.heading),
    scoredBlocks: scored.map((b) => ({ heading: b.heading, score: b.score, included: mustIdx.has(b.idx), reasons: b.reasons }))
  };
}
function renderDualKeepSection(conversationId, nowMs = Date.now()) {
  const detailed = getTriageKeepDetailed(conversationId, { nowMs });
  if (detailed.all.length === 0) return "";
  const lines = ["### \u5206\u6D41\u4FDD\u7559\u6E05\u5355\uFF08keep \xB7 \u77ED\u671F\u7126\u70B9 2 \u5468\u671F/6h \u81EA\u52A8\u5F52\u5165 _stash \u53EF\u6062\u590D\uFF1B\u957F\u671F\u7EA6\u675F\u6C38\u4E45\u751F\u6548\uFF09"];
  if (detailed.shortItems.length > 0) {
    lines.push("- **\u77ED\u671F\u7126\u70B9**\uFF1A");
    for (const k of detailed.shortItems) {
      lines.push(`  - [${k.time}${k.age ? ` \xB7 ${k.age}` : ""}] ${k.text}`);
    }
  }
  if (detailed.longItems.length > 0) {
    lines.push("- **\u957F\u671F\u7EA6\u675F / \u5E95\u7EBF**\uFF1A");
    for (const k of detailed.longItems) {
      lines.push(`  - [\u957F\u671F \xB7 ${k.time}] ${k.text}`);
    }
  }
  return lines.join("\n");
}
function shouldUseTailFocus(settings, platform = null) {
  const mode = settings?.enableTailFocus ?? "auto";
  if (mode === true || mode === "on") return true;
  if (mode === false || mode === "off") return false;
  const p = String(platform || "").trim().toLowerCase();
  if (p === "dsh") return false;
  return true;
}
function optional(render2, fallback = "") {
  try {
    return render2();
  } catch {
    return fallback;
  }
}
function clip(text, budget) {
  if (!text || budget <= 0) return "";
  if (text.length <= budget) return text;
  return text.slice(0, budget - 1).replace(/[\uD800-\uDBFF]$/, "") + "\u2026";
}
function packSections(parts, budget) {
  const entries = parts.filter(([text]) => text);
  const available = Math.max(0, budget - Math.max(0, entries.length - 1) * 2);
  const weight2 = entries.reduce((sum, [, w]) => sum + w, 0);
  const sizes = entries.map(([text, w]) => Math.min(text.length, Math.floor(available * w / weight2)));
  let left = available - sizes.reduce((sum, n) => sum + n, 0);
  return entries.map(([text], i) => {
    const extra = Math.min(left, text.length - sizes[i]);
    left -= extra;
    return clip(text, sizes[i] + extra);
  }).filter(Boolean).join("\n\n");
}
function renderMemoryViews(projectRoot, conversationId, status, settings, ctx) {
  const { memBase, info } = ctx || {};
  const map = ctx && settings.injectMemoryMap !== false ? optional(() => renderV5MemoryMap2(memBase, info, { limit: 6 }).trim()) : "";
  const goals = settings.injectGoalsSummary !== false && status.counts.goals > 0 ? optional(() => `### \u76EE\u6807\u6811\u6458\u8981
${renderGoalTree(projectRoot).markdown}`) : "";
  const directory = settings.injectMemoryMap !== false ? optional(() => renderMemoryMap(projectRoot, status, settings)) : "";
  return {
    state: renderState(projectRoot, conversationId, ctx),
    map: clip(map, 1400),
    goals: clip(goals, 1200),
    directory: clip(directory, 900)
  };
}
function renderState(projectRoot, sid, ctx) {
  if (!ctx) return "";
  return optional(() => withFileLock(`v5-${shaHex(projectRoot)}`, () => {
    let text = renderV5StateInjectionBlock(projectRoot, ctx.memBase, ctx.info, sid).trim().replace(/自动刷新于 [^）]+）/, "\u81EA\u52A8\u6C47\u603B\uFF09");
    if (ctx.info.manifest.protocolDeclined || ctx.info.manifest.upgradeDeclined) {
      text = text.replace(/（待补 V5 抬头[^\n]*?`）/, "");
    }
    return text;
  }));
}
function sessionMemory(st, projectRoot, ctx) {
  if (st.memoryProject && st.memoryProject !== projectRoot) {
    st.lastInjectedHash = st.lastRevision = null;
    st.touchedFilesThisTurn = [];
    st.recentReadFiles = [];
    st.needsLedgerWrite = st.needsTriage = false;
    st.pendingReceipts = [];
    st.turnOwed = false;
    st.v5Pushed = [];
    st.v5Signal = null;
    st.v5HotHash = null;
  }
  st.memoryProject = projectRoot;
  return ctx ? optional(() => fnv1a(JSON.stringify(readV5HotSessions(ctx.memBase))), null) : null;
}
function updateWorkMeter(ctx, st, pressure2, platform) {
  const total = pressure2.cumulativeOutputTokens;
  if (!ctx || platform !== "antigravity" || !Number.isSafeInteger(total) || total <= 0) return;
  const delta = total - (st.v5TranscriptOutput || 0);
  if (delta > 0) withFileLock(`v5-${shaHex(ctx.info.projectRoot)}`, () => {
    if (recordV5WorkOutput(ctx.memBase, delta)?.ok !== false) st.v5TranscriptOutput = total;
  });
}
function dynamicTail(ctx, st, userMessage, activeContent, revision) {
  if (!ctx) return "";
  const userText = typeof userMessage === "string" ? userMessage.trim().slice(0, 1200) : "";
  const cap = loadCapsule(st.conversationId);
  const recentFiles = [.../* @__PURE__ */ new Set([...st.recentReadFiles || [], ...st.touchedFilesThisTurn.slice().reverse(), ...cap.changedFiles.slice().reverse()])].slice(0, 10);
  const recentErrors = cap.errors.slice(-2).reverse().map((e) => String(e.text || "").slice(0, 300));
  if (!userText && !recentFiles.length && !recentErrors.length) return "";
  const sig = fnv1a(JSON.stringify([userText, recentFiles, recentErrors, revision]));
  if (sig === st.v5Signal) return "";
  if (userText) optional(() => {
    const headings = extractV5ActiveBlocks(activeContent).filter((b) => !b.isChangeRegister && v5TaskRelevanceOf(b.text, userText) >= 0.25).map((b) => b.heading);
    if (headings.length) withFileLock(`v5-${shaHex(ctx.info.projectRoot)}`, () => touchV5BlockUsage(ctx.memBase, headings, "hit"));
  });
  const alreadyPushed = new Set(st.v5Pushed || []);
  const result = runV5DynamicRecall(ctx.memBase, ctx.info, { userText, recentFiles, recentErrors, alreadyPushed });
  st.v5Signal = sig;
  if (!result) return "";
  st.v5Pushed = [...alreadyPushed, ...result.pushedKeys].slice(-1800);
  return clip(result.text.trim(), 1200);
}
function assemblePostCompactionContext({
  projectRoot,
  conversationId,
  revision = 1,
  settings,
  platform = null,
  budgetChars = 14e3,
  transcriptPath = null,
  activeContent = "",
  shadowedText = "",
  touchedFiles = [],
  justCompacted = true,
  headerText = null,
  extraZoneASection = "",
  extraZoneBSection = "",
  nowMs = Date.now()
} = {}) {
  const totalBudget = Math.max(1, Math.floor(Number(budgetChars) || 14e3));
  const useTailFocus = shouldUseTailFocus(settings, platform);
  const tailReserveBudget = useTailFocus ? Math.floor(totalBudget * TAIL_BUDGET_RATIO) : Math.floor(totalBudget * 0.25);
  const cycle = loadCycleState(conversationId);
  const tailFocus = useTailFocus ? extractCycleTailFocus(transcriptPath, {
    justCompacted,
    nowMs,
    touchedFiles
  }) : { latestActivityMs: 0, items: [], hasTail: false };
  const header = headerText || `\u3010\u9879\u76EE\u53F0\u8D26 \xB7 \u538B\u7F29\u540E\u9AD8\u4FDD\u771F\u91CD\u6CE8\uFF08rev ${revision} \xB7 \u9884\u7B97\u4E0A\u9650 ${totalBudget} \u5B57\u7B26\uFF09\u3011`;
  const fourQ = useTailFocus ? renderPostCompactionFourQuestions({ isSessionStart: false }) : "";
  const keepText = renderDualKeepSection(conversationId, nowMs);
  const tailFocusText = useTailFocus ? renderTailFocusSection(tailFocus, { maxChars: Math.max(200, tailReserveBudget) }) : "";
  const zoneAText = packSections([
    [header, 12],
    [extraZoneASection, 12],
    [tailFocusText, 38],
    [keepText, 24],
    [fourQ, 14]
  ], tailReserveBudget);
  const footerText = settings?.injectSettingsSnapshot ? `> \u2699\uFE0F \u5F53\u524D\u751F\u6548\u8BBE\u7F6E\uFF08\u4F18\u5148\u7EA7\uFF1A${settings.settingPrecedence}\uFF09\uFF1A\u884C\u6570\u4E0A\u9650 ${settings.maxActiveLines} \xB7 \u533A\u5757\u6CE8\u5165 ${settings.blockInjection ? "\u5F00" : "\u5173"} \xB7 \u8B66\u6212\u6C34\u4F4D ${Math.round((settings.highFidelityCompactRatio || 0.9) * 100)}% \xB7 Stop\u5F3A\u8FFD\u56DE ${settings.stopRecoveryGate ? "\u5F00" : "\u5173"}` : "";
  const l1LatestMs = getLatestActivityTimestampMs(projectRoot);
  const latestActivityMs = Math.max(tailFocus.latestActivityMs || 0, l1LatestMs || 0);
  const staleCheck = detectStaleLedgerBanners(activeContent, { latestActivityMs, nowMs });
  const staleAlertSection = staleCheck.hasConflict ? `> \u26A0\uFE0F **\u53F0\u8D26\u9648\u65E7\u6A2A\u5E45\u51B2\u7A81\u544A\u8B66\uFF08\u53EA\u8BFB\u63D0\u9192\uFF0C\u4E25\u7981\u64C5\u6539\u6B63\u6587\uFF09**\uFF1A
${staleCheck.warnings.map((w) => `> - ${w.message}`).join("\n")}` : "";
  const recentWork = settings?.injectRecentWorkOnCompact ? renderRecentWorkSection(projectRoot, settings.recentWorkMaxItems) : "";
  const remaining = totalBudget - zoneAText.length - footerText.length - 4;
  const ctx = optional(() => v5Context(projectRoot), null);
  const views = optional(() => renderMemoryViews(projectRoot, conversationId, getProjectStatus(projectRoot), settings, ctx), {});
  const active = activeContent && renderActiveForInjection(activeContent, settings, touchedFiles, {
    projectRoot,
    foldDoneOnCompaction: true,
    maxCharsOverride: Math.max(1, remaining)
  }).body;
  const capsule = settings?.highFidelityCompact && optional(() => renderCapsuleText(
    conversationId,
    settings,
    { nowMs, cycleCutoffMs: cycle.lastCompactCycleAt || 0 }
  ));
  const mapPostNote = optional(() => renderPostCompactMapNoteForProject(projectRoot)?.text, "");
  const combinedExtraZoneB = [mapPostNote, extraZoneBSection].filter(Boolean).join("\n\n");
  const zoneBText = packSections([
    [staleAlertSection, 5],
    [views.state, 20],
    [active, 24],
    [capsule, 15],
    [views.map, 13],
    [views.goals, 8],
    [shadowedText, 8],
    [recentWork, 6],
    [views.directory, 5],
    [combinedExtraZoneB, 6]
  ], remaining);
  const merged = clip([zoneAText, zoneBText, footerText].filter(Boolean).join("\n\n"), totalBudget);
  return {
    text: merged,
    tailFocus,
    staleCheck,
    zoneAChars: zoneAText.length,
    tailReserveBudget
  };
}
function renderMemoryMap(projectRoot, status, settings) {
  const exts = settings.enableExtensions !== false ? optional(() => listExtensions(projectRoot), []) : [];
  const lines = [
    "### \u8BB0\u5FC6\u9762\u5730\u56FE\u4E0E\u9605\u8BFB\u987A\u5E8F",
    `- **\u9879\u76EE**\uFF1A\`${path37.basename(projectRoot)}\`\uFF08V${status.protocolVersion} \xB7 rev ${status.revision} \xB7 \u6D3B\u8DC3\u53F0\u8D26 ${status.activeLines}/${status.maxActiveLines} \u884C\uFF09`,
    `- **\u5361\u7247\u5E93**\uFF1A\u51B3\u7B56\u5361 \`decisions/\`\uFF08${status.counts.decisions}\uFF09\xB7 \u76EE\u6807\u6811 \`goals/\`\uFF08${status.counts.goals}\uFF09\xB7 \u7ECF\u9A8C\u6559\u8BAD \`lessons/\`\uFF08${status.counts.lessons}\uFF09\xB7 \u4EA4\u63A5\u5355 \`_handoff/\`\uFF08${status.counts.handoffs}\uFF09`,
    `- **\u68C0\u7D22\u5165\u53E3**\uFF1A\u5148 \`ledger_search\` \u641C\u5168\u8BB0\u5FC6\u9762\uFF0C\u518D \`ledger_read\` \u8BFB\u539F\u6587\uFF1B\u56DE\u67E5\u88AB\u538B\u6389\u7684\u9010\u5B57\u5386\u53F2\u7528 \`ledger_recall\`\uFF08\u5148 \`mode:"index"\` \u518D \`mode:"events"\`\uFF09\u3002`
  ];
  if (exts.length > 0) {
    lines.push(`- **\u5DF2\u6302\u8F7D\u6269\u5C55\u8BB0\u5FC6**\uFF08\`ledger_extension\` \u8BFB\u53D6\uFF09\uFF1A${exts.slice(0, 10).map((e) => `\`${e.id}\`(${e.mode}) ${clip(e.description, 60)}`).join(" \xB7 ")}`);
  }
  return lines.join("\n");
}
function buildSessionStartInjection({ conversationId, cwd, workspacePaths = [], platform = null }) {
  const resolved = resolveProjectRoot({ cwd: cwd || workspacePaths[0], conversationId, platform });
  const manifest = readManifest(resolved.projectRoot);
  if (!manifest) {
    const subs = discoverSubprojects(resolved.projectRoot);
    if (subs.length > 0) {
      return [
        "\u3010\u9879\u76EE\u53F0\u8D26 \xB7 \u603B\u5DE5\u4F5C\u533A\u672A\u9501\u5B9A\u3011",
        `\u5F53\u524D\u5DE5\u4F5C\u76EE\u5F55 \`${resolved.projectRoot}\` \u672C\u8EAB\u672A\u5EFA\u7ACB\u53F0\u8D26\uFF0C\u4F46\u68C0\u6D4B\u5230\u4EE5\u4E0B\u5DF2\u5EFA\u53F0\u8D26\u7684\u5B50\u9879\u76EE\uFF1A`,
        ...subs.map((s) => `- \`${s.name}\`\uFF08\`${s.path}\`\uFF09`),
        "\u8BF7\u5728\u9996\u8F6E\u56DE\u590D\u524D\u5148\u5411\u4F7F\u7528\u8005\u786E\u8BA4\uFF1A\u8981\u9501\u5B9A\u5230\u54EA\u4E2A\u5B50\u9879\u76EE\uFF08\u8C03\u7528 `ledger_lock`\uFF09\u3001\u521D\u59CB\u5316\u5F53\u524D\u76EE\u5F55\uFF08`ledger_init`\uFF09\uFF0C\u8FD8\u662F\u4EC5\u4E3A\u4E00\u6B21\u6027\u6392\u67E5\uFF08`ledger_note`\uFF09\u3002"
      ].join("\n");
    }
    return [
      "\u3010\u9879\u76EE\u53F0\u8D26 \xB7 \u5C1A\u672A\u521D\u59CB\u5316\u3011",
      `\u5F53\u524D\u76EE\u5F55 \`${resolved.projectRoot}\` \u5C1A\u672A\u5EFA\u7ACB\u9879\u76EE\u53F0\u8D26\u3002`,
      "\u82E5\u4F7F\u7528\u8005\u51C6\u5907\u5728\u6B64\u957F\u671F\u63A8\u8FDB\u9879\u76EE\uFF0C\u8BF7\u5148\u5411\u4F7F\u7528\u8005\u786E\u8BA4\u662F\u5426\u8C03\u7528 `ledger_init` \u5EFA\u7ACB\u53F0\u8D26\uFF08\u63D2\u4EF6\u4E0D\u4F1A\u64C5\u81EA\u521B\u5EFA\uFF09\uFF1B\u82E5\u4EC5\u4E3A\u4E00\u6B21\u6027\u6392\u67E5\uFF0C\u53EF\u7528 `ledger_note`\u3002"
    ].join("\n");
  }
  const status = getProjectStatus(resolved.projectRoot);
  const settings = resolveEffectiveSettings(manifest, null, platform);
  const activeDoc = readCoreDocument(resolved.projectRoot, "active");
  const ctx = optional(() => v5Context(resolved.projectRoot), null);
  const st = loadSessionState(conversationId);
  st.v5HotHash = sessionMemory(st, resolved.projectRoot, ctx);
  const views = renderMemoryViews(resolved.projectRoot, conversationId, status, settings, ctx);
  const injectedActive = renderActiveForInjection(activeDoc.content, settings, [], { projectRoot: resolved.projectRoot });
  const sections = [
    `\u3010\u9879\u76EE\u53F0\u8D26 \xB7 \u5F00\u5C40\u6CE8\u5165\uFF08${path37.basename(resolved.projectRoot)} \xB7 rev ${status.revision}\uFF09\u3011`,
    views.state,
    injectedActive.body,
    views.map,
    views.goals,
    views.directory
  ];
  if (settings.fileAnchor) {
    const surfaceMap = optional(() => renderSurfaceMap(resolved.projectRoot, { limit: 8 }));
    if (surfaceMap) sections.push(surfaceMap);
  }
  const mapOpening = optional(() => renderOpeningMapNoteForProject(resolved.projectRoot)?.text, "");
  if (mapOpening) sections.push(mapOpening);
  const handoff = getLatestHandoff(resolved.projectRoot);
  if (handoff) {
    sections.push(`### \u6700\u65B0\u4EA4\u63A5\u5355\u6307\u9488
- \u6587\u4EF6\uFF1A\`${handoff.relPath}\`\uFF08\u5982\u9700\u5168\u6587\u8BF7\u7528 \`ledger_read\`\uFF09`);
  }
  if (settings.injectRecentWorkOnCompact) {
    const recent = renderRecentWorkSection(resolved.projectRoot, settings.recentWorkMaxItems);
    if (recent) sections.push(recent);
  }
  const shadowedOnStart = renderShadowedIndex(conversationId, {
    maxShown: settings.shadowedIndexMax || 12
  });
  if (shadowedOnStart) sections.push(shadowedOnStart);
  const capPrompt = renderUnenabledCapabilitiesAndUpgrade(resolved.projectRoot, manifest);
  if (capPrompt) sections.push(capPrompt);
  const nowMs = Date.now();
  const l1LatestMs = getLatestActivityTimestampMs(resolved.projectRoot);
  const capTsMs = (() => {
    const u = loadCapsule(conversationId)?.updatedAt;
    const ms = u ? Date.parse(String(u).replace(" ", "T")) : 0;
    return Number.isFinite(ms) ? ms : 0;
  })();
  const latestRefMs = Math.max(l1LatestMs, capTsMs);
  const staleCheck = detectStaleLedgerBanners(activeDoc.content, { latestActivityMs: latestRefMs, nowMs });
  if (staleCheck.hasConflict) {
    sections.push(
      `> \u26A0\uFE0F **\u53F0\u8D26\u9648\u65E7\u6A2A\u5E45\u51B2\u7A81\u544A\u8B66\uFF08\u53EA\u8BFB\u63D0\u9192\uFF0C\u4E25\u7981\u64C5\u6539\u6B63\u6587\uFF09**\uFF1A
${staleCheck.warnings.map((w) => `> - ${w.message}`).join("\n")}`
    );
  }
  const hasGap = latestRefMs > 0 && nowMs - latestRefMs > 2 * 3600 * 1e3;
  if (handoff || shadowedOnStart || hasGap) {
    const gapDesc = handoff ? `\u6700\u65B0\u4EA4\u63A5\u5355 ${handoff.fileName}` : hasGap ? `\u8DDD\u4E0A\u6B21\u6D3B\u8DC3\u5DF2\u8FC7\u53BB ${formatTimeAgo(latestRefMs, nowMs)}` : "\u5DF2\u6709\u5386\u53F2\u88AB\u538B\u6BB5\u8BB0\u5F55";
    sections.push(renderPostCompactionFourQuestions({ isSessionStart: true, gapDesc }));
  }
  if (settings.injectSettingsSnapshot) {
    sections.push(
      `> \u2699\uFE0F \u5F53\u524D\u751F\u6548\u8BBE\u7F6E\uFF08\u4F18\u5148\u7EA7\uFF1A${settings.settingPrecedence}\uFF09\uFF1A\u884C\u6570\u4E0A\u9650 ${settings.maxActiveLines} \xB7 \u533A\u5757\u6CE8\u5165 ${settings.blockInjection ? `\u5F00\uFF08\u9608\u503C ${settings.weightMustInject}\uFF09` : "\u5173"} \xB7 \u8B66\u6212\u6C34\u4F4D ${Math.round((settings.highFidelityCompactRatio || 0.9) * 100)}% \xB7 \u5C3E\u7F6E\u56DE\u67E5 ${settings.epilogueHook ? "\u5F00" : "\u5173"} \xB7 Stop\u5F3A\u8FFD\u56DE ${settings.stopRecoveryGate ? "\u5F00" : "\u5173"}`
    );
  }
  const fullText = packSections(sections.map((s, i) => [s, i === 2 ? 18 : 1]), Number(settings.maxReadChars || 32e3) + 8e3);
  st.lastInjectedHash = fnv1a(activeDoc.content);
  st.lastRevision = status.revision;
  st.lastBroadcastSeq = getSettingsBroadcast(platform).seq || 0;
  saveSessionState(conversationId, st);
  return fullText;
}
function buildPreInvocationInjection({
  conversationId,
  cwd,
  workspacePaths = [],
  transcriptPath = null,
  platform = null,
  userMessage = "",
  forcePostCompact = false,
  outMeta = null
}) {
  const resolved = resolveProjectRoot({ cwd: cwd || workspacePaths[0], conversationId, platform });
  const manifest = readManifest(resolved.projectRoot);
  if (!manifest) return null;
  const status = getProjectStatus(resolved.projectRoot);
  const settings = resolveEffectiveSettings(manifest, null, platform);
  const st = loadSessionState(conversationId);
  const activeDoc = readCoreDocument(resolved.projectRoot, "active");
  const curHash = fnv1a(activeDoc.content);
  const ctx = optional(() => v5Context(resolved.projectRoot), null);
  const hotHash = sessionMemory(st, resolved.projectRoot, ctx);
  const changed = st.lastInjectedHash !== curHash || st.lastRevision !== status.revision;
  const pieces = [];
  let postBudget = 0;
  const pressure2 = estimateTranscriptPressure(transcriptPath, settings.estimatedContextChars, {
    compactionLimitTokens: settings.compactionLimitTokens || null
  });
  optional(() => updateWorkMeter(ctx, st, pressure2, platform));
  const curCompactCount = pressure2.compactCount || 0;
  const prevCompactCount = st.lastCompactCount || 0;
  const curTokens = pressure2.mode === "tokens" ? pressure2.activeContextTokens || 0 : 0;
  const prevTokens = st.lastObservedTokens || 0;
  const tokenDropDetected = prevTokens >= 1e5 && curTokens > 0 && curTokens <= prevTokens * 0.55;
  const observedCompact = pressure2.available && (curCompactCount > prevCompactCount || tokenDropDetected);
  const justCompacted = (forcePostCompact === true || observedCompact) && !(platform === "codex" && settings.codexPostCompactReinject === false);
  if (outMeta && typeof outMeta === "object") {
    outMeta.justCompacted = Boolean(justCompacted);
  }
  if (pressure2.available) st.lastCompactCount = curCompactCount;
  if (justCompacted && (!curTokens || pressure2.lastTurnStepIndex <= pressure2.lastCompactStepIndex)) {
    st.lastObservedTokens = 0;
    st.ignoreTokensThrough = pressure2.lastCompactStepIndex ?? -1;
  } else if (curTokens > 0 && pressure2.lastTurnStepIndex > (st.ignoreTokensThrough ?? -1)) {
    st.lastObservedTokens = curTokens;
  }
  if (justCompacted) {
    st.lastCompactDetected = true;
    st.firedPressureTiers = [];
    st.v5Pushed = [];
    st.v5Signal = null;
    const compactSource = forcePostCompact ? `${platform || "host"}:post-compact` : curCompactCount > prevCompactCount && pressure2.lastCompactKind === "manual" ? "manual:slash-compact" : tokenDropDetected ? "auto:token-drop" : "auto:official-captured";
    const compactOutcome = optional(() => runHighFidelityCompaction({
      projectRoot: resolved.projectRoot,
      conversationId,
      platform,
      source: compactSource,
      transcriptPath,
      previousTokens: prevTokens
    }), null);
    const limitTok = pressure2.compactionLimitTokens || 256e3;
    const budgetChars = settings.reinjectMaxChars > 0 ? settings.reinjectMaxChars : limitTok <= 3e5 ? 6e3 : limitTok <= 6e5 ? 1e4 : 14e3;
    const shadowedText = [
      compactOutcome?.preCapsule && `\u538B\u524D\u80F6\u56CA\uFF1A\`${compactOutcome.preCapsule}\``,
      compactOutcome?.capsuleArtifact?.ok && `\u6062\u590D\u80F6\u56CA\uFF1A\`${compactOutcome.capsuleArtifact.capRelFromProj}\``,
      compactOutcome?.shadowedMarkdown || renderShadowedIndex(conversationId, { transcriptPath, maxShown: settings.shadowedIndexMax || 12 })
    ].filter(Boolean).join("\n");
    const effectiveSettings = limitTok <= 3e5 ? { ...settings, blockInjection: true } : settings;
    const assembled = assemblePostCompactionContext({
      projectRoot: resolved.projectRoot,
      conversationId,
      revision: status.revision,
      settings: effectiveSettings,
      platform,
      budgetChars,
      transcriptPath,
      activeContent: activeDoc.content,
      shadowedText,
      touchedFiles: st.touchedFilesThisTurn,
      justCompacted: true
    });
    pieces.push(assembled.text);
    postBudget = budgetChars;
    st.lastInjectedHash = curHash;
    st.lastRevision = status.revision;
  } else if (changed) {
    const selfWritten = Boolean(conversationId) && manifest.lastWriterConversationId && manifest.lastWriterConversationId === conversationId && st.lastRevision !== null;
    if (selfWritten) {
      const compactShadow = renderShadowedIndex(conversationId, { compact: true });
      pieces.push(
        `\u3010\u9879\u76EE\u53F0\u8D26 \xB7 \u77ED\u7248\u540C\u6B65\uFF08rev ${st.lastRevision} \u2192 ${status.revision}\uFF09\u3011\u672C\u8F6E\u53D8\u66F4\u7531\u5F53\u524D\u4F1A\u8BDD\u521A\u5199\u5165\uFF0C\u6B63\u6587\u5DF2\u7565\u53BB\u4EE5\u8282\u7701\u4E0A\u4E0B\u6587\uFF08\u590D\u6838\u8BF7\u7528 \`ledger_read\`\uFF09\u3002` + (compactShadow ? `
${compactShadow}` : "")
      );
    } else {
      pieces.push(`\u3010\u9879\u76EE\u53F0\u8D26 \xB7 \u53D8\u66F4\u540C\u6B65\uFF08rev ${st.lastRevision ?? "?"} \u2192 ${status.revision}\uFF09\u3011`);
      pieces.push(
        renderActiveForInjection(activeDoc.content, settings, st.touchedFilesThisTurn, {
          projectRoot: resolved.projectRoot
        }).body
      );
      const views = renderMemoryViews(resolved.projectRoot, conversationId, status, settings, ctx);
      pieces.push(...[views.state, views.map, views.goals, views.directory].filter(Boolean));
    }
    if (selfWritten && hotHash !== st.v5HotHash) pieces.push(renderState(resolved.projectRoot, conversationId, ctx));
    st.lastInjectedHash = curHash;
    st.lastRevision = status.revision;
  } else if (hotHash && hotHash !== st.v5HotHash) {
    pieces.push(renderState(resolved.projectRoot, conversationId, ctx));
  }
  st.v5HotHash = hotHash;
  const broadcast = getSettingsBroadcast(platform);
  if ((broadcast.seq || 0) > (st.lastBroadcastSeq || 0)) {
    const diffSummary = Array.isArray(broadcast.changes) && broadcast.changes.length > 0 ? broadcast.changes.map((c) => `${c.label}: ${c.from} \u2192 ${c.to}`).join("\uFF1B") : "\u4F7F\u7528\u8005\u4E3B\u52A8\u63A8\u9001\u4E86\u6700\u65B0\u9762\u677F\u914D\u7F6E";
    pieces.push(
      `> \u2699\uFE0F **\u8BBE\u7F6E\u5DF2\u66F4\u65B0\uFF08\u5E7F\u64AD #${broadcast.seq}\uFF09**\uFF1A${diffSummary}\u3002\u5F53\u524D\u751F\u6548\uFF1A\u884C\u6570\u4E0A\u9650 ${settings.maxActiveLines} \xB7 \u533A\u5757\u6CE8\u5165 ${settings.blockInjection ? "\u5F00" : "\u5173"} \xB7 \u538B\u7F29\u7EBF ${settings.compactionLimitTokens || "\u81EA\u52A8"} \xB7 Stop\u5F3A\u8FFD\u56DE ${settings.stopRecoveryGate ? "\u5F00" : "\u5173"}\u3002`
    );
    st.lastBroadcastSeq = broadcast.seq;
  }
  const nudgeMin = Number(settings.nudgeMinRatio ?? 0.15);
  if (!justCompacted && pressure2.available && settings.autoCompact && pressure2.ratio >= nudgeMin && (!pressure2.compactDetected || pressure2.lastTurnStepIndex > pressure2.lastCompactStepIndex)) {
    const srcLabel = pressure2.compactionLimitSource === "configured" ? "\u9762\u677F\u914D\u7F6E" : pressure2.compactionLimitSource === "patch-manifest" ? "\u8865\u4E01\u6E05\u5355" : pressure2.compactionLimitSource === "measured-checkpoint" ? "\u5B9E\u6D4B\u538B\u7F29\u7EBF" : "\u7A97\u53E3\u57FA\u7EBF";
    const detail = pressure2.mode === "tokens" ? `\u4E0A\u4E0B\u6587\u6C34\u4F4D\u5DF2\u8FBE **${pressure2.percent}%**\uFF08${pressure2.activeContextTokens.toLocaleString()} / ${pressure2.compactionLimitTokens.toLocaleString()} tokens [${srcLabel}]\uFF0C\u6A21\u578B \`${pressure2.model || "unknown"}\`\uFF0C\u7F13\u5B58\u547D\u4E2D ${pressure2.cacheHitPercent}%\uFF09` : `\u4E0A\u4E0B\u6587\u4F30\u7B97\u6C34\u4F4D\u5DF2\u8FBE **${pressure2.percent}%**`;
    const highRatio = Number(settings.highFidelityCompactRatio || 0.9);
    const tierValues = normalizePressureTiers(settings.pressureTiers, [0.3, 0.5, highRatio]);
    const highTierVal = Math.max(highRatio, tierValues[tierValues.length - 1] || highRatio);
    const gateCheck = evaluateCompactionGate(conversationId, settings);
    let preSolidifyNote = "";
    const highTierId = `tier-${Math.round(highTierVal * 100)}`;
    if (pressure2.ratio >= highTierVal && !st.firedPressureTiers.includes(highTierId) && settings.highFidelityCompact) {
      const preRes = runHighFidelityCompaction({
        projectRoot: resolved.projectRoot,
        conversationId,
        platform,
        source: `auto:${Math.round(highTierVal * 100)}%`,
        transcriptPath
      });
      if (preRes?.capsuleArtifact?.ok) {
        preSolidifyNote = `\uFF08\u4FDD\u9669\u9010\u5B57\u80F6\u56CA\u5DF2\u63D0\u524D\u843D\u76D8\uFF1A\`${preRes.capsuleArtifact.capRelFromProj}\`\uFF09`;
      }
    }
    const missingHint = gateCheck.missing.length > 0 ? `\u672C\u5468\u671F\u5C1A\u7F3A\uFF1A${gateCheck.missing.join(" + ")}\u3002` : "\u672C\u5468\u671F\u843D\u76D8\u4E0E\u5206\u6D41\u5DF2\u9F50\u5907\u3002";
    const descValues = Array.from(/* @__PURE__ */ new Set([...tierValues, highTierVal])).sort((a, b) => b - a);
    const tiers = descValues.map((val, idx) => {
      const pct = Math.round(val * 100);
      const id = `tier-${pct}`;
      const isHighest = idx === 0;
      const msg = isHighest ? `${detail}\uFF08\u2265 ${pct}%\uFF09\uFF1A\u4E34\u8FD1\u5B98\u65B9\u538B\u7F29\u7EBF\uFF0C${missingHint}\u8BF7\u4F18\u5148\u5B8C\u6210 \`ledger_write\` + \`ledger_log_write\` + \`ledger_triage\` \u843D\u76D8${preSolidifyNote}\uFF1B\u65E0\u9700\u63D0\u524D\u624B\u52A8\u538B\u7F29\uFF0C\u5B98\u65B9\u81EA\u52A8\u538B\u7F29\u540E\u63D2\u4EF6\u5C06\u6309\u5F53\u524D\u7A97\u53E3\u9884\u7B97\u81EA\u52A8\u91CD\u6CE8\u6838\u5FC3\u8BB0\u5FC6\u4E0E\u88AB\u538B\u6BB5\u8DEF\u6807\u3002` : val >= 0.5 ? `${detail}\uFF08\u2265 ${pct}%\uFF09\uFF1A\u5EFA\u8BAE\u672C\u56DE\u5408\u987A\u624B\u6574\u7406\u53F0\u8D26\u8FDB\u5C55\u5E76\u6267\u884C\u4E00\u6B21 \`ledger_triage\` \u5206\u6D41\u3002` : `${detail}\uFF08\u2265 ${pct}%\uFF09\uFF1A\u53EF\u987A\u624B\u5C06\u9636\u6BB5\u7ED3\u8BBA\u56FA\u5316\u8FDB\u53F0\u8D26\u6216\u51B3\u7B56\u5361\u3002`;
      return { id, ratio: val, msg };
    });
    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      if (pressure2.ratio >= t.ratio && !st.firedPressureTiers.includes(t.id)) {
        for (let j = i; j < tiers.length; j++) {
          if (!st.firedPressureTiers.includes(tiers[j].id)) {
            st.firedPressureTiers.push(tiers[j].id);
          }
        }
        pieces.push(`> \u26A0\uFE0F **\u6C34\u4F4D\u63D0\u9192**\uFF1A${t.msg}`);
        break;
      }
    }
  }
  if (Number(settings.turnEndPull) > 0 && st.turnOwed && st.touchedFilesThisTurn.length > 0 && st.owedReminderAt !== st.fileModifiedAt) {
    const missing = [st.needsLedgerWrite !== false && "`ledger_write`", st.needsTriage && "`ledger_triage`"].filter(Boolean);
    pieces.push(
      `> \u{1F4DD} **\u53F0\u8D26\u6B20\u8D26\u63D0\u9192**\uFF1A\u4FEE\u6539\u4E86 ${st.touchedFilesThisTurn.length} \u4E2A\u6587\u4EF6\uFF0C\u5C1A\u9700\u5B8C\u6210 ${missing.join(" \u4E0E ")}\u3002`
    );
    st.owedReminderAt = st.fileModifiedAt;
  }
  if (st.pendingReceipts.length > 0) {
    pieces.push(`> \u2705 **\u53F0\u8D26\u53D8\u66F4\u56DE\u6267**\uFF1A
${st.pendingReceipts.map((r) => `> - ${r}`).join("\n")}`);
    st.pendingReceipts = [];
  }
  const tail = optional(() => dynamicTail(ctx, st, userMessage, activeDoc.content, status.revision));
  if (tail) pieces.push(tail);
  saveSessionState(conversationId, st);
  const text = pieces.filter(Boolean).join("\n\n");
  if (postBudget && text.length > postBudget) {
    const [body, ...extra] = pieces;
    const footerAt = body.lastIndexOf("\n\n> \u2699\uFE0F \u5F53\u524D\u751F\u6548\u8BBE\u7F6E");
    const footer = footerAt >= 0 ? body.slice(footerAt) : "";
    const main = footer ? body.slice(0, footerAt) : body;
    return clip(packSections([main, ...extra].map((s, i) => [s, i === 0 ? 8 : 1]), postBudget - footer.length) + footer, postBudget);
  }
  return text || null;
}

// packages/core/src/external-compactor.js
function inspectCompactionHistory(transcriptPath) {
  if (!transcriptPath || !fs32.existsSync(transcriptPath)) {
    return { ok: false, error: "\u672A\u627E\u5230 transcript.jsonl \u6587\u4EF6", events: [] };
  }
  const raw = fs32.readFileSync(transcriptPath, "utf8");
  const parsed = raw.split(/\r?\n/).filter(Boolean).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  }).filter(Boolean);
  const events2 = [];
  let prevTok = 0;
  for (let i = 0; i < parsed.length; i++) {
    const ev = parsed[i];
    const type = String(ev.type || "").toUpperCase();
    const inTok = Number(ev.input_tokens) || 0;
    const cacheTok = Number(ev.cache_read_tokens) || 0;
    const totalTok = inTok + cacheTok;
    if (type === "CHECKPOINT" || type.includes("COMPACT")) {
      let triggeredBySlashCompact = false;
      for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
        const p = parsed[j];
        const pt = String(p?.type || "").toUpperCase();
        if (pt === "CHECKPOINT" || pt === "PLANNER_RESPONSE") break;
        if (String(p?.source || "").toUpperCase() === "USER_EXPLICIT" || pt === "USER_INPUT") {
          const body = String(p.content || "");
          const m = body.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
          if (/^\/compact\b/i.test((m ? m[1] : body).trim())) {
            triggeredBySlashCompact = true;
          }
          break;
        }
      }
      let nextModelTok = 0;
      for (let j = i + 1; j < Math.min(parsed.length, i + 10); j++) {
        const nt = (Number(parsed[j]?.input_tokens) || 0) + (Number(parsed[j]?.cache_read_tokens) || 0);
        if (nt > 0) {
          nextModelTok = nt;
          break;
        }
      }
      const isBrowserCp = String(ev.content || "").startsWith("# Browser Session Checkpoint");
      events2.push({
        stepIndex: ev.step_index ?? i,
        time: ev.created_at || "",
        kind: isBrowserCp ? "browser-subagent-checkpoint" : triggeredBySlashCompact ? "manual-slash-compact" : "official-auto-compact",
        beforeTokens: prevTok,
        checkpointInputTokens: inTok,
        checkpointCacheTokens: cacheTok,
        checkpointOutputTokens: Number(ev.output_tokens) || 0,
        afterTokens: nextModelTok,
        reductionPercent: prevTok > 0 && nextModelTok > 0 ? Number(((prevTok - nextModelTok) / prevTok * 100).toFixed(1)) : null,
        summaryChars: String(ev.content || "").length
      });
    } else if (totalTok > 0) {
      prevTok = totalTok;
    }
  }
  return {
    ok: true,
    transcriptPath,
    totalSteps: parsed.length,
    compactionCount: events2.length,
    events: events2
  };
}
function buildExternalCompactionBundle({
  projectRoot,
  conversationId,
  transcriptPath = null,
  budgetChars = 12e3,
  force = false,
  note = "",
  nextTaskHint = ""
} = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) {
    return { ok: false, error: "\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316 V3/V2 \u53F0\u8D26\uFF0C\u65E0\u6CD5\u751F\u6210\u5916\u90E8\u9AD8\u4FDD\u771F\u538B\u7F29\u5305\u3002" };
  }
  const settings = resolveEffectiveSettings(manifest);
  const resolvedTp = resolveTranscriptPath(conversationId, transcriptPath);
  const pressure2 = estimateTranscriptPressure(resolvedTp, settings.estimatedContextChars, {
    compactionLimitTokens: settings.compactionLimitTokens || null
  });
  const compactRes = runHighFidelityCompaction({
    projectRoot,
    conversationId,
    source: "manual",
    transcriptPath: resolvedTp,
    note: note || "\u5916\u90E8\u9AD8\u4FDD\u771F\u538B\u7F29\u5668\u56FA\u5316",
    force
  });
  if (!compactRes.ok) {
    return compactRes;
  }
  const maxChars = Math.max(3e3, Number(budgetChars) || 12e3);
  const activeDoc = readCoreDocument(projectRoot, "active");
  const keeps = getTriageKeep(conversationId);
  const shadowed = renderShadowedIndex(conversationId, {
    transcriptPath: resolvedTp,
    maxShown: settings.shadowedIndexMax || 12
  });
  const surfaceMap = settings.fileAnchor ? renderSurfaceMap(projectRoot, { limit: 6 }) : "";
  const handoff = getLatestHandoff(projectRoot);
  const headerText = [
    `# \u9AD8\u4FDD\u771F\u5916\u90E8\u538B\u7F29\u63A5\u529B\u5305 \xB7 ${path38.basename(projectRoot)}\uFF08rev ${manifest.revision || 1} \xB7 ${formatLocalTime(/* @__PURE__ */ new Date(), true)}\uFF09`,
    `> \u672C\u4F1A\u8BDD\u7531\u5916\u90E8\u9AD8\u4FDD\u771F\u538B\u7F29\u5668\u4ECE\u539F\u4F1A\u8BDD \`${conversationId}\` \u65E0\u635F\u63A5\u529B\u542F\u52A8\u3002\u539F\u4F1A\u8BDD\u5168\u91CF\u9010\u5B57\u8F68\u8FF9\u3001L4 \u4E0E V3 \u80F6\u56CA\u539F\u4EF6\u5B8C\u6574\u4FDD\u7559\u5728\u78C1\u76D8\uFF0C\u9047\u7EC6\u8282\u8BF7\u4E3B\u52A8 \`ledger_recall\` \u8BFB\u539F\u4EF6\u3002`
  ].join("\n");
  const extraZoneASection = nextTaskHint ? `## \u{1F3AF} \u672C\u8F6E\u63A5\u529B\u6307\u5B9A\u7126\u70B9
${nextTaskHint.trim()}` : "";
  const extraZoneBSection = [
    surfaceMap,
    handoff ? `### \u6700\u65B0\u4EA4\u63A5\u5355
- \`${handoff.relPath}\`` : ""
  ].filter(Boolean).join("\n\n");
  const assembled = assemblePostCompactionContext({
    projectRoot,
    conversationId,
    revision: manifest.revision || 1,
    settings,
    budgetChars: maxChars,
    transcriptPath: resolvedTp,
    activeContent: activeDoc.content,
    shadowedText: shadowed,
    justCompacted: false,
    headerText,
    extraZoneASection,
    extraZoneBSection
  });
  const relayPrompt = assembled.text;
  const latestFocusLine = assembled.tailFocus?.substantiveRequests?.slice(-1)?.[0]?.text?.slice(0, 140) || "";
  const slashCompactDirective = [
    `/compact \u8BF7\u4E25\u683C\u4FDD\u7559\u5F53\u524D\u672B\u5C3E\u7126\u70B9\u4E0E\u5E95\u7EBF\u7EA6\u675F\uFF0C\u7981\u6B62\u628A\u5DF2\u5B8C\u6210\u65E7\u95EE\u9898\u91CD\u5224\u4E3A\u73B0\u884C\u4EFB\u52A1\uFF1A`,
    `\u9879\u76EE=${path38.basename(projectRoot)} (rev ${manifest.revision || 1})\uFF1B`,
    nextTaskHint ? `\u5F53\u524D\u76EE\u6807\uFF1A${nextTaskHint.trim()}\uFF1B` : latestFocusLine ? `\u5F53\u524D\u5C3E\u6BB5\u7126\u70B9\uFF1A${latestFocusLine}\uFF1B` : "",
    ...keeps.length > 0 ? [`\u5FC5\u7559\u4E8B\u9879\uFF1A${keeps.slice(0, 6).join("\uFF1B")}\uFF1B`] : [],
    compactRes.capsuleArtifact?.ok ? `\u9010\u5B57\u80F6\u56CA\u539F\u4EF6\u5DF2\u843D\u76D8\uFF1A${compactRes.capsuleArtifact.capRelFromProj}\u3002` : ""
  ].filter(Boolean).join(" ");
  return {
    ok: true,
    mode: "external-high-fidelity",
    projectRoot,
    conversationId,
    pressure: pressure2,
    capsuleArtifact: compactRes.capsuleArtifact,
    shadowedRecord: compactRes.shadowedRecord,
    relayPrompt,
    relayPromptChars: relayPrompt.length,
    slashCompactDirective
  };
}
async function launchRelayConversation({
  title,
  relayPrompt,
  model = "pro",
  projectId = process.env.ANTIGRAVITY_PROJECT_ID,
  tags = ["external-compact", "ledger-relay"],
  lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS,
  csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN
} = {}) {
  if (!lsAddress || !csrfToken) {
    return {
      ok: false,
      dryMode: true,
      error: "\u672A\u68C0\u6D4B\u5230 ANTIGRAVITY_LS_ADDRESS / ANTIGRAVITY_CSRF_TOKEN \u73AF\u5883\u53D8\u91CF\uFF08\u975E\u5BBF\u4E3B\u7EC8\u7AEF\u73AF\u5883\uFF09\u3002\u5DF2\u751F\u6210\u5B8C\u6574 relayPrompt\uFF0C\u53EF\u76F4\u63A5\u590D\u5236\u5230\u65B0\u4F1A\u8BDD\u6216\u5BBF\u4E3B\u7EC8\u7AEF\u6267\u884C\u3002"
    };
  }
  const url = `http://${lsAddress}/product.v1.ConversationService/CreateConversation`;
  const body = {
    ...projectId ? { projectId } : {},
    title: title || `\u9AD8\u4FDD\u771F\u63A5\u529B \xB7 ${formatLocalTime(/* @__PURE__ */ new Date(), false)}`,
    model,
    tags,
    prompt: [{ text: relayPrompt }]
  };
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Connect-Protocol-Version": "1",
      "x-antigravity-csrf-token": csrfToken
    },
    body: JSON.stringify(body)
  });
  const text = await resp.text();
  if (!resp.ok) {
    return { ok: false, status: resp.status, error: text };
  }
  return { ok: true, response: JSON.parse(text) };
}

// packages/core/src/board-service.js
import fs33 from "node:fs";
import path39 from "node:path";
var BOARD_MAX_FILE_BYTES = 8 * 1024 * 1024;
var BOARD_MAX_SCAN_ITEMS = 2e3;
function getWorkbenchBootstrap({ projectRoot = null, conversationId = null, workspacePaths = [] } = {}) {
  const sessionCtx = getSessionContext(conversationId);
  const activeConversationId = conversationId || sessionCtx?.conversationId || null;
  const mergedWorkspaces = Array.from(/* @__PURE__ */ new Set([...workspacePaths || [], ...getKnownWorkspacePaths()]));
  const projects = listKnownProjects(mergedWorkspaces);
  const lock = activeConversationId ? getSessionLock(activeConversationId) : null;
  const activeRoot = projectRoot || lock?.projectRoot || projects[0]?.projectRoot || null;
  const status = activeRoot ? getProjectStatus(activeRoot, activeConversationId) : null;
  const manifest = activeRoot ? readManifest(activeRoot) : null;
  const panelSettings = loadPanelSettings();
  const effectiveSettings = resolveEffectiveSettings(manifest, panelSettings);
  const proposals = listPrincipleProposals(activeRoot);
  const pendingCount = proposals.filter((p) => p.status === "pending").length;
  const authWindow = activeRoot ? getPrincipleAuthStatus(activeRoot) : { active: false };
  const extensions = activeRoot && manifest ? listExtensions(activeRoot) : [];
  const contextPressure = status?.contextPressure || estimateTranscriptPressure(resolveTranscriptPath(activeConversationId), effectiveSettings.estimatedContextChars, {
    compactionLimitTokens: effectiveSettings.compactionLimitTokens || null
  });
  const shadowedCount = activeConversationId ? getShadowedSegments(activeConversationId).length : 0;
  return {
    ok: true,
    activeConversationId,
    activeProjectRoot: activeRoot,
    lock,
    projects,
    status,
    contextPressure,
    shadowedCount,
    panelSettings,
    effectiveSettings,
    settingsBroadcast: getSettingsBroadcast(),
    settingSpecs: SETTING_SPECS,
    principlePendingCount: pendingCount,
    principleAuthWindow: authWindow,
    extensions
  };
}
function listCoreMemoryItems(projectRoot, kind = "all", filter = "", { includeRetired = false } = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return { ok: false, error: "\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002", items: [] };
  const f = String(filter || "").trim().toLowerCase();
  const items = [];
  if (kind === "all" || kind === "active") {
    const doc = readCoreDocument(projectRoot, "active");
    items.push({ kind: "active", key: "LEDGER.md", title: "\u6D3B\u8DC3\u53F0\u8D26\uFF08LEDGER.md\uFF09", etag: doc.etag, lines: doc.lines, editable: true });
  }
  if (kind === "all" || kind === "journal") {
    const doc = readCoreDocument(projectRoot, "journal");
    items.push({ kind: "journal", key: "JOURNAL.md", title: "\u56DE\u5408\u6D41\u6C34\uFF08JOURNAL.md \xB7 \u53EA\u8FFD\u52A0\uFF09", etag: doc.etag, lines: doc.lines, editable: false, appendOnly: true });
  }
  if (kind === "all" || kind === "principles") {
    const doc = readCoreDocument(projectRoot, "principles");
    items.push({ kind: "principles", key: "PRINCIPLES.md", title: "\u6839\u672C\u539F\u5219\uFF08PRINCIPLES.md \xB7 \u770B\u677F\u53EA\u8BFB\uFF09", etag: doc.etag, lines: doc.lines, editable: false, readOnly: true });
  }
  for (const ck of ["decisions", "goals", "lessons"]) {
    if (kind === "all" || kind === ck) {
      for (const card of listCards(projectRoot, ck, { includeRetired })) {
        items.push({
          kind: ck,
          key: card.key,
          title: card.title,
          etag: card.etag,
          updatedAt: card.updatedAt,
          v5Status: card.v5.status,
          statusLabel: card.v5.statusLabel,
          replacedBy: card.v5.replacedBy,
          isRetired: card.isRetired,
          isDeprecated: card.isDeprecated,
          stars: card.stars,
          editable: true
        });
      }
    }
  }
  const filtered = f ? items.filter((x) => [x.key, x.title, x.v5Status, x.statusLabel].join(" ").toLowerCase().includes(f)) : items;
  return { ok: true, total: filtered.length, items: filtered };
}
function getMemoryItemDetail(projectRoot, kind, key, sectionKey = null) {
  if (kind === "active" || kind === "journal" || kind === "principles") {
    const doc = readCoreDocument(projectRoot, kind);
    const sections = (doc.sections || []).map((s) => ({
      key: s.key,
      level: s.level,
      title: s.title
    }));
    let selectedSection = null;
    let bodyContent = doc.content;
    if (kind === "active" && sectionKey) {
      const hit = (doc.sections || []).find((s) => s.key === sectionKey);
      if (!hit) return { ok: false, error: `\u672A\u627E\u5230\u7AE0\u8282 ${sectionKey}` };
      selectedSection = { key: hit.key, level: hit.level, title: hit.title };
      bodyContent = hit.text;
    }
    return {
      ok: true,
      kind,
      key: doc.absPath.split(/[\\/]/).pop(),
      etag: doc.etag,
      revision: doc.revision,
      content: bodyContent,
      fullContent: doc.content,
      sections,
      sectionKey: selectedSection?.key || null,
      selectedSection,
      relocated: doc.relocated,
      warning: doc.warning,
      readOnly: kind === "principles",
      appendOnly: kind === "journal"
    };
  }
  if (kind === "decisions" || kind === "goals" || kind === "lessons") {
    const card = readCard(projectRoot, kind, key);
    if (!card) return { ok: false, error: `\u672A\u627E\u5230\u5361\u7247 ${kind}/${key}` };
    return {
      ok: true,
      kind,
      key: card.key,
      title: card.title,
      fields: card.fields,
      v5: card.v5,
      v5Status: card.v5.status,
      isRetired: card.isRetired,
      replacedBy: card.v5.replacedBy,
      body: card.body,
      content: card.rawClean,
      etag: card.etag,
      stars: card.stars,
      isDeprecated: card.isDeprecated,
      updatedAt: card.updatedAt,
      relocated: card.relocated,
      warning: card.warning,
      readOnly: false
    };
  }
  return { ok: false, error: `\u4E0D\u652F\u6301\u7684\u8BB0\u5FC6\u7C7B\u522B: ${kind}` };
}
function saveOrPreviewMemoryItem(projectRoot, {
  kind,
  key,
  expectedKey = null,
  sectionKey = null,
  title,
  fields,
  body,
  content,
  v5,
  reason,
  ifMatch,
  preview = false,
  conversationId = "board"
}) {
  if (kind === "principles") {
    return { ok: false, error: "\u4FDD\u62A4\u8FB9\u754C\uFF1A\u539F\u5219\u5728\u770B\u677F\u4E2D\u53EA\u8BFB\uFF0C\u8BF7\u901A\u8FC7\u300C\u539F\u5219\u5BA1\u6279\u300D\u6807\u7B7E\u9875\u6279\u51C6\u63D0\u6848\u6216\u5F00\u542F\u9650\u65F6\u6388\u6743\u7A97\u53E3\u3002" };
  }
  const manifest = readManifest(projectRoot);
  if (manifest) {
    const paths = resolveProjectPaths(projectRoot, manifest);
    const targetAbs = kind === "active" ? paths.activePath : kind === "journal" ? paths.journalPath : null;
    if (targetAbs) {
      const guard = refuseMemoryRoleCollision(paths.memoryRoot, manifest, kind, targetAbs, { writing: true });
      if (!guard.ok) return { ok: false, error: guard.reason };
    }
  }
  if (kind === "journal") {
    if (preview) {
      return { ok: true, preview: true, formatted: `- [${conversationId}] ${String(content || body || "").trim()}` };
    }
    return appendJournalEntry(projectRoot, { content: content || body || "", conversationId });
  }
  if (kind === "active") {
    if (sectionKey) {
      return editActiveLedgerSection(projectRoot, {
        sectionKey,
        newSectionText: content ?? body ?? "",
        ifMatch,
        conversationId,
        preview
      });
    }
    return writeActiveLedger(projectRoot, {
      mode: "replace",
      content: content ?? body ?? "",
      summary: "\u770B\u677F\u4FDD\u5B58\u6D3B\u8DC3\u53F0\u8D26",
      ifMatch,
      conversationId,
      preview
    });
  }
  if (kind === "decisions" || kind === "goals" || kind === "lessons") {
    return writeCard(projectRoot, kind, key, {
      expectedKey: expectedKey || key,
      title,
      fields,
      body,
      content,
      v5,
      reason,
      conversationId,
      ifMatch,
      preview,
      preserveUnknownFields: true
    });
  }
  return { ok: false, error: `\u4E0D\u652F\u6301\u4FDD\u5B58\u7684\u7C7B\u522B: ${kind}` };
}
function manageExtensionFromBoard(projectRoot, { op = "list", id, name, mode, description, injectSummary, deleteFiles = false }) {
  if (op === "list") return { ok: true, items: listExtensions(projectRoot) };
  if (op === "register") return registerExtension(projectRoot, { id, name, mode, description, injectSummary });
  if (op === "remove") return removeExtension(projectRoot, id, { deleteFiles });
  return { ok: false, error: `\u4E0D\u652F\u6301\u7684\u6269\u5C55\u64CD\u4F5C: ${op}` };
}
function scanMarkdownFilesBounded(baseDir, memoryRoot, category, { maxItems = BOARD_MAX_SCAN_ITEMS, filterDirName = null } = {}) {
  const results = [];
  let truncatedByCap = false;
  if (!baseDir || !fs33.existsSync(baseDir)) {
    return { items: [], truncatedByCap: false };
  }
  function walk(dir, depth = 0) {
    if (depth > 8 || results.length >= maxItems) {
      if (results.length >= maxItems) truncatedByCap = true;
      return;
    }
    let entries;
    try {
      entries = fs33.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (results.length >= maxItems) {
        truncatedByCap = true;
        break;
      }
      const full = path39.join(dir, ent.name);
      try {
        if (fs33.lstatSync(full).isSymbolicLink()) continue;
      } catch {
        continue;
      }
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.isFile() && ent.name.endsWith(".md")) {
        if (filterDirName && path39.basename(dir) !== filterDirName) continue;
        try {
          const stat2 = fs33.statSync(full);
          const relInMem = path39.relative(memoryRoot, full).replace(/\\/g, "/");
          results.push({
            category,
            name: ent.name,
            relPath: relInMem,
            bytes: stat2.size,
            tooLarge: stat2.size > BOARD_MAX_FILE_BYTES,
            mtimeMs: stat2.mtimeMs,
            updatedAt: formatLocalTime(stat2.mtimeMs, true)
          });
        } catch {
        }
      }
    }
  }
  walk(baseDir, 0);
  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return { items: results, truncatedByCap };
}
function boardArchiveInventory(projectRoot) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return { ok: false, error: "\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002", items: [] };
  const paths = resolveProjectPaths(projectRoot, manifest);
  const settings = resolveEffectiveSettings(manifest);
  const maxList = Math.min(BOARD_MAX_SCAN_ITEMS, Math.max(10, Number(settings.maxArchiveList) || 80));
  const scanned = scanMarkdownFilesBounded(paths.archiveDir, paths.memoryRoot, "archive", {
    maxItems: BOARD_MAX_SCAN_ITEMS
  });
  const sliced = scanned.items.slice(0, maxList);
  return {
    ok: true,
    totalScanned: scanned.items.length,
    shown: sliced.length,
    maxArchiveList: maxList,
    truncated: scanned.truncatedByCap || scanned.items.length > maxList,
    items: sliced
  };
}
function boardCapsulesAndHandoffsList(projectRoot) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return { ok: false, error: "\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002", capsules: [], handoffs: [] };
  const paths = resolveProjectPaths(projectRoot, manifest);
  const caps = scanMarkdownFilesBounded(paths.logDir, paths.memoryRoot, "capsule", {
    maxItems: BOARD_MAX_SCAN_ITEMS,
    filterDirName: "capsules"
  });
  const handoffs = scanMarkdownFilesBounded(paths.handoffDir, paths.memoryRoot, "handoff", {
    maxItems: BOARD_MAX_SCAN_ITEMS
  });
  return {
    ok: true,
    capsules: caps.items,
    handoffs: handoffs.items,
    truncated: caps.truncatedByCap || handoffs.truncatedByCap
  };
}
function boardReadOnlyFile(projectRoot, relPathInMemory) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return { ok: false, error: "\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002" };
  if (!relPathInMemory || typeof relPathInMemory !== "string") {
    return { ok: false, error: "\u7F3A\u5C11\u76F8\u5BF9\u8DEF\u5F84 relPath\u3002" };
  }
  const paths = resolveProjectPaths(projectRoot, manifest);
  const targetAbs = path39.resolve(paths.memoryRoot, relPathInMemory);
  if (!isUnderReal(paths.memoryRoot, targetAbs)) {
    return { ok: false, error: "\u5B89\u5168\u62D2\u7EDD\uFF1A\u53EA\u8BFB\u8DEF\u5F84\u8D8A\u51FA\u8BB0\u5FC6\u76EE\u5F55\u8FB9\u754C\u3002" };
  }
  if (!fs33.existsSync(targetAbs)) {
    return { ok: false, error: `\u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A${relPathInMemory}` };
  }
  try {
    const lstat = fs33.lstatSync(targetAbs);
    if (lstat.isSymbolicLink()) {
      return { ok: false, error: "\u5B89\u5168\u62D2\u7EDD\uFF1A\u7981\u6B62\u8BFB\u53D6\u7B26\u53F7\u94FE\u63A5\u3002" };
    }
    if (!lstat.isFile()) {
      return { ok: false, error: "\u76EE\u6807\u4E0D\u662F\u666E\u901A\u6587\u4EF6\u3002" };
    }
    if (lstat.size > BOARD_MAX_FILE_BYTES) {
      return {
        ok: false,
        tooLarge: true,
        bytes: lstat.size,
        limitBytes: BOARD_MAX_FILE_BYTES,
        error: `\u5B89\u5168\u4E0A\u9650\u62D2\u7EDD\uFF1A\u6587\u4EF6\u4F53\u79EF ${(lstat.size / (1024 * 1024)).toFixed(2)} MiB \u8D85\u8FC7 8 MiB \u53EA\u8BFB\u6D4F\u89C8\u786C\u9876\u3002`
      };
    }
    const raw = readTextSafe(targetAbs) || "";
    return {
      ok: true,
      relPath: path39.relative(paths.memoryRoot, targetAbs).replace(/\\/g, "/"),
      bytes: lstat.size,
      updatedAt: formatLocalTime(lstat.mtimeMs, true),
      content: stripFingerprints(raw),
      readOnly: true
    };
  } catch (err) {
    return { ok: false, error: `\u8BFB\u53D6\u5931\u8D25\uFF1A${err?.message || err}` };
  }
}
function boardArchiveRead(projectRoot, relPathInMemory) {
  return boardReadOnlyFile(projectRoot, relPathInMemory);
}
function boardActivityLogs(projectRoot, { view = "audit", level = "all", limit = null, cursor = 0, query = "" } = {}) {
  return queryActivityLogs(projectRoot, { view, level, limit, cursor, query });
}
function boardShadowedIndex(conversationId = null) {
  const store2 = readShadowedStore();
  const bySession = store2.bySession || {};
  const sessions = Object.entries(bySession).map(([cid, segs]) => ({
    conversationId: cid,
    segmentCount: Array.isArray(segs) ? segs.length : 0,
    segments: Array.isArray(segs) ? segs : []
  }));
  const activeSegments = conversationId ? getShadowedSegments(conversationId) : [];
  return {
    ok: true,
    activeConversationId: conversationId,
    activeSegments,
    totalSessions: sessions.length,
    sessions
  };
}

// packages/core/src/hook-lifecycle.js
import fs34 from "node:fs";
import path40 from "node:path";
import os5 from "node:os";
var aliases = new Map(Object.entries({
  PreInvocation: "BeforeTurn",
  UserPromptSubmit: "BeforeTurn",
  PreModelRequest: "BeforeTurn",
  PreToolUse: "BeforeTool",
  "tool.execute.before": "BeforeTool",
  PostToolUse: "AfterTool",
  "tool.execute.after": "AfterTool",
  PreCompact: "BeforeCompact",
  PostCompact: "AfterCompact",
  Stop: "TurnStop"
}));
var events = /* @__PURE__ */ new Set(["SessionStart", "BeforeTurn", "BeforeTool", "AfterTool", "BeforeCompact", "AfterCompact", "TurnStop", "PostModelRequest"]);
function diag(enabled, line) {
  if (!enabled) return;
  try {
    fs34.appendFileSync(path40.join(getLedgerMemoryHome(), "diag.log"), `[${formatLocalTime(/* @__PURE__ */ new Date(), true)}] ${line}
`);
  } catch {
  }
}
function decode2(value) {
  if (typeof value === "string" && value.trimStart().startsWith("{")) {
    try {
      return JSON.parse(value);
    } catch {
    }
  }
  return value;
}
function* resultObjects(payload) {
  for (const item of [payload, payload.toolResult, payload.toolResponse, payload.tool_response, payload.result, payload.response]) {
    const result = decode2(item);
    if (!result || typeof result !== "object") continue;
    yield result;
    if (result.structuredContent) yield result.structuredContent;
    if (result.details) yield result.details;
    if (Array.isArray(result.content)) for (const part of result.content) {
      const data = decode2(part?.text);
      if (data && typeof data === "object") yield data;
    }
  }
}
function hookToolSkipped(payload = {}) {
  for (const v of resultObjects(payload)) if (v.preview || v.dryRun || v.skipped) return true;
  return false;
}
function hookToolFailure(payload = {}) {
  for (const v of resultObjects(payload)) {
    const code2 = v.exitCode ?? v.exit_code;
    if (v.error || v.isError || v.is_error || v.ok === false || v.success === false || v.failed === true || /^(?:failed|failure|error|cancelled|canceled|denied|blocked)$/i.test(v.status) || Number(code2)) {
      const detail = v.error?.message || v.error || v.message || v.content?.[0]?.text || v.status || "tool failed";
      return typeof detail === "string" ? detail : JSON.stringify(detail);
    }
  }
  return null;
}
function toolFiles(name, args, changed) {
  const files = new Set(Array.isArray(changed) ? changed : []);
  for (const k of ["Path", "path", "filePath", "file_path", "TargetFile", "targetFile", "target_file", "AbsolutePath", "FilePath", "file"]) {
    if (args[k]) files.add(args[k]);
  }
  if (/patch|apply_diff/i.test(name)) {
    const patch = typeof args === "string" ? args : args.input || args.patch || args.diff || "";
    for (const m of String(patch).matchAll(/^\*\*\* (?:Update File|Add File|Delete File|Move to):\s*(.+)$/gm)) files.add(m[1].trim());
  }
  return [...files].filter((f) => typeof f === "string" && f.trim());
}
function isMemoryFile(root, manifest, cwd, file) {
  if (!manifest) return false;
  const target = path40.resolve(cwd, file);
  const paths = resolveProjectPaths(root, manifest);
  if (target === paths.manifestPath) return true;
  if (manifest.memoryRoot) return isUnderReal(paths.memoryRoot, target);
  return Object.entries(paths).some(([k, v]) => typeof v === "string" && (k.endsWith("Dir") ? isUnderReal(v, target) : /(?:Path|File)$/.test(k) && v === target));
}
function identity(payload, platform) {
  const ws = Array.isArray(payload.workspacePaths) ? payload.workspacePaths.filter((p) => typeof p === "string" && p.trim()) : [];
  const explicit = payload.cwd && !isPluginInstallDir(payload.cwd) ? payload.cwd : ws[0];
  const id = [payload.conversationId, payload.sessionId, payload.session_id].find((x) => typeof x === "string" && x.trim());
  const prefix = `${platform}:`;
  const cid = id?.trim() || `anonymous-${shaHex(payload.transcriptPath || explicit || process.cwd())}`;
  const rawCid = cid.startsWith(prefix) ? cid.slice(prefix.length) : cid;
  const sessionKey = normalizeSessionKey(prefix + rawCid, platform);
  const prev = getSessionContext(sessionKey, platform);
  const own = prev?.sessionKey === sessionKey ? prev : null;
  const cwd = explicit || own?.cwd || payload.cwd || process.cwd();
  const workspacePaths = ws.length ? ws : own?.workspacePaths || [];
  let transcriptPath = payload.transcriptPath || payload.transcript_path || own?.transcriptPath || null;
  if (typeof transcriptPath === "string" && /^~[\\/]/.test(transcriptPath)) transcriptPath = path40.join(os5.homedir(), transcriptPath.slice(2));
  return { rawCid, sessionKey, cwd, workspacePaths, transcriptPath, platform };
}
function injection(event, text) {
  return { ok: true, event, injectText: text || null, injectSteps: text ? [{ systemMessage: { systemMessage: text } }] : [] };
}
function beforeTurn(event, payload, context, projectRoot, settings, manifest) {
  const { rawCid, sessionKey, platform, transcriptPath } = context;
  const userMessage = [payload.lastUserInput, payload.userMessage, payload.prompt, payload.userText].find((x) => typeof x === "string" && x.trim()) || "";
  const afterCompact = event === "AfterCompact";
  if (!afterCompact && userMessage) {
    const state = loadSessionState(sessionKey);
    const sig = shaHex(JSON.stringify([payload.turnId ?? payload.turn_id ?? payload.userMessageId, userMessage]));
    if (state.lastUserTurnSig !== sig || state.hookTurnFinished) {
      state.lastUserTurnSig = sig;
      state.hookTurnFinished = false;
      state.queriedMemoryThisTurn = false;
      state.epilogueSentThisTurn = false;
      state.stopRecoverySent = false;
      if (!state.turnOwed) state.touchedFilesThisTurn = [];
      saveSessionState(sessionKey, state);
      recordCapsuleMatter(sessionKey, { userQuote: userMessage, transcriptPath, seq: payload.initialNumSteps }, settings);
      if (manifest && settings.logLevels?.L4) appendActivityLog(projectRoot, "L4", { platform, conversationId: rawCid, invocationNum: payload.invocationNum, userInput: userMessage });
    }
  }
  const outMeta = {};
  const main = buildPreInvocationInjection({ ...context, conversationId: sessionKey, userMessage, forcePostCompact: afterCompact, outMeta });
  const st = loadSessionState(sessionKey);
  const tail = manifest && renderEpilogueHook({
    userText: userMessage,
    enabled: settings.epilogueHook !== false,
    queriedMemoryThisTurn: !!st.queriedMemoryThisTurn,
    alreadySentThisTurn: !!st.epilogueSentThisTurn,
    justCompacted: !!outMeta.justCompacted
  });
  if (tail) {
    st.epilogueSentThisTurn = true;
    saveSessionState(sessionKey, st);
  }
  diag(settings.diagFile, `[${platform}] ${event} cid=${rawCid.slice(0, 8)} mainLen=${main?.length || 0} epilogue=${tail?.triggers?.join(",") || "none"} compacted=${!!outMeta.justCompacted}`);
  return injection(event, [main, tail?.text].filter(Boolean).join("\n\n"));
}
function dispatch(event, payload, context, audit) {
  const { sessionKey, rawCid, cwd, transcriptPath, platform } = context;
  recordSessionContext(rawCid, context);
  const input = { ...context, conversationId: sessionKey };
  if (event === "SessionStart") return injection(event, buildSessionStartInjection(input));
  const { projectRoot } = resolveProjectRoot(input);
  const manifest = readManifest(projectRoot);
  const settings = resolveEffectiveSettings(manifest, null, platform);
  const report = (entry) => audit?.({ platform, source: `hook:${event}`, conversationId: rawCid, projectRoot, ...entry });
  if (event === "PostModelRequest") {
    const delta = payload.outputTokens ?? payload.token_usage?.output_tokens;
    if (!manifest || !Number.isFinite(delta) || delta <= 0 || hookToolFailure(payload)) return { ok: true, event, skipped: true };
    const ctx = v5Context(projectRoot);
    if (!ctx) return { ok: true, event, skipped: true };
    const meter = withFileLock(`v5-${shaHex(projectRoot)}`, () => recordV5WorkOutput(ctx.memBase, delta));
    return { ok: meter?.ok !== false, event, cumOutputTokens: meter?.cumOutputTokens };
  }
  if (event === "BeforeTurn" || event === "AfterCompact") {
    if (event === "AfterCompact" && platform === "codex" && settings.codexPostCompactReinject === false) return { ...injection(event, null), skipped: true };
    return beforeTurn(event, payload, context, projectRoot, settings, manifest);
  }
  if (event === "BeforeCompact") {
    if (!manifest || settings.highFidelityCompact === false || platform === "codex" && settings.codexPreCompactSolidify === false) return { ok: true, event, skipped: true };
    const gate = evaluateCompactionGate(sessionKey, settings);
    const outcome = runHighFidelityCompaction({ projectRoot, conversationId: sessionKey, platform, source: `${platform}:pre-compact`, transcriptPath, tokensBefore: payload.tokensBefore, force: true });
    return { ok: true, event, gate, outcome };
  }
  if (event === "TurnStop") {
    if (!manifest) return { ok: true, event, decision: "stop" };
    const state = loadSessionState(sessionKey);
    const idle = payload.fullyIdle !== false;
    const normal = !payload.error && (payload.terminationReason === "NO_TOOL_CALL" || platform !== "antigravity" && !payload.terminationReason);
    const count = state.touchedFilesThisTurn?.length || 0;
    const recover = !!(idle && normal && settings.stopRecoveryGate && !payload.continuationActive && !payload.stop_hook_active && !(payload.executionNum > 0) && !state.stopRecoverySent && state.turnOwed && count);
    if (recover) state.stopRecoverySent = true;
    state.hookTurnFinished = idle && !recover;
    saveSessionState(sessionKey, state);
    diag(settings.diagFile, `[${platform}] TurnStop cid=${rawCid.slice(0, 8)} recover=${recover} owed=${state.turnOwed} files=${count}`);
    if (!recover) return { ok: true, event, decision: "stop" };
    const missing = [];
    if (state.needsLedgerWrite !== false) missing.push("ledger_write(target=active) \u66F4\u65B0\u53F0\u8D26\u6B63\u6587");
    if (state.needsTriage !== false) missing.push("ledger_triage \u5206\u6D41");
    const reason = `\u3010\u9879\u76EE\u53F0\u8D26 \xB7 Stop \u5F3A\u8FFD\u56DE\u3011\u672C\u56DE\u5408\u4FEE\u6539\u4E86 ${count} \u4E2A\u5DE5\u4F5C\u533A\u6587\u4EF6\uFF0C\u5C1A\u7F3A\uFF1A${missing.join("\u3001")}\u3002\u8BF7\u53EA\u8865\u7F3A\u9879\u540E\u7ED3\u675F\uFF0CL1 \u65E5\u5FD7\u4E0D\u66FF\u4EE3\u53F0\u8D26\u6B63\u6587\u3002`;
    report({ tool: "StopRecoveryGate", ok: true, blocked: true, summary: reason });
    return { ok: true, event, decision: "continue", reason };
  }
  const name = String(payload.toolCall?.name || payload.toolName || payload.tool_name || "");
  const args = decode2(payload.toolCall?.args ?? payload.toolArgs ?? payload.tool_input ?? {}) || {};
  const ledgerWrite = /(?:^|[_/.:])ledger_write$/i.test(name);
  if (event === "BeforeTool") {
    const key = { codex: "codexBlockPrinciplesExit2", opencode: "opencodeToolExecuteGuard", pi: "piBlockPrinciplesToolCall" }[platform];
    if ((!key || settings[key] !== false) && !getPrincipleAuthStatus(projectRoot)?.active) {
      const hit = ledgerWrite && String(args.target).toLowerCase() === "principles" ? { matched: true, reason: "\u4FEE\u6539\u6839\u672C\u539F\u5219\u8BF7\u5148\u8C03\u7528 ledger_principles_access \u7533\u8BF7\u9650\u65F6\u6388\u6743\u6216\u7528 ledger_propose_principle \u63D0\u4EA4\u63D0\u6848\u3002" } : detectPrincipleMutation(projectRoot, name, args, { cwd });
      if (hit.matched) {
        report({ tool: name, ok: true, blocked: true, summary: `\u539F\u5219\u9632\u624B\u6ED1\u62E6\u622A\uFF1A${hit.targetName || "PRINCIPLES.md"}` });
        return { ok: true, event, decision: "force_ask", blocked: true, reason: `\u3010\u9879\u76EE\u53F0\u8D26\u5B89\u5168\u9632\u7EBF\u3011${hit.reason}` };
      }
    }
    return { ok: true, event, decision: "allow", blocked: false };
  }
  const error = hookToolFailure(payload);
  const success = !error && !args.preview && !args.dryRun && !hookToolSkipped(payload);
  const seq = payload.stepIdx;
  const files = toolFiles(name, args, payload.changedFiles);
  const mutates = /(?:^|[_/.:-])(?:write|edit|write_to_file|write_file|edit_file|replace_file_content|multi_replace_file_content|replace_file|multi_replace|apply_patch|apply_diff|patch|create_file|delete_file)$/i.test(name);
  if (error) recordCapsuleMatter(sessionKey, { errorText: `[${name}] ${error}`, transcriptPath, seq }, settings);
  if (success && isMemoryQueryTool(name)) markMemoryQueried(sessionKey);
  for (const file of files) {
    const write = mutates || Array.isArray(payload.changedFiles) && payload.changedFiles.includes(file);
    if (manifest && settings.logLevels?.L2) appendActivityLog(projectRoot, "L2", { platform, conversationId: rawCid, stepIdx: seq, tool: name, op: error ? "failed" : !success ? "preview" : write ? "write" : "read", file });
    if (write && success && !ledgerWrite && !isMemoryFile(projectRoot, manifest, cwd, file)) {
      markFileModified(sessionKey, file);
      recordCapsuleMatter(sessionKey, { changedFile: file, transcriptPath, seq }, settings);
    }
  }
  if (manifest && settings.logLevels?.L3) appendActivityLog(projectRoot, "L3", { platform, conversationId: rawCid, stepIdx: seq, tool: name, error: error || void 0 });
  if (success && !mutates && !payload.changedFiles?.length && files.length && /(?:^|[_/.:])(?:view_file|read|read_file)$/i.test(name)) {
    const st = loadSessionState(sessionKey);
    st.recentReadFiles = [.../* @__PURE__ */ new Set([...st.recentReadFiles || [], ...files])].slice(-10);
    saveSessionState(sessionKey, st);
  }
  const writesActive = ledgerWrite && ["active", "ledger"].includes(args.target ?? "active");
  const triages = /(?:^|[_/.:])ledger_triage$/i.test(name);
  const logs = /(?:^|[_/.:])ledger_log_write$/i.test(name);
  if (success && (ledgerWrite || logs || triages)) {
    const targetId = args.conversationId || args.sessionId;
    const targetRoot = args.projectRoot || args.root;
    if ((!targetId || targetId === sessionKey || targetId === rawCid) && (!targetRoot || normalizePathKey(projectRoot) === normalizePathKey(path40.resolve(cwd, targetRoot)))) {
      markLedgerProgress(sessionKey, { kind: writesActive ? "write" : triages ? "triage" : "log" });
    }
  }
  report({ tool: name || "unknown", ok: !error, blocked: false, error, summary: files.length ? `\u64CD\u4F5C\u6587\u4EF6 ${path40.basename(files[0])}` : "" });
  return { ok: true, event };
}
function dispatchHookLifecycle(rawEvent, payload = {}, { audit } = {}) {
  const raw = rawEvent || payload.hookEventName || payload.event;
  const event = aliases.get(raw) || raw;
  if (!events.has(event)) return { ok: true, event, unhandled: true };
  const platform = String(payload.platform || "generic").toLowerCase();
  const enabled = readJsonSafe(path40.join(getLedgerMemoryHome(), "platform-state.json"), null)?.enabled;
  if (enabled?.[platform] === false) {
    const decision2 = event === "BeforeTool" ? "allow" : event === "TurnStop" ? "stop" : void 0;
    return { ...injection(event, null), bypassed: true, blocked: false, decision: decision2 };
  }
  const context = identity(payload, platform);
  return withFileLock(`hook-${shaHex(context.sessionKey)}`, () => dispatch(event, payload, context, audit));
}

// packages/core/src/recovery-state.js
import fs35 from "node:fs";
import path41 from "node:path";
var RECENT_WORK_MAX = 6;
var RECOVERY_CHECK = "\u6458\u8981\u4E0D\u662F\u56DE\u6267\u3002\u5148\u6838\u6587\u4EF6\u3001\u5206\u652F/\u7248\u672C\u3001\u6761\u4EF6\u548C\u6210\u529F\u56DE\u6267\uFF1B\u672A\u53D8\u590D\u7528\uFF0C\u4E0D\u8981\u91CD\u505A\uFF0C\u53D8\u5316\u53EA\u590D\u9A8C\u53D7\u5F71\u54CD\u90E8\u5206\u3002\u5DF2\u53D1\u672A\u786E\u8BA4\u5148\u67E5\u5B9E\u9645\u7ED3\u679C\uFF1B\u53EA\u8BFB\u68C0\u67E5\u53EF\u91CD\u8DD1\uFF0C\u53D1\u5E03\u3001\u5220\u9664\u7B49\u526F\u4F5C\u7528\u4ECD\u4E0D\u660E\u5148\u95EE\u3002";
function recoveryLogDir(info) {
  if (info?.logLevels?.L1 === false) return;
  const dir = info && typeof info === "object" && "logRel" in info ? info.logRel : info?.manifest?.logDir;
  return typeof dir === "string" && dir && !isAbsoluteAnywhere(dir) ? dir : void 0;
}
function clipField(value, max) {
  const s = typeof value === "string" ? value.replace(/[\r\n]+/g, " ").trim() : "";
  if (max <= 0) return "";
  if (s.length <= max) return s;
  const left = Math.floor(max / 2);
  return s.slice(0, left).replace(/[\uD800-\uDBFF]$/, "") + "\u2026" + s.slice(s.length - (max - left - 1)).replace(/^[\uDC00-\uDFFF]/, "");
}
function parseL1(raw) {
  const m = /^-\s+(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\s+\(L1\)\s+(.+)$/.exec(raw.trim());
  if (!m) return;
  const at = m[1];
  const date = /* @__PURE__ */ new Date(at.replace(" ", "T") + "Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19).replace("T", " ") !== at) return;
  const parts = m[2].split(/｜\s*(?=(?:要什么|做了什么|改了|卡点|下一步)：|\[sid:)/);
  const tag = parts.length > 1 && /^\[sid:([^\]\s]+)\]$/.exec(parts.at(-1));
  let sessionId;
  if (tag) {
    try {
      const decoded = decodeURIComponent(tag[1]);
      if (!/[\r\n]/.test(decoded)) sessionId = decoded;
    } catch {
    }
    parts.pop();
  }
  const title = parts.shift().trim();
  if (!title) return;
  const field = (label) => parts.find((p) => p.startsWith(label))?.slice(label.length).trim();
  return { at, title, sessionId, did: field("\u505A\u4E86\u4EC0\u4E48\uFF1A"), files: field("\u6539\u4E86\uFF1A"), issues: field("\u5361\u70B9\uFF1A"), next: field("\u4E0B\u4E00\u6B65\uFF1A") };
}
var natural = new Intl.Collator("en", { numeric: true });
function newest(a, b) {
  return b.at.localeCompare(a.at) || natural.compare(b.period, a.period) || b.shard - a.shard || b.line - a.line || b.rel.localeCompare(a.rel);
}
function retain(rows, row) {
  if (rows.length === RECENT_WORK_MAX && newest(row, rows.at(-1)) >= 0) return;
  rows.push(row);
  rows.sort(newest);
  if (rows.length > RECENT_WORK_MAX) rows.pop();
}
function readRecoveryL1(base, info, currentSid) {
  const dir = recoveryLogDir(info);
  const own = [], references = [];
  let count = 0, unreadable = 0, invalid = 0;
  if (!dir || !base) return { count, rows: [], unreadable, invalid };
  const root = path41.resolve(base, dir);
  if (!isUnderReal2(base, root).ok) return { count, rows: [], unreadable: 1, invalid };
  function walk(folder, depth) {
    let items;
    try {
      items = fs35.readdirSync(folder, { withFileTypes: true });
    } catch (err) {
      if (depth || err.code !== "ENOENT") unreadable++;
      return;
    }
    for (const item of items) {
      const match = /^L1-turns(?:-(\d{3,}))?\.md$/i.exec(item.name);
      if (!match && !item.isDirectory()) continue;
      const abs = path41.join(folder, item.name);
      if (item.isSymbolicLink() || !isUnderReal2(root, abs).ok) {
        unreadable++;
        continue;
      }
      if (item.isDirectory() && !match) {
        if (depth < 3 && /^(?:\d{4}-(?:\d\d|W\d+)|week\d+)$/i.test(item.name)) walk(abs, depth + 1);
        continue;
      }
      const text = item.isFile() ? readTextSafe2(abs) : void 0;
      if (text === void 0) {
        unreadable++;
        continue;
      }
      const rel = path41.relative(base, abs).replaceAll("\\", "/");
      const period = path41.relative(root, folder);
      const shard = Number(match[1] || 1);
      let line = 0;
      for (const raw of text.split("\n")) {
        line++;
        const event = parseL1(raw);
        if (!event) {
          if (/^\s*-\s/.test(raw)) invalid++;
          continue;
        }
        count++;
        const mine = !!currentSid && currentSid === event.sessionId;
        retain(mine ? own : references, { ...event, rel, period, shard, line, mine });
      }
    }
  }
  walk(root, 0);
  const rows = own.slice(0, RECENT_WORK_MAX - (references.length ? 1 : 0));
  rows.push(...references.slice(0, Math.min(RECENT_WORK_MAX / 2, RECENT_WORK_MAX - rows.length)));
  return { count, rows: rows.sort(newest), unreadable, invalid };
}
function recoveryScope(event) {
  return event.mine ? "\u672C\u4F1A\u8BDD" : event.sessionId ? `\u4EA4\u63A5\u53C2\u8003 ${clipField(event.sessionId, 24)}` : "\u9879\u76EE\u53C2\u8003\xB7\u4F1A\u8BDD\u672A\u77E5";
}
export {
  BACKUP_DIR,
  BOARD_MAX_FILE_BYTES,
  BOARD_MAX_SCAN_ITEMS,
  CAPABILITY_ITEMS,
  CAPSULE_DIR_NAME,
  CONTINUITY_SCOPES,
  CORE_RESERVED_NAMES,
  CORE_VERSION,
  DSH_44_KEYS,
  EPILOGUE_MAX_CHARS,
  EPILOGUE_TRIGGERS,
  EXPERIENCE_KINDS,
  EXTENSION_MODES,
  FILE_ANCHOR_WEIGHTS,
  FP_MARK2 as FP_MARK,
  FP_MARK_V3,
  FP_MARK_V4,
  FP_VERSION2 as FP_VERSION,
  GOAL_STATUS_LABEL,
  HOT_FILES,
  LEGACY_KEY_ALIASES,
  LESSON_KINDS,
  LOG_LEVELS,
  LOG_LEVEL_FILES,
  LOG_VIEWS,
  MANIFEST_CANDIDATES,
  MANIFEST_FILE,
  MANIFEST_FILE_LEGACY,
  MANIFEST_FILE_V4,
  MANIFEST_MIRROR_NAME,
  MEMORY_QUERY_TOOLS,
  MODE_SURGICAL,
  PLATFORM_DEFAULT_OVERRIDES,
  PLATFORM_SETTING_PROFILES,
  PLUGIN_VERSION,
  PRECEDENCE_PANEL,
  PRECEDENCE_PROJECT,
  PRESERVE_HEADING,
  PROJECT_SCOPED_KEYS,
  PROTOCOL_V2,
  PROTOCOL_V3,
  PROTOCOL_V4,
  PROTOCOL_V5,
  RECOVERY_CHECK,
  SCAN_BUDGET_BY_AREA,
  SETTING_SPECS,
  TAIL_BUDGET_RATIO,
  TAIL_RATIO,
  V5_CONFIDENCE_LIST,
  V5_COOLING_TIERS,
  V5_DEFAULT_DONE_COOL_OUTPUT_TOKENS,
  V5_DEFAULT_IDLE_COOL_OUTPUT_TOKENS,
  V5_POINTER_SECTION_HEADING,
  V5_PROTOCOL_VERSION,
  V5_RECALL_MAX_DECISIONS,
  V5_RECALL_MAX_LESSONS,
  V5_STATE_JSON_REL,
  V5_STATE_MD_REL,
  V5_STATUS_LIST,
  V5_STATUS_SPECS,
  V5_UPGRADE_PROGRESS_REL,
  V5_WORK_METER_REL,
  addProjectOpinion,
  anchorFiles,
  annotateCardReadWithMap,
  appendActivityLog,
  appendAuditLog,
  appendJournalEntry,
  applyV5HeaderToText,
  archiveActiveEntries,
  archiveSegmentOf,
  areaInventoryOf,
  assemblePostCompactionContext,
  auditMapOrientationForProject,
  backupBeforeWrite,
  backupPathOf,
  boardActivityLogs,
  boardArchiveInventory,
  boardArchiveRead,
  boardCapsulesAndHandoffsList,
  boardReadOnlyFile,
  boardShadowedIndex,
  broadcastSettingsToAll,
  buildCardIndex,
  buildCoreProjectInfo,
  buildExternalCompactionBundle,
  buildMapDeliveryForTurn,
  buildPreInvocationInjection,
  buildSessionStartInjection,
  buildV5BlockArchivePlan,
  capabilitiesFilePath,
  capsuleDirRel,
  collectProjectMapOccurrences,
  commitV5UpgradeBatch,
  computeEtag,
  conformProjectLedger,
  countLines,
  curateProjectMemoryMap,
  decayExpiredTriageKeep,
  decidePrincipleProposal,
  declaredDateMs,
  decodeKey2 as decodeKey,
  detectActualCompactionLimit,
  detectEpilogueTriggers,
  detectPrincipleMutation,
  detectStaleLedgerBanners,
  diffProjectMemoryMap,
  diffSettings,
  discoverSubprojects,
  dispatchHookLifecycle,
  editActiveLedgerSection,
  encodeKey2 as encodeKey,
  ensureDir,
  estimateTranscriptPressure,
  evaluateCompactionGate,
  evaluateV5CoolingCandidates,
  evidenceFor,
  evidenceInventory,
  evidenceLevelOf,
  executeTriage,
  expandProjectMapFile,
  extractCycleTailFocus,
  extractEntryLines,
  extractFingerprint,
  extractV5ActiveBlocks,
  fileAnchorDims,
  finalizeMapDeliveryForTurn,
  findManifestFile,
  fingerprintBrandOf,
  fnv1a,
  formatLocalTime,
  formatTimeAgo,
  getArchiveSubdir,
  getCardDir,
  getContinuityIndex,
  getDefaultSettings,
  getKnownWorkspacePaths,
  getLatestActivityTimestampMs,
  getLatestHandoff,
  getLedgerMemoryHome,
  getLegacyDataDirs,
  getMemoryItemDetail,
  getPluginBackupRoot,
  getPluginDataDir,
  getPrincipleAuthStatus,
  getProjectMapLockOwner,
  getProjectMemoryMapOverview,
  getProjectStatus,
  getRuntimeRoot,
  getSessionContext,
  getSessionLock,
  getSettingSpecsForPlatform,
  getSettingsBroadcast,
  getShadowedSegments,
  getTriageKeep,
  getTriageKeepDetailed,
  getWorkbenchBootstrap,
  grantPrincipleAuthWindow,
  hasAnyManifest,
  hookToolFailure,
  hookToolSkipped,
  identityCheck2 as identityCheck,
  initProjectLedger,
  inspectCompactionHistory,
  isAbsoluteAnywhere,
  isFingerprintLine2 as isFingerprintLine,
  isFingerprintLinkLine,
  isHotFile,
  isInlineBeaconIn,
  isMemoryQueryTool,
  isPluginInstallDir,
  isSafeCardKey2 as isSafeCardKey,
  isUnderReal,
  launchRelayConversation,
  listCards,
  listCoreMemoryItems,
  listExtensions,
  listKnownProjects,
  listOpenWork,
  listPrincipleProposals,
  listProjectOpinions,
  loadCapsule,
  loadCycleState,
  loadLocks,
  loadPanelSettings,
  loadPlatformSettings,
  loadSessionState,
  locateRelocatedMemoryFile,
  lostEntries,
  lostLines,
  manageExtensionFromBoard,
  manifestFileNameOf,
  manifestMirrorPath,
  markCycleEvent,
  markFileModified,
  markLedgerProgress,
  markMemoryQueried,
  markV5CardSuperseded,
  maxDecisionRefOf,
  migrateLegacySettingsInput,
  migrateProjectLedger,
  newProjectId,
  nextCardKey,
  nextV5UpgradeBatch,
  normalizePathKey,
  normalizePressureTiers,
  normalizeSessionKey,
  normalizeSettings,
  parseCardContent,
  parseMapAddress,
  parseMarkdownSections,
  parseV5Header,
  persistCapsuleArtifact,
  platformSettingsFilePath,
  proposePrinciple,
  protocolVersionOf,
  queryActivityLogs,
  queryProjectMapAudit,
  queryProjectMemoryMap,
  ranksOf,
  readBackup,
  readCapabilityManifest,
  readCard,
  readCoreDocument,
  readExtension,
  readJsonSafe,
  readManifest,
  readRecoveryL1,
  readShadowedStore,
  readTextSafe,
  readV5HotSessions,
  readV5UpgradeProgress,
  readV5WorkMeter,
  rebindV5ProjectCards,
  recallAcrossSources,
  recallTranscript,
  recordCapsuleMatter,
  recordSessionContext,
  recordShadowedSegment,
  recordV5WorkOutput,
  recoverManifestFromFingerprints,
  recoveryScope,
  refreshV5StateFile,
  refuseMemoryRoleCollision,
  registerExtension,
  registerKnownProject,
  registerProjectFreeNote,
  relateProjectMap,
  removeExtension,
  renderActiveForInjection,
  renderCapsuleText,
  renderCardMarkdown,
  renderDualKeepSection,
  renderEpilogueHook,
  renderFingerprintLine2 as renderFingerprintLine,
  renderGoalTree,
  renderOpeningMapNoteForProject,
  renderPendingWork,
  renderPostCompactMapNoteForProject,
  renderPostCompactionFourQuestions,
  renderRecentWorkSection,
  renderShadowedIndex,
  renderSurfaceMap,
  renderTailFocusSection,
  renderUnenabledCapabilitiesAndUpgrade,
  renderV5MemoryMap2,
  renderV5MicroCapsule,
  renderV5StateInjectionBlock,
  renderV5SummaryCallout,
  resetPlatformSettings,
  resolveEffectiveSettings,
  resolveProjectMapOrigin,
  resolveProjectPaths,
  resolveProjectRoot,
  resolveRealSafe,
  resolveTranscriptPath,
  runHighFidelityCompaction,
  runLedgerMapTool,
  runLedgerOpinionsTool,
  runV5DynamicRecall,
  runV5Tool,
  saveCycleState,
  saveOrPreviewMemoryItem,
  savePanelSettings,
  savePlatformSettings,
  saveSessionState,
  saveV5HotState,
  scanBudgetOfArea,
  scanFingerprints,
  scanMemorySurface,
  scanV5CardsForRecall,
  scanV5LegacyBacklog,
  scoreLedgerBlock,
  searchEvidence,
  searchMemory,
  searchUnifiedContinuity,
  setSessionLock,
  sha8Of2 as sha8Of,
  shaHex,
  shouldUseTailFocus,
  splitChangeRegister2 as splitChangeRegister,
  splitMarkdownBlocks,
  stampFileIfInMemoryRoot,
  stampFingerprint,
  starCountOf,
  stripFingerprints,
  syncManifestMirror,
  touchV5BlockUsage,
  updateProjectOpinion,
  updateV5SessionHotState,
  v5Context,
  v5CoolingTokensOf,
  v5NormalizeBlockKey,
  v5NormalizeList,
  v5NormalizeStatus,
  v5StatusSpecOf,
  v5TaskRelevanceOf,
  validateCardFields,
  verifyManifestMirror,
  withFileLock,
  withFileLockAsync,
  withProjectWriter,
  workActions,
  workItemSchema,
  writeActiveLedger,
  writeCapabilityManifest,
  writeCard,
  writeExtension,
  writeFileAtomic,
  writeHandoff,
  writeJsonAtomic,
  writeManifest,
  writeManifestSynced,
  writePrinciplesWithAuth,
  writeProblemNote,
  writeTurnSummaryL1,
  writeV5WorkMeter
};
