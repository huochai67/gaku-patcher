import type { Env, GithubAsset, GithubRelease, ReleaseInfo } from "./types";

const LATEST_TTL = 600;
const VERSION_TTL = 3600;

export const GKM_TL_ASSET_NAME = "GakumasTranslationData.zip";
export const GKM_TL_DOWNLOAD_PATH = "/api/GakumasTranslationData.zip";
const GKM_TL_RELEASE_URL = "https://api.github.com/repos/huochai67/gkm_tl/releases/latest";

export class ReleaseError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

export function isValidTag(tag: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(tag);
}

export function normalizeRelease(release: GithubRelease): ReleaseInfo {
  const asset = release.assets.find((candidate) => candidate.name.endsWith("_embedded.apk"));
  if (!asset) {
    throw new ReleaseError("The release does not contain an embedded APK.", 404);
  }

  return {
    version: release.tag_name,
    publishedAt: release.published_at,
    sourceUrl: release.html_url,
    asset: {
      name: asset.name,
      size: asset.size,
      sha256: asset.digest?.replace(/^sha256:/, "") ?? null,
    },
    downloadUrl: `/download/${encodeURIComponent(release.tag_name)}`,
  };
}

function cacheKey(request: Request, key: string): Request {
  const url = new URL(request.url);
  url.pathname = `/__release-cache/${encodeURIComponent(key)}`;
  url.search = "";
  return new Request(url.toString());
}

function githubHeaders(env: Env): Headers {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "User-Agent": "gaku-patcher-worker",
    "X-GitHub-Api-Version": "2022-11-28",
  });
  if (env.GITHUB_TOKEN) headers.set("Authorization", `Bearer ${env.GITHUB_TOKEN}`);
  return headers;
}

export async function getRelease(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  version: string | "latest",
): Promise<{ release: ReleaseInfo; cacheStatus: "HIT" | "MISS" }> {
  const key = cacheKey(request, version);
  const cache = caches.default;
  const cached = await cache.match(key);
  if (cached) {
    return { release: (await cached.json()) as ReleaseInfo, cacheStatus: "HIT" };
  }

  const releasePath = version === "latest" ? "latest" : `tags/${encodeURIComponent(version)}`;
  const githubUrl = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/releases/${releasePath}`;
  const upstream = await fetch(githubUrl, { headers: githubHeaders(env) });
  if (!upstream.ok) {
    if (upstream.status === 404) throw new ReleaseError("Release not found.", 404);
    throw new ReleaseError("GitHub Releases is unavailable.");
  }

  const release = normalizeRelease((await upstream.json()) as GithubRelease);
  const ttl = version === "latest" ? LATEST_TTL : VERSION_TTL;
  const response = new Response(JSON.stringify(release), {
    headers: { "Cache-Control": `public, max-age=${ttl}`, "Content-Type": "application/json" },
  });
  ctx.waitUntil(cache.put(key, response.clone()));
  return { release, cacheStatus: "MISS" };
}

function parseGkmTlRelease(value: unknown): GithubRelease {
  if (typeof value !== "object" || value === null) {
    throw new ReleaseError("GitHub release metadata is invalid.");
  }
  const release = value as Record<string, unknown>;
  if (
    typeof release.tag_name !== "string" ||
    typeof release.updated_at !== "string" ||
    !Array.isArray(release.assets)
  ) {
    throw new ReleaseError("GitHub release metadata is invalid.");
  }
  for (const asset of release.assets) {
    if (typeof asset !== "object" || asset === null) {
      throw new ReleaseError("GitHub release metadata is invalid.");
    }
    const record = asset as Record<string, unknown>;
    if (
      typeof record.name !== "string" ||
      typeof record.content_type !== "string" ||
      typeof record.browser_download_url !== "string"
    ) {
      throw new ReleaseError("GitHub release metadata is invalid.");
    }
  }
  if (!release.updated_at.endsWith("Z") || !Number.isFinite(Date.parse(release.updated_at))) {
    throw new ReleaseError("GitHub release metadata is invalid.");
  }
  return release as unknown as GithubRelease;
}

export function getGkmTlAsset(release: GithubRelease): GithubAsset {
  const asset = release.assets.find((candidate) => candidate.name === GKM_TL_ASSET_NAME);
  if (!asset) {
    throw new ReleaseError("The release does not contain GakumasTranslationData.zip.", 404);
  }

  let url: URL;
  try {
    url = new URL(asset.browser_download_url);
  } catch {
    throw new ReleaseError("GitHub release metadata is invalid.");
  }
  if (
    url.protocol !== "https:" ||
    url.origin !== "https://github.com" ||
    !url.pathname.startsWith("/huochai67/gkm_tl/releases/download/")
  ) {
    throw new ReleaseError("GitHub release metadata is invalid.");
  }
  return asset;
}

export async function getGkmTlRelease(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<{ release: GithubRelease; cacheStatus: "HIT" | "MISS" }> {
  const key = cacheKey(request, "gkm-tl-latest");
  const cache = caches.default;
  const cached = await cache.match(key);
  if (cached) {
    return { release: (await cached.json()) as GithubRelease, cacheStatus: "HIT" };
  }

  let upstream: Response;
  try {
    upstream = await fetch(GKM_TL_RELEASE_URL, { headers: githubHeaders(env) });
  } catch {
    throw new ReleaseError("GitHub Releases is unavailable.");
  }
  if (upstream.status === 404) throw new ReleaseError("Release not found.", 404);
  if (!upstream.ok) throw new ReleaseError("GitHub Releases is unavailable.");

  let release: GithubRelease;
  try {
    release = parseGkmTlRelease(await upstream.json());
  } catch (error) {
    if (error instanceof ReleaseError) throw error;
    throw new ReleaseError("GitHub Releases is unavailable.");
  }

  const response = new Response(JSON.stringify(release), {
    headers: { "Cache-Control": `public, max-age=${LATEST_TTL}`, "Content-Type": "application/json" },
  });
  ctx.waitUntil(cache.put(key, response.clone()));
  return { release, cacheStatus: "MISS" };
}

export function rewriteGkmTlRelease(release: GithubRelease, origin: string): GithubRelease {
  const updated = new Date(release.updated_at);
  const month = String(updated.getUTCMonth() + 1).padStart(2, "0");
  const day = String(updated.getUTCDate()).padStart(2, "0");
  const target = getGkmTlAsset(release);
  return {
    ...release,
    tag_name: `nightly-${month}${day}`,
    assets: release.assets.map((asset) =>
      asset === target
        ? { ...target, browser_download_url: `${origin}${GKM_TL_DOWNLOAD_PATH}` }
        : asset,
    ),
  };
}
