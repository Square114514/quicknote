//cd backend && node --test tests/ai.test.js
/**
 * AI 接口模块测试（白盒 + 黑盒）
 *
 * 白盒部分覆盖 6 条独立路径：鉴权、配额、参数校验、AI 解析兜底、日程过滤去重、主流程落库。
 * 黑盒部分按等价类划分：有效输入（总结/上传/配置）与无效输入（空文本/非法后缀/未登录）。
 *
 * 说明：
 * - 使用真实 Express 路由 + 测试数据库，AI 服务方法采用 stub，避免外部模型调用不稳定。
 * - 子测试须 await，且每个用例前清理用户数据，确保可重复执行、互不干扰。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const { createServer } = require('node:http');

const db = require('../db');
const aiRouter = require('../routes/ai');
const aiService = require('../services/aiService');
const { JWT_SECRET } = require('../middleware/auth');

const AI_FREE_LIMIT = 5;
const UPLOAD_DIR = path.resolve(__dirname, '../uploads');

// 备份原始 AI 服务方法，测试结束后还原
const originalAiService = {
  summarize: aiService.summarize,
  classify: aiService.classify,
  extractTodos: aiService.extractTodos,
  planSchedule: aiService.planSchedule,
  extractScheduleFromTranscript: aiService.extractScheduleFromTranscript,
  processScheduleCommands: aiService.processScheduleCommands,
  generateMindMap: aiService.generateMindMap,
  generateKnowledgeGraph: aiService.generateKnowledgeGraph,
};

function buildApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api/ai', aiRouter);
  return app;
}

function authHeader(userId, role = 'user') {
  const token = jwt.sign({ id: userId, role }, JWT_SECRET);
  return { Authorization: `Bearer ${token}` };
}

async function request(baseUrl, method, path, body, headers = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return response.json();
}

/** 清理 uploads 目录中的临时测试文件 */
function cleanUploadFiles() {
  if (fs.existsSync(UPLOAD_DIR)) {
    const files = fs.readdirSync(UPLOAD_DIR);
    files.forEach((file) => {
      const fullPath = path.join(UPLOAD_DIR, file);
      if (fs.statSync(fullPath).isFile()) fs.unlinkSync(fullPath);
    });
  }
}

