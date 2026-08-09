# Release API

所有接口均由 Cloudflare Worker 提供。Release 元数据从 GitHub Releases 读取并缓存；APK 则由 Worker 直接流式代理，不会在边缘缓存。

## `GET /health`

返回 Worker 存活状态。

```json
{ "status": "ok" }
```

## `GET /api/releases/latest`

返回最新包含 `_embedded.apk` 的 Release。

## `GET /api/releases/:tag`

返回指定 tag 的 Release。`tag` 仅接受字母、数字、`.`、`_` 与 `-`，最长 100 个字符。

成功响应示例：

```json
{
  "version": "3.2.1",
  "publishedAt": "2026-07-22T11:03:59Z",
  "sourceUrl": "https://github.com/example/gaku-patcher/releases/tag/3.2.1",
  "asset": {
    "name": "Gaku_3.2.1_embedded.apk",
    "size": 557899033,
    "bytes": 557899033,
    "sha256": "d7d33e..."
  },
  "downloadUrl": "/download/3.2.1"
}
```

响应头 `X-Release-Cache` 为 `HIT` 或 `MISS`。最新 Release 缓存 10 分钟，指定版本缓存 1 小时。

## `GET` / `HEAD /download/latest`

代理最新版本的 `_embedded.apk`。

## `GET` / `HEAD /download/:tag`

代理指定版本的 `_embedded.apk`。

下载接口接受并转发 `Range` 和 `If-Range` 请求头，支持下载器断点续传。响应不经 Cloudflare Cache 缓存，以避免超过 512 MB 的单对象缓存上限。

## `GET /api/gkms_trans_data`

返回 `huochai67/gkm_tl` 最新 Release 的完整 GitHub JSON，但：

- `tag_name` 改为 `nightly-mmdd`（按 `updated_at` 的 UTC 日期推导）；
- 名为 `GakumasTranslationData.zip` 的 asset 的 `browser_download_url` 改为当前域名下的 `/api/GakumasTranslationData.zip`；
- 其余字段与 asset 原样保留。

响应头 `X-Release-Cache` 为 `HIT` 或 `MISS`，复用最新 Release 的 10 分钟缓存。

## `GET` / `HEAD /api/GakumasTranslationData.zip`

流式代理 `huochai67/gkm_tl` 最新 Release 中的 `GakumasTranslationData.zip`，接受并转发 `Range` 与 `If-Range`，支持断点续传。URL 固定指向该 asset；若 Release 中不存在该 asset 则返回 404。响应经 `X-Download-Proxy: gaku-patcher` 标记，且不会被边缘缓存。

## 错误格式

```json
{ "error": "Release not found." }
```

常见状态码：`400` 无效 tag，`404` Release 或 embedded APK 不存在，`405` 方法不支持，`502` GitHub 源站不可用。
