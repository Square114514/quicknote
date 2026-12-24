# 速记通 QuickNote

速记通是一款面向 Web 和 Android 的个人笔记与日程应用。你可以用它记录会议、添加附件、从记录中提取待办，再把后续安排放进日程。两个客户端连接同一个后端，笔记和附件保存在运行后端的机器上。

| 功能 | 支持的操作 |
| --- | --- |
| 笔记 | 用标签整理内容，保存当前版本、查看历史版本，从回收站恢复笔记 |
| 日程 | 设置提醒和重复规则，按星期安排周期性事项 |
| 附件与分享 | 上传和预览附件，通过链接、二维码或分享码分享内容 |
| AI 助手 | 生成摘要、分类、提取待办和规划日程，需要配置模型服务 |

## 本地启动

在仓库根目录使用 Node.js 和 pnpm。当前开发环境为 Node.js 24 和 pnpm 12，以下命令适用于 WSL / Bash。

> 开发环境可监听局域网，需在 ORIGINS 中显式加入调试来源。生产环境请按照 [部署手册](DEPLOYMENT.md) 配置，不要公开 3001 端口。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

1. 打开 [Web 开发页](http://localhost:5173)，如果端口被占用，以 Vite 输出的地址为准。
2. 在登录页选择「注册」，创建本地账号。基本笔记和日程功能无需 AI 密钥。
3. 新建一条笔记，等保存完成后刷新页面，确认内容仍在。再点击「保存当前版本」，从「历史版本」查看快照。

开发时，浏览器请求同源的 `/api`，由 [Vite](frontend/vite.config.js) 转发到 `http://localhost:3001`。

### 使用后端托管构建产物

停止正在运行的开发服务，再执行以下命令。

```bash
pnpm build
pnpm dev:backend
```

Express 会从 `frontend/dist` 提供 [Web 应用](http://localhost:3001/)，[管理后台](http://localhost:3001/admin) 使用独立的 [admin.html](admin.html)。修改前端源码后需要重新构建。

## 配置与数据

按需在 `backend/.env` 设置环境变量，修改后重启后端。不要提交密钥或将其写入前端。

| 变量 | 用途 |
| --- | --- |
| `JWT_SECRET` | 登录令牌的签名密钥，建议使用独立生成的随机值 |
| `ORIGINS` | 允许跨域请求的前端来源，例如 `http://localhost:5173` |
| `AI_API_KEY` | 模型服务的 API 密钥 |
| `AI_BASE_URL` | 服务地址，默认 `https://api.deepseek.com` |
| `AI_MODEL` | 模型名称，默认 `deepseek-chat` |

服务默认关闭，设置服务器开关、密钥、全站日/月预算后，还需管理员为普通用户单独授权。模型请求将包含用户选择的文本或笔记片段。详见 [配置示例](backend/.env.example)。旧库中的密钥不再用于请求。开发环境未指定 JWT_SECRET 时，重启将使旧会话失效。

开发环境首次启动时自动建库。使用 `read -rs password; printf '%s' "$password" | node backend/scripts/init-admin.js 管理员用户名; unset password` 初始化独立管理员。生产环境须显式建库或迁移。

## Android 联调

项目已包含 [Android 工程](frontend/android/)。准备好 Android Studio 和 Android SDK，启动后端后，在另一个终端执行以下命令。

```bash
pnpm build
pnpm android:sync
pnpm android:open
```

在 Android Studio 中选择设备并运行。修改 Web 代码后，重新构建并同步资源。同步本身不会生成 APK。

- 在手机登录页填写手机可访问的 HTTPS 站点，例如 `https://notes.example.com`，末尾不加 `/api`。
- 在 WSL 中运行后端时，先用手机浏览器打开该地址的 `/admin` 验证连通性。手机上的 `localhost` 指向手机自身，WSL 内部地址也可能无法从局域网访问。
- Android 构建可设置 `VITE_SERVER_URL`。Web 使用同源 `/api`。

## 开发与测试

所有命令均从仓库根目录执行，依赖由 [pnpm Workspace](pnpm-workspace.yaml) 统一管理。

| 命令 | 作用 |
| --- | --- |
| `pnpm dev:frontend` | 单独启动 Vite |
| `pnpm dev:backend` | 单独启动 Express，打开本地数据库 |
| `pnpm lint` | 检查前端代码 |
| `pnpm test:frontend` | 使用 Vitest 测试日程和分享工具函数 |
| `pnpm build` | 构建 Web 应用并输出到 `frontend/dist` |

### 隔离运行后端测试

在根目录执行 `pnpm test:backend`。测试自动使用独立临时数据库和上传目录，不读取项目环境文件。

## 源码导航

| 入口 | 职责 |
| --- | --- |
| [App.jsx](frontend/src/App.jsx) · [pages](frontend/src/pages/) | React 19 页面、HashRouter 路由和登录检查 |
| [api.js](frontend/src/api.js) | Axios 请求、登录令牌和多端地址选择 |
| [server.js](backend/server.js) · [routes](backend/routes/) | Express 路由挂载、业务接口和静态资源 |
| [auth.js](backend/middleware/auth.js) · [db.js](backend/db.js) | 身份验证、SQLite 表结构和迁移，使用 better-sqlite3 |
| [aiService.js](backend/services/aiService.js) | 模型调用和结果处理 |
| [capacitor.config.json](frontend/capacitor.config.json) | Capacitor 应用标识、Web 资源目录和原生网络配置 |