test('AI接口模块 - 白盒+黑盒全量测试', async (t) => {
  const testUsername = `ai_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const insertUser = db.prepare(
    'INSERT INTO users (username, password_hash, role, nickname) VALUES (?, ?, ?, ?)'
  );
  const userResult = insertUser.run(testUsername, 'test_hash_123', 'user', 'AI测试用户');
  const testUserId = Number(userResult.lastInsertRowid);

  // 默认 stub：各子测试可按需覆盖
  aiService.summarize = async () => ({ success: true, content: '测试总结结果' });
  aiService.classify = async () => ({ success: true, content: '工作' });
  aiService.planSchedule = async () => ({ success: true, content: '非JSON原始数据' });
  aiService.processScheduleCommands = async () => ({
    success: true,
    content: JSON.stringify([
      { action: 'create', title: '晨会', start_time: '2099-01-01 09:00:00', confidence: 0.91 },
      { action: 'create', title: '低置信日程', start_time: '2099-01-10 10:00:00', confidence: 0.2 },
      { action: 'create', title: '', start_time: '2099-01-11 11:00:00', confidence: 0.9 },
    ]),
  });

  const app = buildApp();
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const cleanupUserData = () => {
    db.prepare('DELETE FROM ai_usage WHERE user_id = ?').run(testUserId);
    db.prepare('DELETE FROM schedules WHERE user_id = ?').run(testUserId);
    db.prepare('DELETE FROM user_settings WHERE user_id = ?').run(testUserId);
    db.prepare('DELETE FROM notes WHERE user_id = ?').run(testUserId);
  };

  t.after(() => {
    cleanupUserData();
    db.prepare('DELETE FROM users WHERE id = ?').run(testUserId);
    Object.assign(aiService, originalAiService);
    cleanUploadFiles();
    server.close();
  });

  cleanupUserData();
  cleanUploadFiles();

  // ========== 白盒测试：覆盖路由内部各分支路径 ==========

  // Path1：鉴权中间件拦截未登录请求
  await t.test('【白盒 Path1】无Token访问，鉴权拦截（返回401）', async () => {
    const res = await fetch(`${baseUrl}/api/ai/usage`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.code, 401);
  });

  // Path2：免费用户额度用尽后，checkQuota 应返回 403 + needUpgrade
  await t.test('【白盒 Path2】免费额度耗尽，接口拦截（返回403）', async () => {
    cleanupUserData();
    const insertUsage = db.prepare('INSERT INTO ai_usage (user_id, action) VALUES (?, ?)');
    for (let i = 0; i < AI_FREE_LIMIT; i += 1) {
      insertUsage.run(testUserId, 'summarize');
    }
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/classify',
      { content: '测试分类内容' },
      authHeader(testUserId)
    );
    assert.equal(body.code, 403);
    assert.equal(body.data.needUpgrade, true);
  });

  // Path3：必填参数 content 为空时，路由层参数校验返回 400
  await t.test('【白盒 Path3】入参为空，参数校验拦截（返回400）', async () => {
    cleanupUserData();
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/summarize',
      { content: '' },
      authHeader(testUserId)
    );
    assert.equal(body.code, 400);
  });

  // Path4：AI 返回非 JSON 时，plan-schedule 应回退 raw 而非抛错
  await t.test('【白盒 Path4】AI返回非JSON数据，兜底处理', async () => {
    cleanupUserData();
    aiService.planSchedule = async () => ({ success: true, content: '非JSON原始数据' });
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/plan-schedule',
      { content: '日程规划文本' },
      authHeader(testUserId)
    );
    assert.equal(body.code, 200);
    assert.deepEqual(body.data.plans, []);
    assert.equal(body.data.raw, '非JSON原始数据');
  });

  // Path5：低置信度/空标题跳过，相同日程二次请求应 dedup
  await t.test('【白盒 Path5】日程接口：低置信/重复数据过滤', async () => {
    cleanupUserData();
    aiService.processScheduleCommands = async () => ({
      success: true,
      content: JSON.stringify([
        { action: 'create', title: '晨会', start_time: '2099-01-01 09:00:00', confidence: 0.91 },
        { action: 'create', title: '低置信日程', start_time: '2099-01-10 10:00:00', confidence: 0.2 },
        { action: 'create', title: '', start_time: '2099-01-11 11:00:00', confidence: 0.9 },
      ]),
    });
    const firstReq = await request(
      baseUrl,
      'POST',
      '/api/ai/extract-schedules',
      { transcript: '明天召开晨会', note_id: '' },
      authHeader(testUserId)
    );
    assert.equal(firstReq.code, 200);
    assert.equal(firstReq.data.created.length, 1);
    assert.equal(firstReq.data.skipped.length, 2);

    const secondReq = await request(
      baseUrl,
      'POST',
      '/api/ai/extract-schedules',
      { transcript: '明天召开晨会', note_id: '' },
      authHeader(testUserId)
    );
    assert.equal(secondReq.code, 200);
    assert.equal(secondReq.data.created.length, 0);
    assert.ok(secondReq.data.skipped.some((item) => item.reason === 'dedup'));
  });

  // Path6：主流程成功返回结果，并写入 ai_usage 使用记录
  await t.test('【白盒 Path6】全流程正常执行（返回200+记录使用量）', async () => {
    cleanupUserData();
    aiService.summarize = async () => ({ success: true, content: '测试总结结果' });
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/summarize',
      { content: '正常测试文本' },
      authHeader(testUserId)
    );
    assert.equal(body.code, 200);
    assert.equal(body.data.summary, '测试总结结果');
    const usageCount = db.prepare('SELECT COUNT(*) as c FROM ai_usage WHERE user_id = ?').get(testUserId).c;
    assert.equal(usageCount, 1);
  });

  // ========== 黑盒测试：按等价类划分输入域 ==========

  // 有效等价类：合法文本应正常返回 200
  await t.test('【黑盒 有效等价类1】正常文本总结请求', async () => {
    cleanupUserData();
    aiService.summarize = async () => ({ success: true, content: '文本总结内容' });
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/summarize',
      { content: '软件工程测试知识点总结' },
      authHeader(testUserId)
    );
    assert.equal(body.code, 200);
  });

  // 有效等价类：.txt 后缀 + 合法 base64 应解析出原文
  await t.test('【黑盒 有效等价类2】合法TXT文件解析', async () => {
    cleanupUserData();
    const fileContent = '文件测试文本';
    const fileBase64 = Buffer.from(fileContent, 'utf-8').toString('base64');
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/upload-base64',
      { filename: 'test.txt', fileData: fileBase64 },
      authHeader(testUserId)
    );
    assert.equal(body.code, 200);
    assert.equal(body.data.text, fileContent);
  });

  // 有效等价类：PUT 写入后 GET 应读到相同配置
  await t.test('【黑盒 有效等价类3】AI配置读写功能', async () => {
    cleanupUserData();
    const putRes = await request(
      baseUrl,
      'PUT',
      '/api/ai/settings',
      { ai_provider: 'deepseek', ai_model: 'test-model' },
      authHeader(testUserId)
    );
    assert.equal(putRes.code, 200);

    const getRes = await request(baseUrl, 'GET', '/api/ai/settings', null, authHeader(testUserId));
    assert.equal(getRes.code, 200);
    assert.equal(getRes.data.ai_provider, 'deepseek');
    assert.equal(getRes.data.ai_model, 'test-model');
  });

  // 无效等价类：空 content 应被拒绝
  await t.test('【黑盒 无效等价类4】空文本请求拦截', async () => {
    cleanupUserData();
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/summarize',
      { content: '' },
      authHeader(testUserId)
    );
    assert.equal(body.code, 400);
  });

  // 无效等价类：不支持的后缀（.exe）应返回 400
  await t.test('【黑盒 无效等价类5】非法后缀文件拦截', async () => {
    cleanupUserData();
    const fileBase64 = Buffer.from('恶意程序内容', 'utf-8').toString('base64');
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/upload-base64',
      { filename: 'virus.exe', fileData: fileBase64 },
      authHeader(testUserId)
    );
    assert.equal(body.code, 400);
  });

  // 无效等价类：未携带 token 访问受保护接口应返回 401
  await t.test('【黑盒 无效等价类6】匿名越权访问拦截', async () => {
    const res = await fetch(`${baseUrl}/api/ai/settings`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.code, 401);
  });
});
