#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $# == 2 && -f "$1/manifest.json" && "$2" == /* && ! -e "$2" && ! -L "$2" ]] ||
    { echo '请指定完整备份目录和不存在的绝对目标目录' >&2; exit 1; }
mkdir -- "$2"
python3 "$(dirname "$0")/snapshot.py" restore "$2" "$1"
