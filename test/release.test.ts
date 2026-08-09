import { describe, expect, it } from "vitest";
import { isValidTag, normalizeRelease } from "../src/release";

describe("release normalization", () => {
  it("selects the embedded asset and exposes a local download URL", () => {
    const release = normalizeRelease({
      tag_name: "3.2.1",
      name: "3.2.1",
      published_at: "2026-07-22T11:03:59Z",
      updated_at: "2026-07-22T11:03:59Z",
      html_url: "https://github.com/example/gaku-patcher/releases/tag/3.2.1",
      assets: [
        { name: "notes.txt", size: 1, content_type: "text/plain", browser_download_url: "https://example.test/notes", digest: null },
        { name: "Gaku_3.2.1_embedded.apk", size: 123, content_type: "application/vnd.android.package-archive", browser_download_url: "https://example.test/apk", digest: "sha256:abc" },
      ],
    });

    expect(release.asset).toEqual({ name: "Gaku_3.2.1_embedded.apk", size: 123, sha256: "abc" });
    expect(release.downloadUrl).toBe("/download/3.2.1");
  });

  it("only permits safe GitHub release tags", () => {
    expect(isValidTag("3.2.1-rc_1")).toBe(true);
    expect(isValidTag("../latest")).toBe(false);
  });
});
