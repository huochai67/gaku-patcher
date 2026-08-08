export interface Env {
  ASSETS: Fetcher;
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  GITHUB_TOKEN?: string;
}

interface GithubAsset {
  name: string;
  size: number;
  content_type: string;
  browser_download_url: string;
  digest: string | null;
}

export interface GithubRelease {
  tag_name: string;
  name: string | null;
  published_at: string | null;
  html_url: string;
  assets: GithubAsset[];
}

export interface ReleaseAsset {
  name: string;
  size: number;
  sha256: string | null;
}

export interface ReleaseInfo {
  version: string;
  publishedAt: string | null;
  sourceUrl: string;
  asset: ReleaseAsset;
  downloadUrl: string;
}
