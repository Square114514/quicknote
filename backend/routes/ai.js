const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../db');
const { authMiddleware } = require('../middleware/auth');
const aiService = require('../services/aiService');

const router = express.Router();
router.use(authMiddleware);

const costs = require('../costs');
const config = require('../config');
const { permit, allowed } = require('../middleware/auth');
const { randomUUID } = require('node:crypto');

router.get('/usage',(req,res) => {
    const used = db.prepare("SELECT count(*) n FROM cost_log WHERE user_id=? AND day=? AND kind='ai'").get(req.user.id,costs.dayKey()).n;
    res.json({code:200,data:{used,limit:config.ai.userDay,role:req.user.role,
        ai:allowed(req.user,'ai'),voice:allowed(req.user,'voice'),upload:allowed(req.user,'upload'),
        available:costs.settings().ai.available,voiceAvailable:costs.settings().voice.available}});
});
router.get('/settings',(req,res) => res.json({code:200,data:{configured:costs.settings().ai.configured}}));
router.put('/settings',(req,res) => res.status(403).json({code:403,message:'服务配置仅可由服务器管理'}));
router.post('*',permit('ai'),(req,res,next) => {
    if (costs.check(req.user,'ai')) return res.status(503).json({code:503,message:'AI 服务未启用'});
    next();
});
router.use(['/upload','/upload-base64'],permit('upload'),require('../middleware/limit')(10),require('../files').space);

async function invoke(req,method,...args) {
    if (JSON.stringify(args).length > config.ai.input) return {code:413,message:'AI 输入过长'};
    const ticket = costs.reserve(req.user,'ai',req.get('Idempotency-Key') || randomUUID());
    if (ticket.code) return ticket;
    let ok = false;
    try {
        const result = await aiService[method](...args,req.user.id);
        ok = !!result.success;
        if (ok) return result;
        if (result.code === 413) return {code:413,message:'包含提示词的 AI 输入总长超限'};
    } catch {
        return {code:503,message:'AI 服务暂不可用'};
    } finally {
        ticket.finish(ok);
    }
    return {code:503,message:'AI 服务暂不可用'};
}
function recordAIUsage(userId, action) {
    db.prepare('INSERT INTO ai_usage(user_id,action) VALUES(?,?)').run(userId,action);
}

// 文件上传配置
const upload = multer({
    dest: config.uploads,
    limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2, fieldSize: 8192 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (['.pdf', '.docx', '.txt'].includes(ext)) {
            cb(null, true);
        } else {
            cb(Object.assign(new Error(),{status:400}));
        }
    }
});

// 两种客户端共用格式检查、解析和清理路径。
async function extractFile(req,res) {
    let temp = req.file?.path;
    try {
        const filename = req.file?.originalname ?? req.body?.filename;
        if (typeof filename !== 'string' || !filename) return res.json({code:400,message:'请上传文件'});
        const ext = path.extname(filename).toLowerCase();
        if (!['.pdf','.docx','.txt'].includes(ext)) return res.json({code:400,message:'仅支持 PDF、DOCX、TXT 文件'});
        if (!temp) {
            const data = req.body.fileData;
            if (typeof data !== 'string' || !data) return res.json({code:400,message:'请上传文件'});
            const buffer = Buffer.from(data,'base64');
            if (buffer.length > 10*1024*1024) return res.json({code:413,message:'文件过大'});
            const target = path.join(config.uploads,randomUUID());
            fs.writeFileSync(target,buffer,{flag:'wx',mode:0o600});
            temp = target;
        }
        if (!await require('../files').matches(temp,ext)) return res.json({code:400,message:'文件格式不符'});
        let text;
        if (ext === '.docx') text = (await require('mammoth').extractRawText({path:temp})).value;
        else if (ext === '.pdf') text = (await require('pdf-parse')(fs.readFileSync(temp))).text;
        else text = fs.readFileSync(temp,'utf8');
        if (!text?.trim()) return res.json({code:400,message:'未能从文件中提取到文本内容'});
        res.json({code:200,data:{filename,text:text.slice(0,10000),length:text.length}});
    } catch {
        res.json({code:400,message:'文件解析失败'});
    } finally {
        if (temp) fs.unlink(temp,err => { if (err) console.error('解析临时文件清理失败'); });
    }
}
router.post('/upload',upload.single('file'),extractFile);
router.post('/upload-base64',extractFile);

