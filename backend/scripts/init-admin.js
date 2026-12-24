const db = require('../db');
const [name, mode] = process.argv.slice(2);
const password = require('node:fs').readFileSync(0,'utf8').replace(/\r?\n$/, '');
if (!name || name.length > 64 || password.length < 12 || Buffer.byteLength(password) > 72 ||
    (mode && mode !== '--rotate')) {
    throw Error('指定用户名和可选的 --rotate，从标准输入读取至少12字符、至多72字节的密码');
}
const hash = require('bcryptjs').hashSync(password, 12);
if (mode === '--rotate') {
    const result = db.prepare(`UPDATE users SET password_hash=?,token_version=token_version+1
        WHERE username=? AND role='admin'`).run(hash,name);
    if (!result.changes) throw Error('管理员不存在');
} else {
    db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,?,'admin')").run(name,hash);
}
db.close();
