# HiThink Finance MCP Adapter

这是一个非官方、供个人部署的 Cloudflare Worker，为[同花顺官方六个 MCP 入口](https://fuyao.aicubes.cn/docs/mcp/overview/)提供 OAuth。客户端只保存 Worker 令牌，Worker 用专用 GitHub OAuth App 确认本人身份，用同花顺 API Key 向固定上游发起请求。六个入口共用 `finance:read` 权限和账号额度。

## 连接

在 ChatGPT 按需添加 OAuth 连接，选择动态注册。URL 为部署域名加下表路径。使用[官方 Skill](https://github.com/Hithink-Tech-Org/Financial-API/tree/main/skills/hithink-finance-mcp) 的业务路由和实时工具定义，客户端无需配置上游请求头。

| 推荐名称 | 路径 | 用途 |
| --- | --- | --- |
| hithink-finance-a-share | /mcp/a-share | 个股、财务、榜单 |
| hithink-finance-a-share-index | /mcp/a-share-index | 指数与板块 |
| hithink-finance-meta | /mcp/meta | 代码与名称消歧 |
| hithink-finance-fund | /mcp/fund | 基金 |
| hithink-finance-futures | /mcp/futures | 期货 |
| hithink-finance-options | /mcp/options | 期权 |

## 部署与维护

准备 Node.js 24、启用了 workers.dev 的 Cloudflare 账号、GitHub 账号及[同花顺 API Key](https://fuyao.aicubes.cn/admin/)。在项目根目录运行以下命令。

```sh
npm ci
npx wrangler login
npx wrangler kv namespace create hithink-finance-oauth
```

复制 `wrangler.jsonc` 为 `wrangler.local.jsonc`。确认 Worker 名称未被其他项目占用，在本地副本中填写以下字段。

| 字段 | 填写内容 |
| --- | --- |
| `kv_namespaces[0].id` | 上一步创建的专用 KV ID |
| `ORIGIN` | 例如 `https://hithink-finance.<subdomain>.workers.dev`，末尾无斜线 |
| `GITHUB_CLIENT_ID` | [创建 GitHub OAuth App](https://github.com/settings/applications/new) 后获得的公开 Client ID。主页填 ORIGIN，回调填 ORIGIN 加 `/callback` |
| `ALLOWED_GITHUB_USER_ID` | 唯一允许访问的 GitHub 账号数字 ID，以字符串填写。已登录 GitHub CLI 时可用 `gh api user --jq .id` 查询 |

检查、部署并按提示分别输入两个密钥。不要将密钥放进配置文件或命令参数。

```sh
npm run check
npm test
npm run bundle
npx wrangler deploy --config wrangler.local.jsonc
npx wrangler secret put GITHUB_CLIENT_SECRET --config wrangler.local.jsonc
npx wrangler secret put HITHINK_FINANCE_API_KEY --config wrangler.local.jsonc
```

PowerShell 7 用户也可以用 `./setup-secrets.ps1` 替代最后两条命令。验证六条路径匿名请求均返回 401。授权后对照官方 `tools/list`，再用实际查询确认业务 `code=0` 和数据时间。仅发现工具无法证明 API Key 有效。

## 边界

上游固定为 https://fuyao.aicubes.cn ，只接受表内路径及 GET、POST、DELETE。按白名单传递协议头和响应流。上游 HTTP 401、403、重定向统一返回 502，避免误触发客户端 OAuth。工具名、参数和结果由上游维护，新增业务域需要更新路径白名单。只限单个 GitHub 账号使用。

生产回调仅允许 ChatGPT。下线时断开连接，撤销专用授权并移除该 Worker 和专用 KV，注意其他客户端可能共用同花顺 API Key。
