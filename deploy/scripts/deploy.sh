#!/usr/bin/env bash
set -euo pipefail
# 从干净源码目录构建一个新版本。构建失败时保留目录用于排查，不切换链接。
root=${RELEASE_ROOT:-/opt/quicknote}
version=${1:?需要新版本号}
[[ $version =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ && -f pnpm-lock.yaml ]]
dest="$root/releases/$version"
mkdir -- "$dest"
rsync -a --exclude=node_modules --exclude=dist --exclude='.env*' --exclude=uploads \
  --exclude='*.db*' --exclude='*.sqlite*' --exclude=android --exclude=.git \
  package.json pnpm-lock.yaml pnpm-workspace.yaml admin.html admin.js backend frontend deploy "$dest/"
cd "$dest"
pnpm install --frozen-lockfile
pnpm lint
pnpm test:backend
pnpm test:frontend
pnpm build
bash deploy/scripts/rollback.sh "$version"
