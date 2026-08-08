# Gaku Patcher

用于构建并分发 Gakumas 内嵌 Localify APK 的 GitHub Actions 与 Cloudflare Worker 项目。

## 部署

1. 在 `wrangler.toml` 设置 `GITHUB_OWNER` 和 `GITHUB_REPO`。
2. 设置 GitHub Actions Secrets：`PLAY_EMAIL`、`AAS_TOKEN`、`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。
3. 可选设置 Worker Secret `GITHUB_TOKEN`，降低 GitHub API 限流风险：`npx wrangler secret put GITHUB_TOKEN`。
4. 运行 `npm install`，然后执行 `npm run deploy`。
5. 手动运行 `Build embedded APK` 工作流以创建首个 Release。

构建工具在工作流运行时下载，未提交到仓库。下载 API 见 [docs/API.md](docs/API.md)。
