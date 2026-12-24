const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { JWT_SECRET, authMiddleware, find } = require('../middleware/auth');
const limit = require('../middleware/limit');
const validName = v => typeof v === 'string' && /^\S{2,64}$/u.test(v);
const validPassword = v => typeof v === 'string' && v.length >= 8 && Buffer.byteLength(v) <= 72;
const validNick = v => v === undefined || (typeof v === 'string' && v.length <= 64);
function session(res, id) {
    const user = find.get(id);
    const token = jwt.sign({ id, v: user.token_version }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ code: 200, data: { user, token } });
}
function invalid(res, message = '用户名或密码不正确') {
    return res.status(400).json({ code: 400, message });
}
router.post('/register', limit(8,true), (req,res) => {
    const { username, nickname, password } = req.body;
    if (!validName(username) || !validNick(nickname) || !validPassword(password)) return invalid(res,'用户名2至64个非空白字符，密码至少8字符且不超过72字节');
    const result = db.prepare('INSERT OR IGNORE INTO users(username,nickname,password_hash) VALUES(?,?,?)')
        .run(username,nickname || username,bcrypt.hashSync(password,10));
    if (!result.changes) return invalid(res,'用户名不可用');
    session(res,result.lastInsertRowid);
});
router.post('/login', limit(15,true), (req,res) => {
    const { username, password } = req.body;
    if (typeof username !== 'string' || !username || username.length > 128 ||
        typeof password !== 'string' || !password || password.length > 256) return invalid(res);
    const user = db.prepare('SELECT * FROM users WHERE username=? AND disabled=0').get(username);
    if (!user || !bcrypt.compareSync(password,user.password_hash)) return invalid(res);
    session(res,user.id);
});
router.get('/me',authMiddleware,(req,res) => res.json({ code:200, data:req.user }));
router.put('/profile',authMiddleware,limit(15,true),(req,res) => {
    const { username, nickname, oldPassword, newPassword } = req.body;
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    if (!validNick(nickname) || (username && !validName(username))) return invalid(res,'名称无效');
    if (newPassword && (!validPassword(newPassword) || typeof oldPassword !== 'string' ||
        !bcrypt.compareSync(oldPassword,user.password_hash))) return invalid(res,'请检查原密码和新密码长度');
    const result = db.prepare('UPDATE OR IGNORE users SET username=?, nickname=?, password_hash=?, token_version=token_version+? WHERE id=?')
        .run(username || user.username,nickname ?? user.nickname,newPassword ? bcrypt.hashSync(newPassword,10) : user.password_hash,newPassword ? 1 : 0,user.id);
    if (!result.changes) return invalid(res,'用户名不可用');
    session(res,user.id);
});
module.exports = router;
