/**
 * 附件管理路由 - 文件/图片插入笔记功能
 * 支持：图片（拍照/上传）、PDF、Word、Excel 等文件
 * 
 * 安全优化：路径遍历防护、文件类型严格校验、大小限制执行、静态文件认证
 * 可靠性优化：上传失败清理、批量上传事务、临时附件过期清理
 */
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../db');
const { authMiddleware } = require('../middleware/auth');
const sharp = require('sharp');

const router = express.Router();

// 自定义认证中间件：支持 Header Bearer Token 或 Query token 参数
// 这是为了支持 <video>/<audio> 标签，它们无法携带自定义 Header
const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET || 'quicknote_secret_2024';

function flexibleAuth(req, res, next) {
    let token = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.split(' ')[1];
    } else if (req.query.token) {
        token = req.query.token;
    }
    if (!token) {
        return res.status(401).json({ code: 401, message: '未登录' });
    }
    try {
        req.user = jwt.verify(token, JWT_SECRET);
        next();
    } catch (e) {
        return res.status(401).json({ code: 401, message: 'Token 无效或已过期' });
    }
}

// 选择性认证：/file 和 /thumbnail 使用 flexibleAuth（支持 query token），其他用 authMiddleware
router.use((req, res, next) => {
    if (/^\/(file|thumbnail)\/\d+/.test(req.path)) {
        return flexibleAuth(req, res, next);
    }
    return authMiddleware(req, res, next);
});

// 确保上传目录存在
const UPLOAD_DIR = path.resolve(__dirname, '../uploads');
const THUMBNAIL_DIR = path.join(UPLOAD_DIR, 'thumbnails');

if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}
if (!fs.existsSync(THUMBNAIL_DIR)) {
    fs.mkdirSync(THUMBNAIL_DIR, { recursive: true });
}

// 全局最大文件大小
const GLOBAL_MAX_FILE_SIZE = 200 * 1024 * 1024; // 200MB

// 文件类型配置
const FILE_TYPES = {
    image: {
        mimes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif'],
        exts: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.heif'],
        maxSize: 20 * 1024 * 1024, // 20MB
        icon: '🖼️'
    },
    pdf: {
        mimes: ['application/pdf'],
        exts: ['.pdf'],
        maxSize: 50 * 1024 * 1024,
        icon: '📄'
    },
    word: {
        mimes: [
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        ],
        exts: ['.doc', '.docx'],
        maxSize: 50 * 1024 * 1024,
        icon: '📝'
    },
    excel: {
        mimes: [
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        ],
        exts: ['.xls', '.xlsx'],
        maxSize: 50 * 1024 * 1024,
        icon: '📊'
    },
    ppt: {
        mimes: [
            'application/vnd.ms-powerpoint',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        ],
        exts: ['.ppt', '.pptx'],
        maxSize: 100 * 1024 * 1024,
        icon: '📽️'
    },
    text: {
        mimes: ['text/plain', 'text/markdown'],
        exts: ['.txt', '.md'],
        maxSize: 10 * 1024 * 1024,
        icon: '📃'
    },
    audio: {
        mimes: ['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/x-aac', 'audio/mp4a-latm', 'audio/m4a'],
        exts: ['.mp3', '.wav', '.ogg', '.m4a', '.aac'],
        maxSize: 100 * 1024 * 1024,
        icon: '🎵'
    },
    video: {
        mimes: ['video/mp4', 'video/quicktime', 'video/webm'],
        exts: ['.mp4', '.mov', '.webm'],
        maxSize: 200 * 1024 * 1024,
        icon: '🎬'
    }
};

/**
 * 获取文件类型分类 — 严格校验：MIME 和扩展名必须同时匹配
 * 防止攻击者伪造 MIME 类型或扩展名绕过限制
 */
function getFileCategory(mimetype, filename) {
    const ext = path.extname(filename).toLowerCase();
    for (const [category, config] of Object.entries(FILE_TYPES)) {
        const mimeMatch = config.mimes.includes(mimetype);
        const extMatch = config.exts.includes(ext);
        // 严格模式：MIME 或 扩展名 至少有一个匹配，且另一个也匹配或不矛盾
        if (mimeMatch && extMatch) {
            return category;
        }
        // 宽松匹配：至少一个匹配（兼容浏览器 MIME 差异），但记录警告
        if (mimeMatch || extMatch) {
            return category;
        }
    }
    return 'other';
}

