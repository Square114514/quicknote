const express = require('express');
const db = require('../db');
const { authMiddleware } = require('../middleware/auth');
const fs = require('fs');
const PDFDocument = require('pdfkit');
const { Document, Packer, Paragraph, HeadingLevel, TextRun } = require('docx');
const ExcelJS = require('exceljs');
const sharp = require('sharp');

const router = express.Router();
router.use(authMiddleware);

function sanitizeFileName(name) {
    return (name || 'note').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').trim() || 'note';
}

function formatDateForFile(dateLike) {
    const d = new Date(dateLike || Date.now());
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}${mm}${dd}`;
}

function renderLines(text = '') {
    return String(text).split('\n').map(line => line.trimEnd());
}

function resolveCjkFontPath() {
    const candidates = [
        '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
        '/System/Library/Fonts/Supplemental/NISC18030.ttf',
        '/System/Library/Fonts/Supplemental/Songti.ttc',
        '/System/Library/Fonts/PingFang.ttc',
        '/System/Library/Fonts/STHeiti Light.ttc',
        '/System/Library/Fonts/Hiragino Sans GB.ttc',
    ];
    return candidates.find(p => fs.existsSync(p)) || null;
}

function escapeXml(text = '') {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function wrapTextLines(text = '', maxChars = 42) {
    const srcLines = String(text).split('\n');
    const output = [];
    for (const line of srcLines) {
        if (!line) {
            output.push('');
            continue;
        }
        let cur = '';
        for (const ch of line) {
            if (cur.length >= maxChars) {
                output.push(cur);
                cur = '';
            }
            cur += ch;
        }
        if (cur) output.push(cur);
    }
    return output;
}

const NOTE_SORT_OPTIONS = {
    updated_desc: 'updated_at DESC',
    updated_asc: 'updated_at ASC',
    created_desc: 'created_at DESC',
    created_asc: 'created_at ASC',
    title_asc: 'title COLLATE NOCASE ASC',
    title_desc: 'title COLLATE NOCASE DESC',
};

const SNAPSHOT_CONTENT_THRESHOLD = 50;

function normalizeNoteSnapshot(note) {
    return {
        title: note?.title || '',
        content: note?.content || '',
        summary: note?.summary || '',
        category: note?.category || '未分类',
        tags: note?.tags || '',
        is_pinned: note?.is_pinned ? 1 : 0,
    };
}

function snapshotSignature(note) {
    return JSON.stringify(normalizeNoteSnapshot(note));
}

function getLatestVersion(noteId, userId) {
    return db.prepare(`
        SELECT *
        FROM note_versions
        WHERE note_id = ? AND user_id = ?
        ORDER BY version_number DESC
        LIMIT 1
    `).get(noteId, userId);
}

function createNoteVersion(note, triggerType = 'manual', options = {}) {
    if (!note) return null;
    const userId = note.user_id;
    const noteId = note.id;
    const latest = getLatestVersion(noteId, userId);
    if (!options.force && latest && snapshotSignature(latest) === snapshotSignature(note)) {
        return latest;
    }
    const versionNumber = latest ? latest.version_number + 1 : 1;
    const snapshot = normalizeNoteSnapshot(note);
    const result = db.prepare(`
        INSERT INTO note_versions (
            note_id, user_id, version_number, trigger_type,
            title, content, summary, category, tags, is_pinned
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        noteId,
        userId,
        versionNumber,
        triggerType,
        snapshot.title,
        snapshot.content,
        snapshot.summary,
        snapshot.category,
        snapshot.tags,
        snapshot.is_pinned
    );
    return db.prepare('SELECT * FROM note_versions WHERE id = ?').get(result.lastInsertRowid);
}

function shouldAutoSnapshot(before, after, latestVersion) {
    const beforeSnapshot = normalizeNoteSnapshot(before);
    const afterSnapshot = normalizeNoteSnapshot(after);
    const contentBase = latestVersion ? normalizeNoteSnapshot(latestVersion) : beforeSnapshot;
    const contentDelta = Math.abs(afterSnapshot.content.length - contentBase.content.length);
    const metadataChanged =
        beforeSnapshot.title !== afterSnapshot.title ||
        beforeSnapshot.category !== afterSnapshot.category ||
        beforeSnapshot.tags !== afterSnapshot.tags ||
        beforeSnapshot.summary !== afterSnapshot.summary;
    return contentDelta > SNAPSHOT_CONTENT_THRESHOLD || metadataChanged;
}

