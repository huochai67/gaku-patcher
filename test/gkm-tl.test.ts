import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { GKM_TL_ASSET_NAME, GKM_TL_DOWNLOAD_PATH, rewriteGkmTlRelease } from "../src/release";
import type { Env, GithubAsset, GithubRelease } from "../src/types";
import worker from "../src/worker";

const RELEASE_URL = "https://api.github.com/repos/huochai67/gkm_tl/releases/latest";
const ASSET_URL =
  "https://github.com/huochai67/gkm_tl/releases/download/v1.0.0/GakumasTranslationData.zip";
const CACHE_KEY = "https://worker.example/__release-cache/gkm-tl-latest";

const releaseFixture: GithubRelease = {
  tag_name: "v1.0.0",
  name: "v1.0.0",
  published_at: "2026-08-08T21:23:32Z",
  updated_at: "2026-08-08T21:23:32Z",
  html_url: "https://github.com/huochai67/gkm_tl/releases/tag/v1.0.0",
  id: 123456789,
  body: "Test release",
  assets: [
    {
      name: "GakumasTranslationData.zip",
      size: 2048,
      content_type: "application/zip",
      browser_download_url: ASSET_URL,
      digest: null,
      created_at: "2026-08-08T21:20:00Z",
      updated_at: "2026-08-08T21:23:32Z",
    },
    {
      name: "readme.txt",
      size: 12,
      content_type: "text/plain",
      browser_download_url:
        "https://github.com/huochai67/gkm_tl/releases/download/v1.0.0/readme.txt",
      digest: null,
    },
  ],
};

const apkRelease: GithubRelease = {
  tag_name: "3.2.1",
  name: "3.2.1",
  published_at: "2026-07-22T11:03:59Z",
  updated_at: "2026-07-22T11:03:59Z",
  html_url: "https://github.com/example/gaku-patcher/releases/tag/3.2.1",
  assets: [
    {
      name: "Gaku_3.2.1_embedded.apk",
      size: 123,
      content_type: "application/vnd.android.package-archive",
      browser_download_url:
        "https://github.com/example/gaku-patcher/releases/download/3.2.1/Gaku_3.2.1_embedded.apk",
      digest: "sha256:abc",
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function zipResponse(status: number, body: BodyInit | null = "x"): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": status === 206 ? "1" : "2048",
      "Content-Range": "bytes 0-0/2048",
      "Content-Disposition": 'attachment; filename="GakumasTranslationData.zip"',
      ETag: '"abc123"',
      "Last-Modified": "Sat, 08 Aug 2026 21:23:32 GMT",
    },
  });
}

interface Harness {
  env: Env;
  ctx: ExecutionContext;
  store: Map<string, Response>;
  jobs: Promise<unknown>[];
  cache: { match(key: Request): Promise<Response | null>; put(key: Request, response: Response): Promise<void> };
}

function makeHarness(): Harness {
  const store = new Map<string, Response>();
  const jobs: Promise<unknown>[] = [];
  const cache = {
    async match(key: Request): Promise<Response | null> {
      const hit = store.get(key.url);
      return hit ? hit.clone() : null;
    },
    async put(key: Request, response: Response): Promise<void> {
      store.set(key.url, response.clone());
    },
  };
  const env: Env = {
    ASSETS: {
      fetch: async () => {
        throw new Error("ASSETS.fetch must not be reached");
      },
    } as unknown as Env["ASSETS"],
    GITHUB_OWNER: "example",
    GITHUB_REPO: "gaku-patcher",
    GITHUB_TOKEN: "test-token",
  };
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => {
      jobs.push(promise);
    },
  } as unknown as ExecutionContext;
  return { env, ctx, store, jobs, cache };
}

type FetchMock = Mock<(url: unknown, init?: RequestInit) => Promise<Response>>;

let fetchMock: FetchMock;
let harness: Harness;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  harness = makeHarness();
  vi.stubGlobal("caches", { default: harness.cache });
});

