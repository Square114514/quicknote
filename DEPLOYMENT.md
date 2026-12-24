# QuickNote 单机上线手册

面向 Ubuntu 26.04、Bash、单进程 Express 和本地 SQLite。示例域名统一为 `notes.example.com`。以下命令由部署人员在目标机器执行。先在隔离环境演练。正式开放前轮换历史 JWT、AI 和讯飞凭据，撤销供应商旧密钥，重设旧库内每个管理员的密码。Git 历史和旧备份仍可能含旧值。

## 1. 运行环境

使用有 sudo 权限的普通部署用户，起始目录为干净的项目源码根目录。不要把开发数据库、上传文件或含密钥的 .env 放进源码包。

```bash
SRC=$PWD
DOMAIN=notes.example.com
sudo apt update
sudo apt install -y ca-certificates curl xz-utils build-essential python3 sqlite3 rsync openssl nginx certbot ufw
case "$(dpkg --print-architecture)" in
  amd64) arch=x64 ;;
  arm64) arch=arm64 ;;
  *) echo "请另行核对 Node 架构"; exit 1 ;;
esac
(
  set -eu
  cd "$(mktemp -d)"
  url=https://nodejs.org/dist/latest-v24.x
  curl -fsSLO "$url/SHASUMS256.txt"
  file=$(awk -v suffix="linux-$arch.tar.xz" 'index($2,suffix){print $2}' SHASUMS256.txt)
  test -n "$file"
  curl -fsSLO "$url/$file"
  grep -F "  $file" SHASUMS256.txt | sha256sum -c -
  sudo tar -xJf "$file" -C /opt
  sudo ln -s "/opt/${file%.tar.xz}/bin/node" /usr/local/bin/node
  sudo ln -s "/opt/${file%.tar.xz}/bin/npm" /usr/local/bin/npm
)
export PATH="/usr/local/bin:$HOME/.local/bin:$PATH"
node -v
(cd "$HOME" && npm install --global --prefix "$HOME/.local" pnpm@12.3.4)
pnpm -v
```