// AI 生成摘要
router.post('/chat', require('../services/chat').stream);

router.post('/summarize', async (req, res) => {
    try {
        const { content } = req.body;
        if (typeof content !== 'string' || !content.trim()) return res.json({ code: 400, message: '内容不能为空' });
        const result = await invoke(req,'summarize',content);
        if (result.code) return res.status(result.code).json(result);
        if (result.success) {
            recordAIUsage(req.user.id, 'summarize');
            res.json({ code: 200, data: { summary: result.content } });
        } else {
            res.json({ code: 500, message: '处理失败' });
        }
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// AI 智能分类
router.post('/classify', async (req, res) => {
    try {
        const { content } = req.body;
        if (typeof content !== 'string' || !content.trim()) return res.json({ code: 400, message: '内容不能为空' });
        const result = await invoke(req,'classify',content);
        if (result.code) return res.status(result.code).json(result);
        if (result.success) {
            recordAIUsage(req.user.id, 'classify');
            res.json({ code: 200, data: { category: result.content.trim() } });
        } else {
            res.json({ code: 500, message: '处理失败' });
        }
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// AI 提取待办事项
router.post('/extract-todos', async (req, res) => {
    try {
        const { content } = req.body;
        if (typeof content !== 'string' || !content.trim()) return res.json({ code: 400, message: '内容不能为空' });
        const result = await invoke(req,'extractTodos',content);
        if (result.code) return res.status(result.code).json(result);
        if (result.success) {
            recordAIUsage(req.user.id, 'extract-todos');
            try {
                const cleaned = result.content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
                const todos = JSON.parse(cleaned);
                res.json({ code: 200, data: { todos } });
            } catch {
                res.json({ code: 200, data: { todos: [], raw: result.content } });
            }
        } else {
            res.json({ code: 500, message: '处理失败' });
        }
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// AI 智能日程规划
router.post('/plan-schedule', async (req, res) => {
    try {
        const { content } = req.body;
        if (typeof content !== 'string' || !content.trim()) return res.json({ code: 400, message: '内容不能为空' });
        const result = await invoke(req,'planSchedule',content);
        if (result.code) return res.status(result.code).json(result);
        if (result.success) {
            recordAIUsage(req.user.id, 'plan-schedule');
            try {
                const cleaned = result.content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
                const plans = JSON.parse(cleaned);
                res.json({ code: 200, data: { plans } });
            } catch {
                res.json({ code: 200, data: { plans: [], raw: result.content } });
            }
        } else {
            res.json({ code: 500, message: '处理失败' });
        }
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 从语音转写中抽取「日程操作」（仅建议）：支持 create / update / delete / complete
router.post('/extract-schedules', async (req, res) => {
    try {
        const { transcript } = req.body || {};
        const text = String(transcript || '').trim();
        if (!text) return res.json({ code: 400, message: 'transcript 不能为空' });



        const existing = db.prepare(`
            SELECT *
            FROM schedules
            WHERE user_id = ?
              AND status = 'pending'
              AND (
                start_time IS NULL
                OR start_time >= datetime('now', 'localtime', '-7 days')
              )
            ORDER BY COALESCE(start_time, datetime('now','localtime')) ASC
            LIMIT 50
        `).all(req.user.id);

        const result = await invoke(req,'processScheduleCommands',text, existing);
        if (result.code) return res.status(result.code).json(result);
        if (!result.success) return res.json({ code: 500, message: '处理失败' });

        recordAIUsage(req.user.id, 'extract-schedules');

        let ops = [];
        try {
            const cleaned = String(result.content || '')
                .replace(/```json\n?/g, '')
                .replace(/```\n?/g, '')
                .trim();
            ops = JSON.parse(cleaned);
            if (!Array.isArray(ops)) ops = [];
        } catch {
            return res.json({
                code: 200,
                data: { suggestions: [], raw: result.content }
            });
        }

        const suggestions = ops.slice(0,50).map(op => {
            const row = existing.find(item => item.id === op?.target_id);
            return { ...op, version: row ? require('../services/commands').hash(row) : null,
                before: row ? { title:row.title, start_time:row.start_time, end_time:row.end_time, remind_at:row.remind_at } : null };
        });
        res.json({code:200,data:{suggestions}});
    } catch {
        res.json({code:500,message:'提取失败'});
    }
});

// AI 生成思维导图
router.post('/mindmap', async (req, res) => {
    try {
        const { content } = req.body;
        if (typeof content !== 'string' || !content.trim()) return res.json({ code: 400, message: '内容不能为空' });
        const result = await invoke(req,'generateMindMap',content);
        if (result.code) return res.status(result.code).json(result);
        if (result.success) {
            recordAIUsage(req.user.id, 'mindmap');
            try {
                const cleaned = result.content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
                const mindmap = JSON.parse(cleaned);
                res.json({ code: 200, data: { mindmap } });
            } catch {
                res.json({ code: 200, data: { mindmap: null, raw: result.content } });
            }
        } else {
            res.json({ code: 500, message: '处理失败' });
        }
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// AI 生成知识图谱
router.post('/knowledge-graph', async (req, res) => {
    try {
        const notes = db.prepare('SELECT id, title, substr(content,1,200) content, category FROM notes WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 20').all(req.user.id);
        if (notes.length < 2) return res.json({ code: 400, message: '至少需要2篇笔记才能生成知识图谱' });
        const result = await invoke(req,'generateKnowledgeGraph',notes);
        if (result.code) return res.status(result.code).json(result);
        if (result.success) {
            recordAIUsage(req.user.id, 'knowledge-graph');
            try {
                const cleaned = result.content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
                const graph = JSON.parse(cleaned);
                res.json({ code: 200, data: { graph } });
            } catch {
                res.json({ code: 200, data: { graph: null, raw: result.content } });
            }
        } else {
            res.json({ code: 500, message: '处理失败' });
        }
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

// 获取待提醒日程
router.get('/reminders', (req, res) => {
    try {
        // 使用 SQLite 的 localtime，避免 JS toISOString() 与本地 DATETIME 比较导致时区偏差
        // 优先使用 remind_at（若为空则回退 start_time）
        // 允许最近 5 分钟内的记录，便于前端执行“已触发后续期”逻辑
        const upcoming = db.prepare(`
            SELECT
              *,
              COALESCE(remind_at, start_time) AS effective_time
            FROM schedules
            WHERE user_id = ?
              AND status = 'pending'
              AND COALESCE(remind_at, start_time) IS NOT NULL
              AND (CASE WHEN COALESCE(remind_at, start_time) LIKE '%Z'
                 THEN datetime(COALESCE(remind_at,start_time),'localtime')
                 ELSE datetime(COALESCE(remind_at,start_time)) END) >= datetime('now', 'localtime', '-5 minutes')
              AND (CASE WHEN COALESCE(remind_at, start_time) LIKE '%Z'
                 THEN datetime(COALESCE(remind_at,start_time),'localtime')
                 ELSE datetime(COALESCE(remind_at,start_time)) END) <= datetime('now', 'localtime', '+24 hours')
            ORDER BY effective_time ASC
        `).all(req.user.id);
        res.json({ code: 200, data: upcoming });
    } catch (e) {
        res.json({ code: 500, message: '处理失败' });
    }
});

module.exports = router;
