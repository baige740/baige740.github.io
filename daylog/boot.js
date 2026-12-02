import { appVersion } from "./version.js?v=20261202d";

const RUNTIME_ISSUE_KEY = "daylog:runtime-issue:v1";
const ISSUE_MAX_AGE = 24 * 60 * 60 * 1000;
const AUTO_REFRESH_KEY = "daylog:auto-refresh:v1";
const AUTO_REFRESH_WINDOW = 2 * 60 * 1000;
const MAX_AUTO_REFRESHES = 2;
const RELEASE_CHECK_TIMEOUT = 4000;
const WORKER_UPDATE_TIMEOUT = 7000;
const initialController = "serviceWorker" in navigator ? navigator.serviceWorker.controller : null;
let serviceWorkerRegistration = null;
let startupComplete = false;
let controllerChangedDuringStartup = false;
let pendingServiceWorkerUpdate = false;
let updateCheckPromise = null;
let lastForegroundUpdateCheck = 0;

function delay(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function waitUntil(check, timeoutMs) {
  if (check()) return Promise.resolve(true);
  return new Promise(resolve => {
    const startedAt = Date.now();
    const poll = () => {
      if (check()) {
        resolve(true);
        return;
      }
      if (Date.now() - startedAt >= timeoutMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 50);
    };
    poll();
  });
}

function fetchWithTimeout(resource, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(resource, { ...options, signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

function parseVersion(value) {
  const match = String(value || "").trim().match(/^(\d+(?:\.\d+){2,})$/);
  return match ? match[1].split(".").map(Number) : null;
}

function isVersionNewer(candidate, baseline) {
  const left = parseVersion(candidate);
  const right = parseVersion(baseline);
  if (!left || !right) return false;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (left[index] || 0) - (right[index] || 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

async function fetchLatestVersion() {
  try {
    const response = await fetchWithTimeout(
      "./version.js?release-check=" + Date.now(),
      {
        cache: "no-store",
        credentials: "same-origin",
        headers: { Accept: "text/javascript" },
      },
      RELEASE_CHECK_TIMEOUT,
    );
    if (!response.ok) return null;
    const source = await response.text();
    return source.match(/\bappVersion\s*=\s*['"]([^'"]+)['"]/)?.[1] || null;
  } catch {
    return null;
  }
}

function readRefreshRecord() {
  try {
    return JSON.parse(sessionStorage.getItem(AUTO_REFRESH_KEY) || "null");
  } catch {
    return null;
  }
}

function allowAutomaticRefresh(target) {
  const now = Date.now();
  const previous = readRefreshRecord();
  const sameAttempt = previous?.target === target
    && Number.isFinite(previous?.updatedAt)
    && now - previous.updatedAt < AUTO_REFRESH_WINDOW;
  const count = sameAttempt ? Number(previous.count || 0) + 1 : 1;
  if (count > MAX_AUTO_REFRESHES) return false;
  try {
    sessionStorage.setItem(AUTO_REFRESH_KEY, JSON.stringify({
      target,
      count,
      updatedAt: now,
    }));
  } catch {
    // The current navigation can still update once when session storage is restricted.
  }
  return true;
}

function clearAutomaticRefreshGuard() {
  try {
    sessionStorage.removeItem(AUTO_REFRESH_KEY);
  } catch {
    // Storage is optional for the update mechanism.
  }
}

function clearUpdateQuery() {
  const url = new URL(location.href);
  if (!url.searchParams.has("_daylog_update")) return;
  url.searchParams.delete("_daylog_update");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
}

function prepareForUpdateReload() {
  const event = new CustomEvent("daylog:before-update-reload", {
    cancelable: true,
    detail: { allowed: true, reason: "" },
  });
  window.dispatchEvent(event);
  return !event.defaultPrevented && event.detail.allowed !== false;
}

function reloadForUpdate(target) {
  if (!prepareForUpdateReload()) return false;
  if (!allowAutomaticRefresh(target)) {
    showUpdateNotice(target);
    return false;
  }
  document.documentElement.dataset.daylogUpdating = target;
  const url = new URL(location.href);
  url.searchParams.set("_daylog_update", target.replace(/[^\w.-]+/g, "-").slice(0, 80));
  location.replace(url.toString());
  return true;
}

function showUpdateNotice() {
  if (document.getElementById("daylog-update-notice")) return;
  const notice = document.createElement("button");
  notice.id = "daylog-update-notice";
  notice.type = "button";
  notice.textContent = "新版本已准备好 · 点击更新";
  notice.style.cssText = [
    "position:fixed",
    "right:max(14px,env(safe-area-inset-right))",
    "bottom:max(84px,calc(env(safe-area-inset-bottom) + 72px))",
    "z-index:2147483000",
    "min-height:44px",
    "padding:0 16px",
    "border:1px solid #2d735f",
    "border-radius:999px",
    "background:#175b49",
    "color:#fffefb",
    "box-shadow:0 10px 28px rgba(23,91,73,.24)",
    "font:600 14px/1.2 system-ui,-apple-system,'PingFang SC',sans-serif",
    "cursor:pointer",
  ].join(";");
  notice.onclick = () => {
    if (!prepareForUpdateReload()) return;
    const url = new URL(location.href);
    url.searchParams.set("_daylog_update", "manual");
    location.replace(url.toString());
  };
  document.body.append(notice);
}

function removeUpdateNotice() {
  document.getElementById("daylog-update-notice")?.remove();
}

function routeLabel() {
  const file = location.pathname.split("/").at(-1) || "index.html";
  return file + (location.hash ? location.hash.split("/").slice(0, 2).join("/") : "");
}

function describeIssue(value) {
  if (value instanceof Error) return value.message || value.name || "未知错误";
  return String(value || "未知错误").replace(/\s+/g, " ").slice(0, 500);
}

function recordRuntimeIssue(kind, value) {
  try {
    localStorage.setItem(RUNTIME_ISSUE_KEY, JSON.stringify({
      kind,
      message: describeIssue(value),
      route: routeLabel(),
      version: appVersion,
      at: new Date().toISOString(),
    }));
  } catch {
    // Diagnostics must never interfere with opening the journal.
  }
}

function consumeRuntimeIssue() {
  try {
    const issue = JSON.parse(localStorage.getItem(RUNTIME_ISSUE_KEY) || "null");
    localStorage.removeItem(RUNTIME_ISSUE_KEY);
    const at = Date.parse(issue?.at || "");
    if (!issue || !Number.isFinite(at) || Date.now() - at > ISSUE_MAX_AGE) return null;
    return issue;
  } catch {
    try {
      localStorage.removeItem(RUNTIME_ISSUE_KEY);
    } catch {
      // Storage may be unavailable in a private or restricted browser.
    }
    return null;
  }
}

function createButton(label, primary = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.style.cssText = [
    "min-height:44px",
    "padding:0 18px",
    "border-radius:12px",
    "border:1px solid " + (primary ? "#175b49" : "#cbd8d1"),
    "background:" + (primary ? "#175b49" : "#fffefb"),
    "color:" + (primary ? "#fff" : "#173f34"),
    "font:600 15px/1 system-ui,-apple-system,'PingFang SC',sans-serif",
    "cursor:pointer",
  ].join(";");
  return button;
}

function showStartupRecovery(error) {
  document.documentElement.classList.remove("daylog-auth-checking");
  const existing = document.getElementById("daylog-startup-recovery");
  if (existing) return;
  const layer = document.createElement("section");
  layer.id = "daylog-startup-recovery";
  layer.setAttribute("role", "alertdialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "daylog-startup-title");
  layer.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:2147483647",
    "display:grid",
    "place-items:center",
    "box-sizing:border-box",
    "padding:24px",
    "background:rgba(237,244,238,.98)",
    "color:#153c31",
    "font-family:system-ui,-apple-system,'PingFang SC',sans-serif",
  ].join(";");
  const card = document.createElement("div");
  card.style.cssText = [
    "width:min(520px,100%)",
    "box-sizing:border-box",
    "padding:28px",
    "border:1px solid #d5e2dc",
    "border-radius:22px",
    "background:#fffefb",
    "box-shadow:0 24px 70px rgba(25,65,53,.14)",
  ].join(";");
  const eyebrow = document.createElement("p");
  eyebrow.textContent = "日迹 " + appVersion;
  eyebrow.style.cssText = "margin:0 0 10px;color:#699184;font:600 12px/1.4 system-ui,sans-serif;letter-spacing:.12em";
  const title = document.createElement("h1");
  title.id = "daylog-startup-title";
  title.textContent = "页面没有正常启动";
  title.style.cssText = "margin:0;font:700 26px/1.35 'Noto Serif SC','Songti SC',serif";
  const copy = document.createElement("p");
  copy.textContent = "记录仍保存在这台设备的浏览器中，请不要清理日迹的网站数据。先重新载入；如果仍然打不开，再修复页面缓存。";
  copy.style.cssText = "margin:14px 0 8px;color:#526b62;font-size:15px;line-height:1.8";
  const detail = document.createElement("p");
  detail.textContent = describeIssue(error);
  detail.style.cssText = "margin:0 0 20px;padding:10px 12px;border-radius:10px;background:#f3f6f4;color:#75867f;font-size:12px;line-height:1.6;word-break:break-word";
  const actions = document.createElement("div");
  actions.style.cssText = "display:flex;flex-wrap:wrap;gap:10px";
  const reload = createButton("重新载入", true);
  reload.onclick = () => location.reload();
  const repair = createButton("修复页面缓存");
  repair.onclick = async () => {
    repair.disabled = true;
    repair.textContent = "正在修复…";
    try {
      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(registration => registration.unregister()));
      }
      if ("caches" in globalThis) {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => key.startsWith("daylog-shell-")).map(key => caches.delete(key)));
      }
    } finally {
      location.reload();
    }
  };
  actions.append(reload, repair);
  card.append(eyebrow, title, copy, detail, actions);
  layer.append(card);
  document.body.append(layer);
}

function installRuntimeDiagnostics() {
  window.addEventListener("error", event => {
    if (event.target && event.target !== window) {
      const tagName = String(event.target.tagName || "").toUpperCase();
      if (tagName === "SCRIPT" || tagName === "LINK") {
        const source = event.target.src || event.target.href || tagName;
        recordRuntimeIssue("resource", "加载失败：" + source);
      }
      return;
    }
    recordRuntimeIssue("error", event.error || event.message);
  }, true);
  window.addEventListener("unhandledrejection", event => {
    recordRuntimeIssue("promise", event.reason);
  });
}

async function updateServiceWorkerBeforeStart() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) {
    return { supported: false, changed: false };
  }

  const hadController = Boolean(navigator.serviceWorker.controller);
  let registration = null;
  try {
    registration = await navigator.serviceWorker.register("./sw.js", {
      updateViaCache: "none",
    });
  } catch {
    // The journal remains usable without service-worker support.
    return { supported: true, changed: false };
  }
  serviceWorkerRegistration = registration;

  const existingWorker = registration.installing || registration.waiting;
  await Promise.race([
    registration.update().catch(() => null),
    delay(WORKER_UPDATE_TIMEOUT),
  ]);
  const worker = existingWorker || registration.installing || registration.waiting;
  if (!worker || !hadController) {
    return { supported: true, changed: controllerChangedDuringStartup };
  }

  await waitUntil(
    () => controllerChangedDuringStartup
      || worker.state === "activated"
      || worker.state === "redundant",
    WORKER_UPDATE_TIMEOUT,
  );
  if (worker.state === "activated") {
    await waitUntil(
      () => controllerChangedDuringStartup
        || navigator.serviceWorker.controller !== initialController,
      1200,
    );
  }
  return {
    supported: true,
    changed: controllerChangedDuringStartup
      || (Boolean(initialController) && navigator.serviceWorker.controller !== initialController),
  };
}