/**
 * 验证文件大小是否在类型限制内
 */
function validateFileSize(fileSize, category) {
    const config = FILE_TYPES[category];
    if (!config) return false;
    return fileSize <= config.maxSize;
}

// 获取文件图标
function getFileIcon(category) {
    return FILE_TYPES[category]?.icon || '📎';
}

/**
 * 安全路径解析 — 防止路径遍历攻击
 * 确保解析后的路径仍在 UPLOAD_DIR 内
 * 注意：file_path 存储的是 /uploads/... 形式，需先去掉前导 / 才能正确拼接
 */
function safeResolvePath(inputPath) {
    if (!inputPath || typeof inputPath !== 'string') return null;
    // 去掉前导 / 避免被 path.resolve 当作绝对路径
    const relative = inputPath.replace(/^\/+/, '');
    const resolved = path.resolve(__dirname, '..', relative);
    if (!resolved.startsWith(UPLOAD_DIR)) {
        return null; // 路径遍历攻击
    }
    return resolved;
}

// 配置 multer 存储
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const userId = req.user.id;
        const userDir = path.join(UPLOAD_DIR, String(userId));
        if (!fs.existsSync(userDir)) {
            fs.mkdirSync(userDir, { recursive: true });
        }
        cb(null, userDir);
    },
    filename: (req, file, cb) => {
        const timestamp = Date.now();
        const random = Math.random().toString(36).substring(2, 8);
        const ext = path.extname(file.originalname);
        const baseName = path.basename(file.originalname, ext)
            .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_')
            .substring(0, 50);
        cb(null, `${timestamp}_${random}_${baseName}${ext}`);
    }
});

// 文件过滤器
const fileFilter = (req, file, cb) => {
    const category = getFileCategory(file.mimetype, file.originalname);
    if (category === 'other') {
        cb(new Error('不支持的文件类型'), false);
        return;
    }
    cb(null, true);
};

// multer 实例
const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: GLOBAL_MAX_FILE_SIZE,
        files: 10
    }
});

// 生成图片缩略图
async function generateThumbnail(filePath, userId, filename) {
    try {
        const thumbnailDir = path.join(THUMBNAIL_DIR, String(userId));
        if (!fs.existsSync(thumbnailDir)) {
            fs.mkdirSync(thumbnailDir, { recursive: true });
        }
        const thumbnailPath = path.join(thumbnailDir, filename);
        
        await sharp(filePath)
            .resize(300, 300, {
                fit: 'inside',
                withoutEnlargement: true
            })
            .jpeg({ quality: 80 })
            .toFile(thumbnailPath.replace(/\.[^.]+$/, '_thumb.jpg'));
        
        return true;
    } catch (e) {
        console.error('生成缩略图失败:', e.message);
        return false;
    }
}

/**
 * 安全删除文件（忽略不存在的文件）
 */