describe("GET /api/gkms_trans_data", () => {
  it("rewrites the latest release on a cache miss", async () => {
    fetchMock.mockImplementation(async (url: unknown, init?: RequestInit) => {
      expect(url).toBe(RELEASE_URL);
      const headers = new Headers(init?.headers);
      expect(headers.get("Accept")).toBe("application/vnd.github+json");
      expect(headers.get("User-Agent")).toBe("gaku-patcher-worker");
      expect(headers.get("X-GitHub-Api-Version")).toBe("2022-11-28");
      expect(headers.get("Authorization")).toBe("Bearer test-token");
      return jsonResponse(releaseFixture);
    });

    const response = await worker.fetch(
      new Request("https://worker.example/api/gkms_trans_data"),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Release-Cache")).toBe("MISS");
    const body = (await response.json()) as GithubRelease;
    expect(body.tag_name).toBe("nightly-0808");
    expect(body.id).toBe(releaseFixture.id);
    expect(body.body).toBe(releaseFixture.body);
    expect(body.html_url).toBe(releaseFixture.html_url);
    expect(body.assets.map((asset) => asset.name)).toEqual([
      "GakumasTranslationData.zip",
      "readme.txt",
    ]);
    expect(body.assets[0].browser_download_url).toBe(
      "https://worker.example/api/GakumasTranslationData.zip",
    );
    expect(body.assets[0]).toMatchObject({
      name: "GakumasTranslationData.zip",
      size: 2048,
      content_type: "application/zip",
      digest: null,
      updated_at: "2026-08-08T21:23:32Z",
    });
    expect(body.assets[1]).toEqual(releaseFixture.assets[1]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns 404 when the release lacks the translation ZIP", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ ...releaseFixture, assets: [releaseFixture.assets[1]] }),
    );

    const response = await worker.fetch(
      new Request("https://worker.example/api/gkms_trans_data"),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "The release does not contain GakumasTranslationData.zip.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(RELEASE_URL);
  });

  it.each([
    ["https://evil.example/GakumasTranslationData.zip"],
    ["https://github.com/other/repo/releases/download/v1.0.0/GakumasTranslationData.zip"],
    ["not a url"],
  ])("rejects asset URL %s with 502", async (assetUrl: string) => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({
        ...releaseFixture,
        assets: [{ ...releaseFixture.assets[0], browser_download_url: assetUrl }],
      }),
    );

    const response = await worker.fetch(
      new Request("https://worker.example/api/gkms_trans_data"),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "GitHub release metadata is invalid." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([["2026-08-08T21:23:32"], ["garbage"]])(
    "rejects malformed updated_at %s with 502 and leaves the cache empty",
    async (updatedAt: string) => {
      fetchMock.mockImplementation(async () =>
        jsonResponse({ ...releaseFixture, updated_at: updatedAt }),
      );

      const response = await worker.fetch(
        new Request("https://worker.example/api/gkms_trans_data"),
        harness.env,
        harness.ctx,
      );

      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "GitHub release metadata is invalid." });
      expect(harness.store.size).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it("maps malformed upstream JSON to 502 and leaves the cache empty", async () => {
    fetchMock.mockImplementation(async () => new Response("{not json", { status: 200 }));

    const response = await worker.fetch(
      new Request("https://worker.example/api/gkms_trans_data"),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "GitHub Releases is unavailable." });
    expect(harness.store.size).toBe(0);
  });

  it.each([
    [404, "Release not found.", 404],
    [500, "GitHub Releases is unavailable.", 502],
  ])("maps upstream status %i to %s", async (status, message, expectedStatus) => {
    fetchMock.mockImplementation(async () => new Response("upstream error", { status }));

    const response = await worker.fetch(
      new Request("https://worker.example/api/gkms_trans_data"),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(expectedStatus);
    expect(await response.json()).toEqual({ error: message });
    expect(harness.store.size).toBe(0);
  });

  it("maps a network rejection to 502", async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError("fetch failed");
    });

    const response = await worker.fetch(
      new Request("https://worker.example/api/gkms_trans_data"),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "GitHub Releases is unavailable." });
  });
});

