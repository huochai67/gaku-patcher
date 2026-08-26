const state = document.querySelector("#release-state");
const details = document.querySelector("#release-details");
const transState = document.querySelector("#trans-state");
const transDetails = document.querySelector("#trans-details");

const TRANS_ASSET_NAME = "GakumasTranslationData.zip";

function bytes(value) {
  if (!Number.isFinite(value)) return "未知";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index < 2 ? 0 : 2)} ${units[index]}`;
}

let toastTimeout;
function showToast(message) {
  if (typeof document === "undefined" || !document.body) return;
  let toast = document.querySelector(".toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.className = "toast";
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.remove("show");
  }, 2000);
}

async function copyText(text, button, successMsg) {
  let copied = false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    // fallback to execCommand
  }

  if (!copied && typeof document !== "undefined") {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.left = "-9999px";
      textarea.style.top = "0";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      copied = document.execCommand("copy");
      textarea.remove();
    } catch {
      copied = false;
    }
  }

  if (copied) {
    if (button) {
      const originalText = button.textContent;
      button.textContent = "已复制";
      button.classList.add("copied");
      setTimeout(() => {
        button.textContent = originalText;
        button.classList.remove("copied");
      }, 1800);
    }
    showToast(successMsg || "已复制到剪贴板");
  } else {
    showToast("复制失败，请手动长按复制");
  }
}

async function loadRelease() {
  try {
    const response = await fetch("/api/releases/latest", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Release unavailable");
    const release = await response.json();
    document.querySelector("#version").textContent = `v${release.version}`;
    document.querySelector("#filename").textContent = release.asset.name;
    document.querySelector("#filesize").textContent = bytes(release.asset.bytes);
    document.querySelector("#published").textContent = release.publishedAt
      ? new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" }).format(new Date(release.publishedAt))
      : "未知";
    const checksumEl = document.querySelector("#checksum");
    const sha = release.asset.sha256;
    if (checksumEl) {
      checksumEl.textContent = sha || "GitHub 未提供";
      if (sha) {
        checksumEl.onclick = () => copyText(sha, null, "已复制 SHA-256 校验和");
      }
    }
    document.querySelector("#download").href = release.downloadUrl;
    state.hidden = true;
    details.hidden = false;
  } catch {
    state.textContent = "暂时无法取得 Release 信息，请稍后刷新。";
    state.classList.add("failure");
  }
}

async function loadTransData() {
  try {
    const response = await fetch("/api/gkms_trans_data", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Translation data unavailable");
    const release = await response.json();
    const asset = (release.assets || []).find((item) => item.name === TRANS_ASSET_NAME);
    if (!asset) throw new Error("Translation asset missing");
    document.querySelector("#trans-version").textContent = release.tag_name || "nightly";
    const rawDate = asset.updated_at || asset.created_at || release.updated_at || release.published_at;
    document.querySelector("#trans-date").textContent = rawDate
      ? new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" }).format(new Date(rawDate))
      : "未知";
    document.querySelector("#trans-size").textContent = bytes(asset.size);
    document.querySelector("#trans-download").href = asset.browser_download_url || "/api/GakumasTranslationData.zip";
    transState.hidden = true;
    transDetails.hidden = false;
  } catch {
    transState.textContent = "暂时无法取得翻译数据，请稍后刷新。";
    transState.classList.add("failure");
  }
}

function initTabs() {
  if (typeof document === "undefined" || !document.querySelectorAll) return;
  const tabs = document.querySelectorAll(".hub-tab");
  const panels = document.querySelectorAll(".hub-panel");
  if (!tabs.length || !panels.length) return;

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetId = tab.getAttribute("data-target");
      tabs.forEach((t) => {
        const isCurrent = t === tab;
        t.classList.toggle("active", isCurrent);
        t.setAttribute("aria-selected", isCurrent ? "true" : "false");
      });
      panels.forEach((p) => {
        p.classList.toggle("active", p.id === targetId);
      });
    });
  });
}

function initCopyEvents() {
  const copyBtn = document.querySelector("#copy-url-btn");
  const urlEl = document.querySelector("#trans-api-url");
  if (copyBtn && urlEl) {
    copyBtn.addEventListener("click", () => {
      copyText(urlEl.textContent.trim(), copyBtn, "已复制热更新服务器地址");
    });
  }
}

initTabs();
initCopyEvents();
Promise.allSettled([loadRelease(), loadTransData()]);