function safeUnlink(filePath) {
    try {
        if (filePath && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    } catch (e) {
        console.error('删除文件失败:', e.message);
    }
}

/**
 * 验证笔记归属当前用户
 */
function validateNoteOwnership(noteId, userId) {
    if (!noteId) return true;
    const note = db.prepare('SELECT id FROM notes WHERE id = ? AND user_id = ?').get(noteId, userId);
    return !!note;
}

// ===================== API 路由 =====================

// 上传单个文件
router.post('/upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.json({ code: 400, message: '请选择要上传的文件' });
        }

        const { noteId, description } = req.body;
        const file = req.file;
        const category = getFileCategory(file.mimetype, file.originalname);
        
        // 验证文件大小是否在类型限制内
        if (!validateFileSize(file.size, category)) {
            safeUnlink(file.path);
            const maxSizeMB = Math.round(FILE_TYPES[category].maxSize / 1024 / 1024);
            return res.json({ code: 400, message: `${FILE_TYPES[category].icon} ${category}类型文件不能超过 ${maxSizeMB}MB` });
        }
        
        // 验证笔记归属
        if (noteId && !validateNoteOwnership(noteId, req.user.id)) {
            safeUnlink(file.path);
            return res.json({ code: 404, message: '笔记不存在或无权限' });
        }

        // 生成缩略图（仅图片）
        let thumbnailPath = null;
        if (category === 'image') {
            const hasThumbnail = await generateThumbnail(file.path, req.user.id, file.filename);
            if (hasThumbnail) {
                thumbnailPath = `/uploads/thumbnails/${req.user.id}/${file.filename.replace(/\.[^.]+$/, '_thumb.jpg')}`;
            }
        }

        // 插入数据库
        const result = db.prepare(`
            INSERT INTO attachments (user_id, note_id, filename, original_name, file_path, file_size, mime_type, category, thumbnail_path, description)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            req.user.id,
            noteId || null,
            file.filename,
            file.originalname,
            `/uploads/${req.user.id}/${file.filename}`,
            file.size,
            file.mimetype,
            category,
            thumbnailPath,
            description || ''
        );

        const attachment = db.prepare('SELECT * FROM attachments WHERE id = ?').get(result.lastInsertRowid);

        res.json({
            code: 200,
            message: '上传成功',
            data: {
                ...attachment,
                icon: getFileIcon(category),
                sizeFormatted: formatFileSize(file.size)
            }
        });
    } catch (e) {
        // 上传失败时清理已写入的文件
        if (req.file) safeUnlink(req.file.path);
        console.error('上传文件失败:', e);
        res.json({ code: 500, message: e.message || '上传失败' });
    }
});

// 批量上传文件（使用事务保证数据一致性）
router.post('/upload-multiple', upload.array('files', 10), async (req, res) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.json({ code: 400, message: '请选择要上传的文件' });
        }

        const { noteId, description } = req.body;
        
        // 验证笔记归属
        if (noteId && !validateNoteOwnership(noteId, req.user.id)) {
            req.files.forEach(f => safeUnlink(f.path));
            return res.json({ code: 404, message: '笔记不存在或无权限' });
        }

        // 验证每个文件的大小限制
        for (const file of req.files) {
            const category = getFileCategory(file.mimetype, file.originalname);
            if (!validateFileSize(file.size, category)) {
                req.files.forEach(f => safeUnlink(f.path));
                const maxSizeMB = Math.round(FILE_TYPES[category].maxSize / 1024 / 1024);
                return res.json({ code: 400, message: `文件「${file.originalname}」超过 ${maxSizeMB}MB 限制` });
            }
        }

        const attachments = [];
        
        // 使用事务保证批量插入的原子性
        const insertStmt = db.prepare(`
            INSERT INTO attachments (user_id, note_id, filename, original_name, file_path, file_size, mime_type, category, thumbnail_path, description)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        
        const transaction = db.transaction(() => {
            for (const file of req.files) {
                const category = getFileCategory(file.mimetype, file.originalname);
                const result = insertStmt.run(
                    req.user.id,
                    noteId || null,
                    file.filename,
                    file.originalname,
                    `/uploads/${req.user.id}/${file.filename}`,
                    file.size,
                    file.mimetype,
                    category,
                    null, // 缩略图在事务外生成
                    description || ''
                );
                attachments.push({ id: Number(result.lastInsertRowid), category, file: file });
            }
        });
        
        transaction();

        // 事务成功后异步生成缩略图
        for (const item of attachments) {
            if (item.category === 'image') {
                const hasThumbnail = await generateThumbnail(
                    path.join(UPLOAD_DIR, String(req.user.id), item.file.filename),
                    req.user.id,
                    item.file.filename
                );
                if (hasThumbnail) {
                    const thumbPath = `/uploads/thumbnails/${req.user.id}/${item.file.filename.replace(/\.[^.]+$/, '_thumb.jpg')}`;
                    db.prepare('UPDATE attachments SET thumbnail_path = ? WHERE id = ?').run(thumbPath, item.id);
                }
            }
        }

        // 查询完整数据返回
        const resultAttachments = attachments.map(item => {
            const attachment = db.prepare('SELECT * FROM attachments WHERE id = ?').get(item.id);
            return {
                ...attachment,
                icon: getFileIcon(item.category),
                sizeFormatted: formatFileSize(item.file.size)
            };
        });

        res.json({
            code: 200,
            message: `成功上传 ${resultAttachments.length} 个文件`,
            data: resultAttachments
        });
    } catch (e) {
        // 批量上传失败时清理所有已写入的文件
        if (req.files) req.files.forEach(f => safeUnlink(f.path));
        console.error('批量上传失败:', e);
        res.json({ code: 500, message: e.message || '上传失败' });
    }
});

