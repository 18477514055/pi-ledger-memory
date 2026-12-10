// packages/core/src/protocol.js
import fs from "node:fs";
import path from "node:path";
var MANIFEST_FILE_V4 = ".ledger-memory.json";
var MANIFEST_FILE_LEGACY = ".dsh-ledger.json";
var MANIFEST_CANDIDATES = [MANIFEST_FILE_V4, MANIFEST_FILE_LEGACY];
var MANIFEST_FILE = MANIFEST_FILE_V4;
var PROTOCOL_V4 = 4;
var PROTOCOL_V3 = 3;
var PROTOCOL_V2 = 2;
var CORE_VERSION = "3.0.0";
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
  if (Number(manifest.protocolVersion) >= PROTOCOL_V4) return PROTOCOL_V4;
  if (manifestFileName === MANIFEST_FILE_V4 || manifest._manifestFile === MANIFEST_FILE_V4) {
    return PROTOCOL_V4;
  }
  if (Number(manifest.protocolVersion) === PROTOCOL_V3 || manifest.memoryRoot) {
    return PROTOCOL_V3;
  }
  return PROTOCOL_V2;
}
function manifestFileNameOf(manifest, projectRoot = null) {
  if (manifest?._manifestFile === MANIFEST_FILE_V4 || Number(manifest?.protocolVersion) >= PROTOCOL_V4) {
    return MANIFEST_FILE_V4;
  }
  if (manifest?._manifestFile === MANIFEST_FILE_LEGACY) {
    return MANIFEST_FILE_LEGACY;
  }
  if (projectRoot) {
    const found = findManifestFile(projectRoot);
    if (found) return found.fileName;
  }
  return MANIFEST_FILE_V4;
}
function fingerprintBrandOf(manifest, projectRoot = null) {
  const fn = manifest?._manifestFile || (projectRoot ? findManifestFile(projectRoot)?.fileName : null);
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
  if (!platform || cid.includes(":")) return cid;
  const p = String(platform).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return p ? `${p}:${cid}` : cid;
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
      const stat = fs2.statSync(lockPath);
      if (Date.now() - stat.mtimeMs > staleMs) {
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
import fs3 from "node:fs";
import path3 from "node:path";
import crypto2 from "node:crypto";
var FP_VERSION = 1;
var FP_MARK_V4 = "<!-- ledger-memory-fp:";
var FP_MARK_V3 = "<!-- dsh-ledger-fp:";
var FP_MARK = FP_MARK_V4;
var KIND_RE = /^[a-z][a-z0-9_-]*$/;
var PROJ_RE = /^[0-9a-f]{16}$/;
var SHA8_RE = /^[0-9a-f]{8}$/;
var FP_FIELDS_PATTERN = "v=(\\d+)\\s+kind=([a-z][a-z0-9_-]*)\\s+project=([0-9a-f]{16})\\s+key=(\\S+?)\\s+check=([0-9a-f]{8})\\s+seal=([0-9a-f]{8})";
var FP_COMMENT_RE = new RegExp(`<!--\\s*(ledger-memory-fp|dsh-ledger-fp):\\s*${FP_FIELDS_PATTERN}\\s*-->`);
var FP_FRONT_RE = new RegExp(`^(ledger-fp-front|dsh-fp-front):\\s*${FP_FIELDS_PATTERN}\\s*$`, "m");
var FP_LINK_RE = new RegExp(
  `^\\s*\\[(ledger-fp-link|dsh-fp-link)\\]:\\s*(ledger-memory-fp|dsh-ledger-fp)\\s+${FP_FIELDS_PATTERN}\\s*$`,
  "m"
);
var FP_LEGACY_RE = /<!--\s*(?:ledger-memory-fp|dsh-ledger-fp):\s*v=(\d+)\s+kind=([a-z][a-z0-9_-]*)\s+project=([0-9a-f]{16})\s+key=(\S+?)\s+sha8=([0-9a-f]{8})\s*-->/;
var INLINE_RE = /<!--(ledger-id|dsh-id):([0-9a-f]{16}):([^\s<>]+?)-->/;
var INLINE_RE_GLOBAL = /\s*<!--(?:ledger-id|dsh-id):[0-9a-f]{16}:[^\s<>]+?-->/g;
function newProjectId() {
  return crypto2.randomBytes(8).toString("hex");
}
function sha8Of(text) {
  return crypto2.createHash("sha256").update(String(text ?? ""), "utf8").digest("hex").slice(0, 8);
}
function identityCheck(v, kind, project, key) {
  return sha8Of(`${v}|${kind}|${project}|${key}`);
}
function encodeKey(raw) {
  let s = String(raw ?? "");
  s = s.replace(/%/g, "%25");
  s = s.replace(/ /g, "%20").replace(/</g, "%3C").replace(/>/g, "%3E");
  s = s.replace(/[\u0000-\u001f\u007f]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"));
  return s;
}
function decodeKey(enc) {
  return String(enc ?? "").replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
function keyIsSafe(key) {
  return typeof key === "string" && key !== "" && !/[\s<>]|-->|[\u0000-\u001f\u007f]/.test(key);
}
function resolveBrand(brand) {
  return brand === "v3" || brand === "dsh" ? "v3" : "v4";
}
function isFingerprintLine(line) {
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
  let text = String(rawText ?? "").replace(/^\uFEFF/, "");
  const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fmMatch && FP_FRONT_RE.test(fmMatch[1])) {
    const restLines = fmMatch[1].split(/\r?\n/).filter((l) => !/^\s*(?:ledger-fp-front|dsh-fp-front):\s*/.test(l));
    const after = text.slice(fmMatch[0].length);
    if (restLines.length === 0) {
      text = after;
    } else {
      text = `---
${restLines.join("\n")}
---
${after}`;
    }
  }
  const lines = text.split(/\r?\n/);
  const cleaned = [];
  for (const line of lines) {
    if (FP_COMMENT_RE.test(line) || FP_LEGACY_RE.test(line) || isFingerprintLinkLine(line)) {
      continue;
    }
    cleaned.push(line.replace(INLINE_RE_GLOBAL, ""));
  }
  return cleaned.join("\n").replace(/\n+$/, "\n").replace(/^\n+/, "");
}
function renderFingerprintLine(f) {
  const v = Number.isFinite(f?.v) ? f.v : FP_VERSION;
  const kind = String(f?.kind ?? "");
  const project = String(f?.project ?? "");
  const key = String(f?.key ?? "-") || "-";
  const brand = resolveBrand(f?.brand);
  if (!KIND_RE.test(kind)) throw new Error(`\u6307\u7EB9 kind \u975E\u6CD5: ${kind}`);
  if (!PROJ_RE.test(project)) throw new Error(`\u6307\u7EB9 project \u975E\u6CD5: ${project}`);
  if (!keyIsSafe(key)) throw new Error(`\u6307\u7EB9 key \u975E\u6CD5: ${key}`);
  const check = identityCheck(v, kind, project, key);
  const seal = SHA8_RE.test(String(f?.seal ?? "")) ? String(f.seal) : sha8Of("");
  const tag = brand === "v3" ? "dsh-ledger-fp" : "ledger-memory-fp";
  return `<!-- ${tag}: v=${v} kind=${kind} project=${project} key=${key} check=${check} seal=${seal} -->`;
}
function stampFingerprint(rawText, meta) {
  const v = Number.isFinite(meta?.v) ? meta.v : FP_VERSION;
  const kind = String(meta?.kind ?? "");
  const project = String(meta?.project ?? "");
  const encodedKey = encodeKey(meta?.key ?? "-");
  const brand = resolveBrand(meta?.brand);
  if (!KIND_RE.test(kind)) throw new Error(`\u6307\u7EB9 kind \u975E\u6CD5: ${kind}`);
  if (!PROJ_RE.test(project)) throw new Error(`\u6307\u7EB9 project \u975E\u6CD5: ${project}`);
  if (!keyIsSafe(encodedKey)) throw new Error(`\u6307\u7EB9 key \u975E\u6CD5: ${encodedKey}`);
  const body = stripFingerprints(rawText);
  const check = identityCheck(v, kind, project, encodedKey);
  const seal = sha8Of(body);
  const fields = `v=${v} kind=${kind} project=${project} key=${encodedKey} check=${check} seal=${seal}`;
  const inlinePrefix = brand === "v3" ? "dsh-id" : "ledger-id";
  const frontKey = brand === "v3" ? "dsh-fp-front" : "ledger-fp-front";
  const linkKey = brand === "v3" ? "dsh-fp-link" : "ledger-fp-link";
  const linkTag = brand === "v3" ? "dsh-ledger-fp" : "ledger-memory-fp";
  const bodyLines = body.split("\n");
  let beaconPlaced = false;
  for (let i = 0; i < bodyLines.length; i++) {
    if (bodyLines[i].trim() !== "" && !bodyLines[i].startsWith("---")) {
      bodyLines[i] = `${bodyLines[i]} <!--${inlinePrefix}:${project}:${encodedKey}-->`;
      beaconPlaced = true;
      break;
    }
  }
  const bodyWithBeacon = bodyLines.join("\n").replace(/\n+$/, "");
  const frontmatter = `---
${frontKey}: ${fields}
---`;
  const linkLine = `[${linkKey}]: ${linkTag} ${fields}`;
  if (!beaconPlaced) {
    return `${frontmatter}
${renderFingerprintLine({ v, kind, project, key: encodedKey, seal, brand })}

${linkLine}
`;
  }
  return `${frontmatter}
${bodyWithBeacon}

${linkLine}
`;
}
function parseMatchedFields(m, offset, source, brandToken) {
  const v = Number(m[offset]);
  const kind = m[offset + 1];
  const project = m[offset + 2];
  const encodedKey = m[offset + 3];
  const check = m[offset + 4];
  const seal = m[offset + 5];
  const expectedCheck = identityCheck(v, kind, project, encodedKey);
  const brand = String(brandToken || "").startsWith("dsh") ? "v3" : "v4";
  return {
    v,
    kind,
    project,
    key: decodeKey(encodedKey),
    encodedKey,
    check,
    seal,
    brand,
    valid: check === expectedCheck,
    source
  };
}
function extractFingerprint(rawText) {
  const text = String(rawText ?? "");
  const body = stripFingerprints(text);
  const actualSeal = sha8Of(body);
  const candidates = [];
  const fmMatch = text.match(FP_FRONT_RE);
  if (fmMatch) candidates.push(parseMatchedFields(fmMatch, 2, "frontmatter", fmMatch[1]));
  const linkMatch = text.match(FP_LINK_RE);
  if (linkMatch) candidates.push(parseMatchedFields(linkMatch, 3, "link", linkMatch[1]));
  const commentMatch = text.match(FP_COMMENT_RE);
  if (commentMatch) candidates.push(parseMatchedFields(commentMatch, 2, "comment", commentMatch[1]));
  const validFull = candidates.find((c) => c.valid);
  if (validFull) {
    return {
      ...validFull,
      sealMatches: validFull.seal === actualSeal,
      carriersFound: candidates.length + (INLINE_RE.test(text) ? 1 : 0)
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
      key: decodeKey(legacyMatch[4]),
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
  const inlineMatch = text.match(INLINE_RE);
  if (inlineMatch) {
    return {
      v: FP_VERSION,
      kind: "unknown",
      project: inlineMatch[2],
      key: decodeKey(inlineMatch[3]),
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
      entries = fs3.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === ".git" || ent.name === "node_modules") continue;
      const full = path3.join(dir, ent.name);
      if (!isUnderReal(scanRoot, full)) continue;
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        try {
          const stat = fs3.statSync(full);
          if (stat.size > 2 * 1024 * 1024) continue;
          const text = fs3.readFileSync(full, "utf8");
          const fp = extractFingerprint(text);
          if (!fp) continue;
          const rel = path3.relative(scanRoot, full).replace(/\\/g, "/");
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
  const raw = fs3.existsSync(filePath) ? fs3.readFileSync(filePath, "utf8") : "";
  const stamped = stampFingerprint(raw, meta);
  writeFileAtomic(filePath, stamped);
  return stamped;
}

// packages/core/src/manifest-mirror.js
import fs4 from "node:fs";
import path4 from "node:path";
var MANIFEST_MIRROR_NAME = MANIFEST_FILE_V4;
function cleanManifestForDisk(manifest) {
  const copy = { ...manifest };
  delete copy._manifestFile;
  return copy;
}
function manifestMirrorPath(projectRoot, manifest) {
  if (!manifest?.memoryRoot) return null;
  const root = resolveRealSafe(projectRoot);
  const memDir = path4.join(root, manifest.memoryRoot);
  if (!isUnderReal(root, memDir)) return null;
  const fileName = manifestFileNameOf(manifest, root);
  const mirrorAbs = path4.join(memDir, fileName);
  if (!isUnderReal(memDir, mirrorAbs)) return null;
  return mirrorAbs;
}
function writeManifestSynced(projectRoot, manifest) {
  const root = resolveRealSafe(projectRoot);
  const fileName = manifestFileNameOf(manifest, root);
  const rootPath = path4.join(root, fileName);
  const serialized = JSON.stringify(cleanManifestForDisk(manifest), null, 2) + "\n";
  writeFileAtomic(rootPath, serialized);
  const mirrorPath = manifestMirrorPath(root, { ...manifest, _manifestFile: fileName });
  if (!mirrorPath || mirrorPath === rootPath) {
    return { ok: true, fileName, rootPath, mirrorPath: null, mirrorSynced: false, mirrorSkipped: true };
  }
  try {
    ensureDir(path4.dirname(mirrorPath));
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
  const rootPath = path4.join(root, fileName);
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
  const rootPath = path4.join(root, fileName);
  const mirrorPath = manifestMirrorPath(root, { ...manifest, _manifestFile: fileName });
  if (!mirrorPath || !fs4.existsSync(rootPath)) {
    return { ok: false, skipped: true };
  }
  const rootText = fs4.readFileSync(rootPath, "utf8");
  ensureDir(path4.dirname(mirrorPath));
  writeFileAtomic(mirrorPath, rootText);
  return { ok: true, fileName, mirrorPath };
}

// packages/core/src/backup.js
import fs5 from "node:fs";
import path5 from "node:path";
var BACKUP_DIR = "_backup";
var HOT_FILES = /* @__PURE__ */ new Set(["LEDGER.md", "JOURNAL.md", "PRINCIPLES.md"]);
function isHotFile(filePath) {
  return HOT_FILES.has(path5.basename(String(filePath || "")));
}
function backupPathOf(memoryRoot, targetFilePath, kindLabel = "") {
  const baseName = path5.basename(String(targetFilePath || ""));
  const bakName = isHotFile(baseName) ? `${baseName}.bak` : `${kindLabel ? `${kindLabel}-` : ""}${baseName}.bak`;
  const dir = path5.join(memoryRoot, BACKUP_DIR);
  const abs = path5.join(dir, bakName);
  if (!isUnderReal(memoryRoot, abs)) {
    throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1A\u5907\u4EFD\u8DEF\u5F84\u8D8A\u754C (${abs})`);
  }
  return abs;
}
function backupBeforeWrite(memoryRoot, targetFilePath, kindLabel = "") {
  try {
    if (!targetFilePath || !fs5.existsSync(targetFilePath)) {
      return { ok: true, skipped: true };
    }
    const prev = fs5.readFileSync(targetFilePath, "utf8");
    const bakPath = backupPathOf(memoryRoot, targetFilePath, kindLabel);
    ensureDir(path5.dirname(bakPath));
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

// packages/core/src/memory-role-guard.js
import fs6 from "node:fs";
import path6 from "node:path";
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
    if (fs6.lstatSync(targetAbs).isSymbolicLink()) {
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
      const otherDirAbs = resolveRealSafe(path6.join(memoryRoot, spec.dir));
      if (isUnderReal(otherDirAbs, targetAbs) && normalizePathKey(otherDirAbs) !== normalizePathKey(memoryRoot)) {
        return {
          ok: false,
          status: 409,
          reason: `\u89D2\u8272\u9632\u6DF7\u7528\u62D2\u7EDD\uFF1A\u76EE\u6807\u843D\u5165\u53E6\u4E00\u8BB0\u5FC6\u7C7B\u522B ${role} \u7684\u5361\u7247\u76EE\u5F55 (${spec.dir})\u3002`
        };
      }
    }
    if (spec.file) {
      const otherFileAbs = resolveRealSafe(path6.join(memoryRoot, spec.file));
      if (normalizePathKey(otherFileAbs) === targetKey) {
        return {
          ok: false,
          status: 409,
          reason: `\u89D2\u8272\u9632\u6DF7\u7528\u62D2\u7EDD\uFF1A\u76EE\u6807\u6587\u4EF6\u540C\u65F6\u767B\u8BB0\u4E3A ${targetKind} \u4E0E ${role}\u3002`
        };
      }
    }
  }
  const conventionalPrinciples = path6.join(memoryRoot, "PRINCIPLES.md");
  let principlesPresent = false;
  try {
    fs6.lstatSync(conventionalPrinciples);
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
import path10 from "node:path";

// packages/core/src/project.js
import fs8 from "node:fs";
import path9 from "node:path";
import os3 from "node:os";

// packages/core/src/settings.js
import path7 from "node:path";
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
    mechanism: "\u901A\u8FC7 config.toml \u6302\u8F7D\u672C\u5730 MCP \u4E0E hooks.json \u751F\u547D\u5468\u671F\u94A9\u5B50\uFF08PreToolUse \u9000\u51FA\u7801 2 \u7269\u7406\u963B\u65AD\u5199\u539F\u5219\u3001PreCompact/PostCompact \u538B\u7F29\u524D\u540E\u9AD8\u4FDD\u771F\u91CD\u6CE8\uFF09\u3002"
  },
  pi: {
    id: "pi",
    name: "Pi Coding Agent",
    badge: "\u539F\u751F TypeScript Extension",
    mechanism: "\u901A\u8FC7\u8FDB\u7A0B\u5185 TypeScript \u6269\u5C55\u539F\u751F\u6CE8\u518C\u53F0\u8D26\u5DE5\u5177\u4E0E /ledger \u547D\u4EE4\uFF0C\u4EE5 tool_call \u94A9\u5B50\u7269\u7406\u963B\u65AD\u539F\u5219\u6539\u5199\u5E76\u4E0E\u8BB0\u5FC6\u67A2\u7EBD\u5F02\u6B65\u534F\u540C\u3002"
  },
  opencode: {
    id: "opencode",
    name: "OpenCode",
    badge: "JS \u8FDB\u7A0B\u5185\u63D2\u4EF6\u94A9\u5B50\uFF08Phase 2\uFF09",
    mechanism: "\u901A\u8FC7 Streamable HTTP MCP \u4E0E .opencode/plugins JS \u94A9\u5B50\uFF08tool.execute.before\uFF09\u5B9E\u73B0\u539F\u5219\u7269\u7406\u9632\u7EBF\u4E0E\u4E8B\u4EF6\u91C7\u96C6\u3002"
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
    platforms: ["antigravity", "codex"],
    exclusive: true,
    kind: "boolean",
    label: "Stop Hook \u6536\u5C3E\u9632\u6F0F\u5F3A\u8FFD\u56DE",
    default: true,
    hint: "\u3010Hook \u5E73\u53F0\u4E13\u5C5E\u3011\u672C\u56DE\u5408\u6539\u8FC7\u4EE3\u7801\u6587\u4EF6\u5374\u672A\u843D\u76D8\u53F0\u8D26\u65F6\uFF0C\u7531 Stop \u94A9\u5B50\u81EA\u52A8\u8FFD\u56DE\u4E00\u6B21\u5B8C\u6210\u540C\u6B65\u3002"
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
    hint: "\u3010Codex \u4E13\u5C5E\u3011\u5728 Codex \u89E6\u53D1\u538B\u7F29\u524D\u81EA\u52A8\u843D\u76D8 V4/V3 \u9010\u5B57\u80F6\u56CA\u4E0E\u88AB\u538B\u6BB5\u8DEF\u6807\u3002"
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
    hint: "\u3010Codex \u4E13\u5C5E\u3011\u5728 Codex \u538B\u7F29\u5B8C\u6210\u540E\u7ACB\u523B\u5C06\u53F0\u8D26\u4E0E\u672B\u5C3E\u7126\u70B9\u63A8\u56DE\u4E0A\u4E0B\u6587\u3002"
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
  const dir = path7.join(getPluginDataDir(), "settings");
  ensureDir(dir);
  return dir;
}
function legacyGlobalSettingsPath() {
  return path7.join(getPluginDataDir(), "panel-settings.json");
}
function platformSettingsFilePath(platform = "antigravity") {
  const safe = String(platform || "antigravity").toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return path7.join(settingsDirPath(), `${safe || "antigravity"}.json`);
}
function getBroadcastPath(platform = null) {
  if (!platform) return path7.join(getPluginDataDir(), "settings-broadcast.json");
  const safe = String(platform).toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return path7.join(settingsDirPath(), `broadcast-${safe}.json`);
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
import fs7 from "node:fs";
import os2 from "node:os";
import path8 from "node:path";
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
  const periodDir = path8.join(logDir, period);
  ensureDir(periodDir);
  const base = LOG_LEVEL_FILES[fileKey] || LOG_LEVEL_FILES.L0;
  for (let n = 1; n <= LOG_SHARD_MAX_COUNT; n++) {
    const abs = path8.join(periodDir, shardFileName(base, n));
    let size = 0;
    try {
      size = fs7.statSync(abs).size;
    } catch {
      size = 0;
    }
    if (size < LOG_SHARD_MAX_BYTES) return abs;
  }
  return path8.join(periodDir, shardFileName(base, LOG_SHARD_MAX_COUNT));
}
function formatDshLogLine(level, timeStr, record = {}, settings = {}) {
  const shortSid = record.conversationId ? String(record.conversationId).slice(0, 8) : "";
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
    const tag2 = shortSid ? `user:${shortSid}` : "user";
    return `- ${timeStr} (${tag2}) ${flattenOneLine(record.userInput || record.text || "", userMax)}`;
  }
  if (level === "L2") {
    const op = record.op || "access";
    const tag2 = shortSid ? `${op}:${shortSid}` : op;
    return `- ${timeStr} (${tag2}) ${flattenOneLine(`${record.file || ""} [${record.tool || ""}]`, briefMax)}`;
  }
  if (level === "L3") {
    const tag2 = shortSid ? `tool:${shortSid}` : "tool";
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
  const sidMatch = kind.match(/:([A-Za-z0-9_-]{4,})$/);
  const conversationId = sidMatch ? sidMatch[1] : void 0;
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
  return { ts, time, level, subKind, kind, conversationId, text, summary, nextStep, raw: rawLine };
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
    const settings = resolveEffectiveSettings(manifest);
    if (!settings.logLevels?.[level]) return { ok: true, skipped: "level_disabled" };
    const paths = resolveProjectPaths(projectRoot, manifest);
    ensureDir(paths.logDir);
    const now = /* @__PURE__ */ new Date();
    const timeStr = formatLocalTime(now, true);
    const fileKey = level === "L0" && isAuditL0Action(record) ? "L0_AUDIT" : level;
    const filePath = resolveLogTargetFile(paths.logDir, fileKey, now, manifest.archiveWeekMode || "month");
    const line = formatDshLogLine(level, timeStr, record, settings);
    const needsHeader = !fs7.existsSync(filePath) || fs7.statSync(filePath).size === 0;
    const prefix = needsHeader ? LOG_HEADERS[fileKey] || "" : "";
    fs7.appendFileSync(filePath, `${prefix}${line}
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
      entries = fs7.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path8.join(d, ent.name);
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
  if (!fs7.existsSync(paths.logDir)) {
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
  const shortCid = conversationId ? String(conversationId).slice(0, 8) : null;
  const defaultLimit = Number(settings.logDefaultLimit) || 30;
  const pageSize = Math.max(1, Math.min(200, Number(limit) || defaultLimit));
  const offset = Math.max(0, Number(cursor) || 0);
  const scanCap = Math.min(4e3, offset + pageSize * 3 + 200);
  for (const file of files) {
    const lines = fs7.readFileSync(file.abs, "utf8").split(/\r?\n/).filter(Boolean).reverse();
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
  const dir = path8.join(getPluginDataDir(), "capsules");
  ensureDir(dir);
  return dir;
}
function capsuleFilePath(conversationId) {
  const safeId = String(conversationId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return path8.join(capsuleDir(), `${safeId}.json`);
}
function pruneCapsuleStoreSessions(maxSessions = 40) {
  const limit = Math.max(1, Number(maxSessions) || 40);
  try {
    const dir = capsuleDir();
    const files = fs7.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".json")).map((e) => {
      const abs = path8.join(dir, e.name);
      return { abs, mtimeMs: fs7.statSync(abs).mtimeMs };
    }).sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (files.length > limit) {
      for (const stale of files.slice(limit)) {
        try {
          fs7.unlinkSync(stale.abs);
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
  if (explicitPath && fs7.existsSync(explicitPath)) return explicitPath;
  if (conversationId) {
    const cap = loadCapsule(conversationId);
    if (cap?.transcriptPath && fs7.existsSync(cap.transcriptPath)) {
      return cap.transcriptPath;
    }
    const candidate = path8.join(
      os2.homedir(),
      ".gemini",
      "antigravity",
      "brain",
      String(conversationId),
      ".system_generated",
      "logs",
      "transcript.jsonl"
    );
    if (fs7.existsSync(candidate)) return candidate;
  }
  const brainDir = path8.join(os2.homedir(), ".gemini", "antigravity", "brain");
  if (!fs7.existsSync(brainDir)) return null;
  try {
    let bestPath = null;
    let bestMtime = 0;
    for (const ent of fs7.readdirSync(brainDir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const p = path8.join(brainDir, ent.name, ".system_generated", "logs", "transcript.jsonl");
      if (!fs7.existsSync(p)) continue;
      const mtime = fs7.statSync(p).mtimeMs;
      if (mtime > bestMtime) {
        bestMtime = mtime;
        bestPath = p;
      }
    }
    return bestPath;
  } catch {
    return null;
  }
}
function detectActualCompactionLimit({ modelWindowTokens = 1e6 } = {}) {
  const brainDir = path8.join(os2.homedir(), ".gemini", "antigravity", "brain");
  let binaryMtime = 0;
  let binarySize = 0;
  try {
    const lsPath = path8.join(
      process.env.LOCALAPPDATA || path8.join(os2.homedir(), "AppData", "Local"),
      "Programs",
      "antigravity",
      "resources",
      "bin",
      "language_server.exe"
    );
    if (fs7.existsSync(lsPath)) {
      const st = fs7.statSync(lsPath);
      binaryMtime = st.mtimeMs;
      binarySize = st.size;
    }
  } catch {
  }
  let patchManifestLimit = 0;
  try {
    const patchesDir = path8.join(os2.homedir(), ".gemini", "agy-patches");
    if (binarySize > 0 && fs7.existsSync(patchesDir)) {
      const files = fs7.readdirSync(patchesDir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".json") && e.name.toLowerCase().includes("language_server")).map((e) => {
        const full = path8.join(patchesDir, e.name);
        return { full, mtime: fs7.statSync(full).mtimeMs };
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
  if (fs7.existsSync(brainDir)) {
    try {
      for (const ent of fs7.readdirSync(brainDir, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const p = path8.join(brainDir, ent.name, ".system_generated", "logs", "transcript.jsonl");
        if (!fs7.existsSync(p)) continue;
        const stat = fs7.statSync(p);
        if (binaryMtime > 0 && stat.mtimeMs < binaryMtime) continue;
        const parsed = [];
        for (const line of fs7.readFileSync(p, "utf8").split(/\r?\n/)) {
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
  if (!transcriptPath || !fs7.existsSync(transcriptPath)) {
    return { available: false, totalChars: 0, stepCount: 0, ratio: 0 };
  }
  try {
    const stat = fs7.statSync(transcriptPath);
    const raw = fs7.readFileSync(transcriptPath, "utf8");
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
    let cumulativeCacheReadTokens = 0;
    let hasTokenMetrics = false;
    for (let i = 0; i < parsed.length; i++) {
      const obj = parsed[i];
      if (Number.isFinite(obj.step_index)) lastStepIdx = Math.max(lastStepIdx, obj.step_index);
      const typeStr = String(obj.type || "").toLowerCase();
      const isCp = typeStr.includes("compact") || typeStr === "checkpoint" || obj.source === "SYSTEM" && String(obj.content || "").includes("Conversation compacted");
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
      const outTok = Number(obj.output_tokens);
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
    const totalChars = stat.size;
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
        cumulativeOutputTokens,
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
  if (!targetPath || !fs7.existsSync(targetPath)) {
    return {
      ok: false,
      error: "\u672A\u627E\u5230\u5F53\u524D\u4F1A\u8BDD\u7684 transcript.jsonl \u8F68\u8FF9\u6587\u4EF6\uFF0C\u65E0\u6CD5\u6267\u884C\u9010\u5B57\u56DE\u67E5\u3002",
      capsuleFallback: cap
    };
  }
  const lines = fs7.readFileSync(targetPath, "utf8").split(/\r?\n/).filter(Boolean);
  const events = [];
  for (let i = 0; i < lines.length; i++) {
    try {
      const obj = JSON.parse(lines[i]);
      const seq = Number.isFinite(obj.step_index) ? obj.step_index : i;
      events.push({ seq, ...obj });
    } catch {
    }
  }
  if (mode === "index") {
    const index = events.filter((e) => e.seq >= fromSeq && e.seq <= toSeq).map((e) => {
      const text = String(e.content || "");
      return {
        seq: e.seq,
        type: e.type || e.source || "step",
        time: e.created_at || "",
        chars: text.length + String(e.thinking || "").length,
        summary: text.replace(/\r?\n/g, " ").slice(0, 120)
      };
    });
    return { ok: true, mode: "index", totalEvents: events.length, items: index };
  }
  const selected = mode === "events" && Array.isArray(seqs) && seqs.length > 0 ? events.filter((e) => seqs.includes(e.seq)) : events.filter((e) => e.seq >= fromSeq && e.seq <= toSeq);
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
  return path9.join(getPluginDataDir(), "locks.json");
}
function registryFilePath() {
  return path9.join(getPluginDataDir(), "projects.json");
}
function sessionContextFilePath() {
  return path9.join(getPluginDataDir(), "session-context.json");
}
function isPluginInstallDir(dirPath) {
  if (!dirPath) return false;
  try {
    const norm = normalizePathKey(dirPath);
    const defaultInstall = normalizePathKey(
      path9.join(os3.homedir(), ".gemini", "config", "plugins", "agy-ledger-memory")
    );
    if (norm === defaultInstall) return true;
    const pj = path9.join(dirPath, "plugin.json");
    if (fs8.existsSync(pj)) {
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
      const store = readJsonSafe(sessionContextFilePath(), { sessions: {}, lastActive: null });
      const cleanWs = (Array.isArray(workspacePaths) ? workspacePaths : []).filter((p) => typeof p === "string" && p.trim() && !isPluginInstallDir(p) && fs8.existsSync(p)).map((p) => resolveRealSafe(p));
      const cleanCwd = cwd && !isPluginInstallDir(cwd) && fs8.existsSync(cwd) ? resolveRealSafe(cwd) : cleanWs[0] || null;
      const now = Date.now();
      const rawCid = conversationId || "default";
      const key = normalizeSessionKey(rawCid, platform);
      const prev = store.sessions?.[key] || store.sessions?.[rawCid] || {};
      const entry = {
        conversationId: rawCid,
        sessionKey: key,
        platform: platform || prev.platform || null,
        cwd: cleanCwd || prev.cwd || null,
        workspacePaths: cleanWs.length > 0 ? cleanWs : prev.workspacePaths || [],
        transcriptPath: transcriptPath || prev.transcriptPath || null,
        updatedAt: now
      };
      store.sessions = store.sessions || {};
      store.sessions[key] = entry;
      const entries = Object.entries(store.sessions).sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0)).slice(0, 80);
      store.sessions = Object.fromEntries(entries);
      if (entry.cwd || entry.workspacePaths.length > 0) {
        store.lastActive = entry;
      }
      writeJsonAtomic(sessionContextFilePath(), store);
      return entry;
    });
  } catch {
    return null;
  }
}
function getSessionContext(conversationId = null, platform = null) {
  const store = readJsonSafe(sessionContextFilePath(), { sessions: {}, lastActive: null });
  if (conversationId) {
    const key = normalizeSessionKey(conversationId, platform);
    if (store.sessions?.[key]) return store.sessions[key];
    if (store.sessions?.[conversationId]) return store.sessions[conversationId];
  }
  return store.lastActive || null;
}
function getKnownWorkspacePaths() {
  const store = readJsonSafe(sessionContextFilePath(), { sessions: {}, lastActive: null });
  const set = /* @__PURE__ */ new Set();
  const add = (p) => {
    if (p && !isPluginInstallDir(p) && fs8.existsSync(p)) set.add(resolveRealSafe(p));
  };
  if (store.lastActive) {
    add(store.lastActive.cwd);
    for (const w of store.lastActive.workspacePaths || []) add(w);
  }
  for (const s of Object.values(store.sessions || {})) {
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
  if (!fs8.existsSync(entry.projectRoot)) {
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
  const resolved = isAbsoluteAnywhere(targetPath) ? resolveRealSafe(targetPath) : resolveRealSafe(path9.join(cwd, targetPath));
  if (!fs8.existsSync(resolved) || !fs8.statSync(resolved).isDirectory()) {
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
  if (!projectRoot || !fs8.existsSync(projectRoot)) return;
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
      name: path9.basename(realRoot),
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
    if (!fs8.existsSync(leg.dir)) continue;
    const dshRoots = readJsonSafe(path9.join(leg.dir, "board-roots.json"), null);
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
    const agyProjects = readJsonSafe(path9.join(leg.dir, "projects.json"), null);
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
    if (!rawDir || isPluginInstallDir(rawDir) || !fs8.existsSync(rawDir)) return;
    const found = findManifestFile(rawDir);
    if (!found) return;
    const realRoot = resolveRealSafe(rawDir);
    const key = normalizePathKey(realRoot);
    if (byKey.has(key)) return;
    const m = readJsonSafe(found.absPath, {});
    byKey.set(key, {
      projectRoot: realRoot,
      name: path9.basename(realRoot),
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
    if (!ws || !fs8.existsSync(ws)) continue;
    const candidates = [ws];
    try {
      for (const ent of fs8.readdirSync(ws, { withFileTypes: true })) {
        if (ent.isDirectory() && !ent.name.startsWith(".") && ent.name !== "node_modules") {
          candidates.push(path9.join(ws, ent.name));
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
    const abs = isAbsoluteAnywhere(projectRoot) ? resolveRealSafe(projectRoot) : resolveRealSafe(path9.join(effectiveCwd, projectRoot));
    return { projectRoot: abs, source: "explicit" };
  }
  const baseCwd = resolveRealSafe(effectiveCwd);
  if (!isPluginInstallDir(baseCwd) && hasAnyManifest(baseCwd)) {
    return { projectRoot: baseCwd, source: "cwd" };
  }
  const targetCid = conversationId || ctx?.conversationId;
  if (targetCid) {
    const lock = getSessionLock(normalizeSessionKey(targetCid, platform)) || getSessionLock(targetCid);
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
  const memoryRoot = isV3 ? path9.join(root, manifest.memoryRoot) : root;
  if (!isUnderReal(root, memoryRoot)) {
    throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1AmemoryRoot \u8D8A\u754C (${manifest.memoryRoot})`);
  }
  const safeJoin = (rel) => {
    if (!rel) return null;
    if (isAbsoluteAnywhere(rel)) {
      throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1A\u6E05\u5355\u4E2D\u4E0D\u5141\u8BB8\u7EDD\u5BF9\u8DEF\u5F84 (${rel})`);
    }
    const target = path9.join(memoryRoot, rel);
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
    manifestPath: path9.join(root, manifestFile),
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
    for (const ent of fs8.readdirSync(workspaceRoot, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith(".") || ent.name === "node_modules") continue;
      const full = path9.join(workspaceRoot, ent.name);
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
  const projectName = path9.basename(root);
  const isBrandNew = !existing;
  const wantFlat = options.layout === "flat";
  const wantV3 = options.protocol === "v3" || Number(options.protocolVersion) === 3;
  const memoryRootRel = existing ? existing.memoryRoot : wantFlat ? void 0 : options.memoryRoot || `${projectName}-ledger-memory`;
  const targetProtocol = existing ? protocolVersionOf(existing) : wantFlat ? 2 : wantV3 ? 3 : PROTOCOL_V4;
  const manifestFile = existing ? manifestFileNameOf(existing, root) : targetProtocol >= PROTOCOL_V4 ? MANIFEST_FILE_V4 : MANIFEST_FILE_LEGACY;
  const manifest = {
    version: 1,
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
  if (!fs8.existsSync(paths.activePath)) {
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
    created.push(path9.relative(root, paths.activePath));
  }
  if (!fs8.existsSync(paths.journalPath)) {
    const initialJournal = `# \u56DE\u5408\u6D41\u6C34\uFF08JOURNAL\uFF09

## ${now.slice(0, 10)}
- [${now.slice(11)}] \u521D\u59CB\u5316\u9879\u76EE\u53F0\u8D26\u3002
`;
    writeFileAtomic(paths.journalPath, maybeStamp(initialJournal, "journal", "JOURNAL.md"));
    created.push(path9.relative(root, paths.journalPath));
  }
  if (!fs8.existsSync(paths.principlesPath)) {
    const initialPrinciples = `# \u6839\u672C\u539F\u5219\uFF08PRINCIPLES\uFF09

> \u672C\u6587\u4EF6\u4EC5\u9650\u4F7F\u7528\u8005\u672C\u4EBA\u4FEE\u6539\u6216\u6279\u51C6\u63D0\u6848\uFF0C\u6A21\u578B\u4E25\u7981\u64C5\u81EA\u8986\u76D6\u3002
`;
    writeFileAtomic(paths.principlesPath, maybeStamp(initialPrinciples, "principles", "PRINCIPLES.md"));
    created.push(path9.relative(root, paths.principlesPath));
  }
  if (paths.isV3 && !fs8.existsSync(paths.securityPath)) {
    const secDoc = `# \u5B89\u5168\u4E0E\u9694\u79BB\u8BF4\u660E\uFF08SECURITY\uFF09

\u672C\u76EE\u5F55\u4E3A V${manifest.protocolVersion} \u8BB0\u5FC6\u9694\u79BB\u76EE\u5F55\uFF08\`${manifest.memoryRoot}/\`\uFF09\uFF0C\u7531 \`.gitignore\` \u4E0E\u8DEF\u5F84\u8FB9\u754C\u5B88\u536B\u5171\u540C\u9694\u79BB\u3002
\u6A21\u578B\u4E25\u7981\u5C06\u672C\u76EE\u5F55\u5185\u7684\u4E2A\u4EBA\u8BB0\u5FC6\u3001\u6D3B\u52A8\u65E5\u5FD7\u6216\u9010\u5B57\u539F\u8BDD\u6682\u5B58\u5E76\u63A8\u9001\u5230\u516C\u5F00\u4EE3\u7801\u4ED3\u5E93\u3002
`;
    writeFileAtomic(paths.securityPath, maybeStamp(secDoc, "security", "SECURITY.md"));
    created.push(path9.relative(root, paths.securityPath));
  }
  if (paths.isV3) {
    const giPath = path9.join(root, ".gitignore");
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
    if (!dir || !fs8.existsSync(dir)) return 0;
    try {
      return fs8.readdirSync(dir).filter((f) => f.endsWith(".md")).length;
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
    activeFile: path9.relative(root, paths.activePath).replace(/\\/g, "/"),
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
  if (!memoryRoot || !fs8.existsSync(memoryRoot)) return null;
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
    if (dir && !fs8.existsSync(dir)) {
      issues.push(`\u7F3A\u5C11\u76EE\u5F55 ${name} (${path9.relative(root, dir)})`);
      if (fix) {
        ensureDir(dir);
        fixed.push(`\u8865\u5EFA\u76EE\u5F55 ${name}`);
      }
    }
  }
  if (paths.isV3) {
    const giPath = path9.join(root, ".gitignore");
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
    if (expectedAbs && !fs8.existsSync(expectedAbs)) {
      const hit = locateRelocatedMemoryFile(paths.memoryRoot, manifest.projectId, kind, key);
      if (hit) {
        relocatedFiles.push({ kind, expectedKey: key, actualRelPath: hit.relPath });
        issues.push(hit.warning);
      }
    }
  }
  let stampedCount = 0;
  const fpBrand = fingerprintBrandOf(manifest);
  if (fix && stampAll && manifest.projectId && fs8.existsSync(paths.memoryRoot)) {
    const targets = [
      ["active", "LEDGER.md", paths.activePath],
      ["journal", "JOURNAL.md", paths.journalPath],
      ["principles", "PRINCIPLES.md", paths.principlesPath],
      ["security", "SECURITY.md", paths.securityPath]
    ];
    for (const [kind, key, abs] of targets) {
      if (abs && fs8.existsSync(abs) && isUnderReal(paths.memoryRoot, abs)) {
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
      if (!dir || !fs8.existsSync(dir)) continue;
      for (const ent of fs8.readdirSync(dir, { withFileTypes: true })) {
        if (!ent.isFile() || !ent.name.endsWith(".md") || ent.name.startsWith("_")) continue;
        const abs = path9.join(dir, ent.name);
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
    const hasLegacyFile = fs8.existsSync(path9.join(root, MANIFEST_FILE_LEGACY));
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
    const targetMemoryRootRel = manifest.memoryRoot || `${path9.basename(root)}-ledger-memory`;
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
        protocolVersion: PROTOCOL_V4,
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
      const giPath = path9.join(root, ".gitignore");
      if (fs8.existsSync(giPath)) {
        const giText = readTextSafe(giPath) || "";
        const giLines = giText.split(/\r?\n/).map((l) => l.trim());
        if (!giLines.includes(MANIFEST_FILE_V4)) {
          const appended = (giText.endsWith("\n") || giText === "" ? giText : giText + "\n") + `${MANIFEST_FILE_V4}
`;
          writeFileAtomic(giPath, appended);
        }
      }
      if (fs8.existsSync(path9.join(root, MANIFEST_FILE_V4))) {
        const legacyRoot = path9.join(root, MANIFEST_FILE_LEGACY);
        if (fs8.existsSync(legacyRoot)) {
          try {
            fs8.unlinkSync(legacyRoot);
          } catch {
          }
        }
        if (paths.isV3) {
          const legacyMirror = path9.join(paths.memoryRoot, MANIFEST_FILE_LEGACY);
          if (fs8.existsSync(legacyMirror)) {
            try {
              fs8.unlinkSync(legacyMirror);
            } catch {
            }
          }
        }
      }
      return {
        ok: true,
        op: "v4",
        dryRun: false,
        protocolVersion: PROTOCOL_V4,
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
      targetProtocol: PROTOCOL_V4,
      v3FingerprintFiles: v3FpFiles.length,
      zeroDirectoryMove: true,
      actions
    };
  }
  if (op === "v3") {
    if (paths.isV3) {
      return { ok: true, dryRun, alreadyV3: true, message: "\u8BE5\u9879\u76EE\u5DF2\u7ECF\u662F V3 \u8BB0\u5FC6\u76EE\u5F55\u9694\u79BB\u67B6\u6784\uFF0C\u65E0\u9700\u8FC1\u79FB\u3002", actions: [] };
    }
    const targetMemoryRootRel = `${path9.basename(root)}-ledger-memory`;
    const targetMemoryRoot = path9.join(root, targetMemoryRootRel);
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
      const src = path9.join(root, rel);
      const dst = path9.join(targetMemoryRoot, rel);
      if (fs8.existsSync(src)) {
        actions.push({ from: rel, to: `${targetMemoryRootRel}/${rel}` });
        if (!dryRun) {
          ensureDir(path9.dirname(dst));
          fs8.renameSync(src, dst);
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
    const legacyDecisions = path9.join(paths.memoryRoot, manifest.decisions || "DECISIONS.md");
    if (!fs8.existsSync(legacyDecisions)) {
      return { ok: true, op: "split", dryRun, message: "\u672A\u68C0\u6D4B\u5230\u5355\u6587\u4EF6 DECISIONS.md\uFF0C\u65E0\u9700\u62C6\u5206\u3002", actions: [] };
    }
    const raw = readTextSafe(legacyDecisions) || "";
    const sections = raw.split(/(?=^##\s+D\d+)/m).filter((s) => /^##\s+D\d+/.test(s.trim()));
    const targetDir = path9.join(paths.memoryRoot, manifest.decisionsDir || "decisions");
    for (const sec of sections) {
      const m = sec.match(/^##\s+(D\d+)/);
      if (!m) continue;
      const key = m[1];
      const dst = path9.join(targetDir, `${key}.md`);
      actions.push({ key, to: path9.relative(root, dst).replace(/\\/g, "/") });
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
          const bn = path10.basename(paths.principlesPath).toUpperCase();
          if (bn) baseNames.add(bn);
        }
        if (manifest.principles) {
          const bn = path10.basename(String(manifest.principles)).toUpperCase();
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
  const bn = path10.basename(cleaned.replace(/\\/g, "/")).toUpperCase();
  if (targets.baseNames.has(bn)) return bn;
  if (targets.root && targets.absKeys.size > 0) {
    const resolved = path10.isAbsolute(cleaned) ? cleaned : path10.resolve(targets.root, cleaned);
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
import fs9 from "node:fs";
import path11 from "node:path";
var SAFE_CARD_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
function isSafeCardKey(key) {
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
    const val = String(v).replace(/\r?\n/g, " ").trim();
    if (val !== "") clean[key] = val;
  }
  return { ok: true, fields: clean };
}
function getCardDir(projectRoot, manifest, kind) {
  const paths = resolveProjectPaths(projectRoot, manifest);
  if (kind === "decisions") return paths.decisionsDir || path11.join(paths.memoryRoot, "decisions");
  if (kind === "goals") return paths.goalsDir || path11.join(paths.memoryRoot, "goals");
  if (kind === "lessons") return paths.lessonsDir || path11.join(paths.memoryRoot, "lessons");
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
function parseCardContent(rawText, fallbackKey = "") {
  const clean = stripFingerprints(rawText || "").trim();
  const lines = clean.split(/\r?\n/);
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
      fields[k] = v;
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
  const isDeprecated = /作废|deprecated|已废弃|已放弃|已取消/i.test(statusText);
  const starFromField = typeof fields["\u661F\u7EA7"] === "string" ? (fields["\u661F\u7EA7"].match(/★/g) || []).length || Number(fields["\u661F\u7EA7"]) || 0 : Number(fields["\u661F\u7EA7"] || fields["stars"] || 0);
  const starCount = (title.match(/★/g) || []).length || starFromField;
  return {
    key: fallbackKey,
    title,
    fields,
    body,
    isDeprecated,
    stars: Math.min(5, Math.max(0, starCount)),
    rawClean: clean
  };
}
function renderCardMarkdown(kind, key, { title, fields = {}, body = "" }) {
  const oneLine = (v) => String(v ?? "").replace(/\s*\r?\n\s*/g, " ").trim();
  const safeTitle = oneLine(title || key);
  const f = fields && typeof fields === "object" ? { ...fields } : {};
  if (kind === "goals") {
    const statusLabel = normalizeGoalStatusLabel(f["\u72B6\u6001"] || f["status"]);
    const parentVal = oneLine(f["\u7236\u76EE\u6807"] || f["parent"] || "");
    const updatedAt = oneLine(f["\u66F4\u65B0\u4E8E"] || f["updated"] || formatLocalTime(/* @__PURE__ */ new Date(), false));
    const lines = [
      `## \u76EE\u6807 ${oneLine(key)} \xB7 ${statusLabel}`,
      `- parent: ${parentVal && parentVal !== "\u65E0" ? parentVal : "-"}`,
      `- title: ${safeTitle.replace(new RegExp(`^${key}\\s*[\xB7\\-:]\\s*`), "") || safeTitle}`,
      `- \u66F4\u65B0\u4E8E: ${updatedAt}`
    ];
    if (oneLine(f["\u5173\u952E\u7ED3\u679C"])) lines.push(`- \u5173\u952E\u7ED3\u679C: ${oneLine(f["\u5173\u952E\u7ED3\u679C"])}`);
    if (oneLine(f["\u6559\u8BAD"])) lines.push(`- \u6559\u8BAD: ${oneLine(f["\u6559\u8BAD"])}`);
    const skip = /* @__PURE__ */ new Set(["\u72B6\u6001", "status", "\u7236\u76EE\u6807", "parent", "title", "\u66F4\u65B0\u4E8E", "updated", "\u5173\u952E\u7ED3\u679C", "\u6559\u8BAD", "\u65E5\u671F"]);
    for (const [k, v] of Object.entries(f)) {
      if (!skip.has(k) && oneLine(v) !== "") lines.push(`- ${k}: ${oneLine(v)}`);
    }
    if (body && String(body).trim() !== "") lines.push("", String(body).trim());
    return lines.join("\n") + "\n";
  }
  if (kind === "lessons") {
    const isExp = f["\u7C7B\u578B"] === "\u7ECF\u9A8C" || /^E\d+/i.test(key);
    const typeLabel = isExp ? "\u7ECF\u9A8C" : "\u6559\u8BAD";
    const allowedKinds = isExp ? EXPERIENCE_KINDS : LESSON_KINDS;
    const rawSubKind = oneLine(f["\u5206\u7C7B"] || f["kind"] || "");
    const subKind = allowedKinds.includes(rawSubKind) ? rawSubKind : isExp ? "\u673A\u5236" : "\u5176\u4ED6";
    const cleanTitle = safeTitle.replace(new RegExp(`^${key}\\s*[\xB7\\-:]\\s*`), "") || safeTitle;
    const lines = [
      `## ${typeLabel} ${oneLine(key)} \xB7 ${subKind}`,
      `- \u6807\u9898: ${cleanTitle}`
    ];
    if (oneLine(f["\u73B0\u8C61"])) lines.push(`- \u73B0\u8C61: ${oneLine(f["\u73B0\u8C61"])}`);
    if (oneLine(f["\u6839\u56E0"])) lines.push(`- \u6839\u56E0: ${oneLine(f["\u6839\u56E0"])}`);
    if (oneLine(f["\u51FA\u5904"])) lines.push(`- \u51FA\u5904: ${oneLine(f["\u51FA\u5904"])}`);
    if (oneLine(f["\u6B63\u89E3"])) lines.push(`- \u6B63\u89E3: ${oneLine(f["\u6B63\u89E3"])}`);
    if (oneLine(f["\u9002\u7528\u8303\u56F4"])) lines.push(`- \u9002\u7528\u8303\u56F4: ${oneLine(f["\u9002\u7528\u8303\u56F4"])}`);
    if (oneLine(f["\u76F8\u5173\u6587\u4EF6"])) lines.push(`- \u76F8\u5173\u6587\u4EF6: ${oneLine(f["\u76F8\u5173\u6587\u4EF6"])}`);
    const atVal = oneLine(f["\u65F6\u95F4"] || f["\u65E5\u671F"] || formatLocalTime(/* @__PURE__ */ new Date(), false).slice(0, 10));
    lines.push(`- \u65F6\u95F4: ${atVal}`);
    const skip = /* @__PURE__ */ new Set(["\u7C7B\u578B", "\u5206\u7C7B", "kind", "\u6807\u9898", "\u73B0\u8C61", "\u6839\u56E0", "\u51FA\u5904", "\u6B63\u89E3", "\u9002\u7528\u8303\u56F4", "\u76F8\u5173\u6587\u4EF6", "\u65F6\u95F4", "\u65E5\u671F"]);
    for (const [k, v] of Object.entries(f)) {
      if (!skip.has(k) && oneLine(v) !== "") lines.push(`- ${k}: ${oneLine(v)}`);
    }
    if (body && String(body).trim() !== "") lines.push("", String(body).trim());
    return lines.join("\n") + "\n";
  }
  const heading = safeTitle.startsWith(key) ? `## ${safeTitle}` : `## ${key} \xB7 ${safeTitle}`;
  const metaLines = [];
  for (const [k, v] of Object.entries(f)) {
    if (v !== void 0 && v !== null && oneLine(v) !== "") {
      metaLines.push(`- ${k}: ${oneLine(v)}`);
    }
  }
  const parts = [heading];
  if (metaLines.length > 0) parts.push("", ...metaLines);
  if (body && String(body).trim() !== "") parts.push("", String(body).trim());
  return parts.join("\n") + "\n";
}
function listCards(projectRoot, kind) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return [];
  const dir = getCardDir(projectRoot, manifest, kind);
  if (!fs9.existsSync(dir)) return [];
  const entries = fs9.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".md") && !e.name.startsWith("_") && e.name.toUpperCase() !== "INDEX.MD").sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
  const cards = [];
  for (const ent of entries) {
    const key = ent.name.replace(/\.md$/i, "");
    const absPath = path11.join(dir, ent.name);
    const raw = readTextSafe(absPath) || "";
    const stat = fs9.statSync(absPath);
    const parsed = parseCardContent(raw, key);
    cards.push({
      kind,
      key,
      fileName: ent.name,
      absPath,
      etag: computeEtag(raw),
      mtimeMs: stat.mtimeMs,
      updatedAt: formatLocalTime(stat.mtimeMs, true),
      ...parsed
    });
  }
  return cards;
}
function readCard(projectRoot, kind, key) {
  if (!isSafeCardKey(key)) throw new Error(`\u975E\u6CD5\u5361\u7247\u7F16\u53F7: ${key}`);
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  const dir = getCardDir(projectRoot, manifest, kind);
  let filePath = path11.join(dir, `${key}.md`);
  if (!isUnderReal(dir, filePath)) throw new Error("\u5B89\u5168\u62D2\u7EDD\uFF1A\u5361\u7247\u8DEF\u5F84\u8D8A\u754C\u3002");
  let relocated = false;
  let actualRelPath = null;
  let warning = null;
  if (!fs9.existsSync(filePath)) {
    const hit = locateRelocatedMemoryFile(paths.memoryRoot, manifest.projectId, kind, key);
    if (!hit) return null;
    filePath = hit.absPath;
    relocated = true;
    actualRelPath = hit.relPath;
    warning = hit.warning;
  }
  const guard = refuseMemoryRoleCollision(paths.memoryRoot, manifest, kind, filePath, { writing: false });
  if (!guard.ok) throw new Error(guard.reason);
  const raw = readTextSafe(filePath) || "";
  const stat = fs9.statSync(filePath);
  const parsed = parseCardContent(raw, key);
  return {
    kind,
    key,
    absPath: filePath,
    etag: computeEtag(raw),
    mtimeMs: stat.mtimeMs,
    updatedAt: formatLocalTime(stat.mtimeMs, true),
    raw,
    relocated,
    actualRelPath,
    warning,
    ...parsed
  };
}
function nextCardKey(projectRoot, kind) {
  const prefix = kind === "decisions" ? "D" : kind === "goals" ? "g" : "L";
  const cards = listCards(projectRoot, kind);
  let maxNum = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`, "i");
  for (const c of cards) {
    const m = c.key.match(re);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return `${prefix}${maxNum + 1}`;
}
function writeCard(projectRoot, kind, key, payload = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const finalKey = key || nextCardKey(projectRoot, kind);
  if (!isSafeCardKey(finalKey)) throw new Error(`\u975E\u6CD5\u5361\u7247\u7F16\u53F7: ${finalKey}`);
  if (payload.expectedKey && payload.expectedKey !== finalKey) {
    return {
      ok: false,
      error: `\u4FDD\u62A4\u8FB9\u754C\u62D2\u7EDD\uFF1A\u4E0D\u5141\u8BB8\u7BE1\u6539\u5361\u7247\u6761\u76EE\u8EAB\u4EFD\uFF08\u671F\u671B ${payload.expectedKey}\uFF0C\u8BF7\u6C42 ${finalKey}\uFF09\u3002`
    };
  }
  const paths = resolveProjectPaths(projectRoot, manifest);
  const dir = getCardDir(projectRoot, manifest, kind);
  ensureDir(dir);
  const filePath = path11.join(dir, `${finalKey}.md`);
  if (!isUnderReal(dir, filePath)) throw new Error("\u5B89\u5168\u62D2\u7EDD\uFF1A\u5361\u7247\u8DEF\u5F84\u8D8A\u754C\u3002");
  const guard = refuseMemoryRoleCollision(paths.memoryRoot, manifest, kind, filePath, { writing: true });
  if (!guard.ok) return { ok: false, error: guard.reason };
  const exists = fs9.existsSync(filePath);
  const prevRaw = exists ? fs9.readFileSync(filePath, "utf8") : "";
  const prevEtag = exists ? computeEtag(prevRaw) : null;
  if (payload.ifMatch && exists && payload.ifMatch !== prevEtag) {
    return {
      ok: false,
      conflict: true,
      error: `\u5199\u5165\u51B2\u7A81\uFF1A\u5361\u7247 ${finalKey} \u5DF2\u88AB\u5176\u4ED6\u4F1A\u8BDD\u6216\u5916\u90E8\u7F16\u8F91\u5668\u4FEE\u6539\uFF08\u671F\u671B ${payload.ifMatch}\uFF0C\u5F53\u524D ${prevEtag}\uFF09\u3002\u8BF7\u5148\u8BFB\u53D6\u6700\u65B0\u5185\u5BB9\u5408\u5E76\u540E\u518D\u4FDD\u5B58\u3002`,
      currentEtag: prevEtag
    };
  }
  let markdown;
  if (typeof payload.content === "string" && payload.content.trim() !== "" && !payload.fields) {
    markdown = payload.content.trim() + "\n";
  } else {
    const validated = validateCardFields(payload.fields);
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }
    const existingFields = exists && payload.preserveUnknownFields !== false ? parseCardContent(prevRaw, finalKey).fields : {};
    const fields = { ...existingFields, ...validated.fields };
    if (!fields["\u65E5\u671F"] && !exists) fields["\u65E5\u671F"] = formatLocalTime(/* @__PURE__ */ new Date(), false).slice(0, 10);
    if (kind === "goals" && !fields["\u72B6\u6001"]) fields["\u72B6\u6001"] = payload.status || "\u8FDB\u884C\u4E2D";
    markdown = renderCardMarkdown(kind, finalKey, {
      title: payload.title || finalKey,
      fields,
      body: payload.body ?? payload.content ?? ""
    });
  }
  const settings = resolveEffectiveSettings(manifest);
  const finalRaw = settings.autoStampFingerprint && manifest.projectId ? stampFingerprint(markdown, { kind, project: manifest.projectId, key: finalKey, brand: fingerprintBrandOf(manifest) }) : markdown;
  if (payload.preview) {
    return {
      ok: true,
      preview: true,
      kind,
      key: finalKey,
      formatted: markdown,
      etag: computeEtag(finalRaw)
    };
  }
  let backupPath = null;
  if (exists && payload.createBackup !== false) {
    const bak = backupBeforeWrite(paths.memoryRoot, filePath, kind);
    backupPath = bak?.backupPath || null;
  }
  writeFileAtomic(filePath, finalRaw);
  return {
    ok: true,
    kind,
    key: finalKey,
    absPath: filePath,
    etag: computeEtag(finalRaw),
    created: !exists,
    backupPath
  };
}
function renderGoalTree(projectRoot) {
  const goals = listCards(projectRoot, "goals");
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
    const status = node.fields["\u72B6\u6001"] || node.fields["status"] || "\u8FDB\u884C\u4E2D";
    const icon = /完成|done/i.test(status) ? "\u2705" : /作废|取消/i.test(status) ? "\u{1F6AB}" : /阻塞|blocked/i.test(status) ? "\u26D4" : "\u{1F3AF}";
    lines.push(`${indent}- ${icon} **${node.key}** \xB7 ${node.title.replace(new RegExp(`^${node.key}\\s*[\xB7\\-:]\\s*`), "")}\uFF08${status}\uFF09`);
    for (const child of node.children) walk(child, depth + 1);
  }
  for (const r of roots) walk(r, 0);
  return { goals, markdown: lines.join("\n") };
}
function buildCardIndex(projectRoot, kind = "decisions", { modelScores = {}, writeCache = true } = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const cards = listCards(projectRoot, kind);
  const now = Date.now();
  const ranked = cards.map((card) => {
    const ageDays = Math.max(0, (now - card.mtimeMs) / 864e5);
    const recencyScore = Math.exp(-ageDays / 30);
    const stabilityScore = Math.min(1, card.rawClean.length / 800);
    const starScore = card.stars / 5;
    const modelScore = Number.isFinite(Number(modelScores[card.key])) ? Math.max(0, Math.min(1, Number(modelScores[card.key]))) : 0.5;
    let total = modelScore * 3 + recencyScore * 1.5 + stabilityScore * 0.8 + starScore * 1;
    if (card.isDeprecated) total *= 0.15;
    return {
      key: card.key,
      title: card.title,
      score: Number(total.toFixed(3)),
      stars: card.stars,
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
    ...ranked.map((r) => `| ${r.key} | ${r.score} | ${"\u2605".repeat(r.stars) || "-"} | ${r.isDeprecated ? "\u5DF2\u4F5C\u5E9F" : "\u751F\u6548"} | ${r.title.replace(/\|/g, "\\|")} | ${r.updatedAt} |`),
    ""
  ];
  const markdown = lines.join("\n");
  if (writeCache) {
    const dir = getCardDir(projectRoot, manifest, kind);
    ensureDir(dir);
    writeFileAtomic(path11.join(dir, "_INDEX.md"), markdown);
  }
  return { ok: true, kind, count: ranked.length, items: ranked, markdown };
}

// packages/core/src/ledger.js
import fs10 from "node:fs";
import path12 from "node:path";
import crypto3 from "node:crypto";
var PRESERVE_HEADING = "## \u5176\u4ED6\u4F1A\u8BDD\u7684\u8FDB\u5C55\uFF08\u81EA\u52A8\u4FDD\u7559\uFF0C\u672A\u5408\u5E76\uFF09";
function principleStatePath() {
  return path12.join(getPluginDataDir(), "principles-auth.json");
}
function triageStatePath() {
  return path12.join(getPluginDataDir(), "triage-state.json");
}
function assertRoleSafe(memoryRoot, manifest, role, absPath, { writing = false } = {}) {
  const check = refuseMemoryRoleCollision(memoryRoot, manifest, role, absPath, { writing });
  if (!check.ok) {
    throw new Error(check.reason || `\u89D2\u8272\u9632\u6DF7\u7528\u62D2\u7EDD: ${role}`);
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
  if (!fs10.existsSync(filePath)) {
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
function splitChangeRegister(text) {
  const src = String(text ?? "");
  const headerRe = /^##\s*(?:[一二三四五六七八九十]+、)?\s*变更登记(?:\s*[（(].*[）)])?\s*$/m;
  const match = src.match(headerRe);
  if (!match) return { body: src, register: "" };
  return {
    body: src.slice(0, match.index),
    register: src.slice(match.index)
  };
}
function extractEntryLines(text) {
  const { body } = splitChangeRegister(text);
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
    for (const raw of splitChangeRegister(t).body.split(/\r?\n/)) {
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
  const prior = splitChangeRegister(priorText).body.split(/\r?\n/).map(norm);
  const raw = splitChangeRegister(entriesText).body.split(/\r?\n/).map(norm);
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
  const headerRe = /^##\s*(?:[一二三四五六七八九十]+、)?\s*变更登记\s*$/m;
  const match = cleanText.match(headerRe);
  if (!match) {
    return `${cleanText.trimEnd()}

## \u53D8\u66F4\u767B\u8BB0
- ${entryLine}
`;
  }
  const idx = match.index + match[0].length;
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
function writeActiveLedger(projectRoot, {
  mode = "append",
  content = "",
  summary = "\u66F4\u65B0\u53F0\u8D26",
  ifRevision = null,
  ifMatch = null,
  conversationId = "unknown",
  preview = false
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
    const { body, register } = splitChangeRegister(prevClean);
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
  backupBeforeWrite(paths.memoryRoot, paths.activePath, "active");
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
function appendJournalEntry(projectRoot, { content, conversationId = "unknown" }) {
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
function archiveActiveEntries(projectRoot, {
  entriesText,
  remainingActiveText = null,
  reason = "\u5E38\u89C4\u5F52\u6863",
  conversationId = "unknown",
  verifySource = false
} = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) throw new Error("\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u53F0\u8D26\u3002");
  const paths = resolveProjectPaths(projectRoot, manifest);
  assertRoleSafe(paths.memoryRoot, manifest, "active", paths.activePath, { writing: false });
  const settings = resolveEffectiveSettings(manifest);
  const priorActiveClean = stripFingerprints(readTextSafe(paths.activePath) || "");
  if (!String(entriesText ?? "").trim()) {
    return { ok: false, error: "\u62D2\u7EDD\u5F52\u6863\u7A7A\u5185\u5BB9\uFF08entriesText \u4E0D\u80FD\u4E3A\u7A7A\u767D\uFF09\u3002" };
  }
  const segCheck = archiveSegmentOf(priorActiveClean, entriesText);
  if (verifySource && !segCheck.ok) {
    return { ok: false, error: segCheck.why };
  }
  const subdir = getArchiveSubdir(/* @__PURE__ */ new Date(), manifest.archiveWeekMode || "month");
  const targetDir = path12.join(paths.archiveDir, subdir);
  ensureDir(targetDir);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
  const fileName = `${now.slice(0, 10)}-archive.md`;
  const archiveFile = path12.join(targetDir, fileName);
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
      conversationId
    });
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
    archivePath: path12.relative(projectRoot, archiveFile).replace(/\\/g, "/"),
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
  const baseDir = manifest ? path12.join(resolveProjectPaths(projectRoot, manifest).memoryRoot, "_notes") : path12.join(projectRoot, "_ledger-notes");
  ensureDir(baseDir);
  const fileName = `${now.slice(0, 10)}-${now.slice(11, 16).replace(":", "")}-${safeTitle}.md`;
  const filePath = path12.join(baseDir, fileName);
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
  return { ok: true, filePath: path12.relative(projectRoot, filePath).replace(/\\/g, "/"), absPath: filePath };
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
  const filePath = path12.join(paths.handoffDir, fileName);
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
    relPath: path12.relative(projectRoot, filePath).replace(/\\/g, "/"),
    absPath: filePath
  };
}
function getLatestHandoff(projectRoot) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return null;
  const paths = resolveProjectPaths(projectRoot, manifest);
  if (!fs10.existsSync(paths.handoffDir)) return null;
  const files = fs10.readdirSync(paths.handoffDir).filter((f) => f.endsWith(".md")).sort().reverse();
  if (files.length === 0) return null;
  const fileName = files[0];
  const absPath = path12.join(paths.handoffDir, fileName);
  return {
    fileName,
    relPath: path12.relative(projectRoot, absPath).replace(/\\/g, "/"),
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
    const targetDir = path12.join(paths.stashDir, subdir);
    ensureDir(targetDir);
    const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
    const fileName = `${now.slice(0, 10)}-expired-keep-stash.md`;
    const filePath = path12.join(targetDir, fileName);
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
    return path12.relative(projectRoot, filePath).replace(/\\/g, "/");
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
    const targetDir = path12.join(paths.stashDir, subdir);
    ensureDir(targetDir);
    const now = formatLocalTime(/* @__PURE__ */ new Date(), true);
    const fileName = `${now.slice(0, 10)}-${now.slice(11, 19).replace(/:/g, "")}-stash.md`;
    const filePath = path12.join(targetDir, fileName);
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
    stashedFiles.push(path12.relative(projectRoot, filePath).replace(/\\/g, "/"));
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
    const id = `P-${Date.now().toString(36)}-${crypto3.randomBytes(2).toString("hex")}`;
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
  return state.proposals.filter((p) => p.projectRoot === projectRoot);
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
import fs11 from "node:fs";
import path13 from "node:path";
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
  return path13.join(paths.extensionsDir, "registry.json");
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
  const extDir = path13.join(paths.extensionsDir, cleanId);
  if (!isUnderReal(paths.extensionsDir, extDir)) throw new Error("\u5B89\u5168\u62D2\u7EDD\uFF1A\u6269\u5C55\u8DEF\u5F84\u8D8A\u754C\u3002");
  ensureDir(extDir);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), false);
  const isCard = CARD_MODES.has(mode);
  if (isCard) {
    ensureDir(path13.join(extDir, "cards"));
  } else {
    const fn = singleFileNameOf(mode);
    const fp = path13.join(extDir, fn);
    if (!fs11.existsSync(fp)) {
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
  const extDir = path13.join(paths.extensionsDir, ext.id);
  if (ext.isCard) {
    const cardsDir = path13.join(extDir, "cards");
    if (!key) {
      const files = fs11.existsSync(cardsDir) ? fs11.readdirSync(cardsDir).filter((f) => f.endsWith(".md") && f.toUpperCase() !== "INDEX.MD").sort() : [];
      return {
        ok: true,
        extension: ext,
        cards: files.map((f) => f.replace(/\.md$/i, ""))
      };
    }
    if (!isSafeCardKey(key)) throw new Error(`\u975E\u6CD5\u5361\u7247\u7F16\u53F7: ${key}`);
    const filePath2 = path13.join(cardsDir, `${key}.md`);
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
  const filePath = path13.join(extDir, fn);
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
  const extDir = path13.join(paths.extensionsDir, ext.id);
  const now = formatLocalTime(/* @__PURE__ */ new Date(), false);
  if (ext.isCard) {
    if (!key || !isSafeCardKey(key)) throw new Error(`\u5361\u7247\u578B\u6269\u5C55\u8BB0\u5FC6\u5FC5\u987B\u63D0\u4F9B\u5408\u6CD5 key: ${key}`);
    const cardsDir = path13.join(extDir, "cards");
    ensureDir(cardsDir);
    const filePath2 = path13.join(cardsDir, `${key}.md`);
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
  const filePath = path13.join(extDir, fn);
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
    const extDir = path13.join(paths.extensionsDir, id);
    if (isUnderReal(paths.extensionsDir, extDir) && fs11.existsSync(extDir)) {
      fs11.rmSync(extDir, { recursive: true, force: true });
    }
  }
  return { ok: true, removed: id };
}

// packages/core/src/search.js
import fs12 from "node:fs";
import path14 from "node:path";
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
function collectMarkdownFiles(dir, maxFiles = 200) {
  const out = [];
  if (!dir || !fs12.existsSync(dir)) return out;
  function walk(d) {
    if (out.length >= maxFiles) return;
    let entries;
    try {
      entries = fs12.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (out.length >= maxFiles) return;
      const full = path14.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && ent.name.endsWith(".md")) out.push(full);
    }
  }
  walk(dir);
  return out;
}
function searchMemory(projectRoot, {
  query = "",
  scopes = ["active", "journal", "decisions", "goals", "lessons", "principles", "archive", "stash", "extensions"],
  page = 1,
  pageSize = 20
} = {}) {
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
    if (!scopeSet.has(kind) || !filePath || !fs12.existsSync(filePath)) continue;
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
    for (const card of listCards(projectRoot, kind)) {
      const scored = scoreDocument(`${card.key} ${card.title}`, card.rawClean, tokens, card.isDeprecated);
      if (scored) {
        hits.push({
          ref: `${kind}:${card.key}`,
          kind,
          key: card.key,
          title: card.title,
          isDeprecated: card.isDeprecated,
          ...scored
        });
      }
    }
  }
  const extraDirs = [
    ["archive", paths.archiveDir],
    ["stash", paths.stashDir]
  ];
  for (const [kind, dir] of extraDirs) {
    if (!scopeSet.has(kind)) continue;
    for (const file of collectMarkdownFiles(dir)) {
      const rel = path14.relative(dir, file).replace(/\\/g, "/");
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
      const extDir = path14.join(paths.extensionsDir, ext.id);
      for (const file of collectMarkdownFiles(extDir)) {
        const rel = path14.relative(extDir, file).replace(/\\/g, "/");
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
import fs13 from "node:fs";
import path15 from "node:path";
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
    { area: "docs", dir: path15.join(paths.projectRoot, "docs") }
  ].filter((r) => r.dir && fs13.existsSync(r.dir));
  const files = [];
  function walk(dir, area, depth = 0) {
    if (files.length >= MAX_SCAN_FILES || depth > 5) return;
    let entries;
    try {
      entries = fs13.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (files.length >= MAX_SCAN_FILES) break;
      if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
      const full = path15.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full, area, depth + 1);
      } else if (ent.isFile() && /\.(md|txt)$/i.test(ent.name) && !ent.name.startsWith("_INDEX") && ent.name.toUpperCase() !== "INDEX.MD") {
        try {
          const stat = fs13.statSync(full);
          if (stat.size > 2 * 1024 * 1024) continue;
          const text = readTextSafe(full) || "";
          const relPath = path15.relative(paths.projectRoot, full).replace(/\\/g, "/");
          files.push({
            area,
            name: ent.name,
            relPath,
            absPath: full,
            bytes: stat.size,
            mtimeMs: stat.mtimeMs,
            text
          });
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
function anchorFiles(projectRoot, { focusFiles = [], limit = 12 } = {}) {
  const items = scanMemorySurface(projectRoot);
  if (items.length === 0) return [];
  const corpus = items.map((f) => f.text.slice(0, 6e3)).join("\n");
  const rawDims = items.map((f) => fileAnchorDims(f, corpus));
  const dimKeys = Object.keys(FILE_ANCHOR_WEIGHTS);
  const rankMap = {};
  for (const dk of dimKeys) {
    rankMap[dk] = ranksOf(rawDims.map((d) => d[dk]));
  }
  const focusNames = (focusFiles || []).map((f) => path15.basename(String(f || "")).toLowerCase()).filter(Boolean);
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
    const firstHeading = (f.text.match(/^#{1,2}\s+(.+)$/m)?.[1] || f.name).trim().slice(0, 60);
    return {
      area: f.area,
      relPath: f.relPath,
      name: f.name,
      title: firstHeading,
      bytes: f.bytes,
      score: Number((score * 100).toFixed(1)),
      focusHit,
      dims: rawDims[idx],
      dimRanks
    };
  });
  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, Math.max(1, limit));
}
function renderSurfaceMap(projectRoot, { focusFiles = [], limit = 8 } = {}) {
  const anchored = anchorFiles(projectRoot, { focusFiles, limit });
  if (anchored.length === 0) return "";
  const lines = [
    "### \u6587\u4EF6\u951A\u5B9A \xB7 \u8BB0\u5FC6\u9762\u6750\u6599\u5730\u56FE\u4E0E\u5EFA\u8BAE\u9605\u8BFB\u987A\u5E8F\uFF08\u516D\u7EF4\u76F8\u5BF9\u79E9\uFF09",
    "> \u6309\u4E00\u624B\u5EA6(3.0) \xB7 \u4EE3\u6B21(2.5) \xB7 \u65B0\u8FD1\u5EA6(2.0) \xB7 \u88AB\u5F15\u7528(1.5) \xB7 \u661F\u7EA7(1.0) \xB7 \u4F53\u91CF(0.5) \u878D\u5408\u6392\u5E8F\uFF08\u7F3A\u503C\u4E0D\u60E9\u7F5A\uFF09\uFF1A"
  ];
  for (let i = 0; i < anchored.length; i++) {
    const a = anchored[i];
    const tags = [];
    if (a.dims.firsthand === 1) tags.push("\u4E00\u624B");
    if (a.dims.generation) tags.push(`D${a.dims.generation}`);
    if (a.dims.star > 0) tags.push("\u2605".repeat(a.dims.star));
    if (a.focusHit) tags.push("\u5F53\u524D\u805A\u7126");
    const tagPart = tags.length > 0 ? ` [${tags.join(" \xB7 ")}]` : "";
    lines.push(`${i + 1}. \`${a.relPath}\`\uFF08${a.score} \u5206 \xB7 ${a.area}${tagPart}\uFF09\u2014 ${a.title}`);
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
  "ledger_status"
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
import fs14 from "node:fs";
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
  if (!transcriptPath || !fs14.existsSync(transcriptPath)) {
    return { available: false, substantiveRequests: [], tailUserRequests: [], recentFiles: touchedFiles.slice(-8) };
  }
  let raw = "";
  try {
    raw = fs14.readFileSync(transcriptPath, "utf8");
  } catch {
    return { available: false, substantiveRequests: [], tailUserRequests: [], recentFiles: touchedFiles.slice(-8) };
  }
  const events = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      events.push(obj);
    } catch {
    }
  }
  if (events.length === 0) {
    return { available: false, substantiveRequests: [], tailUserRequests: [], recentFiles: touchedFiles.slice(-8) };
  }
  const cpIndices = [];
  for (let i = 0; i < events.length; i++) {
    if (isCheckpointEvent(events[i]) && !String(events[i].content || "").startsWith("# Browser Session Checkpoint")) {
      cpIndices.push(i);
    }
  }
  let cycleStartIdx = 0;
  let cycleEndIdx = events.length - 1;
  let postCpStartIdx = events.length;
  if (cpIndices.length > 0) {
    const lastCp = cpIndices[cpIndices.length - 1];
    if (justCompacted && events.length - 1 - lastCp <= 12) {
      cycleStartIdx = cpIndices.length >= 2 ? cpIndices[cpIndices.length - 2] + 1 : 0;
      cycleEndIdx = Math.max(cycleStartIdx, lastCp - 1);
      postCpStartIdx = lastCp + 1;
    } else {
      cycleStartIdx = lastCp + 1;
      cycleEndIdx = events.length - 1;
    }
  }
  const cycleEvents = events.slice(cycleStartIdx, cycleEndIdx + 1);
  const postCpEvents = postCpStartIdx < events.length ? events.slice(postCpStartIdx) : [];
  const totalCycleLen = cycleEvents.length;
  const tailCount = Math.max(8, Math.ceil(totalCycleLen * Math.max(0.05, Math.min(0.5, tailRatio))));
  const tailStartLocal = Math.max(0, totalCycleLen - tailCount);
  const cycleStartSeq = events[cycleStartIdx]?.step_index ?? cycleStartIdx;
  const cycleEndSeq = events[cycleEndIdx]?.step_index ?? cycleEndIdx;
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
  const clip = (s, n) => s.length > n ? s.slice(0, n - 1) + "\u2026" : s;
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
      lines.push(`  - [${tag} \xB7 ${timePart}] ${clip(req.text, maxItemChars)}`);
    }
  }
  if (focus.lastModelReply) {
    const r = focus.lastModelReply;
    lines.push(
      `- **\u538B\u524D\u6A21\u578B\u6700\u540E\u8FDB\u5EA6\u5B9E\u5F55\uFF08L1 \u6EDE\u540E\u81EA\u52A8\u8865\u4F4D \xB7 ${r.time || `seq ${r.seq}`}${r.age ? ` \xB7 ${r.age}` : ""}\uFF09**\uFF1A${clip(r.snippet, 260)}`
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
import fs15 from "node:fs";
import path16 from "node:path";
var CAPSULE_DIR_NAME = "capsules";
function shadowedStorePath() {
  return path16.join(getPluginDataDir(), "shadowed.json");
}
function cycleStorePath() {
  return path16.join(getPluginDataDir(), "compaction-cycles.json");
}
function capsuleDirRel(manifest, now = /* @__PURE__ */ new Date()) {
  if (!manifest) return null;
  const logRel = String(manifest.logDir || "_ledger-log").replace(/\\/g, "/").replace(/\/+$/, "");
  const period = getArchiveSubdir(now, manifest.archiveWeekMode || "month");
  return `${logRel}/${period}/${CAPSULE_DIR_NAME}`;
}
function loadCycleState(conversationId) {
  const store = readJsonSafe(cycleStorePath(), { bySession: {} });
  const key = String(conversationId || "default");
  return store.bySession?.[key] || {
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
  const store = readJsonSafe(cycleStorePath(), { bySession: {} });
  const key = String(conversationId || "default");
  const cur = loadCycleState(key);
  const next = { ...cur, ...patch, conversationId: key };
  store.bySession = store.bySession || {};
  store.bySession[key] = next;
  writeJsonAtomic(cycleStorePath(), store);
  return next;
}
function markCycleEvent(conversationId, kind, atMs = Date.now()) {
  if (!conversationId) return null;
  if (kind === "flush") return saveCycleState(conversationId, { flushedAt: atMs });
  if (kind === "triage") return saveCycleState(conversationId, { triagedAt: atMs });
  if (kind === "modify") return saveCycleState(conversationId, { fileModifiedAt: atMs });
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
  const triagedThisCycle = cycle.triagedAt > cycle.lastCompactCycleAt;
  if (!flushedThisCycle) {
    missing.push("ledger_write / ledger_log_write\uFF08\u672C\u5468\u671F\u8FDB\u5C55\u5C1A\u672A\u843D\u76D8\u53F0\u8D26\u4E0E L1 \u5C0F\u7ED3\uFF09");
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
  transcriptPath = null
} = {}) {
  const manifest = readManifest(projectRoot);
  if (!manifest) return { ok: false, skipped: "no_manifest" };
  const paths = resolveProjectPaths(projectRoot, manifest);
  const settings = resolveEffectiveSettings(manifest);
  const dirRel = capsuleDirRel(manifest, now);
  if (!dirRel) return { ok: false, skipped: "no_log_dir" };
  const absDir = path16.join(paths.memoryRoot, dirRel);
  if (!isUnderReal(paths.memoryRoot, absDir)) {
    throw new Error(`\u5B89\u5168\u62D2\u7EDD\uFF1A\u80F6\u56CA\u843D\u76D8\u76EE\u5F55\u8D8A\u754C (${dirRel})`);
  }
  ensureDir(absDir);
  const timeStr = formatLocalTime(now, true);
  const stampFile = timeStr.replace(/[: ]/g, "-").replace(/-(\d{2})-(\d{2})-(\d{2})$/, "-$1$2$3");
  const shortSid = String(conversationId || "local").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 8) || "local";
  const fileName = `${stampFile}-${shortSid}.md`;
  const absPath = path16.join(absDir, fileName);
  const capRelInMem = `${dirRel}/${fileName}`;
  const capRelFromProj = path16.relative(paths.projectRoot, absPath).replace(/\\/g, "/");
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
    `> **\u8986\u76D6\u533A\u95F4**\uFF1Aseq ${startSeq}\u2013${endSeq}`,
    `> **\u8FD9\u662F\u4EC0\u4E48**\uFF1A\u538B\u7F29\u524D\u90A3\u4E00\u77AC\u7684\u9010\u5B57\u539F\u4EF6\u7D20\u6750\uFF08\u7528\u6237\u539F\u8BDD / \u62A5\u9519\u539F\u6587 / \u53D8\u66F4\u6587\u4EF6 / \u5206\u6D41\u4FDD\u7559 / \u78C1\u76D8\u771F\u6E90\u5165\u53E3\uFF09\u3002\u672C\u6587\u4EF6\u6C38\u4E0D\u8986\u5199\u3001\u6C38\u4E0D\u81EA\u52A8\u6CE8\u5165\u5168\u6587\uFF1B\u9700\u8FD8\u539F\u73B0\u573A\u65F6\u76F4\u63A5\u8BFB\u53D6\u539F\u4EF6\u3002`,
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
  lines.push(`- \u6D3B\u52A8\u65E5\u5FD7\uFF08\u542B L4 \u5168\u91CF\u7528\u6237\u6D88\u606F\uFF09\uFF1A\`${paths.logDir}\``);
  lines.push(`- \u5386\u6B21\u9010\u5B57\u80F6\u56CA\u76EE\u5F55\uFF1A\`${absDir}\``);
  if (handoff) lines.push(`- \u6700\u65B0\u4EA4\u63A5\u5355\uFF1A\`${handoff.absPath}\``);
  const officialPath = transcriptPath || cap.transcriptPath || resolveTranscriptPath(conversationId);
  if (officialPath) lines.push(`- \u5B98\u65B9\u4F1A\u8BDD\u539F\u4EF6\uFF08\u6700\u540E\u5E95\u724C\uFF09\uFF1A\`${officialPath}\``);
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
  const map = {
    manual: "\u624B\u52A8\uFF08ledger_compact\uFF09",
    "manual:slash-compact": "\u624B\u52A8\uFF08/compact \u89E6\u53D1\u6355\u83B7\uFF09",
    "auto:90%": "\u81EA\u52A8\uFF0890% \u8B66\u6212\u7EBF\u9884\u56FA\u5316\uFF09",
    "auto:official-captured": "\u81EA\u52A8\uFF08\u6355\u83B7\u5B98\u65B9 100% \u538B\u7F29\uFF09",
    "auto:token-drop": "\u81EA\u52A8\uFF08Token \u9AA4\u964D\u6355\u83B7\u5B98\u65B9\u538B\u7F29\uFF09"
  };
  return map[source] || String(source || "unknown");
}
function readShadowedStore() {
  return readJsonSafe(shadowedStorePath(), { version: 1, bySession: {} });
}
function getShadowedSegments(conversationId) {
  if (!conversationId) return [];
  const store = readShadowedStore();
  const arr = store.bySession?.[String(conversationId)];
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
  const store = readShadowedStore();
  store.bySession = store.bySession || {};
  const list = Array.isArray(store.bySession[key]) ? [...store.bySession[key]] : [];
  const lo = Math.min(Number(startSeq) || 0, Number(endSeq) || 0);
  const hi = Math.max(Number(startSeq) || 0, Number(endSeq) || 0);
  const sumSeq = Number.isFinite(Number(summarySeq)) ? Number(summarySeq) : hi;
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
  store.bySession[key] = list;
  writeJsonAtomic(shadowedStorePath(), store);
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
    return `> \u{1F9ED} **\u88AB\u538B\u6BB5\u8DEF\u6807\uFF08\u5171 ${list.length} \u6BB5\uFF0C\u6700\u8FD1\uFF1Aseq ${latest.start}\u2013${latest.end}\uFF09**\uFF1A\u9010\u5B57\u539F\u6587\u672A\u4E22\u5931\uFF0C\u6309\u9700\u7528 \`ledger_recall({mode:"index", fromSeq:${latest.start}, toSeq:${latest.end}})\`` + (latest.capRel ? ` \u6216\u8BFB\u80F6\u56CA \`${latest.capRel}\`` : "") + "\u3002";
  }
  const lines = [
    "### \u2605 \u88AB\u538B\u6389\u7684\u5386\u53F2\uFF1A\u53EF\u4EE5\u6309\u9700\u8BFB\u56DE\u539F\u6587\uFF08\u4E0D\u53EA\u662F\u6458\u8981\uFF09",
    "\u4E0B\u9762\u6BCF\u4E00\u6BB5\u5DF2\u88AB\u538B\u7F29\u6362\u4E0B\uFF0C\u4F46**\u9010\u5B57\u539F\u6587\uFF08\u542B\u63A8\u7406\u8FC7\u7A0B\uFF09\u4ECD\u5728\u4F1A\u8BDD\u65E5\u5FD7\u4E0E\u80F6\u56CA\u539F\u4EF6\u91CC**\u3002\u9047\u7EC6\u8282\u62FF\u4E0D\u51C6\u65F6\u8BF7\u4E3B\u52A8\u56DE\u67E5\uFF0C\u7981\u6B62\u51ED\u5370\u8C61\u731C\u6D4B\uFF1A"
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
  if (officialPath && fs15.existsSync(officialPath)) {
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
  previousTokens = 0
} = {}) {
  const cid = conversationId || "default";
  const manifest = projectRoot ? readManifest(projectRoot) : null;
  const settings = resolveEffectiveSettings(manifest);
  const now = /* @__PURE__ */ new Date();
  const nowMs = now.getTime();
  const isPostOfficial = source === "auto:official-captured" || source === "auto:token-drop" || source === "manual:slash-compact";
  const gate = evaluateCompactionGate(cid, settings, {
    nowMs,
    force: force || isPostOfficial || source === "auto:90%"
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
  const resolvedTranscript = transcriptPath || resolveTranscriptPath(cid);
  const pressure = estimateTranscriptPressure(resolvedTranscript, settings.estimatedContextChars, {
    compactionLimitTokens: settings.compactionLimitTokens || null
  });
  if (note && String(note).trim()) {
    recordCapsuleMatter(cid, {
      userQuote: `[\u538B\u7F29\u5907\u6CE8/${source}] ${String(note).trim()}`,
      transcriptPath: resolvedTranscript,
      seq: pressure.lastStepIdx || 0
    });
  }
  const cycle = loadCycleState(cid);
  const endSeq = Math.max(pressure.lastStepIdx || 0, cycle.lastShadowedEndSeq || 0);
  const startSeq = Math.min(endSeq, Math.max(1, (cycle.lastShadowedEndSeq || 0) + 1));
  const nodes = Math.max(1, endSeq - startSeq + 1);
  const curTokens = pressure.mode === "tokens" ? pressure.activeContextTokens || 0 : 0;
  const shadowedTokens = isPostOfficial ? Math.max(0, (previousTokens || 0) - curTokens) : curTokens;
  let capsuleArtifact = { ok: false, skipped: "no_project" };
  if (projectRoot && manifest) {
    capsuleArtifact = persistCapsuleArtifact(projectRoot, cid, {
      source,
      now,
      startSeq,
      endSeq,
      transcriptPath: resolvedTranscript
    });
  }
  let shadowedRecord = null;
  if (isPostOfficial || source === "manual") {
    shadowedRecord = recordShadowedSegment({
      conversationId: cid,
      startSeq,
      endSeq,
      summarySeq: pressure.lastCompactStepIndex || endSeq,
      nodes,
      shadowedTokens,
      source,
      capRel: capsuleArtifact.ok ? capsuleArtifact.capRelFromProj : null,
      at: nowMs
    });
  }
  const nextCycleCount = source === "auto:90%" ? cycle.cycleCount || 0 : (cycle.cycleCount || 0) + 1;
  let decayResult = { archivedCount: 0 };
  if ((isPostOfficial || source === "manual") && projectRoot && manifest) {
    decayResult = decayExpiredTriageKeep(projectRoot, cid, {
      currentCycleCount: nextCycleCount,
      nowMs
    });
  }
  const updatedCycle = saveCycleState(cid, {
    ...source === "auto:90%" ? { lastPreSolidifyAt: nowMs } : {
      lastCompactCycleAt: nowMs,
      lastShadowedEndSeq: endSeq,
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
    `\u8BF7\u4FDD\u7559\u5F53\u524D\u9879\u76EE\uFF08${projectRoot ? path16.basename(projectRoot) : "\u672A\u9501\u5B9A"}\uFF09\u7684\u6838\u5FC3\u72B6\u6001\u4E0E\u4EE5\u4E0B\u7EA6\u675F\uFF1A`,
    ...keeps.length > 0 ? keeps.slice(0, 8).map((k) => `- ${k}`) : ["- \u4FDD\u7559\u672A\u5B8C\u6210\u7684\u4EFB\u52A1\u5217\u8868\u3001\u5173\u952E\u6587\u4EF6\u8DEF\u5F84\u4E0E\u7528\u6237\u65E2\u5B9A\u7EA6\u675F"],
    capsuleArtifact.ok ? `- \u538B\u7F29\u524D\u9010\u5B57\u539F\u4EF6\u5DF2\u843D\u76D8\uFF1A${capsuleArtifact.capRelFromProj}` : ""
  ].filter(Boolean).join("\n");
  return {
    ok: true,
    source,
    gate,
    cycle: updatedCycle,
    keepDecay: decayResult,
    pressure,
    capsuleArtifact,
    shadowedRecord,
    shadowedMarkdown,
    capsulePreview,
    compactFocusBrief,
    nextAction: isPostOfficial ? "\u5DF2\u81EA\u52A8\u5B8C\u6210\u5B98\u65B9\u538B\u7F29\u540E\u7684\u80F6\u56CA\u843D\u76D8\u3001\u88AB\u538B\u6BB5\u7D22\u5F15\u767B\u8BB0\u4E0E\u9AD8\u4FDD\u771F\u91CD\u6CE8\u51C6\u5907\u3002" : source === "auto:90%" ? "90% \u8B66\u6212\u7EBF\u4FDD\u9669\u80F6\u56CA\u5DF2\u63D0\u524D\u843D\u76D8\uFF0C\u7B49\u5F85\u5B98\u65B9 100% \u81EA\u52A8\u538B\u7F29\u540E\u81EA\u52A8\u9AD8\u4FDD\u771F\u91CD\u6CE8\u3002" : "\u5468\u671F\u786C\u95E8\u5DF2\u901A\u8FC7\uFF0C\u9010\u5B57\u80F6\u56CA\u6210\u54C1\u4E0E\u88AB\u538B\u6BB5\u7D22\u5F15\u5747\u5DF2\u843D\u76D8\u3002\u5F53\u524D\u53EF\u7EE7\u7EED\u7B49\u5F85\u5B98\u65B9 100% \u81EA\u52A8\u538B\u7F29\uFF0C\u6216\u6309\u9700\u6267\u884C `/compact`\uFF08\u53EF\u9644\u5E26 compactFocusBrief \u4FDD\u7559\u91CD\u70B9\uFF09\u3002"
  };
}

// packages/core/src/external-compactor.js
import fs17 from "node:fs";
import path19 from "node:path";

// packages/core/src/injection.js
import path18 from "node:path";

// packages/core/src/capabilities.js
import fs16 from "node:fs";
import path17 from "node:path";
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
  return path17.join(getPluginDataDir(), "capabilities.json");
}
function writeCapabilityManifest({ toolCount = 23, settingCount = 0, plugin = "ledger-memory" } = {}) {
  const filePath = capabilitiesFilePath();
  const payload = {
    schemaVersion: 2,
    plugin,
    version: PLUGIN_VERSION,
    dshAlignedVersion: "1.7.0",
    protocolVersion: PROTOCOL_V4,
    supportedProtocols: [2, 3, 4],
    toolCount,
    settingCount,
    capabilities: CAPABILITY_ITEMS
  };
  const existing = readJsonSafe(filePath, null);
  if (existing && existing.version === payload.version && existing.plugin === payload.plugin && existing.toolCount === payload.toolCount && existing.settingCount === payload.settingCount && JSON.stringify(existing.capabilities) === JSON.stringify(payload.capabilities)) {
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
      '\u5F53\u524D\u9879\u76EE\u4E3A V2 \u6241\u5E73\u5E03\u5C40\uFF1B\u5982\u9700\u6E90\u7801\u4E0E\u8BB0\u5FC6\u5B8C\u5168\u9694\u79BB\uFF0C\u53EF\u5411\u4F7F\u7528\u8005\u786E\u8BA4\u540E\u5E72\u8DD1 `ledger_migrate({op:"v3", dryRun:true})`\u3002'
    );
  } else if (protoVer < PROTOCOL_V4) {
    tips.push(
      '\u5F53\u524D\u9879\u76EE\u4F7F\u7528\u65E7\u7248 V3 \u534F\u8BAE\uFF08`.dsh-ledger.json` + `dsh-fp-*`\uFF09\uFF1B\u5982\u9700\u5347\u7EA7\u4E3A\u8DE8\u5E73\u53F0\u4E2D\u7ACB\u7684 **V4 \u534F\u8BAE**\uFF08`.ledger-memory.json` + `ledger-fp-*`\uFF0C\u8BB0\u5FC6\u76EE\u5F55\u96F6\u642C\u5BB6\uFF09\uFF0C\u53EF\u5411\u4F7F\u7528\u8005\u786E\u8BA4\u540E\u5E72\u8DD1 `ledger_migrate({op:"v4", dryRun:true})`\u3002'
    );
  }
  const unenabled = [];
  if (!paths.goalsDir || !fs16.existsSync(paths.goalsDir)) {
    unenabled.push("\u76EE\u6807\u6811\uFF08`goals/`\uFF0C\u53EF\u8C03 `ledger_goals` \u542F\u7528\uFF09");
  }
  if (!paths.lessonsDir || !fs16.existsSync(paths.lessonsDir)) {
    unenabled.push("\u7ECF\u9A8C\u6559\u8BAD\u5E93\uFF08`lessons/`\uFF0C\u53EF\u8C03 `ledger_lessons` \u542F\u7528\uFF09");
  }
  const extReg = path17.join(paths.extensionsDir, "registry.json");
  if (!fs16.existsSync(extReg)) {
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

// packages/core/src/injection.js
function sessionStatePath(conversationId) {
  const safeId = String(conversationId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return path18.join(getPluginDataDir(), `session-state-${safeId}.json`);
}
function blockHistoryPath(projectRoot) {
  const safe = fnv1a(String(projectRoot || "default"));
  return path18.join(getPluginDataDir(), `block-history-${safe}.json`);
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
  if (filePath && !st.touchedFilesThisTurn.includes(filePath)) {
    st.touchedFilesThisTurn.push(filePath);
    if (st.touchedFilesThisTurn.length > 50) st.touchedFilesThisTurn = st.touchedFilesThisTurn.slice(-50);
  }
  st.turnOwed = true;
  saveSessionState(conversationId, st);
  markCycleEvent(conversationId, "modify", st.fileModifiedAt);
}
function markLedgerProgress(conversationId, { kind = "write", receipt = null } = {}) {
  if (!conversationId) return;
  const st = loadSessionState(conversationId);
  const now = Date.now();
  if (kind === "write") {
    st.ledgerWrittenAt = now;
    markCycleEvent(conversationId, "flush", now);
  }
  if (kind === "triage") {
    st.triageDoneAt = now;
    markCycleEvent(conversationId, "triage", now);
  }
  if (st.ledgerWrittenAt >= st.fileModifiedAt) {
    st.turnOwed = false;
  }
  if (receipt) {
    st.pendingReceipts.push(`${formatLocalTime(now, true)} ${receipt}`);
    if (st.pendingReceipts.length > 10) st.pendingReceipts = st.pendingReceipts.slice(-10);
  }
  saveSessionState(conversationId, st);
}
function splitMarkdownBlocks(rawText) {
  const clean = stripFingerprints(rawText || "");
  const lines = clean.split(/\r?\n/).filter((l) => !isFingerprintLine(l));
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
  const heading = String(block.heading || "");
  const text = String(block.text || "");
  const reasons = [];
  let score = idx === 0 ? 75 : 45;
  if (idx === 0) reasons.push("\u5934\u90E8\u603B\u7EB2");
  const isPrinciple = /(?:总纲|原则|底线|红线|铁律|约束|规范|严禁|禁止)/.test(heading) || /(?:严禁|铁律|红线|根本原则)/.test(text.slice(0, 300));
  const isActiveWork = /(?:当前|进展|进度|下一步|待办|进行中|阻塞|风险|必做|TODO|FIXME)/i.test(heading) || /-\s*\[\s\]/.test(text);
  const isDoneOnly = /(?:已完成|已归档|已处理|已过期|历史归档|作废|废弃)/.test(heading) || /变更登记/.test(heading) || text.includes("- [x]") && !/-\s*\[\s\]/.test(text) && !isPrinciple && idx > 0;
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
  const hRec = blockHistory[heading];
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
  const anchorNames = (anchoredFiles || []).map((f) => path18.basename(String(f || "")).toLowerCase()).filter(Boolean);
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
  const totalBudget = Math.max(2500, Number(budgetChars) || 14e3);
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
  const fixedMetaChars = header.length + fourQ.length + keepText.length + (extraZoneASection ? extraZoneASection.length : 0) + 40;
  const tailFocusBudget = Math.max(1200, tailReserveBudget - fixedMetaChars);
  const tailFocusText = useTailFocus ? renderTailFocusSection(tailFocus, { maxChars: tailFocusBudget }) : "";
  const zoneAParts = [header, fourQ, extraZoneASection, tailFocusText, keepText].filter(Boolean);
  let zoneAText = zoneAParts.join("\n\n");
  if (useTailFocus && zoneAText.length > tailReserveBudget && tailFocusText.length > 900) {
    const shrunkFocus = renderTailFocusSection(tailFocus, {
      maxChars: Math.max(700, tailReserveBudget - fixedMetaChars)
    });
    zoneAText = [header, fourQ, extraZoneASection, shrunkFocus, keepText].filter(Boolean).join("\n\n");
  }
  const footerText = settings?.injectSettingsSnapshot ? `> \u2699\uFE0F \u5F53\u524D\u751F\u6548\u8BBE\u7F6E\uFF08\u4F18\u5148\u7EA7\uFF1A${settings.settingPrecedence}\uFF09\uFF1A\u884C\u6570\u4E0A\u9650 ${settings.maxActiveLines} \xB7 \u533A\u5757\u6CE8\u5165 ${settings.blockInjection ? "\u5F00" : "\u5173"} \xB7 \u8B66\u6212\u6C34\u4F4D ${Math.round((settings.highFidelityCompactRatio || 0.9) * 100)}% \xB7 Stop\u5F3A\u8FFD\u56DE ${settings.stopRecoveryGate ? "\u5F00" : "\u5173"}` : "";
  const l1LatestMs = getLatestActivityTimestampMs(projectRoot);
  const latestActivityMs = Math.max(tailFocus.latestActivityMs || 0, l1LatestMs || 0);
  const staleCheck = detectStaleLedgerBanners(activeContent, { latestActivityMs, nowMs });
  const staleAlertSection = staleCheck.hasConflict ? `> \u26A0\uFE0F **\u53F0\u8D26\u9648\u65E7\u6A2A\u5E45\u51B2\u7A81\u544A\u8B66\uFF08\u53EA\u8BFB\u63D0\u9192\uFF0C\u4E25\u7981\u64C5\u6539\u6B63\u6587\uFF09**\uFF1A
${staleCheck.warnings.map((w) => `> - ${w.message}`).join("\n")}` : "";
  const recentWork = settings?.injectRecentWorkOnCompact ? renderRecentWorkSection(projectRoot, settings.recentWorkMaxItems) : "";
  const reserveForFooter = footerText ? footerText.length + 4 : 0;
  let remaining = Math.max(400, totalBudget - zoneAText.length - reserveForFooter);
  const zoneBParts = [];
  const pushBounded = (part) => {
    if (!part) return;
    if (part.length <= remaining) {
      zoneBParts.push(part);
      remaining -= part.length + 2;
    } else if (remaining > 200) {
      zoneBParts.push(part.slice(0, remaining - 32) + "\n\u2026\uFF08\u4F59\u90E8\u89C1\u5BF9\u5E94\u539F\u6587\uFF09");
      remaining = 0;
    }
  };
  pushBounded(staleAlertSection);
  pushBounded(recentWork);
  pushBounded(shadowedText);
  if (extraZoneBSection) pushBounded(extraZoneBSection);
  const capsuleMinHold = settings?.highFidelityCompact ? Math.min(1800, Math.floor(remaining * 0.35)) : 0;
  const activeBudget = Math.max(600, remaining - capsuleMinHold);
  if (activeContent && remaining > 300) {
    const activeRendered = renderActiveForInjection(activeContent, settings, touchedFiles, {
      projectRoot,
      foldDoneOnCompaction: true,
      maxCharsOverride: activeBudget
    });
    pushBounded(activeRendered.body);
  }
  if (settings?.highFidelityCompact && remaining > 250) {
    const capsuleText = renderCapsuleText(
      conversationId,
      { ...settings, capsuleMaxChars: Math.min(settings.capsuleMaxChars || 4e3, remaining) },
      { nowMs, cycleCutoffMs: cycle.lastCompactCycleAt || 0 }
    );
    pushBounded(capsuleText);
  }
  let merged = [zoneAText, ...zoneBParts, footerText].filter(Boolean).join("\n\n");
  if (merged.length > totalBudget) {
    const maxNoFooter = Math.max(600, totalBudget - reserveForFooter - 60);
    const bodyWithoutFooter = [zoneAText, ...zoneBParts].filter(Boolean).join("\n\n");
    const clippedBody = bodyWithoutFooter.slice(0, maxNoFooter) + "\n\n> \u2026\uFF08\u5DF2\u6309\u5F53\u524D\u7A97\u53E3\u9884\u7B97\u786C\u9876\u622A\u65AD\uFF1B\u672B\u5C3E 16% \u9EC4\u91D1\u7126\u70B9\u5DF2\u4FDD\u5E95\u4FDD\u7559\uFF0C\u5B8C\u6574\u7EC6\u8282\u8BF7\u7528 `ledger_read` \u6216 `ledger_recall`\uFF09";
    merged = [clippedBody, footerText].filter(Boolean).join("\n\n");
  }
  return {
    text: merged,
    tailFocus,
    staleCheck,
    zoneAChars: zoneAText.length,
    tailReserveBudget
  };
}
function renderMemoryMap(projectRoot, status, settings) {
  const exts = settings.enableExtensions && settings.injectExtensionSummary ? listExtensions(projectRoot).filter((e) => e.injectSummary || e.inject) : [];
  const lines = [
    "### \u8BB0\u5FC6\u9762\u5730\u56FE\u4E0E\u9605\u8BFB\u987A\u5E8F",
    `- **\u9879\u76EE**\uFF1A\`${path18.basename(projectRoot)}\`\uFF08V${status.protocolVersion} \xB7 rev ${status.revision} \xB7 \u6D3B\u8DC3\u53F0\u8D26 ${status.activeLines}/${status.maxActiveLines} \u884C\uFF09`,
    `- **\u5361\u7247\u5E93**\uFF1A\u51B3\u7B56\u5361 \`decisions/\`\uFF08${status.counts.decisions}\uFF09\xB7 \u76EE\u6807\u6811 \`goals/\`\uFF08${status.counts.goals}\uFF09\xB7 \u7ECF\u9A8C\u6559\u8BAD \`lessons/\`\uFF08${status.counts.lessons}\uFF09\xB7 \u4EA4\u63A5\u5355 \`_handoff/\`\uFF08${status.counts.handoffs}\uFF09`,
    `- **\u68C0\u7D22\u5165\u53E3**\uFF1A\u5148 \`ledger_search\` \u641C\u5168\u8BB0\u5FC6\u9762\uFF0C\u518D \`ledger_read\` \u8BFB\u539F\u6587\uFF1B\u56DE\u67E5\u88AB\u538B\u6389\u7684\u9010\u5B57\u5386\u53F2\u7528 \`ledger_recall\`\uFF08\u5148 \`mode:"index"\` \u518D \`mode:"events"\`\uFF09\u3002`
  ];
  if (exts.length > 0) {
    lines.push(`- **\u5DF2\u6302\u8F7D\u6269\u5C55\u8BB0\u5FC6**\uFF1A${exts.map((e) => `\`${e.id}\`(${e.mode})`).join(" \xB7 ")}`);
  }
  return lines.join("\n");
}
function buildSessionStartInjection({ conversationId, cwd, workspacePaths = [] }) {
  const resolved = resolveProjectRoot({ cwd: cwd || workspacePaths[0], conversationId });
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
      "\u82E5\u4F7F\u7528\u8005\u51C6\u5907\u5728\u6B64\u957F\u671F\u63A8\u8FDB\u9879\u76EE\uFF0C\u8BF7\u5148\u5411\u4F7F\u7528\u8005\u786E\u8BA4\u662F\u5426\u8C03\u7528 `ledger_init` \u5EFA\u7ACB V3 \u53F0\u8D26\uFF08\u63D2\u4EF6\u4E0D\u4F1A\u64C5\u81EA\u521B\u5EFA\uFF09\uFF1B\u82E5\u4EC5\u4E3A\u4E00\u6B21\u6027\u6392\u67E5\uFF0C\u53EF\u7528 `ledger_note`\u3002"
    ].join("\n");
  }
  const status = getProjectStatus(resolved.projectRoot, conversationId);
  const settings = resolveEffectiveSettings(manifest);
  const activeDoc = readCoreDocument(resolved.projectRoot, "active");
  const injectedActive = renderActiveForInjection(activeDoc.content, settings, [], { projectRoot: resolved.projectRoot });
  const sections = [
    `\u3010\u9879\u76EE\u53F0\u8D26 \xB7 \u5F00\u5C40\u6CE8\u5165\uFF08${path18.basename(resolved.projectRoot)} \xB7 rev ${status.revision}\uFF09\u3011`,
    injectedActive.body
  ];
  if (settings.injectMemoryMap) {
    sections.push(renderMemoryMap(resolved.projectRoot, status, settings));
  }
  if (settings.fileAnchor) {
    const surfaceMap = renderSurfaceMap(resolved.projectRoot, { limit: 8 });
    if (surfaceMap) sections.push(surfaceMap);
  }
  if (settings.injectGoalsSummary && status.counts.goals > 0) {
    const gt = renderGoalTree(resolved.projectRoot);
    sections.push(`### \u76EE\u6807\u6811\u6458\u8981
${gt.markdown}`);
  }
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
  const fullText = sections.join("\n\n");
  const st = loadSessionState(conversationId);
  st.lastInjectedHash = fnv1a(activeDoc.content);
  st.lastRevision = status.revision;
  st.lastBroadcastSeq = getSettingsBroadcast().seq || 0;
  saveSessionState(conversationId, st);
  return fullText;
}
function buildPreInvocationInjection({
  conversationId,
  cwd,
  workspacePaths = [],
  transcriptPath = null,
  platform = null,
  outMeta = null
}) {
  const resolved = resolveProjectRoot({ cwd: cwd || workspacePaths[0], conversationId, platform });
  const manifest = readManifest(resolved.projectRoot);
  if (!manifest) return null;
  const status = getProjectStatus(resolved.projectRoot, conversationId);
  const settings = resolveEffectiveSettings(manifest);
  const st = loadSessionState(conversationId);
  const activeDoc = readCoreDocument(resolved.projectRoot, "active");
  const curHash = fnv1a(activeDoc.content);
  const pieces = [];
  const pressure = estimateTranscriptPressure(transcriptPath, settings.estimatedContextChars, {
    compactionLimitTokens: settings.compactionLimitTokens || null
  });
  const curCompactCount = pressure.compactCount || 0;
  const prevCompactCount = st.lastCompactCount || 0;
  const curTokens = pressure.mode === "tokens" ? pressure.activeContextTokens || 0 : 0;
  const prevTokens = st.lastObservedTokens || 0;
  const tokenDropDetected = prevTokens >= 1e5 && curTokens > 0 && curTokens <= prevTokens * 0.55;
  const justCompacted = pressure.available && (curCompactCount > prevCompactCount || tokenDropDetected || pressure.compactDetected && !st.lastCompactDetected && prevCompactCount === 0);
  if (outMeta && typeof outMeta === "object") {
    outMeta.justCompacted = Boolean(justCompacted);
  }
  if (curTokens > 0) st.lastObservedTokens = curTokens;
  if (justCompacted) {
    st.lastCompactDetected = true;
    st.lastCompactCount = Math.max(curCompactCount, prevCompactCount + 1);
    st.firedPressureTiers = [];
    const compactSource = pressure.lastCompactKind === "manual" ? "manual:slash-compact" : tokenDropDetected ? "auto:token-drop" : "auto:official-captured";
    const compactOutcome = runHighFidelityCompaction({
      projectRoot: resolved.projectRoot,
      conversationId,
      source: compactSource,
      transcriptPath,
      previousTokens: prevTokens
    });
    const limitTok = pressure.compactionLimitTokens || 256e3;
    const budgetChars = settings.reinjectMaxChars > 0 ? settings.reinjectMaxChars : limitTok <= 3e5 ? 6e3 : limitTok <= 6e5 ? 1e4 : 14e3;
    const shadowedText = compactOutcome?.shadowedMarkdown || renderShadowedIndex(conversationId, { transcriptPath, maxShown: settings.shadowedIndexMax || 12 });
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
    st.lastInjectedHash = curHash;
    st.lastRevision = status.revision;
  } else if (st.lastInjectedHash !== curHash || st.lastRevision !== status.revision) {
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
    }
    st.lastInjectedHash = curHash;
    st.lastRevision = status.revision;
  }
  const broadcast = getSettingsBroadcast();
  if ((broadcast.seq || 0) > (st.lastBroadcastSeq || 0)) {
    const diffSummary = Array.isArray(broadcast.changes) && broadcast.changes.length > 0 ? broadcast.changes.map((c) => `${c.label}: ${c.from} \u2192 ${c.to}`).join("\uFF1B") : "\u4F7F\u7528\u8005\u4E3B\u52A8\u63A8\u9001\u4E86\u6700\u65B0\u9762\u677F\u914D\u7F6E";
    pieces.push(
      `> \u2699\uFE0F **\u8BBE\u7F6E\u5DF2\u66F4\u65B0\uFF08\u5E7F\u64AD #${broadcast.seq}\uFF09**\uFF1A${diffSummary}\u3002\u5F53\u524D\u751F\u6548\uFF1A\u884C\u6570\u4E0A\u9650 ${settings.maxActiveLines} \xB7 \u533A\u5757\u6CE8\u5165 ${settings.blockInjection ? "\u5F00" : "\u5173"} \xB7 \u538B\u7F29\u7EBF ${settings.compactionLimitTokens || "\u81EA\u52A8"} \xB7 Stop\u5F3A\u8FFD\u56DE ${settings.stopRecoveryGate ? "\u5F00" : "\u5173"}\u3002`
    );
    st.lastBroadcastSeq = broadcast.seq;
  }
  const nudgeMin = Number(settings.nudgeMinRatio ?? 0.15);
  if (pressure.available && settings.autoCompact && pressure.ratio >= nudgeMin) {
    const srcLabel = pressure.compactionLimitSource === "configured" ? "\u9762\u677F\u914D\u7F6E" : pressure.compactionLimitSource === "patch-manifest" ? "\u8865\u4E01\u6E05\u5355" : pressure.compactionLimitSource === "measured-checkpoint" ? "\u5B9E\u6D4B\u538B\u7F29\u7EBF" : "\u7A97\u53E3\u57FA\u7EBF";
    const detail = pressure.mode === "tokens" ? `\u4E0A\u4E0B\u6587\u6C34\u4F4D\u5DF2\u8FBE **${pressure.percent}%**\uFF08${pressure.activeContextTokens.toLocaleString()} / ${pressure.compactionLimitTokens.toLocaleString()} tokens [${srcLabel}]\uFF0C\u6A21\u578B \`${pressure.model || "unknown"}\`\uFF0C\u7F13\u5B58\u547D\u4E2D ${pressure.cacheHitPercent}%\uFF09` : `\u4E0A\u4E0B\u6587\u4F30\u7B97\u6C34\u4F4D\u5DF2\u8FBE **${pressure.percent}%**`;
    const highRatio = Number(settings.highFidelityCompactRatio || 0.9);
    const tierValues = normalizePressureTiers(settings.pressureTiers, [0.3, 0.5, highRatio]);
    const highTierVal = Math.max(highRatio, tierValues[tierValues.length - 1] || highRatio);
    const gateCheck = evaluateCompactionGate(conversationId, settings);
    let preSolidifyNote = "";
    const highTierId = `tier-${Math.round(highTierVal * 100)}`;
    if (pressure.ratio >= highTierVal && !st.firedPressureTiers.includes(highTierId) && settings.highFidelityCompact) {
      const preRes = runHighFidelityCompaction({
        projectRoot: resolved.projectRoot,
        conversationId,
        source: "auto:90%",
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
      if (pressure.ratio >= t.ratio && !st.firedPressureTiers.includes(t.id)) {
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
  if (Number(settings.turnEndPull) > 0 && st.turnOwed && st.touchedFilesThisTurn.length > 0) {
    pieces.push(
      `> \u{1F4DD} **\u53F0\u8D26\u6B20\u8D26\u63D0\u9192**\uFF1A\u4E0A\u4E00\u56DE\u5408\u4FEE\u6539\u4E86 ${st.touchedFilesThisTurn.length} \u4E2A\u6587\u4EF6\u4F46\u5C1A\u672A\u843D\u76D8\u53F0\u8D26/\u5206\u6D41\uFF0C\u672C\u56DE\u5408\u8BF7\u8BB0\u5F97\u540C\u6B65 \`ledger_write\` \u4E0E \`ledger_log_write\`\u3002`
    );
    st.turnOwed = false;
  }
  if (st.pendingReceipts.length > 0) {
    pieces.push(`> \u2705 **\u53F0\u8D26\u53D8\u66F4\u56DE\u6267**\uFF1A
${st.pendingReceipts.map((r) => `> - ${r}`).join("\n")}`);
    st.pendingReceipts = [];
  }
  saveSessionState(conversationId, st);
  return pieces.length > 0 ? pieces.join("\n\n") : null;
}

// packages/core/src/external-compactor.js
function inspectCompactionHistory(transcriptPath) {
  if (!transcriptPath || !fs17.existsSync(transcriptPath)) {
    return { ok: false, error: "\u672A\u627E\u5230 transcript.jsonl \u6587\u4EF6", events: [] };
  }
  const raw = fs17.readFileSync(transcriptPath, "utf8");
  const parsed = raw.split(/\r?\n/).filter(Boolean).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  }).filter(Boolean);
  const events = [];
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
      events.push({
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
    compactionCount: events.length,
    events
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
  const pressure = estimateTranscriptPressure(resolvedTp, settings.estimatedContextChars, {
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
    `# \u9AD8\u4FDD\u771F\u5916\u90E8\u538B\u7F29\u63A5\u529B\u5305 \xB7 ${path19.basename(projectRoot)}\uFF08rev ${manifest.revision || 1} \xB7 ${formatLocalTime(/* @__PURE__ */ new Date(), true)}\uFF09`,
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
    `\u9879\u76EE=${path19.basename(projectRoot)} (rev ${manifest.revision || 1})\uFF1B`,
    nextTaskHint ? `\u5F53\u524D\u76EE\u6807\uFF1A${nextTaskHint.trim()}\uFF1B` : latestFocusLine ? `\u5F53\u524D\u5C3E\u6BB5\u7126\u70B9\uFF1A${latestFocusLine}\uFF1B` : "",
    ...keeps.length > 0 ? [`\u5FC5\u7559\u4E8B\u9879\uFF1A${keeps.slice(0, 6).join("\uFF1B")}\uFF1B`] : [],
    compactRes.capsuleArtifact?.ok ? `\u9010\u5B57\u80F6\u56CA\u539F\u4EF6\u5DF2\u843D\u76D8\uFF1A${compactRes.capsuleArtifact.capRelFromProj}\u3002` : ""
  ].filter(Boolean).join(" ");
  return {
    ok: true,
    mode: "external-high-fidelity",
    projectRoot,
    conversationId,
    pressure,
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
import fs18 from "node:fs";
import path20 from "node:path";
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
function listCoreMemoryItems(projectRoot, kind = "all", filter = "") {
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
      for (const card of listCards(projectRoot, ck)) {
        items.push({
          kind: ck,
          key: card.key,
          title: card.title,
          etag: card.etag,
          updatedAt: card.updatedAt,
          isDeprecated: card.isDeprecated,
          stars: card.stars,
          editable: true
        });
      }
    }
  }
  const filtered = f ? items.filter((x) => `${x.key} ${x.title}`.toLowerCase().includes(f)) : items;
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
  if (!baseDir || !fs18.existsSync(baseDir)) {
    return { items: [], truncatedByCap: false };
  }
  function walk(dir, depth = 0) {
    if (depth > 8 || results.length >= maxItems) {
      if (results.length >= maxItems) truncatedByCap = true;
      return;
    }
    let entries;
    try {
      entries = fs18.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (results.length >= maxItems) {
        truncatedByCap = true;
        break;
      }
      const full = path20.join(dir, ent.name);
      try {
        if (fs18.lstatSync(full).isSymbolicLink()) continue;
      } catch {
        continue;
      }
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.isFile() && ent.name.endsWith(".md")) {
        if (filterDirName && path20.basename(dir) !== filterDirName) continue;
        try {
          const stat = fs18.statSync(full);
          const relInMem = path20.relative(memoryRoot, full).replace(/\\/g, "/");
          results.push({
            category,
            name: ent.name,
            relPath: relInMem,
            bytes: stat.size,
            tooLarge: stat.size > BOARD_MAX_FILE_BYTES,
            mtimeMs: stat.mtimeMs,
            updatedAt: formatLocalTime(stat.mtimeMs, true)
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
  const targetAbs = path20.resolve(paths.memoryRoot, relPathInMemory);
  if (!isUnderReal(paths.memoryRoot, targetAbs)) {
    return { ok: false, error: "\u5B89\u5168\u62D2\u7EDD\uFF1A\u53EA\u8BFB\u8DEF\u5F84\u8D8A\u51FA\u8BB0\u5FC6\u76EE\u5F55\u8FB9\u754C\u3002" };
  }
  if (!fs18.existsSync(targetAbs)) {
    return { ok: false, error: `\u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A${relPathInMemory}` };
  }
  try {
    const lstat = fs18.lstatSync(targetAbs);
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
      relPath: path20.relative(paths.memoryRoot, targetAbs).replace(/\\/g, "/"),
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
  const store = readShadowedStore();
  const bySession = store.bySession || {};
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
export {
  BACKUP_DIR,
  BOARD_MAX_FILE_BYTES,
  BOARD_MAX_SCAN_ITEMS,
  CAPABILITY_ITEMS,
  CAPSULE_DIR_NAME,
  CORE_RESERVED_NAMES,
  CORE_VERSION,
  DSH_44_KEYS,
  EPILOGUE_MAX_CHARS,
  EPILOGUE_TRIGGERS,
  EXPERIENCE_KINDS,
  EXTENSION_MODES,
  FILE_ANCHOR_WEIGHTS,
  FP_MARK,
  FP_MARK_V3,
  FP_MARK_V4,
  FP_VERSION,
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
  SETTING_SPECS,
  TAIL_BUDGET_RATIO,
  TAIL_RATIO,
  anchorFiles,
  appendActivityLog,
  appendAuditLog,
  appendJournalEntry,
  archiveActiveEntries,
  archiveSegmentOf,
  assemblePostCompactionContext,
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
  buildExternalCompactionBundle,
  buildPreInvocationInjection,
  buildSessionStartInjection,
  capabilitiesFilePath,
  capsuleDirRel,
  computeEtag,
  conformProjectLedger,
  countLines,
  decayExpiredTriageKeep,
  decidePrincipleProposal,
  declaredDateMs,
  decodeKey,
  detectActualCompactionLimit,
  detectEpilogueTriggers,
  detectPrincipleMutation,
  detectStaleLedgerBanners,
  diffSettings,
  discoverSubprojects,
  editActiveLedgerSection,
  encodeKey,
  ensureDir,
  estimateTranscriptPressure,
  evaluateCompactionGate,
  evidenceLevelOf,
  executeTriage,
  extractCycleTailFocus,
  extractEntryLines,
  extractFingerprint,
  fileAnchorDims,
  findManifestFile,
  fingerprintBrandOf,
  fnv1a,
  formatLocalTime,
  formatTimeAgo,
  getArchiveSubdir,
  getCardDir,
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
  identityCheck,
  initProjectLedger,
  inspectCompactionHistory,
  isAbsoluteAnywhere,
  isFingerprintLine,
  isFingerprintLinkLine,
  isHotFile,
  isInlineBeaconIn,
  isMemoryQueryTool,
  isPluginInstallDir,
  isSafeCardKey,
  isUnderReal,
  launchRelayConversation,
  listCards,
  listCoreMemoryItems,
  listExtensions,
  listKnownProjects,
  listPrincipleProposals,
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
  maxDecisionRefOf,
  migrateLegacySettingsInput,
  migrateProjectLedger,
  newProjectId,
  nextCardKey,
  normalizePathKey,
  normalizePressureTiers,
  normalizeSessionKey,
  normalizeSettings,
  parseCardContent,
  parseMarkdownSections,
  persistCapsuleArtifact,
  platformSettingsFilePath,
  proposePrinciple,
  protocolVersionOf,
  queryActivityLogs,
  ranksOf,
  readBackup,
  readCapabilityManifest,
  readCard,
  readCoreDocument,
  readExtension,
  readJsonSafe,
  readManifest,
  readShadowedStore,
  readTextSafe,
  recallTranscript,
  recordCapsuleMatter,
  recordSessionContext,
  recordShadowedSegment,
  recoverManifestFromFingerprints,
  refuseMemoryRoleCollision,
  registerExtension,
  registerKnownProject,
  removeExtension,
  renderActiveForInjection,
  renderCapsuleText,
  renderCardMarkdown,
  renderDualKeepSection,
  renderEpilogueHook,
  renderFingerprintLine,
  renderGoalTree,
  renderPostCompactionFourQuestions,
  renderRecentWorkSection,
  renderShadowedIndex,
  renderSurfaceMap,
  renderTailFocusSection,
  renderUnenabledCapabilitiesAndUpgrade,
  resetPlatformSettings,
  resolveEffectiveSettings,
  resolveProjectPaths,
  resolveProjectRoot,
  resolveRealSafe,
  resolveTranscriptPath,
  runHighFidelityCompaction,
  saveCycleState,
  saveOrPreviewMemoryItem,
  savePanelSettings,
  savePlatformSettings,
  saveSessionState,
  scanFingerprints,
  scanMemorySurface,
  scoreLedgerBlock,
  searchMemory,
  setSessionLock,
  sha8Of,
  shaHex,
  shouldUseTailFocus,
  splitChangeRegister,
  splitMarkdownBlocks,
  stampFileIfInMemoryRoot,
  stampFingerprint,
  starCountOf,
  stripFingerprints,
  syncManifestMirror,
  validateCardFields,
  verifyManifestMirror,
  withFileLock,
  withFileLockAsync,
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
  writeTurnSummaryL1
};
