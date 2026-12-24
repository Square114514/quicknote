const jwt = require('jsonwebtoken');
const db = require('../db');
const { secret: JWT_SECRET } = require('../config');
const find = db.prepare('SELECT id, username, nickname, avatar, created_at, role, ai_enabled, voice_enabled, upload_enabled, token_version FROM users WHERE id=? AND disabled=0');
function current(id, version) {
    const user = find.get(id);
    return user && user.token_version === version ? user : null;
}
function authMiddleware(req, res, next) {
    try {
        const token = jwt.verify(/^Bearer ([^ ]+)$/.exec(req.headers.authorization)?.[1], JWT_SECRET, { algorithms: ['HS256'] });
        if (!token.scope) req.user = current(token.id, token.v);
    } catch {}
    if (!req.user) return res.status(401).json({ code: 401, message: '请重新登录' });
    next();
}
const allowed = (user, feature) => user.role === 'admin' || user[feature + '_enabled'] === 1;
const permit = feature => (req, res, next) => allowed(req.user, feature)
    ? next() : res.status(403).json({ code: 403, message: '未获授权' });
module.exports = { JWT_SECRET, current, find, authMiddleware, allowed, permit, adminMiddleware: permit('admin') };
