const state = document.querySelector("#release-state");
const details = document.querySelector("#release-details");

function bytes(value) {
  if (!Number.isFinite(value)) return "未知";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index < 2 ? 0 : 2)} ${units[index]}`;
}

async function loadRelease() {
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
}

loadRelease().catch(() => {
  state.textContent = "暂时无法取得 Release 信息，请稍后刷新。";
  state.classList.add("failure");
});
