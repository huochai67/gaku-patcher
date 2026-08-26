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
    document.querySelector("#checksum").textContent = release.asset.sha256 || "GitHub 未提供";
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

Promise.allSettled([loadRelease(), loadTransData()]);