function installServiceWorkerWatchers() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!initialController) return;
    if (!startupComplete) {
      controllerChangedDuringStartup = true;
      return;
    }
    pendingServiceWorkerUpdate = true;
    checkForUpdatesInForeground(true);
  });
}

async function checkForUpdatesInForeground(force = false) {
  if (!startupComplete) return false;
  if (document.visibilityState !== "visible") return false;
  const now = Date.now();
  if (!force && now - lastForegroundUpdateCheck < 30 * 1000) return false;
  lastForegroundUpdateCheck = now;
  if (updateCheckPromise) return updateCheckPromise;

  updateCheckPromise = (async () => {
    const latestVersionPromise = fetchLatestVersion();
    let workerChanged = false;
    if (serviceWorkerRegistration) {
      const previousWorker = serviceWorkerRegistration.installing || serviceWorkerRegistration.waiting;
      await Promise.race([
        serviceWorkerRegistration.update().catch(() => null),
        delay(WORKER_UPDATE_TIMEOUT),
      ]);
      const worker = previousWorker
        || serviceWorkerRegistration.installing
        || serviceWorkerRegistration.waiting;
      if (worker) {
        await waitUntil(
          () => worker.state === "activated"
            || worker.state === "redundant",
          WORKER_UPDATE_TIMEOUT,
        );
        workerChanged = worker.state === "activated";
      }
    }
    const latestVersion = await latestVersionPromise;
    workerChanged ||= pendingServiceWorkerUpdate;
    pendingServiceWorkerUpdate = false;
    const versionChanged = latestVersion && isVersionNewer(latestVersion, appVersion);
    if (!workerChanged && !versionChanged) {
      removeUpdateNotice();
      return false;
    }

    const target = latestVersion ? `version:${latestVersion}` : `worker:${appVersion}`;
    if (reloadForUpdate(target)) return true;
    showUpdateNotice(latestVersion);
    return false;
  })().finally(() => {
    updateCheckPromise = null;
  });
  return updateCheckPromise;
}

