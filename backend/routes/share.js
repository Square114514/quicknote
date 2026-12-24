const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(require('../middleware/limit')(60));

const SHARE_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SHARE_CODE_LENGTH = 8;
const SHARE_EXPIRE_DAYS = 30;

function generateShareCode() {
    let code = '';
    const bytes = crypto.randomBytes(SHARE_CODE_LENGTH);
    for (let i = 0; i < SHARE_CODE_LENGTH; i++) {
        code += SHARE_CODE_CHARS[bytes[i] % SHARE_CODE_CHARS.length];
    }
    return code;
}

function createUniqueCode() {
    for (let attempt = 0; attempt < 10; attempt++) {
        const code = generateShareCode();
        const exists = db.prepare('SELECT id FROM shares WHERE code = ?').get(code);
        if (!exists) return code;
    }
    throw new Error('无法生成分享码，请重试');
}

function parseShareCode(input) {
    if (!input || typeof input !== 'string') return null;
    const trimmed = input.trim();
    const patterns = [
        /[#/]share\?code=([A-Za-z0-9]+)/i,
        /[#/]import\?code=([A-Za-z0-9]+)/i,
        /[#/]share\/([A-Za-z0-9]+)/i,
        /[?&]code=([A-Za-z0-9]+)/i,
    ];
    for (const re of patterns) {
        const m = trimmed.match(re);
        if (m) return m[1].toUpperCase();
    }
    if (/^[A-Za-z0-9]{6,12}$/.test(trimmed)) return trimmed.toUpperCase();
    return null;
}

function getShareByCode(code) {
    const normalized = String(code || '').trim().toUpperCase();
    const share = db.prepare('SELECT * FROM shares WHERE code = ?').get(normalized);
    if (!share) return null;
    if (share.expires_at && new Date(share.expires_at) < new Date()) return { expired: true, share };
    return { expired: false, share };
}

function notePayload(note) {
    return {
        title: note.title || '',
        content: note.content || '',
        summary: note.summary || '',
        category: note.category || '未分类',
        tags: note.tags || '',
    };
}

function schedulePayload(schedule) {
    return {
        title: schedule.title || '',
        description: schedule.description || '',
        start_time: schedule.start_time || null,
        end_time: schedule.end_time || null,
        remind_at: schedule.remind_at || null,
        repeat_type: schedule.repeat_type || 'none',
        repeat_weekday: schedule.repeat_weekday ?? null,
    };
}

function getAppBaseUrl(req) {
    const config = require('../config');
    if (config.prod) return config.origins[0];
    const fromClient = req.get('x-share-base-url');
    if (fromClient) return String(fromClient).replace(/\/$/, '');
    const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3001';
    const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
    return `${proto}://${host}`;
}

function buildShareResponse(share, req) {
    const baseUrl = getAppBaseUrl(req);
    const shortUrl = `${baseUrl}/#/share?code=${share.code}`;
    let payload = {};
    try {
        payload = JSON.parse(share.payload || '{}');
    } catch {
        payload = {};
    }
    return {
        code: share.code,
        type: share.type,
        shortUrl,
        shareUrl: shortUrl,
        expiresAt: share.expires_at,
        createdAt: share.created_at,
        preview: payload,
        sharerNickname: share.sharer_nickname || '',
    };
}

const RESERVED_CODES = new Set(['import', 'resolve', 'note', 'schedule', 'preview']);

function fetchSharePreview(code, req, res) {
    const normalized = parseShareCode(code) || String(code || '').trim().toUpperCase();
    if (!normalized || RESERVED_CODES.has(normalized.toLowerCase())) {
        return res.json({ code: 404, message: '分享不存在或已失效' });
    }
    const result = getShareByCode(normalized);
    if (!result) return res.json({ code: 404, message: '分享不存在或已失效' });
    if (result.expired) return res.json({ code: 410, message: '分享链接已过期' });

    db.prepare('UPDATE shares SET view_count = view_count + 1 WHERE id = ?').run(result.share.id);
    const row = db.prepare(`
        SELECT s.*, u.nickname AS sharer_nickname
        FROM shares s
        LEFT JOIN users u ON u.id = s.user_id
        WHERE s.id = ?
    `).get(result.share.id);
    return res.json({ code: 200, data: buildShareResponse(row, req) });
}

// 公开：预览分享（无需登录）
router.get('/preview/:code', (req, res) => {
    try {
        fetchSharePreview(req.params.code, req, res);
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 兼容旧客户端：GET /api/share/:code
router.get('/:code', (req, res) => {
    try {
        fetchSharePreview(req.params.code, req, res);
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 以下接口需要登录
router.use(authMiddleware);
router.delete('/:type/:id',(req,res) => {
    const result = db.prepare('DELETE FROM shares WHERE type=? AND resource_id=? AND user_id=?').run(req.params.type,req.params.id,req.user.id);
    res.json({code:200,data:{revoked:result.changes}});
});
router.delete('/:code',(req,res) => {
    const result = db.prepare('DELETE FROM shares WHERE code=? AND user_id=?').run(req.params.code,req.user.id);
    res.json({code:result.changes?200:404});
});

// 创建笔记分享
router.post('/note/:id', (req, res) => {
    try {
        const note = db.prepare(
            'SELECT * FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
        ).get(req.params.id, req.user.id);
        if (!note) return res.json({ code: 404, message: '笔记不存在' });

        const shareCode = createUniqueCode();
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + SHARE_EXPIRE_DAYS);

        const result = db.prepare(`
            INSERT INTO shares (code, type, user_id, resource_id, payload, expires_at)
            VALUES (?, 'note', ?, ?, ?, ?)
        `).run(
            shareCode,
            req.user.id,
            note.id,
            JSON.stringify(notePayload(note)),
            expiresAt.toISOString()
        );

        const share = db.prepare(`
            SELECT s.*, u.nickname AS sharer_nickname
            FROM shares s
            LEFT JOIN users u ON u.id = s.user_id
            WHERE s.id = ?
        `).get(result.lastInsertRowid);

        res.json({ code: 200, message: '分享链接已生成', data: buildShareResponse(share, req) });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 创建日程分享
router.post('/schedule/:id', (req, res) => {
    try {
        const schedule = db.prepare(
            'SELECT * FROM schedules WHERE id = ? AND user_id = ?'
        ).get(req.params.id, req.user.id);
        if (!schedule) return res.json({ code: 404, message: '日程不存在' });

        const shareCode = createUniqueCode();
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + SHARE_EXPIRE_DAYS);

        const result = db.prepare(`
            INSERT INTO shares (code, type, user_id, resource_id, payload, expires_at)
            VALUES (?, 'schedule', ?, ?, ?, ?)
        `).run(
            shareCode,
            req.user.id,
            schedule.id,
            JSON.stringify(schedulePayload(schedule)),
            expiresAt.toISOString()
        );

        const share = db.prepare(`
            SELECT s.*, u.nickname AS sharer_nickname
            FROM shares s
            LEFT JOIN users u ON u.id = s.user_id
            WHERE s.id = ?
        `).get(result.lastInsertRowid);

        res.json({ code: 200, message: '分享链接已生成', data: buildShareResponse(share, req) });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 解析链接中的分享码（需登录）
router.post('/resolve', (req, res) => {
    try {
        const { link, code } = req.body;
        const parsed = parseShareCode(code || link || '');
        if (!parsed) return res.json({ code: 400, message: '无法识别分享链接，请检查格式' });
        res.json({ code: 200, data: { code: parsed } });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 导入分享内容到当前用户
router.post('/import', (req, res) => {
    try {
        const { link, code } = req.body;
        const parsed = parseShareCode(code || link || '');
        if (!parsed) return res.json({ code: 400, message: '无法识别分享链接，请检查格式' });

        const result = getShareByCode(parsed);
        if (!result) return res.json({ code: 404, message: '分享不存在或已失效' });
        if (result.expired) return res.json({ code: 410, message: '分享链接已过期' });

        let payload = {};
        try {
            payload = JSON.parse(result.share.payload || '{}');
        } catch {
            return res.json({ code: 500, message: '分享数据损坏' });
        }

        if (result.share.type === 'note') {
            const insert = db.prepare(`
                INSERT INTO notes (user_id, title, content, summary, category, tags, is_voice)
                VALUES (?, ?, ?, ?, ?, ?, 0)
            `).run(
                req.user.id,
                payload.title || '导入的笔记',
                payload.content || '',
                payload.summary || '',
                payload.category || '未分类',
                payload.tags || ''
            );
            const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(insert.lastInsertRowid);
            return res.json({
                code: 200,
                message: '笔记导入成功',
                data: { type: 'note', item: note },
            });
        }

        if (result.share.type === 'schedule') {
            const repeatType = ['none', 'daily', 'weekly'].includes(payload.repeat_type)
                ? payload.repeat_type
                : 'none';
            const insert = db.prepare(`
                INSERT INTO schedules (
                    user_id, title, description, start_time, end_time, remind_at,
                    repeat_type, repeat_weekday, source, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'pending')
            `).run(
                req.user.id,
                payload.title || '导入的日程',
                payload.description || '',
                payload.start_time || null,
                payload.end_time || null,
                payload.remind_at || null,
                repeatType,
                repeatType === 'weekly' ? payload.repeat_weekday : null
            );
            const schedule = db.prepare('SELECT * FROM schedules WHERE id = ?').get(insert.lastInsertRowid);
            return res.json({
                code: 200,
                message: '日程导入成功',
                data: { type: 'schedule', item: schedule },
            });
        }

        res.json({ code: 400, message: '不支持的分享类型' });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

module.exports = router;
module.exports.parseShareCode = parseShareCode;