describe("GET /api/GakumasTranslationData.zip", () => {
  it("serves the ZIP from the cached raw release and keeps original URLs in cache", async () => {
    fetchMock.mockImplementation(async (url: unknown) => {
      if (url === RELEASE_URL) return jsonResponse(releaseFixture);
      if (url === ASSET_URL) return zipResponse(206);
      throw new Error(`unexpected fetch: ${String(url)}`);
    });

    const meta = await worker.fetch(
      new Request("https://worker.example/api/gkms_trans_data"),
      harness.env,
      harness.ctx,
    );
    expect(meta.status).toBe(200);
    await Promise.all(harness.jobs);
    expect(harness.store.has(CACHE_KEY)).toBe(true);

    const cachedRaw = await harness.cache.match(new Request(CACHE_KEY));
    const cachedRelease = (await cachedRaw!.json()) as GithubRelease;
    expect(cachedRelease.assets[0].browser_download_url).toBe(ASSET_URL);

    const rewritten = rewriteGkmTlRelease(cachedRelease, "https://cdn.example");
    expect(rewritten.tag_name).toBe("nightly-0808");
    const target = rewritten.assets.find(
      (asset: GithubAsset) => asset.name === GKM_TL_ASSET_NAME,
    );
    expect(target?.browser_download_url).toBe(
      `https://cdn.example${GKM_TL_DOWNLOAD_PATH}`,
    );

    const zip = await worker.fetch(
      new Request("https://worker.example/api/GakumasTranslationData.zip"),
      harness.env,
      harness.ctx,
    );
    expect(zip.status).toBe(206);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(ASSET_URL);
  });

  it("proxies a ranged GET from the validated asset URL", async () => {
    await harness.cache.put(new Request(CACHE_KEY), jsonResponse(releaseFixture));
    fetchMock.mockImplementation(async (url: unknown, init?: RequestInit) => {
      expect(url).toBe(ASSET_URL);
      expect(init?.method).toBe("GET");
      const headers = new Headers(init?.headers);
      expect(headers.get("range")).toBe("bytes=0-0");
      expect(headers.get("if-range")).toBe('"abc123"');
      return zipResponse(206);
    });

    const response = await worker.fetch(
      new Request("https://worker.example/api/GakumasTranslationData.zip", {
        headers: { Range: "bytes=0-0", "If-Range": '"abc123"' },
      }),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(206);
    expect(await response.text()).toBe("x");
    expect(response.headers.get("Content-Range")).toBe("bytes 0-0/2048");
    expect(response.headers.get("Content-Length")).toBe("1");
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="GakumasTranslationData.zip"',
    );
    expect(response.headers.get("Content-Type")).toBe("application/zip");
    expect(response.headers.get("ETag")).toBe('"abc123"');
    expect(response.headers.get("Last-Modified")).toBe("Sat, 08 Aug 2026 21:23:32 GMT");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Download-Proxy")).toBe("gaku-patcher");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("forwards HEAD to the upstream asset", async () => {
    await harness.cache.put(new Request(CACHE_KEY), jsonResponse(releaseFixture));
    fetchMock.mockImplementation(async (url: unknown, init?: RequestInit) => {
      expect(url).toBe(ASSET_URL);
      expect(init?.method).toBe("HEAD");
      return zipResponse(200, null);
    });

    const response = await worker.fetch(
      new Request("https://worker.example/api/GakumasTranslationData.zip", {
        method: "HEAD",
      }),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Length")).toBe("2048");
    expect(response.headers.get("Content-Type")).toBe("application/zip");
    expect(response.headers.get("X-Download-Proxy")).toBe("gaku-patcher");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns 404 before fetching when the asset is missing", async () => {
    await harness.cache.put(
      new Request(CACHE_KEY),
      jsonResponse({ ...releaseFixture, assets: [releaseFixture.assets[1]] }),
    );

    const response = await worker.fetch(
      new Request("https://worker.example/api/GakumasTranslationData.zip"),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "The release does not contain GakumasTranslationData.zip.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 502 when the upstream asset fails", async () => {
    await harness.cache.put(new Request(CACHE_KEY), jsonResponse(releaseFixture));
    fetchMock.mockImplementation(async () => new Response("upstream error", { status: 503 }));

    const response = await worker.fetch(
      new Request("https://worker.example/api/GakumasTranslationData.zip"),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "Translation data source is unavailable." });
  });
});

describe("existing routes", () => {
  it("keeps /api/releases/latest normalized", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(apkRelease));

    const response = await worker.fetch(
      new Request("https://worker.example/api/releases/latest"),
      harness.env,
      harness.ctx,
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.version).toBe("3.2.1");
    expect(body.publishedAt).toBe("2026-07-22T11:03:59Z");
    expect(body.sourceUrl).toBe("https://github.com/example/gaku-patcher/releases/tag/3.2.1");
    expect(body.asset).toEqual({
      name: "Gaku_3.2.1_embedded.apk",
      size: 123,
      bytes: 123,
      sha256: "abc",
    });
    expect(body.downloadUrl).toBe("/download/3.2.1");
  });

  it("rejects POST on the new routes with 405", async () => {
    for (const path of ["/api/gkms_trans_data", "/api/GakumasTranslationData.zip"]) {
      const response = await worker.fetch(
        new Request(`https://worker.example${path}`, { method: "POST" }),
        harness.env,
        harness.ctx,
      );

      expect(response.status).toBe(405);
      expect(await response.json()).toEqual({ error: "Method not allowed." });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
