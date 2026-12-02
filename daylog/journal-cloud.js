import { entries, entryDataVersion, storedDraftEntries } from "./journal.js";
import { exportMediaBundle } from "./media.js?v=20261202d";
import { getLifeBackupData, LIFE_STORAGE_KEYS, lifeCounts, lifeDataVersion } from "./life-data.js";

const SETTINGS_KEY = "daylog:cloud:v1";
const GITHUB_TOKEN_KEY = "daylog:github-token:v1";
const CLOUD_VERSION = 1;
const KEY_PREFIX = "DAYLOG1.";
const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const GITHUB_API_ORIGIN = "https://api.github.com";
const GITHUB_OWNER = "baige740";
const GITHUB_REPOSITORY = "daylog";
const GITHUB_BRANCH = "journal-backups";
const GITHUB_BACKUP_PATH = "journal-backups/latest.daylog.enc.json";
const GITHUB_REPOSITORY_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPOSITORY}`;
const GITHUB_BRANCH_URL = `${GITHUB_REPOSITORY_URL}/tree/${GITHUB_BRANCH}`;
const MAX_UPLOAD_BYTES = 24 * 1024 * 1024;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

let active = false;
let uploadPromise = null;
let fingerprint = "";
let checkTimer = 0;
let backupTimer = 0;
let lastUserActivityAt = 0;
let encryptionWorker = null;
let encryptionRequestId = 0;
const encryptionRequests = new Map();

function readSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    if (parsed && typeof parsed === "object" && KEY_PATTERN.test(parsed.key || "")) {
      return parsed;
    }
  } catch {
    // A damaged preference is replaced with a fresh local sync code.
  }
  return null;
}

function randomSyncKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function writeSettings(value) {
  const config = {
    version: 1,
    key: value.key,
    createdAt: value.createdAt || new Date().toISOString(),
    lastHash: typeof value.lastHash === "string" ? value.lastHash : "",
    lastSuccess: typeof value.lastSuccess === "string" ? value.lastSuccess : "",
    lastCommit: typeof value.lastCommit === "string" ? value.lastCommit : "",
    lastCommitUrl: typeof value.lastCommitUrl === "string" ? value.lastCommitUrl : "",
    lastError: typeof value.lastError === "string" ? value.lastError : "",
    lastMessage: typeof value.lastMessage === "string" ? value.lastMessage : "",
    recordCount: Number(value.recordCount) || 0,
    draftCount: Number(value.draftCount) || 0,
    mediaCount: Number(value.mediaCount) || 0,
    lifeCount: Number(value.lifeCount) || 0,
    weightCount: Number(value.weightCount) || 0,
    ledgerCount: Number(value.ledgerCount) || 0,
    quickLedgerCount: Number(value.quickLedgerCount) || 0,
    peopleCount: Number(value.peopleCount) || 0,
    periodCount: Number(value.periodCount) || 0,
    stockTradeCount: Number(value.stockTradeCount) || 0,
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(config));
  return config;
}

function settings() {
  return readSettings() || writeSettings({ key: randomSyncKey() });
}

function saveSettings(patch) {
  return writeSettings({ ...settings(), ...patch });
}

function readGithubAuth() {
  try {
    const parsed = JSON.parse(localStorage.getItem(GITHUB_TOKEN_KEY) || "null");
    if (
      parsed
      && typeof parsed.token === "string"
      && parsed.token.length >= 20
      && parsed.token.length <= 512
      && !/\s/.test(parsed.token)
    ) {
      return parsed;
    }
  } catch {
    // An invalid local token is treated as disconnected and can be replaced.
  }
  return null;
}

function normalizedGithubToken(value) {
  const token = String(value || "").trim();
  if (token.length < 20 || token.length > 512 || /\s/.test(token)) {
    throw new Error("GitHub 令牌格式不正确，请粘贴完整的个人访问令牌。");
  }
  return token;
}

function writeGithubAuth(token) {
  const value = {
    token: normalizedGithubToken(token),
    savedAt: new Date().toISOString(),
  };
  localStorage.setItem(GITHUB_TOKEN_KEY, JSON.stringify(value));
  return value;
}

function githubContentApiPath() {
  const path = GITHUB_BACKUP_PATH
    .split("/")
    .map(segment => encodeURIComponent(segment))
    .join("/");
  return `/repos/${GITHUB_OWNER}/${GITHUB_REPOSITORY}/contents/${path}`;
}

function normalizedSyncCode(value) {
  let code = String(value || "").trim();
  if (code.startsWith(KEY_PREFIX)) code = code.slice(KEY_PREFIX.length);
  if (!KEY_PATTERN.test(code)) {
    throw new Error("恢复码格式不正确，请粘贴完整的 DAYLOG1. 开头恢复码。");
  }
  return code;
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value) {
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function base64ToBytes(value) {
  const binary = atob(String(value || ""));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function encryptionKey(code) {
  return crypto.subtle.importKey(
    "raw",
    base64UrlToBytes(code),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

async function digestHex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function gzip(bytes) {
  if (!("CompressionStream" in globalThis)) return { bytes, compression: "none" };
  const compressed = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return {
    bytes: new Uint8Array(await new Response(compressed).arrayBuffer()),
    compression: "gzip",
  };
}

async function gunzip(bytes, compression) {
  if (compression === "none") return bytes;
  if (compression !== "gzip" || !("DecompressionStream" in globalThis)) {
    throw new Error("当前浏览器无法解压这份 GitHub 备份，请更新浏览器后重试。");
  }
  const expanded = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(expanded).arrayBuffer());
}

async function encryptBundle(bundle, code) {
  const serialized = textEncoder.encode(JSON.stringify(bundle));
  const compressed = await gzip(serialized);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await encryptionKey(code),
    compressed.bytes,
  );
  return {
    format: KEY_PREFIX.slice(0, -1),
    version: CLOUD_VERSION,
    compression: compressed.compression,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

function getEncryptionWorker() {
  if (encryptionWorker) return encryptionWorker;
  if (typeof Worker !== "function") return null;
  encryptionWorker = new Worker(
    new URL("./journal-cloud-worker.js", import.meta.url),
    { type: "module" },
  );
  encryptionWorker.addEventListener("message", event => {
    const pending = encryptionRequests.get(event.data?.requestId);
    if (!pending) return;
    encryptionRequests.delete(event.data.requestId);
    if (event.data.error) pending.reject(new Error(event.data.error));
    else pending.resolve(event.data.result);
  });
  encryptionWorker.addEventListener("error", event => {
    const error = new Error(event.message || "后台加密线程异常");
    for (const pending of encryptionRequests.values()) pending.reject(error);
    encryptionRequests.clear();
    encryptionWorker?.terminate();
    encryptionWorker = null;
  });
  return encryptionWorker;
}

function encodeInWorker(bundle, counts, code, knownHash) {
  const worker = getEncryptionWorker();
  if (!worker) return null;
  const requestId = ++encryptionRequestId;
  return new Promise((resolve, reject) => {
    encryptionRequests.set(requestId, { resolve, reject });
    worker.postMessage({ requestId, bundle, counts, code, knownHash });
  });
}

async function encodeBackup(bundle, counts, code, knownHash) {
  try {
    const result = await encodeInWorker(bundle, counts, code, knownHash);
    if (result) return result;
  } catch {
    // Older browsers still use the same in-page path below.
  }
  const serialized = textEncoder.encode(JSON.stringify(bundle));
  const hash = await digestHex(serialized);
  if (knownHash && hash === knownHash) return { hash, unchanged: true };
  const encrypted = await encryptBundle(bundle, code);
  const updatedAt = new Date().toISOString();
  const requestBody = JSON.stringify({
    format: "daylog-encrypted-backup",
    version: CLOUD_VERSION,
    updatedAt,
    digest: hash,
    counts,
    payload: encrypted,
  });
  return {
    hash,
    unchanged: false,
    requestBody,
    requestBytes: textEncoder.encode(requestBody).byteLength,
  };
}

async function decryptPayload(payload, code) {
  if (
    !payload
    || payload.format !== "DAYLOG1"
    || payload.version !== CLOUD_VERSION
    || typeof payload.iv !== "string"
    || typeof payload.ciphertext !== "string"
  ) {
    throw new Error("GitHub 备份格式不正确。");
  }
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(payload.iv) },
    await encryptionKey(code),
    base64ToBytes(payload.ciphertext),
  );
  const expanded = await gunzip(new Uint8Array(decrypted), payload.compression);
  return JSON.parse(textDecoder.decode(expanded));
}

function emit(detail) {
  window.dispatchEvent(new CustomEvent("daylog:cloud-status", { detail }));
}

function failure(error) {
  const message = error instanceof Error ? error.message : "GitHub 备份失败。";
  const config = saveSettings({ lastError: message, lastMessage: message });
  emit({ phase: "error", message, config });
  return config;
}

function githubError(status, detail, response) {
  const remaining = response?.headers?.get("x-ratelimit-remaining");
  let message;
  if (status === 401) {
    message = "GitHub 令牌无效或已过期，请重新生成令牌并保存。";
  } else if (status === 403 && remaining === "0") {
    message = "GitHub 接口暂时达到频率限制，请稍后重试。";
  } else if (status === 403) {
    message = "GitHub 拒绝写入。请确认令牌已选择 baige740/daylog，并将 Contents 权限设为 Read and write。";
  } else if (status === 404) {
    message = "GitHub 上还没有可读取的加密备份。";
  } else if (status === 409) {
    message = "备份文件刚好被另一次更新占用，正在重新同步。";
  } else if (status === 413) {
    message = "备份超过 GitHub 接口允许的大小，请减少大图片后重试。";
  } else if (status === 422) {
    message = "GitHub 没有接受这次备份，请检查令牌权限和备份文件大小。";
  } else if (status === 429) {
    message = "GitHub 请求太频繁，请稍等一分钟再试。";
  } else if (status >= 500) {
    message = "GitHub 服务暂时不可用，请稍后重试。";
  } else {
    message = `GitHub 备份失败（HTTP ${status}）。`;
  }
  if (detail && !message.includes(detail)) message += ` ${detail}`;
  return Object.assign(new Error(message), {
    status,
    retryable: status === 408 || status === 409 || status === 425 || status === 429 || status >= 500,
  });
}

async function githubFetch(path, {
  method = "GET",
  token = "",
  body,
  accept = "application/vnd.github+json",
  allowNotFound = false,
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), method === "PUT" ? 120000 : 35000);
  const headers = {
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(GITHUB_API_ORIGIN + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("连接 GitHub 超时，请检查网络后重试。");
    }
    throw new Error("无法连接 GitHub，请检查网络后重试。");
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 404 && allowNotFound) return null;
  if (!response.ok) {
    let detail = "";
    try {
      const data = await response.json();
      detail = String(data?.message || "").trim();
    } catch {
      // The HTTP status is enough when GitHub returns a non-JSON error.
    }
    throw githubError(response.status, detail, response);
  }
  return response;
}

async function githubJson(path, options) {
  const response = await githubFetch(path, options);
  if (!response) return null;
  try {
    return await response.json();
  } catch {
    throw new Error("GitHub 返回了无法识别的数据，请稍后重试。");
  }
}

async function readGithubSnapshot() {
  const token = readGithubAuth()?.token || "";
  const response = await githubFetch(
    `${githubContentApiPath()}?ref=${encodeURIComponent(GITHUB_BRANCH)}`,
    {
      token,
      accept: "application/vnd.github.raw+json",
      allowNotFound: true,
    },
  );
  if (!response) {
    throw new Error("GitHub 上还没有加密备份。请先在一台设备完成首次备份。");
  }
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("GitHub 上的备份文件不完整，请稍后重试。");
  }
}

export async function connectGithubBackupToken(value) {
  const token = normalizedGithubToken(value);
  const repository = await githubJson(
    `/repos/${GITHUB_OWNER}/${GITHUB_REPOSITORY}`,
    { token },
  );
  if (!repository || repository.full_name?.toLowerCase() !== `${GITHUB_OWNER}/${GITHUB_REPOSITORY}`) {
    throw new Error("无法确认 GitHub 仓库，请检查令牌权限。");
  }
  if (repository.permissions && repository.permissions.push === false) {
    throw new Error("这枚令牌没有仓库写入权限，请将 Contents 设为 Read and write 后重新生成。");
  }
  writeGithubAuth(token);
  fingerprint = "";
  const config = saveSettings({
    lastError: "",
    lastMessage: "GitHub 授权已保存，可以立即备份。",
  });
  emit({ phase: "connected", message: config.lastMessage, config });
  return getJournalCloudState();
}

export function disconnectGithubBackupToken() {
  localStorage.removeItem(GITHUB_TOKEN_KEY);
  const config = saveSettings({
    lastError: "",
    lastMessage: "已断开 GitHub 授权，本机记录没有删除。",
  });
  emit({ phase: "disconnected", message: config.lastMessage, config });
  return getJournalCloudState();
}

export async function buildJournalBackup() {
  const records = entries({includeSpecial:true});
  const drafts = storedDraftEntries();
  const life = getLifeBackupData();
  const lifeSummary = lifeCounts(life);
  const { media, missingIds } = await exportMediaBundle(
    records,
    drafts.map(item => item.value),
  );
  return {
    payload: {
      app: "daylog",
      version: 4,
      exportedAt: new Date().toISOString(),
      entries: records,
      drafts,
      media,
      missingMedia: missingIds,
      life,
    },
    counts: {
      records: records.length,
      drafts: drafts.length,
      media: media.length,
      missingMedia: missingIds.length,
      ...lifeSummary,
    },
  };
}

export function getJournalCloudState() {
  const config = settings();
  const github = readGithubAuth();
  return {
    configured: Boolean(github),
    githubReady: Boolean(github),
    githubConnectedAt: typeof github?.savedAt === "string" ? github.savedAt : "",
    githubRepository: `${GITHUB_OWNER}/${GITHUB_REPOSITORY}`,
    githubBranch: GITHUB_BRANCH,
    githubRepositoryUrl: GITHUB_REPOSITORY_URL,
    githubBranchUrl: GITHUB_BRANCH_URL,
    recoveryCode: KEY_PREFIX + config.key,
    lastSuccess: config.lastSuccess,
    lastCommit: config.lastCommit,
    lastCommitUrl: config.lastCommitUrl,
    lastError: config.lastError,
    lastMessage: config.lastMessage,
    recordCount: config.recordCount,
    draftCount: config.draftCount,
    mediaCount: config.mediaCount,
    lifeCount: config.lifeCount,
    weightCount: config.weightCount,
    ledgerCount: config.ledgerCount,
    quickLedgerCount: config.quickLedgerCount,
    peopleCount: config.peopleCount,
    periodCount: config.periodCount,
    stockTradeCount: config.stockTradeCount,
  };
}

async function uploadGithubSnapshot(requestBody, token) {
  const envelope = JSON.parse(requestBody);
  const updatedAt = typeof envelope.updatedAt === "string"
    ? envelope.updatedAt
    : new Date().toISOString();
  const content = btoa(requestBody);
  const contentPath = githubContentApiPath();
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const current = await githubJson(
        `${contentPath}?ref=${encodeURIComponent(GITHUB_BRANCH)}`,
        { token, allowNotFound: true },
      );
      const commit = await githubJson(contentPath, {
        method: "PUT",
        token,
        body: {
          message: `Daylog encrypted backup ${updatedAt}`,
          content,
          branch: GITHUB_BRANCH,
          ...(current?.sha ? { sha: current.sha } : {}),
        },
      });
      const commitSha = String(commit?.commit?.sha || "");
      const contentSha = String(commit?.content?.sha || "");
      const commitUrl = String(commit?.commit?.html_url || "");
      if (!commitSha || !contentSha) {
        throw new Error("GitHub 返回的备份结果不完整，请重新备份。");
      }
      const branchRef = await githubJson(
        `/repos/${GITHUB_OWNER}/${GITHUB_REPOSITORY}/git/ref/heads/${encodeURIComponent(GITHUB_BRANCH)}`,
        { token },
      );
      if (!branchRef?.object?.sha || branchRef.object.sha !== commitSha) {
        throw Object.assign(
          new Error("GitHub 分支还没有显示最新备份，正在重试。"),
          { status: 409, retryable: true },
        );
      }
      return {
        id: commitSha.slice(0, 7),
        updatedAt,
        commitSha,
        commitUrl,
      };
    } catch (error) {
      lastError = error;
      if (attempt === 2 || !error?.retryable) break;
      await new Promise(resolve => setTimeout(resolve, 800 * (attempt + 1)));
    }
  }
  throw lastError || new Error("GitHub 备份没有完成，请稍后重试。");
}

export async function uploadJournalBackup({ force = false } = {}) {
  if (uploadPromise) {
    if (!force) return uploadPromise;
    return uploadPromise
      .catch(() => null)
      .then(() => uploadJournalBackup({ force: true }));
  }
  const github = readGithubAuth();
  if (!github) {
    const error = new Error("还没有连接 GitHub。请先展开“GitHub 授权”并保存一次个人访问令牌。");
    failure(error);
    throw error;
  }
  if (!navigator.onLine) {
    const error = new Error("当前没有网络，记录已保存在本机，联网后会自动重试。");
    failure(error);
    throw error;
  }
  uploadPromise = (async () => {
    const config = settings();
    emit({ phase: "uploading", message: "正在加密并写入 GitHub…", config });
    const { payload, counts } = await buildJournalBackup();
    if (!counts.records && !counts.drafts && !counts.media && !counts.lifeCount) {
      const message = "还没有可上传的手记、体重、账目或快捷记账。";
      const updated = saveSettings({ lastMessage: message, lastError: "" });
      emit({ phase: "empty", message, config: updated, counts });
      return { skipped: true, message, counts };
    }
    const encoded = await encodeBackup(
      payload,
      counts,
      config.key,
      force || !config.lastSuccess ? "" : config.lastHash,
    );
    if (!force && encoded.unchanged && config.lastSuccess) {
      const message = "GitHub 已是最新版本。";
      const updated = saveSettings({ lastMessage: message, lastError: "" });
      emit({ phase: "current", message, config: updated, counts });
      return { skipped: true, message, counts };
    }
    if (encoded.requestBytes > MAX_UPLOAD_BYTES) {
      const sizeMb = (encoded.requestBytes / 1024 / 1024).toFixed(1);
      throw new Error(
        `加密后的备份约 ${sizeMb} MB，超过 24 MB 上限。请先在本机导出 JSON 文件留档，再减少大图片后重试。`,
      );
    }
    const data = await uploadGithubSnapshot(encoded.requestBody, github.token);
    const success = saveSettings({
      lastHash: encoded.hash,
      lastSuccess: data.updatedAt || new Date().toISOString(),
      lastCommit: data.commitSha || "",
      lastCommitUrl: data.commitUrl || "",
      lastError: "",
      lastMessage: "加密备份已直接写入 GitHub。",
      recordCount: counts.records,
      draftCount: counts.drafts,
      mediaCount: counts.media,
      lifeCount: counts.lifeCount,
      weightCount: counts.weightCount,
      ledgerCount: counts.ledgerCount,
      quickLedgerCount: counts.quickLedgerCount,
      peopleCount: counts.peopleCount,
      periodCount: counts.periodCount,
      stockTradeCount: counts.stockTradeCount,
    });
    emit({
      phase: "success",
      message: success.lastMessage,
      config: success,
      counts,
      id: data.id,
      commit: data.commitSha,
    });
    return { skipped: false, data, counts };
  })().catch(error => {
    fingerprint = "";
    failure(error);
    throw error;
  }).finally(() => {
    uploadPromise = null;
  });
  return uploadPromise;
}

export async function restoreJournalBackup(code, { activate = true } = {}) {
  const syncCode = normalizedSyncCode(code);
  const response = await readGithubSnapshot();
  let payload;
  try {
    payload = await decryptPayload(response.payload, syncCode);
  } catch (error) {
    if (error?.name === "OperationError") {
      throw new Error("恢复码不正确，无法解密 GitHub 上的这份备份。");
    }
    throw error;
  }
  if (payload?.app !== "daylog" || !Array.isArray(payload.entries)) {
    throw new Error("GitHub 备份内容不完整。");
  }
  if (!activate) {
    return { payload, updatedAt: response.updatedAt || "", syncCode };
  }
  const current = settings();
  writeSettings({
    ...current,
    key: syncCode,
    lastHash: "",
    lastSuccess: response.updatedAt || "",
    lastError: "",
    lastMessage: "已从 GitHub 取回最新加密备份。",
  });
  emit({
    phase: "restored",
    message: "已从 GitHub 取回最新加密备份。",
    config: settings(),
  });
  return { payload, updatedAt: response.updatedAt || "" };
}

export function replaceJournalSyncCode(code) {
  const syncCode = normalizedSyncCode(code);
  const updated = writeSettings({
    key: syncCode,
    createdAt: new Date().toISOString(),
    lastHash: "",
    lastSuccess: "",
    lastError: "",
    lastMessage: "已切换到新的 GitHub 备份恢复码。",
  });
  fingerprint = "";
  emit({ phase: "code", message: updated.lastMessage, config: updated });
  return updated;
}

function localFingerprint() {
  let hash = 2166136261;
  const keys = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (
      key?.startsWith("daylog:entry:")
      || key?.startsWith("daylog:draft:")
      || key?.startsWith("daylog:article-draft:")
      || LIFE_STORAGE_KEYS.includes(key)
    ) {
      keys.push(key);
    }
  }
  keys.sort();
  const add = value => {
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
  };
  add("entries:" + entryDataVersion() + "\u0000life:" + lifeDataVersion());
  for (const key of keys) {
    const value = localStorage.getItem(key) || "";
    let content = value;
    const isEntry = key.startsWith("daylog:entry:");
    const isDraft = key.startsWith("daylog:draft:") || key.startsWith("daylog:article-draft:");
    if (isEntry && value.length > 2048) {
      try {
        const record = JSON.parse(value);
        content = JSON.stringify({
          at: record?.at || "",
          mode: record?.mode || "",
          title: record?.title || "",
          revision: record?.revision || "",
          fav: record?.fav === true,
          context: record?.context || null,
          mood: record?.mood ?? null,
        });
      } catch {
        // A malformed record will be ignored by the backup builder and should not break sync.
        content = value.slice(0, 160) + ":" + value.slice(-160);
      }
    } else if (isDraft && value.length > 2048) {
      try {
        const draft = JSON.parse(value);
        content = JSON.stringify({
          changed: draft?.changed || "",
          stamp: draft?.stamp || "",
          title: draft?.title || "",
          type: draft?.type || "",
          when: draft?.when || "",
          context: draft?.context || null,
          mood: draft?.mood ?? null,
        });
      } catch {
        content = value.slice(0, 160) + ":" + value.slice(-160);
      }
    }
    add(key + "\u0000" + value.length + "\u0000" + content);
  }
  return String(hash >>> 0) + ":" + keys.length;
}

function scheduleBackup(delay = 1400) {
  if (!readGithubAuth()) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => {
    if (performance.now() - lastUserActivityAt < 4000) {
      scheduleBackup(3000);
      return;
    }
    const next = localFingerprint();
    fingerprint = next;
    uploadJournalBackup().catch(() => null);
  }, delay);
}

export function startJournalCloud() {
  if (active) return;
  active = true;
  fingerprint = localFingerprint();
  if (readGithubAuth()) scheduleBackup(1800);
  document.addEventListener("input", () => {
    lastUserActivityAt = performance.now();
  }, true);
  checkTimer = setInterval(() => {
    if (!readGithubAuth()) return;
    if (performance.now() - lastUserActivityAt < 3000) return;
    const next = localFingerprint();
    if (next !== fingerprint) {
      fingerprint = next;
      clearTimeout(backupTimer);
      backupTimer = setTimeout(() => {
        uploadJournalBackup().catch(() => null);
      }, 1500);
    }
  }, 8000);
  window.addEventListener("storage", () => scheduleBackup(800));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && readGithubAuth()) {
      const next = localFingerprint();
      if (next !== fingerprint) {
        fingerprint = next;
        uploadJournalBackup().catch(() => null);
      }
    }
  });
  window.addEventListener("online", () => scheduleBackup(400));
  window.addEventListener("pagehide", () => clearInterval(checkTimer), { once: true });
}