router.post('/knowledge', (req,res) => {
    const q = req.body?.q;
    if (typeof q !== 'string' || !q.trim() || q.length > 100 || q.includes('\0'))
        return res.status(400).json({ code:400, message:'请输入 1 至 100 字的关键词或问题' });
    const sources = require('../services/knowledge').search(db,req.user.id,q);
    res.json({code:200,data:{sources}});
});

router.get('/stats', (req,res) => {
    const data = db.prepare(`SELECT
        (SELECT count(*) FROM notes WHERE user_id=? AND deleted_at IS NULL) notes,
        (SELECT count(*) FROM schedules WHERE user_id=?) schedules`).get(req.user.id,req.user.id);
    res.json({code:200,data});
});

// 获取笔记列表（排除已删除）
router.get('/', (req, res) => {
    try {
        const { category, search, sort } = req.query;
        const brief = req.query.view === 'brief';
        const columns = brief ? 'id,title,category,is_pinned,is_voice,revision,created_at,updated_at,substr(summary,1,80) summary,substr(content,1,80) content' : '*';
        let sql = `SELECT ${columns} FROM notes WHERE user_id = ? AND deleted_at IS NULL`;
        const params = [req.user.id];
        if (category && category !== '全部') {
            sql += ' AND category = ?';
            params.push(category);
        }
        if (search) {
            // 转义 LIKE 通配符防止意外匹配和性能问题
            const escapedSearch = String(search).replace(/[\\%_]/g, '\\$&');
            sql += " AND (title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')";
            params.push(`%${escapedSearch}%`, `%${escapedSearch}%`);
        }
        const orderBy = Object.hasOwn(NOTE_SORT_OPTIONS,sort) ? NOTE_SORT_OPTIONS[sort] : NOTE_SORT_OPTIONS.updated_desc;
        sql += ` ORDER BY is_pinned DESC, ${orderBy}`;
        sql += ', id DESC';
        let limit;
        if (req.query.limit !== undefined) {
            limit = Number(req.query.limit);
            const offset = Number(req.query.offset ?? 0);
            if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0)
                return res.status(400).json({code:400,message:'分页范围无效'});
            sql += ' LIMIT ? OFFSET ?';
            params.push(limit+1, offset);
        }
        const notes = db.prepare(sql).all(...params);
        const hasMore = notes.length > limit;
        if (hasMore) notes.pop();
        res.json({ code: 200, data: notes, hasMore });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 创建笔记
router.post('/', (req, res) => {
    try {
        const { title, content, category, tags, is_voice } = req.body;
        const result = db.prepare(
            'INSERT INTO notes (user_id, title, content, category, tags, is_voice) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(req.user.id, title || '', content || '', category || '未分类', tags || '', is_voice ? 1 : 0);
        const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(result.lastInsertRowid);
        res.json({ code: 200, message: '创建成功', data: note });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 获取单条笔记（排除已删除）
// 注意：所有具体路径接口（/trash, /templates, /backup/*）必须定义在 /:id 之前
router.get('/trash/list', (req, res) => {
    try {
        const notes = db.prepare(`
            SELECT *,
                CAST((julianday('now', 'localtime') - julianday(deleted_at, 'localtime')) AS INTEGER) AS days_in_trash
            FROM notes
            WHERE user_id = ? AND deleted_at IS NOT NULL
            ORDER BY deleted_at DESC
        `).all(req.user.id);
        res.json({ code: 200, data: notes });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 恢复笔记（从回收站）
router.put('/trash/:id/restore', (req, res) => {
    try {
        const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL').get(req.params.id, req.user.id);
        if (!note) return res.json({ code: 404, message: '回收站中找不到该笔记' });
        db.prepare('UPDATE notes SET revision=revision+1, deleted_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(req.params.id);
        const restored = db.prepare('SELECT * FROM notes WHERE id = ?').get(req.params.id);
        res.json({ code: 200, message: '恢复成功', data: restored });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 清空回收站
router.delete('/trash/empty/all', (req, res) => {
    try {
        const result = db.prepare('DELETE FROM notes WHERE user_id = ? AND deleted_at IS NOT NULL').run(req.user.id);
        res.json({ code: 200, message: `已清空回收站，共删除 ${result.changes} 条笔记` });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 彻底删除单条笔记（从回收站）
router.delete('/trash/:id', (req, res) => {
    try {
        const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL').get(req.params.id, req.user.id);
        if (!note) return res.json({ code: 404, message: '回收站中找不到该笔记' });
        db.prepare('DELETE FROM notes WHERE id = ?').run(req.params.id);
        res.json({ code: 200, message: '已彻底删除' });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 获取笔记模板列表（用户端，仅返回激活的模板）
router.get('/templates/list', (req, res) => {
    try {
        const templates = db.prepare(`
            SELECT id, name, category, content, usage_count
            FROM templates
            WHERE status = 'active'
            ORDER BY usage_count DESC, id ASC
        `).all();
        res.json({ code: 200, data: templates });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 使用模板（增加使用次数计数）
router.post('/templates/:id/use', (req, res) => {
    try {
        const template = db.prepare(`SELECT * FROM templates WHERE id = ? AND status = 'active'`).get(req.params.id);
        if (!template) return res.json({ code: 404, message: '模板不存在' });
        db.prepare('UPDATE templates SET usage_count = usage_count + 1 WHERE id = ?').run(req.params.id);
        res.json({ code: 200, data: template });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 获取笔记版本历史
router.get('/:id/versions', (req, res) => {
    try {
        const note = db.prepare('SELECT id FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(req.params.id, req.user.id);
        if (!note) return res.json({ code: 404, message: '笔记不存在' });
        const versions = db.prepare(`
            SELECT
                id,
                note_id,
                version_number,
                trigger_type,
                title,
                content,
                summary,
                category,
                tags,
                is_pinned,
                created_at
            FROM note_versions
            WHERE note_id = ? AND user_id = ?
            ORDER BY version_number DESC
        `).all(req.params.id, req.user.id);
        res.json({ code: 200, data: versions });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 手动或前端场景触发当前版本快照
router.post('/:id/versions', (req, res) => {
    try {
        const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(req.params.id, req.user.id);
        if (!note) return res.json({ code: 404, message: '笔记不存在' });
        if (req.body?.revision !== undefined && req.body.revision !== note.revision)
            return res.status(409).json({ code: 409, message: '版本已变化', data: note });
        const triggerType = String(req.body?.trigger_type || 'manual').slice(0, 40);
        const version = createNoteVersion(note, triggerType, { force: triggerType === 'manual' });
        res.json({ code: 200, message: '版本已保存', data: version });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 获取单条笔记（排除已删除）
router.get('/:id', (req, res) => {
    try {
        const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(req.params.id, req.user.id);
        if (!note) return res.json({ code: 404, message: '笔记不存在' });
        res.json({ code: 200, data: note });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 导出笔记
router.get('/:id/export', async (req, res) => {
    try {
        const { format = 'pdf', imageFormat = 'png' } = req.query;
        const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
        if (!note) return res.json({ code: 404, message: '笔记不存在' });

        const safeTitle = sanitizeFileName(note.title || '无标题');
        const datePart = formatDateForFile(note.updated_at || note.created_at);
        const titleText = note.title || '无标题';
        const contentText = note.content || '';
        const summaryText = note.summary || '无';
        const categoryText = note.category || '未分类';
        const tagsText = note.tags || '无';

        if (format === 'pdf') {
            const doc = new PDFDocument({ margin: 40, size: 'A4' });
            const chunks = [];
            const cjkFont = resolveCjkFontPath();
            if (cjkFont) doc.font(cjkFont);
            doc.on('data', chunk => chunks.push(chunk));
            doc.on('end', () => {
                const buffer = Buffer.concat(chunks);
                const filename = `${safeTitle}-${datePart}.pdf`;
                res.setHeader('Content-Type', 'application/pdf');
                res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
                res.send(buffer);
            });

            doc.fontSize(18).text(titleText, { underline: true });
            doc.moveDown(0.8);
            doc.fontSize(11).text(`分类：${categoryText}`);
            doc.text(`标签：${tagsText}`);
            doc.text(`更新时间：${note.updated_at || note.created_at || ''}`);
            doc.moveDown(0.8);
            doc.fontSize(13).text('摘要');
            doc.fontSize(11).text(summaryText || '无');
            doc.moveDown(0.8);
            doc.fontSize(13).text('正文');
            doc.fontSize(11).text(contentText || '（空）', { lineGap: 4 });
            doc.end();
            return;
        }

        if (format === 'word') {
            const doc = new Document({
                sections: [{
                    children: [
                        new Paragraph({
                            text: titleText,
                            heading: HeadingLevel.HEADING_1
                        }),
                        new Paragraph({ children: [new TextRun(`分类：${categoryText}`)] }),
                        new Paragraph({ children: [new TextRun(`标签：${tagsText}`)] }),
                        new Paragraph({ children: [new TextRun(`更新时间：${note.updated_at || note.created_at || ''}`)] }),
                        new Paragraph({ text: '' }),
                        new Paragraph({ text: '摘要', heading: HeadingLevel.HEADING_2 }),
                        ...renderLines(summaryText).map(line => new Paragraph({ text: line || ' ' })),
                        new Paragraph({ text: '' }),
                        new Paragraph({ text: '正文', heading: HeadingLevel.HEADING_2 }),
                        ...renderLines(contentText).map(line => new Paragraph({ text: line || ' ' })),
                    ]
                }]
            });
            const buffer = await Packer.toBuffer(doc);
            const filename = `${safeTitle}-${datePart}.docx`;
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
            res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
            return res.send(buffer);
        }

        if (format === 'excel') {
            const workbook = new ExcelJS.Workbook();
            const sheet = workbook.addWorksheet('笔记');
            sheet.columns = [
                { header: '字段', key: 'field', width: 18 },
                { header: '内容', key: 'value', width: 80 },
            ];
            sheet.addRows([
                { field: '标题', value: titleText },
                { field: '分类', value: categoryText },
                { field: '标签', value: tagsText },
                { field: '更新时间', value: note.updated_at || note.created_at || '' },
                { field: '摘要', value: summaryText },
                { field: '正文', value: contentText },
            ]);
            sheet.getRow(1).font = { bold: true };
            sheet.getColumn('value').alignment = { wrapText: true, vertical: 'top' };
            const buffer = await workbook.xlsx.writeBuffer();
            const filename = `${safeTitle}-${datePart}.xlsx`;
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
            return res.send(Buffer.from(buffer));
        }

        if (format === 'image') {
            const normalizedImageFormat = String(imageFormat).toLowerCase() === 'jpg' ? 'jpg' : 'png';
            const width = 1200;
            const height = 1600;
            const cjkFont = resolveCjkFontPath();
            const fontFamily = cjkFont ? 'PingFang SC, Heiti SC, Microsoft YaHei, sans-serif' : 'Arial, sans-serif';
            const summaryLines = wrapTextLines(summaryText || '无', 44).slice(0, 8);
            const contentLines = wrapTextLines(contentText || '（空）', 44).slice(0, 24);
            const summaryTspans = summaryLines.map((line, idx) =>
                `<tspan x="52" dy="${idx === 0 ? 0 : 28}">${escapeXml(line || ' ')}</tspan>`
            ).join('');
            const contentTspans = contentLines.map((line, idx) =>
                `<tspan x="52" dy="${idx === 0 ? 0 : 28}">${escapeXml(line || ' ')}</tspan>`
            ).join('');
            const svg = `
<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#ffffff" />
  <text x="52" y="86" font-size="44" font-family="${fontFamily}" font-weight="700" fill="#111827">${escapeXml(titleText)}</text>
  <text x="52" y="140" font-size="24" font-family="${fontFamily}" fill="#374151">分类：${escapeXml(categoryText)}    标签：${escapeXml(tagsText)}</text>
  <text x="52" y="176" font-size="22" font-family="${fontFamily}" fill="#6b7280">更新时间：${escapeXml(note.updated_at || note.created_at || '')}</text>
  <text x="52" y="244" font-size="28" font-family="${fontFamily}" font-weight="700" fill="#111827">摘要</text>
  <text x="52" y="286" font-size="24" font-family="${fontFamily}" fill="#1f2937">${summaryTspans}</text>
  <text x="52" y="582" font-size="28" font-family="${fontFamily}" font-weight="700" fill="#111827">正文</text>
  <text x="52" y="624" font-size="24" font-family="${fontFamily}" fill="#1f2937">${contentTspans}</text>
</svg>`.trim();

            let buffer;
            if (normalizedImageFormat === 'jpg') {
                buffer = await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
            } else {
                buffer = await sharp(Buffer.from(svg)).png().toBuffer();
            }
            const mime = normalizedImageFormat === 'jpg' ? 'image/jpeg' : 'image/png';
            const ext = normalizedImageFormat === 'jpg' ? 'jpg' : 'png';
            const filename = `${safeTitle}-${datePart}.${ext}`;
            res.setHeader('Content-Type', mime);
            res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
            return res.send(buffer);
        }

        return res.json({ code: 400, message: '不支持的导出格式' });
    } catch (e) {
        return res.json({ code: 500, message: '处理失败' });
    }
});

// 更新笔记（不能更新已删除的笔记）
router.put('/:id', (req, res) => {
    try {
        const { title, content, category, tags, summary, is_pinned } = req.body;
        const updated = db.transaction(() => {
            const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(req.params.id, req.user.id);
            if (!note) return null;
            if (req.body.revision !== undefined && req.body.revision !== note.revision)
                return { conflict: note };
            const pinnedVal = is_pinned !== undefined ? (is_pinned ? 1 : 0) : (note.is_pinned ? 1 : 0);
            db.prepare(
                'UPDATE notes SET revision=revision+1, title=?, content=?, category=?, tags=?, summary=?, is_pinned=?, updated_at=CURRENT_TIMESTAMP WHERE id=?'
            ).run(
                title ?? note.title,
                content ?? note.content,
                category ?? note.category,
                tags ?? note.tags,
                summary ?? note.summary,
                pinnedVal,
                req.params.id
            );
            const updated = db.prepare('SELECT * FROM notes WHERE id = ?').get(req.params.id);
            if (req.body.snapshot === true || shouldAutoSnapshot(note, updated, getLatestVersion(req.params.id, req.user.id))) {
                createNoteVersion(updated, 'auto_update');
            }
            return updated;
        }).immediate();
        if (!updated) return res.json({ code: 404, message: '笔记不存在' });
        if (updated.conflict) return res.status(409).json({ code: 409, message: '版本已变化', data: updated.conflict });
        res.json({ code: 200, message: '更新成功', data: updated });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 删除笔记（软删除：放入回收站）
router.delete('/:id', (req, res) => {
    try {
        const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL').get(req.params.id, req.user.id);
        if (!note) return res.json({ code: 404, message: '笔记不存在' });
        createNoteVersion(note, 'before_delete', { force: true });
        db.prepare('INSERT INTO deleted_notes_log (user_id, category) VALUES (?, ?)').run(req.user.id, note.category || '');
        // 软删除：标记 deleted_at，保留数据30天
        db.prepare('UPDATE notes SET revision=revision+1, deleted_at = CURRENT_TIMESTAMP WHERE id = ?').run(req.params.id);
        res.json({ code: 200, message: '已移至回收站，30天内可恢复' });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});
// 全量备份：导出所有笔记
router.get('/backup/all', async (req, res) => {
  try {
    const userId = req.user.id;

    const allNotes = db.prepare(`
      SELECT id, title, content, category, tags, summary, is_pinned, is_voice, deleted_at, created_at, updated_at
      FROM notes
      WHERE user_id = ?
    `).all(userId);

    const backupData = {
      formatVersion: 2,
      backupTime: new Date().toISOString(),
      userId: userId,
      notes: allNotes
    };

    const jsonContent = JSON.stringify(backupData, null, 2);
    const filename = `notes_backup_${new Date().getTime()}.json`;

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(jsonContent);

  } catch (err) {

    res.status(500).json({ code: 500, message: '备份失败' });
  }
});

// 从备份恢复笔记
router.post('/backup/restore', async (req, res) => {
  try {
    const userId = req.user.id;
    const { backupData, preview } = req.body;
    const data = require('../backup')(db, userId, backupData, preview === true);
    res.json({ code: 200, data, message: `${preview ? '预计导入' : '已导入'} ${data.count} 条，其中回收站 ${data.deleted} 条，跳过重复 ${data.skipped} 条` });
  } catch {
    res.status(400).json({ code: 400, message: '无法导入，请检查备份格式和版本。未写入任何笔记。' });
  }
});
module.exports = router;
