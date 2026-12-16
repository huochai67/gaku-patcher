const TRANS_ASSET_NAME = "GakumasTranslationData.zip";
const TRANS_API_PATH = "/api/gkms_trans_data";
const transApiUrl = new URL(TRANS_API_PATH, location.origin).href;
const dateFormat = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });

function bytes(value) {
  if (!Number.isFinite(value)) return "未知";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log2(Math.max(1, value)) / 10), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index < 2 ? 0 : 2)} ${units[index]}`;
}

function date(value) {
  return value ? dateFormat.format(new Date(value)) : "未知";
}

let toastTimeout;
function showToast(message) {
  const toast = document.querySelector(".toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove("show"), 2000);
}

async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // WebViews and non-HTTPS previews may not expose the Clipboard API.
    const field = document.createElement("textarea");
    field.value = text;
    field.style.cssText = "position:fixed;left:-9999px;top:0";
    const previous = document.activeElement;
    document.body.appendChild(field);
    field.select();
    let copied;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    } finally {
      field.remove();
      previous.focus({ preventScroll: true });
    }
    if (!copied) {
      window.prompt("请手动复制以下内容", text);
      return;
    }
  }
  showToast(message);
}

document.querySelector("#trans-api-url").textContent = transApiUrl;
document.querySelector("#copy-url-btn").addEventListener("click", () => {
  copyText(transApiUrl, "已复制热更新地址");
});

function renderApk(release) {
  const { name, bytes: size, sha256 } = release.asset;
  document.querySelector("#version").textContent = `v${release.version.replace(/^v/i, "")}`;
  document.querySelector("#filename").textContent = name;
  document.querySelector("#filesize").textContent = bytes(size);
  document.querySelector("#published").textContent = date(release.publishedAt);
  if (sha256) {
    const checksum = document.querySelector("#checksum");
    checksum.title = sha256;
    checksum.onclick = () => copyText(sha256, "已复制 SHA-256 校验值");
    checksum.hidden = false;
    document.querySelector("#releases").hidden = true;
  }
  document.querySelector("#download").href = `/download/${encodeURIComponent(release.version)}`;
}

function renderTranslation(release) {
  const asset = release.assets.find((item) => item.name === TRANS_ASSET_NAME);
  if (!asset) throw new Error("Translation asset missing");
  document.querySelector("#trans-version").textContent = release.tag_name || "nightly";
  document.querySelector("#trans-date").textContent = date(
    asset.updated_at || asset.created_at || release.updated_at || release.published_at,
  );
  document.querySelector("#trans-size").textContent = bytes(asset.size);
}

const resources = {
  apk: {
    endpoint: "/api/releases/latest",
    state: document.querySelector("#release-state"),
    details: document.querySelector("#release-details"),
    render: renderApk,
  },
  translation: {
    endpoint: TRANS_API_PATH,
    state: document.querySelector("#trans-state"),
    details: document.querySelector("#trans-details"),
    render: renderTranslation,
  },
};

async function loadResource({ endpoint, state, details, render }) {
  state.classList.remove("failure");
  try {
    const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Release unavailable: ${response.status}`);
    render(await response.json());
    state.hidden = true;
    details.hidden = false;
  } catch {
    state.classList.add("failure");
  }
}

document.querySelectorAll("[data-retry]").forEach((button) => {
  button.addEventListener("click", () => loadResource(resources[button.dataset.retry]));
});
Object.values(resources).forEach(loadResource);

const groups = [
  ["saki", "月村手毬、花海咲季、藤田琴音"],
  ["china", "葛城莉莉娅、仓本千奈、紫云清夏"],
  ["mao", "姬崎莉波、有村麻央、十王星南"],
  ["ume", "秦谷美铃、花海佑芽、筱泽广"],
];
let group = 0;
document.querySelectorAll("[data-step]").forEach((button) => {
  button.addEventListener("click", () => {
    group = (group + Number(button.dataset.step) + groups.length) % groups.length;
    const [name, idols] = groups[group];
    const poster = document.querySelector("#poster");
    poster.src = `/images/${name}.webp`;
    poster.alt = idols;
    document.querySelector("#slide-number").textContent = String(group + 1).padStart(2, "0");
  });
});

function initNavigation() {
  const links = [...document.querySelectorAll("nav a")];
  if (!links.length) return;
  const sections = links.map((link) => document.querySelector(link.hash));
  let current = 0;
  function update() {
    const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
    let next = 0;
    for (let i = 1; i < links.length; i++) {
      const top = sections[i].getBoundingClientRect().top;
      // The last two anchors can share a scroll position on tall screens.
      if (atEnd && links[i].hash === location.hash && top >= 0) {
        next = i;
        break;
      }
      if (window.scrollY > 0 && (atEnd || top <= window.innerHeight * 0.4)) next = i;
    }
    if (next === current) return;
    links[current].removeAttribute("aria-current");
    links[next].setAttribute("aria-current", "location");
    current = next;
  }
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  window.addEventListener("hashchange", update);
  update();
}
initNavigation();