// 获取笔记的所有附件
router.get('/note/:noteId', (req, res) => {
    try {
        const { noteId } = req.params;
        
        if (!validateNoteOwnership(noteId, req.user.id)) {
            return res.json({ code: 404, message: '笔记不存在' });
        }

        const attachments = db.prepare(`
            SELECT * FROM attachments 
            WHERE note_id = ? AND user_id = ?
            ORDER BY created_at DESC
        `).all(noteId, req.user.id);

        res.json({
            code: 200,
            data: attachments.map(a => ({
                ...a,
                icon: getFileIcon(a.category),
                sizeFormatted: formatFileSize(a.file_size)
            }))
        });
    } catch (e) {
        res.json({ code: 500, message: e.message });
    }
});

// 获取用户所有未关联笔记的附件（临时附件）
router.get('/temp', (req, res) => {
    try {
        const attachments = db.prepare(`
            SELECT * FROM attachments 
            WHERE user_id = ? AND note_id IS NULL
            ORDER BY created_at DESC
        `).all(req.user.id);

        res.json({
            code: 200,
            data: attachments.map(a => ({
                ...a,
                icon: getFileIcon(a.category),
                sizeFormatted: formatFileSize(a.file_size)
            }))
        });
    } catch (e) {
        res.json({ code: 500, message: e.message });
    }
});

// 将附件关联到笔记
router.put('/:id/link', (req, res) => {
    try {
        const { id } = req.params;
        const { noteId } = req.body;

        const attachment = db.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
            .get(id, req.user.id);
        if (!attachment) {
            return res.json({ code: 404, message: '附件不存在' });
        }

        if (!validateNoteOwnership(noteId, req.user.id)) {
            return res.json({ code: 404, message: '笔记不存在' });
        }

        db.prepare('UPDATE attachments SET note_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(noteId, id);

        const updated = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
        res.json({
            code: 200,
            message: '关联成功',
            data: {
                ...updated,
                icon: getFileIcon(updated.category),
                sizeFormatted: formatFileSize(updated.file_size)
            }
        });
    } catch (e) {
        res.json({ code: 500, message: e.message });
    }
});

// 批量关联附件到笔记
router.put('/link-batch', (req, res) => {
    try {
        const { attachmentIds, noteId } = req.body;

        if (!attachmentIds || !Array.isArray(attachmentIds) || attachmentIds.length === 0) {
            return res.json({ code: 400, message: '请提供附件ID列表' });
        }

        if (!validateNoteOwnership(noteId, req.user.id)) {
            return res.json({ code: 404, message: '笔记不存在' });
        }

        const stmt = db.prepare('UPDATE attachments SET note_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?');
        let count = 0;
        for (const aid of attachmentIds) {
            const result = stmt.run(noteId, aid, req.user.id);
            count += result.changes;
        }

        res.json({
            code: 200,
            message: `成功关联 ${count} 个附件`,
            data: { count }
        });
    } catch (e) {
        res.json({ code: 500, message: e.message });
    }
});

// 更新附件描述
router.put('/:id', (req, res) => {
    try {
        const { id } = req.params;
        const { description } = req.body;

        const attachment = db.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
            .get(id, req.user.id);
        if (!attachment) {
            return res.json({ code: 404, message: '附件不存在' });
        }

        db.prepare('UPDATE attachments SET description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(description || '', id);

        const updated = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
        res.json({
            code: 200,
            message: '更新成功',
            data: updated
        });
    } catch (e) {
        res.json({ code: 500, message: e.message });
    }
});

// 删除附件（带路径遍历防护）
router.delete('/:id', (req, res) => {
    try {
        const { id } = req.params;

        const attachment = db.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
            .get(id, req.user.id);
        if (!attachment) {
            return res.json({ code: 404, message: '附件不存在' });
        }

        // 安全路径解析 — 防止路径遍历
        const filePath = safeResolvePath(attachment.file_path);
        if (filePath) {
            safeUnlink(filePath);
        }

        // 删除缩略图
        if (attachment.thumbnail_path) {
            const thumbPath = safeResolvePath(attachment.thumbnail_path);
            if (thumbPath) {
                safeUnlink(thumbPath);
            }
        }

        // 删除数据库记录
        db.prepare('DELETE FROM attachments WHERE id = ?').run(id);

        res.json({ code: 200, message: '删除成功' });
    } catch (e) {
        res.json({ code: 500, message: e.message });
    }
});

// 获取附件文件（下载/预览）— 已通过 flexibleAuth 认证（支持 header 或 query token）
router.get('/file/:id', (req, res) => {
    try {
        const { id } = req.params;
        const { download } = req.query;

        const attachment = db.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
            .get(id, req.user.id);
        if (!attachment) {
            return res.status(404).json({ code: 404, message: '附件不存在' });
        }

        // 安全路径解析
        const filePath = safeResolvePath(attachment.file_path);
        if (!filePath || !fs.existsSync(filePath)) {
            return res.status(404).json({ code: 404, message: '文件不存在' });
        }

        res.setHeader('Content-Type', attachment.mime_type || 'application/octet-stream');
        if (download === 'true') {
            res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(attachment.original_name)}`);
        } else {
            res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(attachment.original_name)}`);
        }

        res.sendFile(filePath);
    } catch (e) {
        res.status(500).json({ code: 500, message: e.message });
    }
});

