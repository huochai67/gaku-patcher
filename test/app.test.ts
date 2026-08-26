import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import scriptCode from "../public/app.js?raw";

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("frontend app.js translation date display", () => {
  let elements: Record<string, {
    id?: string;
    textContent?: string;
    hidden?: boolean;
    classList?: { add: (c: string) => void; remove?: (c: string) => void; toggle?: (c: string, state?: boolean) => void };
    href?: string;
    onclick?: (() => void) | null;
    addEventListener?: (event: string, cb: () => void) => void;
    getAttribute?: (attr: string) => string | null;
    setAttribute?: (attr: string, val: string) => void;
  }>;

  beforeEach(() => {
    elements = {
      "#release-state": { textContent: "", hidden: false, classList: { add: vi.fn(), remove: vi.fn(), toggle: vi.fn() } },
      "#release-details": { hidden: true },
      "#trans-state": { textContent: "", hidden: false, classList: { add: vi.fn(), remove: vi.fn(), toggle: vi.fn() } },
      "#trans-details": { hidden: true },
      "#version": { textContent: "" },
      "#filename": { textContent: "" },
      "#filesize": { textContent: "" },
      "#published": { textContent: "" },
      "#checksum": { textContent: "", onclick: null },
      "#download": { href: "" },
      "#trans-version": { textContent: "" },
      "#trans-date": { textContent: "" },
      "#trans-size": { textContent: "" },
      "#trans-download": { href: "" },
      "#trans-api-url": { textContent: "https://gakumas.nicefish4520.com/api/gkms_trans_data" },
      "#copy-url-btn": { textContent: "复制", classList: { add: vi.fn(), remove: vi.fn(), toggle: vi.fn() }, addEventListener: vi.fn() },
    };

    const mockTabs = [
      {
        getAttribute: (attr: string) => (attr === "data-target" ? "panel-apk" : null),
        classList: { toggle: vi.fn() },
        setAttribute: vi.fn(),
        addEventListener: vi.fn(),
      },
      {
        getAttribute: (attr: string) => (attr === "data-target" ? "panel-trans" : null),
        classList: { toggle: vi.fn() },
        setAttribute: vi.fn(),
        addEventListener: vi.fn(),
      },
    ];

    const mockPanels = [
      { id: "panel-apk", classList: { toggle: vi.fn() } },
      { id: "panel-trans", classList: { toggle: vi.fn() } },
    ];

    vi.stubGlobal("document", {
      querySelector: (selector: string) => elements[selector] || null,
      querySelectorAll: (selector: string) => {
        if (selector === ".hub-tab") return mockTabs;
        if (selector === ".hub-panel") return mockPanels;
        return [];
      },
      body: { appendChild: vi.fn() },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("displays the release asset's updated_at date for translation pack", async () => {
    const mockRelease = {
      tag_name: "nightly-0820",
      published_at: "2026-08-01T00:00:00Z",
      updated_at: "2026-08-05T00:00:00Z",
      assets: [
        {
          name: "GakumasTranslationData.zip",
          size: 1048576,
          updated_at: "2026-08-20T15:30:00Z",
          browser_download_url: "/api/GakumasTranslationData.zip",
        },
      ],
    };

    const transRendered = createDeferred<void>();
    const originalTransDetails = elements["#trans-details"];
    Object.defineProperty(elements, "#trans-details", {
      get: () => originalTransDetails,
      set: (val) => {
        originalTransDetails.hidden = val.hidden;
      },
    });
    Object.defineProperty(originalTransDetails, "hidden", {
      set: (val: boolean) => {
        if (val === false) {
          transRendered.resolve();
        }
      },
      get: () => false,
    });

    vi.stubGlobal("fetch", async (url: string) => {
      if (url === "/api/gkms_trans_data") {
        return new Response(JSON.stringify(mockRelease), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url === "/api/releases/latest") {
        return new Response(JSON.stringify({
          version: "1.0.0",
          publishedAt: "2026-08-01T00:00:00Z",
          asset: { name: "test.apk", bytes: 1000, sha256: "d7d33e" },
          downloadUrl: "/download/1.0.0",
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(null, { status: 404 });
    });

    new Function(scriptCode)();

    await transRendered.promise;

    expect(elements["#trans-date"].textContent).toContain("2026");
    expect(elements["#trans-date"].textContent).toContain("8");
    expect(elements["#trans-date"].textContent).toContain("20");
    expect(elements["#trans-date"].textContent).not.toContain("1日");
    expect(elements["#trans-date"].textContent).not.toContain("5日");
    expect(elements["#checksum"].textContent).toBe("d7d33e");
    expect(typeof elements["#checksum"].onclick).toBe("function");
    expect(elements["#copy-url-btn"].addEventListener).toHaveBeenCalledWith("click", expect.any(Function));
  });

  it("falls back to release updated_at/published_at when asset updated_at is absent", async () => {
    const mockRelease = {
      tag_name: "nightly-0805",
      published_at: "2026-08-01T00:00:00Z",
      updated_at: "2026-08-05T00:00:00Z",
      assets: [
        {
          name: "GakumasTranslationData.zip",
          size: 1048576,
          browser_download_url: "/api/GakumasTranslationData.zip",
        },
      ],
    };

    const transRendered = createDeferred<void>();
    const originalTransDetails = elements["#trans-details"];
    Object.defineProperty(elements, "#trans-details", {
      get: () => originalTransDetails,
      set: (val) => {
        originalTransDetails.hidden = val.hidden;
      },
    });
    Object.defineProperty(originalTransDetails, "hidden", {
      set: (val: boolean) => {
        if (val === false) {
          transRendered.resolve();
        }
      },
      get: () => false,
    });

    vi.stubGlobal("fetch", async (url: string) => {
      if (url === "/api/gkms_trans_data") {
        return new Response(JSON.stringify(mockRelease), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url === "/api/releases/latest") {
        return new Response(JSON.stringify({
          version: "1.0.0",
          publishedAt: "2026-08-01T00:00:00Z",
          asset: { name: "test.apk", bytes: 1000, sha256: null },
          downloadUrl: "/download/1.0.0",
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(null, { status: 404 });
    });

    new Function(scriptCode)();

    await transRendered.promise;

    expect(elements["#trans-date"].textContent).toContain("2026");
    expect(elements["#trans-date"].textContent).toContain("8");
    expect(elements["#trans-date"].textContent).toContain("5");
  });
});
