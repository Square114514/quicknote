#!/usr/bin/env bash
set -euo pipefail
root=${RELEASE_ROOT:-/opt/quicknote}
version=${1:?需要已构建版本号}
[[ $version =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]]
release="$root/releases/$version"
[[ -s "$release/frontend/dist/index.html" && -s "$release/backend/server.js" && -s "$release/admin.js" ]]
[[ -L "$root/current" || ! -e "$root/current" ]]
(cd "$release/backend" && NODE_ENV=test node -e "require('./server')")
ln -s "$release" "$root/.next-$$"
mv -Tf "$root/.next-$$" "$root/current"
echo "已切换至 $version，请检查迁移兼容性后重启服务"
