import type { Env, GithubRelease, ReleaseInfo } from "./types";

const LATEST_TTL = 600;
const VERSION_TTL = 3600;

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
