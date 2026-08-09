import { getGkmTlAsset, getGkmTlRelease, getRelease, isValidTag, ReleaseError, rewriteGkmTlRelease } from "./release";
import type { Env, ReleaseInfo } from "./types";

const PROXY_HEADERS = [
  "accept-ranges",
  "content-disposition",
  "content-length",
  "content-range",
  "content-type",
  "etag",
  "last-modified",
];

function json(body: unknown, status = 200, cacheStatus?: string): Response {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8" });
  if (cacheStatus) headers.set("X-Release-Cache", cacheStatus);
  return new Response(JSON.stringify(body), { status, headers });
}

function errorResponse(error: unknown): Response {
  if (error instanceof ReleaseError) return json({ error: error.message }, error.status);
  console.error(error);
  return json({ error: "Unexpected server error." }, 500);
}

function apiRelease(release: ReleaseInfo): Record<string, unknown> {
  return {
    ...release,
    asset: {
      ...release.asset,
      bytes: release.asset.size,
    },
  };
}

async function proxyDownload(
  request: Request,
  upstreamUrl: string,
  unavailableMessage: string,
  fallbackContentType?: string,
): Promise<Response> {
  const headers = new Headers();
  for (const name of ["range", "if-range"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const upstream = await fetch(upstreamUrl, { method: request.method, headers, redirect: "follow" });
  if (!upstream.ok && upstream.status !== 206) {
    upstream.body?.cancel();
    throw new ReleaseError(unavailableMessage, 502);
  }

  const responseHeaders = new Headers({
    "Cache-Control": "no-store",
  });
  if (fallbackContentType) responseHeaders.set("Content-Type", fallbackContentType);
  for (const name of PROXY_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  responseHeaders.set("X-Download-Proxy", "gaku-patcher");
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

async function proxyApk(request: Request, release: ReleaseInfo): Promise<Response> {
  const source = new URL(release.sourceUrl);
  const upstreamUrl = `${source.origin}/${source.pathname.replace("/releases/tag/", "/releases/download/")}/${encodeURIComponent(release.asset.name)}`;
  return proxyDownload(
    request,
    upstreamUrl,
    "APK source is unavailable.",
    "application/vnd.android.package-archive",
  );
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/health") return json({ status: "ok" });
      if (request.method !== "GET" && request.method !== "HEAD") {
        return json({ error: "Method not allowed." }, 405);
      }

      if (url.pathname === "/api/releases/latest") {
        const result = await getRelease(request, env, ctx, "latest");
        return json(apiRelease(result.release), 200, result.cacheStatus);
      }

      const apiMatch = url.pathname.match(/^\/api\/releases\/([^/]+)$/);
      if (apiMatch) {
        const version = decodeURIComponent(apiMatch[1]);
        if (!isValidTag(version)) return json({ error: "Invalid release tag." }, 400);
        const result = await getRelease(request, env, ctx, version);
        return json(apiRelease(result.release), 200, result.cacheStatus);
      }

      if (url.pathname === "/download/latest") {
        const result = await getRelease(request, env, ctx, "latest");
        return await proxyApk(request, result.release);
      }

      const downloadMatch = url.pathname.match(/^\/download\/([^/]+)$/);
      if (downloadMatch) {
        const version = decodeURIComponent(downloadMatch[1]);
        if (!isValidTag(version)) return json({ error: "Invalid release tag." }, 400);
        const result = await getRelease(request, env, ctx, version);
        return await proxyApk(request, result.release);
      }

      if (url.pathname === "/api/gkms_trans_data") {
        const result = await getGkmTlRelease(request, env, ctx);
        return json(rewriteGkmTlRelease(result.release, url.origin), 200, result.cacheStatus);
      }

      if (url.pathname === "/api/GakumasTranslationData.zip") {
        const result = await getGkmTlRelease(request, env, ctx);
        const asset = getGkmTlAsset(result.release);
        return await proxyDownload(request, asset.browser_download_url, "Translation data source is unavailable.", asset.content_type);
      }

      return env.ASSETS.fetch(request);
    } catch (error) {
      return errorResponse(error);
    }
  },
};
