# Gaku Patcher

用于构建并分发 Gakumas 内嵌 Localify APK 的项目：GitHub Actions 构建 APK，Cloudflare Worker 分发。

## 部署

Worker 通过 Cloudflare 的 Git 集成自动部署，无需 GitHub Actions。

1. 在 `wrangler.toml` 设置 `GITHUB_OWNER` 和 `GITHUB_REPO`。
2. 将仓库推送到 GitHub。
3. 在 Cloudflare Dashboard 创建 Worker（名称 `gaku-patcher`），然后在 Worker 的 **Settings → Git integration** 中连接本仓库：
   - Cloudflare 会在每次 push 到默认分支时自动构建并部署（`wrangler deploy`）。
   - Cloudflare 会根据 `pnpm-lock.yaml` 自动执行 `pnpm install --frozen-lockfile`；本项目没有编译步骤，构建命令留空即可。
   - 前端静态文件（`public/`）由 `[assets]` 绑定随 Worker 一起上传。
4. 可选设置 Worker Secret `GITHUB_TOKEN`，降低 GitHub API 限流风险：`npx wrangler secret put GITHUB_TOKEN`。
5. 手动运行 `Build embedded APK` 工作流以创建首个 Release。

也可以手动部署：`npm install && npm run deploy`。

构建工具在工作流运行时下载，未提交到仓库。下载 API 见 [docs/API.md](docs/API.md)。

## 自动构建架构

`Build embedded APK` 工作流分为三段，兼顾绕开第三方源 IP 封禁与构建流程公开可审查：

1. **`check` (`ubuntu-latest`)**：检查 Google Play 最新版本及对应 Release 是否已存在。
2. **`fetch` (`[self-hosted, linux, arm64]`，仅 `contents: read`)**：使用纯 Python 标准库脚本 [scripts/fetch_apk.py](scripts/fetch_apk.py)（不依赖 `apkeep`）拉取官方原包——优先尝试 Google Play（配置了 `PLAY_EMAIL` 与 `AAS_TOKEN` 时，并自动持久化复用 `gsf_id` 与设备配置以降低风控），凭证缺失或失效时自动回退到 APKPure（精确匹配目标版本），并将原包作为 Artifact 传给下游。
3. **`build` (`ubuntu-latest`，`contents: write`)**：下载 Artifact 后，使用 `apksigner` 校验包内每一个原始 APK 的官方 Google Play 签名证书 SHA-256 指纹及包名/版本号，确认无篡改后再执行 `APKEditor` 合并、`LSPatch` 注入并发布 GitHub Release。

如需将一次性浏览器 OAuth Token（`oauth2_4/...`）换取为长期 `AAS_TOKEN`：

```bash
python3 scripts/fetch_apk.py auth --email "<PLAY_EMAIL>" --oauth-token "oauth2_4/..."
```