预期校验结果为 OK，版本分别为 v24.x 和 12.x。已有 Node 时先核对路径，避免覆盖其他应用使用的链接。系统服务必须能通过 /usr/local/bin 找到 node。工具链参考 [Node 官方发行目录](https://nodejs.org/dist/latest-v24.x/) 和 [pnpm 安装说明](https://pnpm.io/installation)。项目依赖统一使用 pnpm，工作区已允许构建 better-sqlite3、sharp 和 esbuild。

## 2. 用户、目录与发布

```bash
id quicknote >/dev/null 2>&1 || sudo useradd --system --home-dir /var/lib/quicknote --shell /usr/sbin/nologin quicknote
sudo install -d -o "$USER" -m 755 /opt/quicknote /opt/quicknote/releases
sudo install -d -o root -g quicknote -m 750 /etc/quicknote
sudo install -d -o quicknote -g quicknote -m 700 /var/lib/quicknote /var/backups/quicknote
cd "$SRC"
umask 022
pnpm install --frozen-lockfile
pnpm lint
bash deploy/scripts/check.sh
bash deploy/scripts/deploy.sh release-001
readlink -f /opt/quicknote/current
```

预期演练显示 OK，发布脚本在全新目录完成冻结安装、两端测试、构建和隔离加载，然后原子切换 current 到 releases/release-001。脚本不启动服务，不写入配置或真实数据目录。失败时查看输出，修复后换新版本号。服务用户只读代码，部署用户应为可信人员。

## 3. 生产配置

```bash
ENVFILE=/etc/quicknote/quicknote.env
sudo bash -eu -c '
  set -o noclobber
  umask 077
  { sed "/^JWT_SECRET=/d" backend/.env.example
    printf "JWT_SECRET=%s\\n" "$(openssl rand -hex 48)"
  } > "$1"
  chown root:quicknote "$1"
  chmod 640 "$1"
' _ "$ENVFILE"
sudoedit "$ENVFILE"
sudo stat -c '%U %G %a' "$ENVFILE"
```

仅首次创建。已有配置时直接使用 sudoedit。预期权限为 root quicknote 640。每行一个 KEY=value，不含 shell 表达式，密钥不输出到终端。确认 NODE_ENV=production、HOST=127.0.0.1、PORT=3001，DB_PATH=/var/lib/quicknote/quicknote.db，UPLOAD_DIR=/var/lib/quicknote/uploads。ORIGINS 的第一项设为实际 HTTPS 网站源，后续列出所用 Capacitor 来源，逗号分隔，不带尾斜杠。开发环境局域网来源需另配精确协议、IP 和端口。更改数据路径时同步检查 systemd 的 ReadWritePaths。

## 4. 数据初始化和管理员

以下命令在同一个 Bash 会话执行。新装和迁移二选一。

```bash
cd /opt/quicknote/current/backend
qn_node() { sudo -u quicknote /usr/local/bin/node --env-file=/etc/quicknote/quicknote.env "$@"; }
# 新装
qn_node scripts/init-db.js
```

新装成功会生成数据库和上传目录，重复执行将拒绝覆盖。已有数据库迁移时跳过 init-db，停止旧服务写入，保留独立原始备份。以下示例要求 /srv/quicknote-import 为可信的离线副本，含同一时点的 quicknote.db、可能存在的 WAL 和 uploads，禁止用运行中的数据库裸拷贝。先确认目的路径均不存在。

```bash
sudo bash -eu -c '
  cd /var/lib/quicknote
  test ! -e quicknote.db && test ! -e uploads || exit 1
  umask 077
  sqlite3 -readonly /srv/quicknote-import/quicknote.db ".backup quicknote.db"
  cp -a /srv/quicknote-import/uploads ./uploads
  test -z "$(find uploads -type l -print -quit)"
  chown -R quicknote:quicknote quicknote.db uploads
'
qn_node -e "require('./db').close()"
```

迁移保留旧记录和回收站，普通及 premium 用户三项权限初始为关闭。服务不会使用旧 settings 或 user_settings 中的密钥。迁移前后对照用户、笔记、版本、附件、日程数量，并用自己的测试账号抽查下载。

```bash
sudo -u quicknote sqlite3 -readonly /var/lib/quicknote/quicknote.db \
 'PRAGMA integrity_check; PRAGMA foreign_key_check; PRAGMA user_version;
 SELECT count(*) FROM users; SELECT count(*) FROM notes; SELECT count(*) FROM note_versions;
 SELECT count(*) FROM attachments; SELECT count(*) FROM schedules;'
read -rp '新管理员用户名 ' account
read -rsp '独立强密码（至少 12 字符，至多 72 字节） ' password; echo
printf '%s' "$password" | qn_node scripts/init-admin.js "$account"
unset password
```

预期 integrity_check 为 ok，外键检查无输出，版本为 1。初始化只创建新账号。旧库保留原管理员，需要**在放通公网前**逐一轮换，特别是历史默认账号。仅在私有终端核对管理员名单。对每个已有管理员执行以下命令。

```bash
sudo -u quicknote sqlite3 -readonly /var/lib/quicknote/quicknote.db "SELECT username,disabled FROM users WHERE role='admin';"
read -rp '已有管理员用户名 ' account
read -rsp '全新强密码 ' password; echo
printf '%s' "$password" | qn_node scripts/init-admin.js "$account" --rotate
unset password
```

无默认密码。未知或多余管理员应在开放前通过后台禁用。登录后修改权限、禁用或重置密码会使旧登录令牌失效。系统拒绝删除、禁用、降级最后一个有效管理员。

## 5. systemd 和本机验收

```bash
cd "$SRC"
sudo install -m 644 deploy/systemd/quicknote* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now quicknote.service
sudo systemctl is-active quicknote.service
curl -fsS http://127.0.0.1:3001/api/health
sudo ss -lntp | grep ':3001'
```

预期 active、ok 为 true，仅监听回环地址。未配置密钥、使用相对路径、缺库或版本过高应失败。排查用 `sudo journalctl -u quicknote -n 60 --no-pager`。先在本机或经安全隧道验收管理员。不要开启多个进程，共享 SQLite 能保护费用预占，上传空间预留、登录退避和一次性语音票据则属于单进程。

## 6. HTTPS、WebSocket 和网络

将 DNS A 记录指向服务器，有 IPv6 才添加 AAAA。云安全组和主机防火墙只向公网开放 TCP 80、443，SSH 仅允许管理来源。保留一条可用管理连接，使用实际 SSH 端口和管理来源替换示例，先验证 SSH 放行规则再启用 UFW。确认 IPv6 规则一致。参见 [Ubuntu UFW 文档](https://documentation.ubuntu.com/server/how-to/security/firewalls/)。

```bash
sudo ufw allow from 203.0.113.10/32 to any port 22 proto tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw status verbose
# 核对 SSH 规则和备用控制台后再执行
sudo ufw enable
sudo ufw status numbered
```

以下按独占的新站点配置。先建立仅用于证书验证的 HTTP 站点，确认域名已替换。已有同名站点时手动合并。Nginx 的 [WebSocket 转发](https://nginx.org/en/docs/http/websocket.html) 需要显式传递升级头，模板同时覆盖转发来源，避免信任外部 X-Forwarded-For。

```bash
cd "$SRC"
sudo install -d -m 755 /var/www/acme
site=/etc/nginx/sites-available/quicknote
test ! -e "$site" || { echo '已有配置，停止并核对'; exit 1; }
sed '/listen 443/,$d' deploy/nginx/quicknote.conf | sed '$d' | sed "s/notes.example.com/$DOMAIN/g" | sudo tee "$site" >/dev/null
sudo ln -s "$site" /etc/nginx/sites-enabled/quicknote
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/acme -d "$DOMAIN"
sed "s/notes.example.com/$DOMAIN/g" deploy/nginx/quicknote.conf | sudo tee "$site" >/dev/null
sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
curl -fsS "https://$DOMAIN/api/health"
```

两次语法检查均应成功，证书应覆盖实际域名，健康检查返回成功。配置证书续期后 reload nginx 的部署钩子并确认定时器运行。不要在 CDN、负载均衡、代理或分析工具记录完整请求地址、Authorization 或请求体，尤其是限时媒体票据和分享码。模板关闭站点访问日志。修改 BATCH_MIB 后同步调节附件代理大小，至少预留表单开销。

## 7. 授权与费用

新部署先保持 AI_ENABLED 和 VOICE_ENABLED 为 false。管理员在 /admin 的用户编辑页单独授权 AI、语音、上传。只有服务器允许、服务开关打开、供应商配置齐全、该服务的日月预算均为正才可付费调用。管理员也受额度限制。后台只显示密钥是否配置、开关和汇总用量。

| 服务 | 全站预算 | 默认个人与并发限制 |
|---|---|---|
| AI | AI_DAY、AI_MONTH 按请求次数 | AI_USER_DAY=10、AI_RATE=3 次/分钟、AI_USER_CONCURRENCY=1、AI_CONCURRENCY=3 |
| 语音 | VOICE_DAY、VOICE_MONTH 按秒 | VOICE_USER_DAY=300、VOICE_SESSION=60、VOICE_CONCURRENCY=2，默认每用户同时 1 路、每分钟 3 次 |

AI 使用 AI_API_KEY、AI_MODEL 和受信任的 HTTPS AI_BASE_URL，程序追加 /v1/chat/completions。AI_INPUT 默认 12000 字符并检查提示词，AI_OUTPUT 默认 2000 tokens。旧 Coze 异步路径未启用，切换前核对兼容接口。附件解析需 AI 与上传双授权，支持 TXT、PDF、DOCX，最多 10 MiB。语音填写 XFYUN_APP_ID、XFYUN_API_KEY、XFYUN_API_SECRET。移动端构建前设置 VITE_SERVER_URL 为站点 HTTPS 源，执行 `pnpm build && pnpm android:sync`，再单独构建 APK。

预算按上海自然日和月计算。语音开始预留整个会话上限，剩余额度不足整段时拒绝启动，正常完成按向上取整的时长结算。超时、异常、进程中断保留预占。客户端对同一逻辑操作重试须复用 Idempotency-Key，重复返回 409。没有标识的旧客户端每次请求独立计费。还原旧备份可能回退用量记录，恢复后先关闭服务并对账。

**请求量不等于货币费用。** 先在供应商设置硬性消费上限或使用独立低余额账户，再根据最坏单次成本分配两组预算。确认用户知晓发送的文本、笔记片段、日程上下文和音频范围。编辑环境后执行 `sudo systemctl restart quicknote`。紧急停用可从后台关闭开关，同时在供应商处停用凭据。已发出的请求可能仍计费。

上传按原文件计，USER_MIB=500、BATCH_MIB=200、SITE_MIB=5120、RESERVE_MIB=1024。表单头也参与预留。缩略图、遗留孤立文件、数据库、代理临时文件和备份额外占用磁盘，需监控实际空间。文件签名检查不能替代恶意文件扫描。不要将 uploads 映射为静态目录。

## 8. 备份、恢复和维护

```bash
sudo systemctl enable --now quicknote-backup.timer
sudo systemctl start quicknote-backup.service
sudo systemctl show quicknote-backup.service -p Result
sudo systemctl list-timers quicknote-backup.timer
sudo ls -1t /var/backups/quicknote
read -rp '选中完整备份目录的绝对路径 ' backup
target="/var/lib/quicknote/drill-$(date +%s)"
sudo -u quicknote bash /opt/quicknote/current/deploy/scripts/restore.sh "$backup" "$target"
sudo -u quicknote sqlite3 -readonly "$target/quicknote.db" 'PRAGMA integrity_check; PRAGMA foreign_key_check;'
```

预期 Result=success，定时器显示下次执行时间，恢复显示 OK。仅含 manifest.json 且哈希和引用检查通过的备份可用。恢复必须显式指定不存在的目标目录，失败目录不复用。脚本不改服务配置。演练时另配隔离路径和端口，关闭付费服务，抽查附件与笔记。真实灾难恢复时先停服务、保留现状、验证新目录，再切换 DB_PATH 和 UPLOAD_DIR 并轮换 JWT。

定时任务在上海时间 03:15 后随机延迟最多五分钟。SQLite 在线快照与附件复制不是跨文件原子操作，遇到并发删除可能失败。迁移和重要发布前停写，执行一次备份并验证。备份包含私人内容，须限制读取、加密异地保存并制定保留周期。脚本不自动清理旧备份。定期检查磁盘、定时任务失败和异地恢复能力。

启动不清空回收站。确实要永久删除超过 30 天的回收站笔记时，先备份，再于 backend 目录手动执行 `qn_node scripts/purge-trash.js --confirm`。

## 9. 更新与回滚

```bash
cd "$SRC"
old=$(basename "$(readlink -f /opt/quicknote/current)")
sudo systemctl stop quicknote
sudo systemctl start quicknote-backup.service
# 确认备份成功后，在新源码根目录执行
bash deploy/scripts/deploy.sh release-002
sudo systemctl start quicknote
curl --retry 5 --retry-connrefused -fsS http://127.0.0.1:3001/api/health
```

构建失败时 current 保持原值，重新启动原服务。切换后健康检查失败时先检查日志和数据库兼容性。只有旧版可读取当前 schema 且安全策略满足要求时才回切代码。

```bash
sudo systemctl stop quicknote
bash deploy/scripts/rollback.sh "$old"
sudo systemctl start quicknote
curl --retry 5 --retry-connrefused -fsS http://127.0.0.1:3001/api/health
```

回滚只切换链接，不降级数据库。若不兼容，保持停写，按第 8 节恢复到新目录并核对切换期间新增数据。禁止回退到暴露密钥或静态目录的旧版本。

## 10. 上线验收与排障

- 外网检查 3001 不可达，HTTP 跳 HTTPS，/admin-assets/backend/server.js 和 /uploads/thumbnails/test 返回 404。匿名 /api/notes 返回 401。检查旧浏览器刷新后加载新哈希资源，必要时清除旧站点缓存。
- 用两个测试账号验证公开注册、私人笔记与版本不可互读、已有附件可下载、普通账号不能上传、分享撤销后访客无法预览。修改权限后旧令牌应返回 401，重新登录显示新权限。
- 401 先重新登录，403 检查账号授权和 ORIGINS，402 查日月额度，409 查重复提交，413 查 Nginx、输入及磁盘限制，429 等待退避或并发释放，503 查服务开关、密钥和供应商可用性。
- 502 查看 systemd 日志、原生模块和路径权限。语音失败检查 HTTPS、麦克风许可、/api/voice/stream 是否升级为 101、反代超时和系统时间。供应商联调会产生实际费用，仅在完成预算设置后手动执行。
