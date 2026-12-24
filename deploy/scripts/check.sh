#!/usr/bin/env bash
# 在仓库根目录运行。只操作新建临时目录，不启动生产服务。
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export NODE_ENV=production DB_PATH="$work/store.db" UPLOAD_DIR="$work/uploads" BACKUP_DIR="$work/backups"
export ORIGINS=https://example.invalid
JWT_SECRET=$(openssl rand -hex 48)
export JWT_SECRET
mkdir "$BACKUP_DIR" "$UPLOAD_DIR"
if node -e "require('./backend/db')" 2>/dev/null; then exit 1; fi
[[ ! -e "$DB_PATH" ]]
node backend/scripts/init-db.js
if node backend/scripts/init-db.js 2>/dev/null; then exit 1; fi
printf '%s' 'isolated-fixture-only' | node backend/scripts/init-admin.js tester
# 模拟未加权限列的旧库，包含历史回收站、配置、附件。
python3 - <<'PY'
import os, sqlite3, pathlib
db = sqlite3.connect(os.environ['DB_PATH'])
with db:
    for name in ['disabled','token_version','ai_enabled','voice_enabled','upload_enabled']:
        db.execute('alter table users drop column '+name)
    db.executescript('''
        DROP TABLE cost_log;
        PRAGMA user_version=0;
        INSERT INTO users(username,password_hash,role) VALUES ('legacy','fixture','premium');
        INSERT INTO notes(user_id,title,deleted_at) VALUES(2,'fixture','2000-01-01');
        INSERT INTO settings(key,value) VALUES('ai_model','legacy');
        INSERT INTO attachments(user_id,filename,original_name,file_path) VALUES(2,'sample','sample','/uploads/sample');
    ''')
pathlib.Path(os.environ['UPLOAD_DIR'],'sample').write_text('fixture')
PY
node <<'JS'
const assert = require('node:assert/strict');
const db = require('./backend/db');
assert.equal(db.pragma('user_version',{simple:true}),1);
assert.equal(db.prepare("select count(*) n from notes where deleted_at is not null").get().n,1);
assert.equal(db.prepare("select value from settings where key='ai_model'").get().value,'legacy');
assert.equal(db.prepare('select ai_enabled+voice_enabled+upload_enabled n from users where id=2').get().n,0);
Object.assign(require('./backend/config').ai,{enabled:true,day:1,month:1,key:'fixture'});
require('./backend/costs').reserve(require('./backend/middleware/auth').find.get(1),'ai','abandoned');
db.close();
JS
node <<'JS'
const assert = require('node:assert/strict');
const db = require('./backend/db');
db.exec('UPDATE cost_log SET started=0');
Object.assign(require('./backend/config').ai,{enabled:true,day:1,month:1,key:'fixture'});
const user = require('./backend/middleware/auth').find.get(1);
assert.equal(require('./backend/costs').reserve(user,'ai','retry').code,402);
db.close();
JS
backup=$(bash deploy/scripts/backup.sh)
bash deploy/scripts/restore.sh "$backup" "$work/restored"
cmp "$UPLOAD_DIR/sample" "$work/restored/uploads/sample"
if bash deploy/scripts/restore.sh "$backup" "$work/restored" 2>/dev/null; then exit 1; fi
printf 'changed' >> "$backup/uploads/sample"
if bash deploy/scripts/restore.sh "$backup" "$work/corrupt" 2>/dev/null; then exit 1; fi
export RELEASE_ROOT="$work/app"
mkdir -p "$RELEASE_ROOT/releases/broken"
ln -s "$PWD" "$RELEASE_ROOT/current"
if bash deploy/scripts/rollback.sh broken; then exit 1; fi
if bash deploy/scripts/deploy.sh broken 2>/dev/null; then exit 1; fi
[[ $(readlink "$RELEASE_ROOT/current") == "$PWD" ]]
echo 'Migration, restart, restore and failed switch OK'
