const db = require('./db');
const config = require('./config');
const { allowed, current } = require('./middleware/auth');
const dayKey = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
function settings() {
    const output = {};
    for (const kind of ['ai','voice']) {
        const p = config[kind];
        const configured = !!(p.key && (kind === 'ai' || (p.appId && p.secret)));
        const enabled = db.prepare('SELECT value FROM settings WHERE key=?').get('allow_'+kind)?.value !== 'false';
        output[kind] = { configured, enabled, day:p.day, month:p.month,
            available: !!(p.enabled && enabled && configured && p.day && p.month) };
    }
    return output;
}
function check(user,kind) {
    const live = current(user.id,user.token_version);
    if (!live || !allowed(live,kind)) return {code:403,message:'未获授权'};
    if (!settings()[kind].available) return {code:503,message:'服务未启用或预算未配置'};
}
// 失败和进程中断保留全额预占。只有正常结束的语音按实际秒数结算。
const reserve = db.transaction((user,kind,key) => {
    const denied = check(user,kind);
    if (denied) return denied;
    const p = config[kind], now = Date.now(), day = dayKey(), id = user.id;
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(key)) return {code:400,message:'请求标识无效'};
    if (db.prepare('SELECT 1 FROM cost_log WHERE user_id=? AND kind=? AND request_id=?').get(id,kind,key))
        return {code:409,message:'请求已提交'};
    const lease = (kind === 'ai' ? 75 : p.session + 15) * 1000;
    db.prepare("UPDATE cost_log SET status='interrupted' WHERE kind=? AND status='pending' AND started<?").run(kind,now-lease);
    const active = db.prepare(`SELECT count(*) total, sum(user_id=?) own FROM cost_log WHERE kind=? AND status='pending'`).get(id,kind);
    const recent = db.prepare('SELECT count(*) n FROM cost_log WHERE user_id=? AND kind=? AND started>?').get(id,kind,now-60000);
    if (active.total >= p.concurrency || active.own >= p.userConcurrency || recent.n >= p.rate)
        return {code:429,message:'请求过快或并发已满'};
    const used = db.prepare(`SELECT sum(units) month, sum(units*(day=?)) today,
        sum(units*(day=? AND user_id=?)) own FROM cost_log WHERE kind=? AND day>=?`).get(day,day,id,kind,day.slice(0,7));
    const units = kind === 'ai' ? 1 : p.session;
    if (used.month+units > p.month || used.today+units > p.day || used.own+units > p.userDay)
        return {code:402,message:'额度已耗尽'};
    db.prepare("INSERT INTO cost_log VALUES(?,?,?,?,?,?,'pending')").run(id,kind,key,day,now,units);
    return {finish(ok,actual = units) {
        db.prepare(`UPDATE cost_log SET status=?, units=? WHERE user_id=? AND kind=? AND request_id=? AND status='pending'`)
            .run(ok?'ok':'failed',ok ? Math.min(units,Math.max(1,Math.ceil(actual))) : units,id,kind,key);
    }};
});
module.exports = { reserve:reserve.immediate, settings, check, dayKey };
