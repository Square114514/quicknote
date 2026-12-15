---
name: quicknote-dev
description: 用于速记通（QuickNote / quicknote2026）的源码导读、代码审查、排障、功能完善、重构和性能优化。涉及 React 笔记编辑、版本历史、分享、附件、AI、日程、Capacitor Android 和 Express/SQLite 联调时使用。仅在该项目或其派生项目中启用。
---

# 速记通开发

## 确定范围

从项目根目录执行 `git status --short`，检查相关目录的 AGENTS.md、两个 package.json 和涉及文件的已有差异。用下方路径定位，再以当前实现为准。保留用户改动，尤其是本地服务地址和依赖配置。避免混用 npm 与 pnpm 重写锁文件。不要输出令牌、密钥、用户笔记或上传内容。

- 读懂、评审、给建议时保持只读。全项目导读先从启动和路由讲起，选一条真实操作串起调用链。审查按影响排序，给出文件与函数、触发条件、实际影响和验证方法。区分已复现、源码推断和待确认。
- 指定修复或功能时直接实现并验证。笼统要求“完善项目”时先找可复现的问题，优先避免笔记丢失、权限错误和核心操作失败，选择一个能独立验收的改进完成。没有证据时先补充复现或测试。避免顺带迁移框架或改造无关模块。
- 仅限前端时可查阅后端接口定义，修改限于前端。发现需要服务端配合的事项单列说明。

## 沿用户操作阅读

从 `frontend/src/main.jsx` 和 `App.jsx` 确认路由、登录状态与页面挂载。跟踪页面事件、状态更新、`frontend/src/api.js` 的 Axios 请求与拦截器，再对照 `backend/server.js` 的挂载前缀、`middleware/auth.js`、对应路由与 `backend/db.js`。最后追踪响应如何回到界面。核对字段、空值、错误码和数据归属。按任务选读以下入口，前端路径相对 frontend/src，后端路径相对 backend。

| 场景 | 入口与验证重点 |
| --- | --- |
| 编辑、版本、回收站 | pages/Notes.jsx、NoteDetail.jsx、Trash.jsx 与 routes/notes.js。对照 PUT /api/notes/:id 和版本接口，检查快速连续输入、请求乱序、切换笔记、失败后重试、恢复后重新加载。 |
| AI 与日程 | pages/AI.jsx、NoteDetail.jsx、Schedule.jsx、utils/scheduleUtils.js 与 routes/ai.js、services/aiService.js、routes/schedules.js。区分模型返回与实际写入，检查异常格式、重复创建、部分失败和跨日时间。测试用模拟响应。 |
| 分享与附件 | components/ShareModal.jsx、AttachmentManager.jsx、FilePreview.jsx、pages/ShareView.jsx、ImportShare.jsx、utils/shareUtils.js 与 routes/share.js、attachments.js。分别核对所有者、其他用户、访客的读取和写入边界，以及撤销分享后的行为。 |
| 登录与多端 | pages/Login.jsx、Profile.jsx、api.js 与 routes/auth.js。核对浏览器和 Capacitor 下的服务地址、令牌失效、退出登录及切换账户之后的状态。 |
| 管理端 | 根目录 admin.html 与 routes/admin.js。检查管理权限和配置变更对客户端的影响。 |

## 改动与验收

先记录期望结果和复现步骤。修复缺陷时尽量先写能暴露问题的回归测试。沿用现有 JSX、样式与模块规范。修改共享接口前搜索所有调用者。涉及数据库时检查旧库升级路径，在隔离副本验证。性能改进用相同数据、相同操作记录前后指标。

前端在 frontend 下执行 `npm test`、`npm run lint`、`npm run build`，按范围选用。Vitest 工具函数测试不覆盖整页交互。页面改动在窄屏和桌面验证正常、空数据、加载和失败恢复，说明是否实际运行 Android。

后端测试会加载 db.js 并访问同目录 quicknote.db，附件测试也会写 uploads。依赖已安装时从项目根执行以下 Bash，在独立目录运行当前源码。先检查目标测试是否访问外部服务，隔离真实凭据并模拟外部调用。需要额外文件时只复制必要的非敏感输入。

```bash
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  cp -R backend/{package.json,*.js,middleware,routes,services,tests} "$work/"
  ln -s "$PWD/backend/node_modules" "$work/node_modules"
  mkdir "$work/uploads"
  cd "$work"
  node --test --test-concurrency=1 tests/*.test.js
)
```

结束前检查差异和 `git diff --check`。中文简述结果、关键文件、实际验证与未覆盖范围。区分原有失败和本次回归。只在有实测数据时报告性能收益。
