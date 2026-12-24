const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const test = !!process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'test';
if (!test) require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const env = test ? {} : process.env;
const prod = env.NODE_ENV === 'production';
const root = test ? fs.mkdtempSync('/tmp/quicknote-test-') : __dirname;
if (test) process.once('exit', () => fs.rmSync(root, { recursive: true, force: true }));
if (prod && (!path.isAbsolute(env.DB_PATH || '') || !path.isAbsolute(env.UPLOAD_DIR || '') ||
    !env.ORIGINS || !env.JWT_SECRET || env.JWT_SECRET.trim().length < 32)) {
    throw Error('请配置绝对数据路径、ORIGINS 和强 JWT_SECRET');
}
function number(key, fallback) {
    const value = Number(env[key] ?? fallback);
    if (!Number.isSafeInteger(value) || value < (fallback ? 1 : 0)) throw Error('无效配置 ' + key);
    return value;
}
function policy(prefix, daily, concurrency) {
    return {
        enabled: env[prefix + '_ENABLED'] === 'true',
        day: number(prefix + '_DAY', 0), month: number(prefix + '_MONTH', 0),
        userDay: number(prefix + '_USER_DAY', daily),
        rate: number(prefix + '_RATE', 3),
        concurrency: number(prefix + '_CONCURRENCY', concurrency),
        userConcurrency: number(prefix + '_USER_CONCURRENCY', 1),
    };
}
const origins = (env.ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3001,https://localhost,capacitor://localhost').split(',').map(s => s.trim());
if (prod && origins.some(o => !/^https:\/\/[^/]+$/.test(o) && o !== 'capacitor://localhost')) throw Error('无效来源');
const base = env.AI_BASE_URL || 'https://api.deepseek.com';
if (new URL(base).protocol !== 'https:') throw Error('AI 需要 HTTPS');
module.exports = {
    prod, test, origins, host: env.HOST || (prod ? '127.0.0.1' : '0.0.0.0'), port: number('PORT', 3001),
    dbPath: path.resolve(root, env.DB_PATH || 'quicknote.db'),
    uploads: path.resolve(root, env.UPLOAD_DIR || 'uploads'),
    secret: env.JWT_SECRET || crypto.randomBytes(48).toString('hex'),
    ai: { ...policy('AI', 10, 3), base, key: env.AI_API_KEY, model: env.AI_MODEL || 'deepseek-chat',
        input: number('AI_INPUT',12000), output: number('AI_OUTPUT',2000) },
    voice: { ...policy('VOICE', 300, 2), appId: env.XFYUN_APP_ID, key: env.XFYUN_API_KEY,
        secret: env.XFYUN_API_SECRET, session: number('VOICE_SESSION',60) },
    storage: { user: number('USER_MIB',500), site: number('SITE_MIB',5120),
        batch: number('BATCH_MIB',200), reserve: number('RESERVE_MIB',1024) }
};
