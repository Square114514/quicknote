const express = require('express');
const db = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);
const commands = require('../services/commands');
router.post('/confirm', commands.execute);
router.post('/undo', commands.undo);

function normalizeRepeat(type, weekday) {
    const allowed = new Set(['none', 'daily', 'weekly']);
    const normalizedType = allowed.has(type) ? type : 'none';
    let normalizedWeekday = null;
    if (normalizedType === 'weekly') {
        const n = Number(weekday);
        if (!Number.isInteger(n) || n < 0 || n > 6) {
            return { error: '每周重复需要有效的星期值（0-6）' };
        }
        normalizedWeekday = n;
    }
    return { repeat_type: normalizedType, repeat_weekday: normalizedWeekday };
}

// 获取日程列表
router.get('/', (req, res) => {
    try {
        const { status, date } = req.query;
        let sql = 'SELECT * FROM schedules WHERE user_id = ?';
        const params = [req.user.id];
        if (status) {
            sql += ' AND status = ?';
            params.push(status);
        }
        if (date) {
            sql += ' AND DATE(start_time) = ?';
            params.push(date);
        }
        sql += ' ORDER BY start_time ASC';
        const schedules = db.prepare(sql).all(...params);
        res.json({ code: 200, data: schedules });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 创建日程
router.post('/', (req, res) => {
    try {
        const { title, description, start_time, end_time, remind_at, source, repeat_type, repeat_weekday } = req.body;
        if (!title) return res.json({ code: 400, message: '标题不能为空' });
        const repeat = normalizeRepeat(repeat_type, repeat_weekday);
        if (repeat.error) return res.json({ code: 400, message: repeat.error });
        const result = db.prepare(
            `INSERT INTO schedules (
                user_id, title, description, start_time, end_time, remind_at, repeat_type, repeat_weekday, source
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
            req.user.id,
            title,
            description || '',
            start_time || null,
            end_time || null,
            remind_at || null,
            repeat.repeat_type,
            repeat.repeat_weekday,
            source || 'manual'
        );
        const schedule = db.prepare('SELECT * FROM schedules WHERE id = ?').get(result.lastInsertRowid);
        res.json({ code: 200, message: '创建成功', data: schedule });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

const BATCH_MAX_ITEMS = 100;

// 批量创建日程（展开后的多条一次性实例）
router.post('/batch', (req, res) => {
    try {
        const { items } = req.body || {};
        if (!Array.isArray(items) || items.length === 0) {
            return res.json({ code: 400, message: 'items 不能为空' });
        }
        if (items.length > BATCH_MAX_ITEMS) {
            return res.json({ code: 400, message: `单次最多创建 ${BATCH_MAX_ITEMS} 条日程` });
        }

        const insertStmt = db.prepare(
            `INSERT INTO schedules (
                user_id, title, description, start_time, end_time, remind_at, repeat_type, repeat_weekday, source
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const getById = db.prepare('SELECT * FROM schedules WHERE id = ?');

        const created = [];
        const tx = db.transaction((rows) => {
            for (const raw of rows) {
                const title = String(raw?.title || '').trim();
                if (!title) throw new Error('标题不能为空');
                const repeat = normalizeRepeat(raw?.repeat_type || 'none', raw?.repeat_weekday);
                if (repeat.error) throw new Error(repeat.error);
                const result = insertStmt.run(
                    req.user.id,
                    title,
                    raw?.description || '',
                    raw?.start_time || null,
                    raw?.end_time || null,
                    raw?.remind_at || null,
                    repeat.repeat_type,
                    repeat.repeat_weekday,
                    raw?.source || 'manual'
                );
                const schedule = getById.get(result.lastInsertRowid);
                if (schedule) created.push(schedule);
            }
        });

        tx(items);
        res.json({
            code: 200,
            message: `成功创建 ${created.length} 条日程`,
            data: { created, count: created.length },
        });
    } catch (e) {
        res.json({ code: 400, message: '处理失败' });
    }
});

// 更新日程
router.put('/:id', (req, res) => {
    try {
        const s = db.prepare('SELECT * FROM schedules WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
        if (!s) return res.json({ code: 404, message: '日程不存在' });
        const { title, description, start_time, end_time, remind_at, status, repeat_type, repeat_weekday } = req.body;
        const nextRepeatType = repeat_type ?? s.repeat_type ?? 'none';
        const nextRepeatWeekday = repeat_weekday ?? s.repeat_weekday ?? null;
        if (req.body.expected_time !== undefined &&
            (s.status !== 'pending' || req.body.expected_time !== (s.remind_at ?? s.start_time)))
            return res.status(409).json({code:409,message:'提醒已更新'});
        const repeat = normalizeRepeat(nextRepeatType, nextRepeatWeekday);
        if (repeat.error) return res.json({ code: 400, message: repeat.error });
        db.prepare(
            `UPDATE schedules
             SET title=?, description=?, start_time=?, end_time=?, remind_at=?, status=?, repeat_type=?, repeat_weekday=?
             WHERE id=?`
        ).run(
            title ?? s.title,
            description ?? s.description,
            start_time ?? s.start_time,
            end_time ?? s.end_time,
            remind_at ?? s.remind_at,
            status ?? s.status,
            repeat.repeat_type,
            repeat.repeat_weekday,
            req.params.id
        );
        const updated = db.prepare('SELECT * FROM schedules WHERE id = ?').get(req.params.id);
        res.json({ code: 200, message: '更新成功', data: updated });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 删除日程
router.delete('/:id', (req, res) => {
    try {
        const s = db.prepare('SELECT * FROM schedules WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
        if (!s) return res.json({ code: 404, message: '日程不存在' });
        db.prepare('DELETE FROM schedules WHERE id = ?').run(req.params.id);
        res.json({ code: 200, message: '删除成功' });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

module.exports = router;