async function checkForUpdatesBeforeStart() {
  document.documentElement.dataset.daylogUpdateCheck = "checking";
  const latestVersionPromise = fetchLatestVersion();
  const worker = await updateServiceWorkerBeforeStart();
  const latestVersion = await latestVersionPromise;
  document.documentElement.dataset.daylogUpdateCheck = "complete";

  const workerChanged = worker.changed;
  const versionChanged = latestVersion && isVersionNewer(latestVersion, appVersion);
  if (workerChanged || versionChanged) {
    const target = latestVersion ? `version:${latestVersion}` : `worker:${appVersion}`;
    if (reloadForUpdate(target)) return true;
  } else {
    clearAutomaticRefreshGuard();
  }
  return false;
}

async function startDaylog() {
  if (await checkForUpdatesBeforeStart()) return;
  clearUpdateQuery();
  const moduleQuery = "?v=" + encodeURIComponent(appVersion);
  const { requireLogin } = await import("./auth.js" + moduleQuery);
  await requireLogin();
  if (document.body.classList.contains("article-page")) {
    await import("./article.js" + moduleQuery);
  } else if (document.body.classList.contains("fish-page")) {
    await import("./fish.js" + moduleQuery);
  } else {
    await import("./app.js" + moduleQuery);
  }
  const issue = consumeRuntimeIssue();
  if (issue) {
    window.dispatchEvent(new CustomEvent("daylog:runtime-recovered", { detail: issue }));
  }
  document.documentElement.dataset.daylogReady = "true";
  startupComplete = true;
  lastForegroundUpdateCheck = Date.now();
  if (controllerChangedDuringStartup || pendingServiceWorkerUpdate) {
    checkForUpdatesInForeground(true);
  }
}

installRuntimeDiagnostics();
installServiceWorkerWatchers();
startDaylog().catch(error => {
  recordRuntimeIssue("startup", error);
  if (document.body.classList.contains("fish-page")) {
    document.getElementById("presence").textContent = "连接失败";
    document.getElementById("status").textContent = "聊天组件加载失败，请刷新页面重试。";
  }
  console.error("日迹启动失败", error);
  showStartupRecovery(error);
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") checkForUpdatesInForeground();
});
window.addEventListener("online", () => checkForUpdatesInForeground(true));