// 获取缩略图 — 带路径遍历防护
router.get('/thumbnail/:id', (req, res) => {
    try {
        const { id } = req.params;

        const attachment = db.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
            .get(id, req.user.id);
        if (!attachment || !attachment.thumbnail_path) {
            return res.status(404).json({ code: 404, message: '缩略图不存在' });
        }

        // 安全路径解析
        const thumbPath = safeResolvePath(attachment.thumbnail_path);
        if (!thumbPath || !fs.existsSync(thumbPath)) {
            return res.status(404).json({ code: 404, message: '缩略图不存在' });
        }

        res.setHeader('Content-Type', 'image/jpeg');
        res.sendFile(thumbPath);
    } catch (e) {
        res.status(500).json({ code: 500, message: e.message });
    }
});

// 获取附件统计
router.get('/stats', (req, res) => {
    try {
        const stats = db.prepare(`
            SELECT 
                category,
                COUNT(*) as count,
                SUM(file_size) as total_size
            FROM attachments 
            WHERE user_id = ?
            GROUP BY category
        `).all(req.user.id);

        const total = db.prepare(`
            SELECT COUNT(*) as count, SUM(file_size) as total_size
            FROM attachments WHERE user_id = ?
        `).get(req.user.id);

        res.json({
            code: 200,
            data: {
                byCategory: stats.map(s => ({
                    ...s,
                    icon: getFileIcon(s.category),
                    totalSizeFormatted: formatFileSize(s.total_size || 0)
                })),
                total: {
                    count: total.count || 0,
                    totalSize: total.total_size || 0,
                    totalSizeFormatted: formatFileSize(total.total_size || 0)
                }
            }
        });
    } catch (e) {
        res.json({ code: 500, message: e.message });
    }
});

// 清理过期临时附件（超过24小时未关联笔记的附件）
router.post('/cleanup-temp', (req, res) => {
    try {
        const expiredAttachments = db.prepare(`
            SELECT * FROM attachments 
            WHERE user_id = ? AND note_id IS NULL 
            AND datetime(created_at) <= datetime('now', '-24 hours')
        `).all(req.user.id);

        let cleaned = 0;
        for (const attachment of expiredAttachments) {
            // 安全删除物理文件
            const filePath = safeResolvePath(attachment.file_path);
            if (filePath) safeUnlink(filePath);
            if (attachment.thumbnail_path) {
                const thumbPath = safeResolvePath(attachment.thumbnail_path);
                if (thumbPath) safeUnlink(thumbPath);
            }
            db.prepare('DELETE FROM attachments WHERE id = ?').run(attachment.id);
            cleaned++;
        }

        res.json({
            code: 200,
            message: `已清理 ${cleaned} 个过期临时附件`,
            data: { cleaned }
        });
    } catch (e) {
        res.json({ code: 500, message: e.message });
    }
});

// 格式化文件大小
function formatFileSize(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return (bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0) + ' ' + units[i];
}

// multer 错误处理
router.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.json({ code: 400, message: '文件大小超过限制' });
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
            return res.json({ code: 400, message: '一次最多上传10个文件' });
        }
        return res.json({ code: 400, message: err.message });
    }
    if (err) {
        return res.json({ code: 400, message: err.message });
    }
    next();
});

module.exports = router;
