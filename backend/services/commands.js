const db = require('../db');
const { createHash } = require('node:crypto');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const get = db.prepare('SELECT * FROM schedules WHERE user_id=? AND id=?');
const log = db.prepare('SELECT * FROM schedule_actions WHERE user_id=? AND request_id=?');
const check = (condition, message = '草案无效，请重新提取') => {
    if (!condition) throw Object.assign(Error(message), { status: 409 });
};
function time(value) {
    check(typeof value === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(value));
    const iso = value.replace(' ', 'T');
    const date = new Date(iso + ':00Z');
    check(Number.isFinite(+date) && date.toISOString().slice(0,16) === iso, '日期或时间无效');
    return value;
}
function apply(user, op, note) {
    check(op && Number.isFinite(op.confidence) && op.confidence >= 0.5 && op.confidence <= 1, '置信度不足，请手动管理');
    const create = op.action === 'create';
    check(create ? op.target_id == null : Number.isSafeInteger(op.target_id));
    const before = create ? null : get.get(user,op.target_id);
    if (!create) check(before && hash(before) === op.version, '日程已变化，请重新提取');
    let id = op.target_id;
    if (op.action === 'delete') {
        check(op.confirmDelete === true, '删除需要再次确认');
        db.prepare('DELETE FROM schedules WHERE user_id=? AND id=?').run(user,id);
    } else if (op.action === 'complete') {
        db.prepare("UPDATE schedules SET status='done' WHERE user_id=? AND id=?").run(user,id);
    } else {
        check(create || op.action === 'update');
        const title = op.title ?? before?.title;
        check(typeof title === 'string' && title.trim() && title.length <= 256);
        const start = time(op.start_time ?? before?.start_time?.slice(0,16));
        const end = op.end_time ? time(op.end_time) : before?.end_time ?? null;
        const remind = op.remind_at ? time(op.remind_at) : before?.remind_at ?? null;
        check(!end || end.slice(0,16) >= start, '结束时间早于开始时间');
        if (create) {
            id = db.prepare("INSERT INTO schedules(user_id,title,start_time,end_time,remind_at,note_id,source) VALUES(?,?,?,?,?,?,'ai_extract')")
                .run(user,title.trim(),start,end,remind,note).lastInsertRowid;
        } else {
            db.prepare('UPDATE schedules SET title=?,start_time=?,end_time=?,remind_at=? WHERE id=? AND user_id=?')
                .run(title.trim(),start,end,remind,id,user);
        }
    }
    return {id,before,after:get.get(user,id) ?? null};
}
function execute(user,key,body) {
    const previous = log.get(user,key);
    if (previous) {
        check(previous.digest === hash(body) && !previous.undone, '该请求已处理，请重新提取');
        return JSON.parse(previous.changes);
    }
    const { operations, note_id = null, timezone } = body;
    check(timezone === 'Asia/Shanghai' && Array.isArray(operations) && operations.length && operations.length <= 50);
    if (note_id !== null) check(Number.isSafeInteger(note_id) &&
        db.prepare('SELECT 1 FROM notes WHERE user_id=? AND id=? AND deleted_at IS NULL AND revision=?')
            .get(user,note_id,body.revision ?? -1), '来源笔记已变化');
    const changes = operations.map(op => apply(user,op,note_id));
    db.prepare('INSERT INTO schedule_actions(user_id,request_id,digest,changes) VALUES(?,?,?,?)')
        .run(user,key,hash(body),JSON.stringify(changes));
    return changes;
}
function undo(user,key) {
    const previous = log.get(user,key);
    check(previous && !previous.undone, '操作不存在或已撤销');
    const changes = JSON.parse(previous.changes);
    for (const {id,before,after} of changes.reverse()) {
        check(hash(get.get(user,id) ?? null) === hash(after), '日程已变化，无法撤销');
        if (!before) db.prepare('DELETE FROM schedules WHERE user_id=? AND id=?').run(user,id);
        else {
            if (before.note_id) check(db.prepare('SELECT 1 FROM notes WHERE id=? AND user_id=?').get(before.note_id,user));
            const fields = Object.keys(before);
            db.prepare(`INSERT OR REPLACE INTO schedules(${fields.join(',')}) VALUES(${fields.map(()=>'?').join(',')})`).run(...Object.values(before));
        }
    }
    db.prepare("UPDATE schedule_actions SET undone=1,changes='[]' WHERE user_id=? AND request_id=?").run(user,key);
    return changes;
}
function route(action) {
    const transaction = db.transaction(action);
    return (req,res) => {
        try {
            const key = req.get('Idempotency-Key') || '';
            check(/^[a-zA-Z0-9-]{12,80}$/.test(key) && req.body);
            const rows = transaction.immediate(req.user.id,key,req.body);
            res.json({code:200,data:{count:rows.length}});
        } catch (error) {
            const code = error.status || 500;
            res.status(code).json({code,message:error.status ? error.message : '执行失败，已回滚'});
        }
    };
}
module.exports = {hash, execute:route(execute), undo:route(undo)};
