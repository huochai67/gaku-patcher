# Gaku Patcher

用于构建并分发 Gakumas 内嵌 Localify APK 的项目：GitHub Actions 构建 APK，Cloudflare Worker 分发。

## 部署

Worker 通过 Cloudflare 的 Git 集成自动部署，无需 GitHub Actions。

1. 在 `wrangler.toml` 设置 `GITHUB_OWNER` 和 `GITHUB_REPO`。
2. 将仓库推送到 GitHub。
3. 在 Cloudflare Dashboard 创建 Worker（名称 `gaku-patcher`），然后在 Worker 的 **Settings → Git integration** 中连接本仓库：
   - Cloudflare 会在每次 push 到默认分支时自动构建并部署（`wrangler deploy`）。
   - 依赖会自动安装（`npm ci`）；本项目没有编译步骤，构建命令留空即可。
   - 前端静态文件（`public/`）由 `[assets]` 绑定随 Worker 一起上传。
4. 可选设置 Worker Secret `GITHUB_TOKEN`，降低 GitHub API 限流风险：`npx wrangler secret put GITHUB_TOKEN`。
5. 手动运行 `Build embedded APK` 工作流以创建首个 Release。

也可以手动部署：`npm install && npm run deploy`。

构建工具在工作流运行时下载，未提交到仓库。下载 API 见 [docs/API.md](docs/API.md)。
