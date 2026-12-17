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

> 请在可信的开发环境中运行。后端默认监听所有网络接口的 3001 端口，且将仓库根目录挂载到 `/admin-assets`，可能暴露数据库和附件。请限制端口访问。对外开放前应收窄静态文件目录、更换默认管理员凭据并设置独立的 `JWT_SECRET`。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

1. 打开 [Web 开发页](http://localhost:5173)，如果端口被占用，以 Vite 输出的地址为准。
2. 在登录页选择「注册」，创建本地账号。基本笔记和日程功能无需 AI 密钥。
3. 新建一条笔记，等保存完成后刷新页面，确认内容仍在。再点击「保存当前版本」，从「历史版本」查看快照。

开发时，浏览器请求同源的 `/api`，由 [Vite](frontend/vite.config.js) 转发到 `http://localhost:3001`。直接访问 3001 端口看到「前端尚未构建」时，可以继续使用 5173 开发页。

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
| `CORS_ORIGIN` | 允许跨域请求的前端来源，例如 `http://localhost:5173` |
| `AI_API_KEY` | 模型服务的 API 密钥 |
| `AI_PROVIDER` | 服务提供商，默认 `deepseek` |
| `AI_BASE_URL` | 服务地址，默认 `https://api.deepseek.com` |
| `AI_MODEL` | 模型名称，默认 `deepseek-chat` |

[数据库初始化逻辑](backend/db.js) 每次启动都会用环境变量或默认值覆盖数据库中的上述四项 AI 配置。需要长期保留的设置请写入后端环境。调用 AI 时，相关文本会发送到所配置的服务。

后端首次启动时自动初始化 SQLite。备份前先停止后端，一并保存 `backend/quicknote.db`、同目录下仍存在的 `quicknote.db-wal` 和 `quicknote.db-shm`，以及附件目录 `backend/uploads/`。

## Android 联调

项目已包含 [Android 工程](frontend/android/)。准备好 Android Studio 和 Android SDK，启动后端后，在另一个终端执行以下命令。

```bash
pnpm build
pnpm android:sync
pnpm android:open
```

在 Android Studio 中选择设备并运行。修改 Web 代码后，重新构建并同步资源。同步本身不会生成 APK。

- 在手机登录页打开「服务器地址」，填写手机可访问的后端地址，例如 `http://192.168.1.20:3001`。替换为实际地址，末尾不要加 `/api`。
- 在 WSL 中运行后端时，先用手机浏览器打开该地址的 `/admin` 验证连通性。手机上的 `localhost` 指向手机自身，WSL 内部地址也可能无法从局域网访问。
- [客户端请求配置](frontend/src/api.js) 中的默认地址与开发机器有关。Web 端普通 API 请求始终走同源 `/api`，生成分享链接时则会使用服务器地址。跨设备分享前，确认接收方能打开链接中的地址。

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

`pnpm test` 和 `pnpm test:backend` 都会调用后端测试。数据库路径由 `backend/db.js` 所在目录决定，附件测试也会写入上传目录。已有本地数据时，请使用下面的 Bash 命令，仅复制源码和测试，复用已安装的依赖。

```bash
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  cp -R backend/{package.json,*.js,middleware,routes,services,tests} "$work/"
  ln -s "$PWD/backend/node_modules" "$work/node_modules"
  mkdir "$work/uploads"
  cd "$work"
  env -i PATH="$PATH" HOME="$work" NODE_ENV=test node --test --test-concurrency=1 tests/*.test.js
)
```

只测一个模块时，可将最后的 `tests/*.test.js` 换成 `tests/schedules.routes.test.js`。临时目录在子 Shell 退出时自动清理。

## 源码导航

| 入口 | 职责 |
| --- | --- |
| [App.jsx](frontend/src/App.jsx) · [pages](frontend/src/pages/) | React 19 页面、HashRouter 路由和登录检查 |
| [api.js](frontend/src/api.js) | Axios 请求、登录令牌和多端地址选择 |
| [server.js](backend/server.js) · [routes](backend/routes/) | Express 路由挂载、业务接口和静态资源 |
| [auth.js](backend/middleware/auth.js) · [db.js](backend/db.js) | 身份验证、SQLite 表结构和迁移，使用 better-sqlite3 |
| [aiService.js](backend/services/aiService.js) | 模型调用和结果处理 |
| [capacitor.config.json](frontend/capacitor.config.json) | Capacitor 应用标识、Web 资源目录和原生网络配置 |
