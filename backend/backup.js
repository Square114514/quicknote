// v1 文件缺少回收站状态。导入始终创建新记录，不接受外部 ID。
const fields = ['title','content','summary','category','tags','is_pinned','is_voice','deleted_at'];
function normalize(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        !('title' in row || 'content' in row)) throw Error('格式错误');
    const values = fields.map(key => {
        const value = row[key];
        if (key === 'is_voice' || key === 'is_pinned') {
            if (![0,1,true,false,null,undefined].includes(value)) throw Error('标记错误');
            return Number(!!value);
        }
        if (key === 'deleted_at') return date(value, null);
        if (value != null && typeof value !== 'string') throw Error('文本格式错误');
        return value ?? '';
    });
    return values;
}
function date(value, fallback) {
    if (value == null) return fallback;
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw Error('日期错误');
    return value;
}
module.exports = function restore(db, owner, backup, preview) {
    if (![1,2].includes(backup?.formatVersion ?? 1) || !Array.isArray(backup?.notes))
        throw Error('不支持的备份版本');
    const now = new Date().toISOString();
    return db.transaction(() => {
        const seen = new Set();
        const key = values => require('node:crypto').createHash('sha256').update(JSON.stringify(values)).digest('hex');
        for (const row of db.prepare('SELECT * FROM notes WHERE user_id=?').iterate(owner))
            seen.add(key(normalize(row)));
        const insert = db.prepare(`INSERT INTO notes(user_id,${fields.join(',')},created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
        let count = 0, deleted = 0;
        for (const row of backup.notes) {
            const values = normalize(row);
            const created = date(row.created_at, now);
            const updated = date(row.updated_at, created);
            const hash = key(values);
            if (seen.has(hash)) continue;
            seen.add(hash);
            if (!preview) insert.run(owner,...values,created,updated);
            count++;
            if (row.deleted_at) deleted++;
        }
        return { count, deleted, skipped: backup.notes.length - count };
    }).immediate();
};
