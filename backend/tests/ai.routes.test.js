process.env.NODE_ENV = 'test';
// 使用独立数据库和模拟模型验证授权、额度、建议输出及上传解析。
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const { createServer } = require('node:http');

const db = require('../db');
const aiRouter = require('../routes/ai');
const aiService = require('../services/aiService');
const { JWT_SECRET } = require('../middleware/auth');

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
  const token = jwt.sign({ v: 0, id: userId, role }, JWT_SECRET);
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

test('AI routes should work as expected', async (t) => {
  const username = `ai_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const insertUser = db
    .prepare('INSERT INTO users (username, password_hash, role, nickname) VALUES (?, ?, ?, ?)');
  const userResult = insertUser.run(username, 'hash_for_test', 'user', 'AI Tester');
  const userId = Number(userResult.lastInsertRowid);

  aiService.summarize = async () => ({ success: true, content: 'summary content' });
  aiService.classify = async () => ({ success: true, content: '工作' });
  aiService.extractTodos = async () => ({
    success: true,
    content: '```json\n["todo-a","todo-b"]\n```',
  });
  aiService.planSchedule = async () => ({ success: true, content: 'not-json' });
  aiService.processScheduleCommands = async () => ({
    success: true,
    content: JSON.stringify([
      { action: 'create', title: '晨会', start_time: '2099-01-01 09:00:00', confidence: 0.91 },
      { action: 'create', title: '低置信', start_time: '2099-01-01 10:00:00', confidence: 0.2 },
      { action: 'create', title: '', start_time: '2099-01-01 11:00:00', confidence: 0.9 },
    ]),
  });
  aiService.generateMindMap = async () => ({ success: true, content: 'bad-json' });
  aiService.generateKnowledgeGraph = async () => ({
    success: true,
    content: JSON.stringify({ nodes: [{ id: 'n1' }], edges: [] }),
  });

  Object.assign(require('../config').ai,{enabled:true,key:'mock',day:100,month:100,rate:30});
  db.prepare('UPDATE users SET ai_enabled=1,upload_enabled=1 WHERE id=?').run(userId);
  const app = buildApp();
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const cleanupUserData = () => {
    db.prepare('DELETE FROM cost_log').run();
    db.prepare('DELETE FROM ai_usage WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM schedules WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM user_settings WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM notes WHERE user_id = ?').run(userId);
  };

  t.after(() => {
    cleanupUserData();
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    Object.assign(aiService, originalAiService);
    server.close();
  });

  cleanupUserData();

  // 鉴权校验：未携带 token 时应返回 401。
  await t.test('auth middleware should reject missing token', async () => {
    const res = await fetch(`${baseUrl}/api/ai/usage`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.code, 401);
  });

  // 配额查询：授权用户每日默认额度为 10 次。
  await t.test('GET /usage should return daily quota', async () => {
    const body = await request(baseUrl, 'GET', '/api/ai/usage', null, authHeader(userId));
    assert.equal(body.code, 200);
    assert.equal(body.data.used, 0);
    assert.equal(body.data.limit, 10);
    assert.equal(body.data.role, 'user');
  });

  // 参数校验：总结接口 content 为空时返回 400。
  await t.test('POST /summarize should validate empty content', async () => {
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/summarize',
      { content: '' },
      authHeader(userId)
    );
    assert.equal(body.code, 400);
  });

  // 正常链路：总结成功返回结果，并写入 ai_usage 使用记录。
  await t.test('POST /summarize should succeed and record usage', async () => {
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/summarize',
      { content: '要总结的内容' },
      authHeader(userId)
    );
    assert.equal(body.code, 200);
    assert.equal(body.data.summary, 'summary content');
    const usage = db.prepare('SELECT COUNT(*) as c FROM ai_usage WHERE user_id = ?').get(userId).c;
    assert.equal(usage, 1);
  });

  await t.test('daily budget blocks calls', async () => {
    cleanupUserData();
    for (let i=0;i<10;i++) require('../costs').reserve(require('../middleware/auth').find.get(userId),'ai',String(i)).finish(true);
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/classify',
      { content: '分类内容' },
      authHeader(userId)
    );
    assert.equal(body.code, 402);
  });

  // extract-todos：校验对 ```json 包裹字符串的清洗与 JSON 解析。
  await t.test('POST /extract-todos should parse JSON markdown blocks', async () => {
    cleanupUserData();
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/extract-todos',
      { content: '待办' },
      authHeader(userId)
    );
    assert.equal(body.code, 200);
    assert.deepEqual(body.data.todos, ['todo-a', 'todo-b']);
  });

  // plan-schedule：当 AI 返回非 JSON 时应回退 raw，避免接口报错。
  await t.test('POST /plan-schedule should fallback to raw when JSON parse fails', async () => {
    cleanupUserData();
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/plan-schedule',
      { content: '计划内容' },
      authHeader(userId)
    );
    assert.equal(body.code, 200);
    assert.deepEqual(body.data.plans, []);
    assert.equal(body.data.raw, 'not-json');
  });

  // extract-schedules：转写文本为空时应直接返回 400。
  await t.test('POST /extract-schedules should validate transcript', async () => {
    cleanupUserData();
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/extract-schedules',
      { transcript: '' },
      authHeader(userId)
    );
    assert.equal(body.code, 400);
  });

  await t.test('schedule suggestions never create rows', async () => {
    cleanupUserData();
    const body = await request(baseUrl,'POST','/api/ai/extract-schedules',{transcript:'晨会'},authHeader(userId));
    assert.equal(body.data.suggestions[0].title,'晨会');
    assert.equal(db.prepare('SELECT count(*) n FROM schedules').get().n,0);
  });

  // extract-schedules：模型返回操作也不能修改日程。
  await t.test('POST /extract-schedules must not execute CRUD operations', async () => {
    cleanupUserData();
    const insert = db.prepare(
      `INSERT INTO schedules (user_id, title, start_time, status, source)
       VALUES (?, ?, ?, 'pending', 'manual')`
    );
    const id1 = insert.run(userId, '会议', '2099-01-01 10:00:00').lastInsertRowid;
    const id2 = insert.run(userId, '跑步', '2099-01-02 14:00:00').lastInsertRowid;
    const id3 = insert.run(userId, '作业', '2099-01-03 09:00:00').lastInsertRowid;

    const prevStub = aiService.processScheduleCommands;
    aiService.processScheduleCommands = async () => ({
      success: true,
      content: JSON.stringify([
        { action: 'create', title: '健身', start_time: '2099-01-04 19:00', confidence: 0.9 },
        { action: 'update', target_id: id1, start_time: '2099-01-01 15:00', confidence: 0.9 },
        { action: 'delete', target_id: id2, confidence: 0.9 },
        { action: 'complete', target_id: id3, confidence: 0.9 },
        { action: 'update', target_id: 99999, confidence: 0.9 },
      ]),
    });

    try {
      const body = await request(
        baseUrl,
        'POST',
        '/api/ai/extract-schedules',
        { transcript: '改会议、取消跑步、完成作业、晚上健身', note_id: '' },
        authHeader(userId)
      );
      assert.equal(body.code, 200);
      assert.equal(body.data.suggestions.length,5);
      assert.deepEqual(db.prepare('SELECT id FROM schedules WHERE status=? ORDER BY id').all('pending').map(row=>row.id),[id1,id2,id3]);
    } finally {
      aiService.processScheduleCommands = prevStub;
    }
  });

  // mindmap：非 JSON 返回时应提供 raw 兜底。
  await t.test('POST /mindmap should fallback to raw when JSON parse fails', async () => {
    cleanupUserData();
    const body = await request(
      baseUrl,
      'POST',
      '/api/ai/mindmap',
      { content: '思维导图内容' },
      authHeader(userId)
    );
    assert.equal(body.code, 200);
    assert.equal(body.data.mindmap, null);
    assert.equal(body.data.raw, 'bad-json');
  });

  // knowledge-graph：少于 2 条笔记应拦截；满足条件后可正常返回图谱。
  await t.test('POST /knowledge-graph should require at least two notes', async () => {
    cleanupUserData();
    const tooFew = await request(
      baseUrl,
      'POST',
      '/api/ai/knowledge-graph',
      {},
      authHeader(userId)
    );
    assert.equal(tooFew.code, 400);

    const insertNote = db.prepare('INSERT INTO notes (user_id, title, content, category) VALUES (?, ?, ?, ?)');
    insertNote.run(userId, 'n1', 'c1', '未分类');
    insertNote.run(userId, 'n2', 'c2', '未分类');

    const ok = await request(baseUrl, 'POST', '/api/ai/knowledge-graph', {}, authHeader(userId));
    assert.equal(ok.code, 200);
    assert.deepEqual(ok.data.graph.nodes, [{ id: 'n1' }]);
  });

  await t.test('settings cannot expose or override provider', async () => {
    const headers = authHeader(userId);
    const write = await request(baseUrl,'PUT','/api/ai/settings',{ai_base_url:'https://invalid.example'},headers);
    assert.equal(write.code,403);
    const read = await request(baseUrl,'GET','/api/ai/settings',null,headers);
    assert.deepEqual(read.data,{configured:true});
  });

  // reminders：仅返回未来 24 小时内、状态为 pending 的提醒项。
  await t.test('GET /reminders should return pending reminders in next 24h', async () => {
    cleanupUserData();
    db.prepare(
      `INSERT INTO schedules (user_id, title, start_time, remind_at, status, source)
       VALUES (?, ?, datetime('now', 'localtime', '+2 hours'), datetime('now', 'localtime', '+1 hours'), 'pending', 'manual')`
    ).run(userId, 'soon');
    db.prepare(
      `INSERT INTO schedules (user_id, title, start_time, remind_at, status, source)
       VALUES (?, ?, datetime('now', 'localtime', '+2 hours'), datetime('now', 'localtime', '+1 hours'), 'done', 'manual')`
    ).run(userId, 'done-item');

    const body = await request(baseUrl, 'GET', '/api/ai/reminders', null, authHeader(userId));
    assert.equal(body.code, 200);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].title, 'soon');
  });

  // upload-base64：验证 txt 提取成功，以及非法扩展名被拒绝。
  await t.test('POST /upload-base64 should parse txt and reject bad extension', async () => {
    cleanupUserData();
    const fileData = Buffer.from('hello quicknote', 'utf-8').toString('base64');
    const ok = await request(
      baseUrl,
      'POST',
      '/api/ai/upload-base64',
      { filename: 'a.txt', fileData },
      authHeader(userId)
    );
    assert.equal(ok.code, 200);
    assert.equal(ok.data.text, 'hello quicknote');

    const bad = await request(
      baseUrl,
      'POST',
      '/api/ai/upload-base64',
      { filename: 'a.exe', fileData },
      authHeader(userId)
    );
    assert.equal(bad.code, 400);
  });
});
