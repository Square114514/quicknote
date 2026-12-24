process.env.NODE_ENV = 'test';
/**
 * 附件新功能测试：上传、关联、预览鉴权、安全路径
 *
 * 黑盒：HTTP 接口输入输出（不依赖实现细节）。
 * 白盒：数据库记录、物理文件、路径解析与权限分支。
 *
 * 运行：cd backend && npm test -- tests/attachments.new-features.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { createServer } = require('node:http');

const db = require('../db');
const attachmentsRouter = require('../routes/attachments');
const { JWT_SECRET } = require('../middleware/auth');

const UPLOAD_DIR = require('../config').uploads;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/attachments', attachmentsRouter);
  return app;
}

function authHeader(userId, role = 'user') {
  const token = jwt.sign({ v: 0, id: userId, role }, JWT_SECRET);
  return { Authorization: `Bearer ${token}` };
}

async function requestJson(baseUrl, method, path, body, headers = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}

async function uploadTextFile(baseUrl, userId, fields = {}, content = 'attachment test content') {
  const form = new FormData();
  form.append('file', new Blob([content], { type: 'text/plain' }), 'sample.txt');
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) {
      form.append(key, String(value));
    }
  }
  const response = await fetch(`${baseUrl}/api/attachments/upload`, {
    method: 'POST',
    headers: authHeader(userId),
    body: form,
  });
  return response.json();
}

function insertNote(userId, title = '附件笔记') {
  const result = db.prepare(
    'INSERT INTO notes (user_id, title, content) VALUES (?, ?, ?)'
  ).run(userId, title, '正文');
  return Number(result.lastInsertRowid);
}

function cleanupAttachments(userId) {
  const rows = db.prepare('SELECT * FROM attachments WHERE user_id = ?').all(userId);
  for (const row of rows) {
    const rel = (row.file_path || '').replace(/^\/+/, '');
    const filePath = path.resolve(path.dirname(UPLOAD_DIR), rel);
    if (filePath.startsWith(UPLOAD_DIR) && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    if (row.thumbnail_path) {
      const thumbRel = row.thumbnail_path.replace(/^\/+/, '');
      const thumbPath = path.resolve(path.dirname(UPLOAD_DIR), thumbRel);
      if (thumbPath.startsWith(UPLOAD_DIR) && fs.existsSync(thumbPath)) {
        fs.unlinkSync(thumbPath);
      }
    }
    db.prepare('DELETE FROM attachments WHERE id = ?').run(row.id);
  }
  const userDir = path.join(UPLOAD_DIR, String(userId));
  if (fs.existsSync(userDir)) {
    fs.rmSync(userDir, { recursive: true, force: true });
  }
}

test('Attachments new features', async (t) => {
  const username = `att_feat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const otherUsername = `att_other_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const insertUser = db.prepare(
    'INSERT INTO users (username, password_hash, role, nickname) VALUES (?, ?, ?, ?)'
  );
  const userResult = insertUser.run(username, 'hash', 'user', 'Att Tester');
  const otherResult = insertUser.run(otherUsername, 'hash', 'user', 'Other');
  const userId = Number(userResult.lastInsertRowid);
  const otherUserId = Number(otherResult.lastInsertRowid);

  db.prepare('UPDATE users SET upload_enabled=1 WHERE id=?').run(userId);
  const app = buildApp();
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const cleanupNotes = (uid) => {
    const noteIds = db.prepare('SELECT id FROM notes WHERE user_id = ?').all(uid).map((r) => r.id);
    for (const nid of noteIds) {
      db.prepare('DELETE FROM note_versions WHERE note_id = ?').run(nid);
    }
    db.prepare('DELETE FROM notes WHERE user_id = ?').run(uid);
  };

  t.after(() => {
    cleanupAttachments(userId);
    cleanupAttachments(otherUserId);
    cleanupNotes(userId);
    cleanupNotes(otherUserId);
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(userId, otherUserId);
    server.close();
  });

  cleanupAttachments(userId);
  cleanupAttachments(otherUserId);
  cleanupNotes(userId);
  cleanupNotes(otherUserId);

  // ==================== 黑盒测试 ====================

  await t.test('[黑盒] 未登录上传应返回 401', async () => {
    const form = new FormData();
    form.append('file', new Blob(['x'], { type: 'text/plain' }), 'a.txt');
    const res = await fetch(`${baseUrl}/api/attachments/upload`, { method: 'POST', body: form });
    assert.equal(res.status, 401);
  });

  await t.test('[黑盒] 上传 txt 并返回格式化大小', async () => {
    cleanupAttachments(userId);
    const body = await uploadTextFile(baseUrl, userId, { description: '说明' });
    assert.equal(body.code, 200);
    assert.equal(body.data.category, 'text');
    assert.equal(body.data.original_name, 'sample.txt');
    assert.match(body.data.sizeFormatted, /B|KB|MB/);
    assert.equal(body.data.description, '说明');
  });

  await t.test('[黑盒] 关联到笔记后可按 noteId 查询', async () => {
    cleanupAttachments(userId);
    cleanupNotes(userId);
    const noteId = insertNote(userId);
    const uploaded = await uploadTextFile(baseUrl, userId);
    const attachmentId = uploaded.data.id;

    const linked = await requestJson(
      baseUrl,
      'PUT',
      `/api/attachments/${attachmentId}/link`,
      { noteId },
      authHeader(userId)
    );
    assert.equal(linked.body.code, 200);
    assert.equal(linked.body.data.note_id, noteId);

    const list = await requestJson(
      baseUrl,
      'GET',
      `/api/attachments/note/${noteId}`,
      null,
      authHeader(userId)
    );
    assert.equal(list.body.code, 200);
    assert.equal(list.body.data.length, 1);
    assert.equal(list.body.data[0].id, attachmentId);
  });

  await t.test('[黑盒] 临时附件列表与统计', async () => {
    cleanupAttachments(userId);
    await uploadTextFile(baseUrl, userId);

    const temp = await requestJson(baseUrl, 'GET', '/api/attachments/temp', null, authHeader(userId));
    assert.equal(temp.body.code, 200);
    assert.equal(temp.body.data.length, 1);
    assert.equal(temp.body.data[0].note_id, null);

    const stats = await requestJson(baseUrl, 'GET', '/api/attachments/stats', null, authHeader(userId));
    assert.equal(stats.body.code, 200);
    assert.ok(stats.body.data.total.count >= 1);
    assert.ok(stats.body.data.byCategory.some((s) => s.category === 'text'));
  });

  await t.test('[黑盒] 更新描述与删除附件', async () => {
    cleanupAttachments(userId);
    const uploaded = await uploadTextFile(baseUrl, userId);
    const attachmentId = uploaded.data.id;

    const updated = await requestJson(
      baseUrl,
      'PUT',
      `/api/attachments/${attachmentId}`,
      { description: '新描述' },
      authHeader(userId)
    );
    assert.equal(updated.body.code, 200);
    assert.equal(updated.body.data.description, '新描述');

    const deleted = await requestJson(
      baseUrl,
      'DELETE',
      `/api/attachments/${attachmentId}`,
      null,
      authHeader(userId)
    );
    assert.equal(deleted.body.code, 200);
    const row = db.prepare('SELECT id FROM attachments WHERE id = ?').get(attachmentId);
    assert.equal(row, undefined);
  });

  await t.test('[黑盒] 关联不存在的笔记应返回 404', async () => {
    cleanupAttachments(userId);
    const uploaded = await uploadTextFile(baseUrl, userId, { noteId: 999999 });
    assert.equal(uploaded.code, 404);
    assert.match(uploaded.message, /笔记/);
  });

  await t.test('[黑盒] 拒绝 query token，允许认证头下载', async () => {
    cleanupAttachments(userId);
    const uploaded = await uploadTextFile(baseUrl, userId, {}, 'preview-by-token');
    const attachmentId = uploaded.data.id;
    const token = jwt.sign({ v: 0, id: userId, role: 'user' }, JWT_SECRET);

    const res = await fetch(`${baseUrl}/api/attachments/file/${attachmentId}?token=${token}`);
    assert.equal(res.status, 401);
    const file = await fetch(`${baseUrl}/api/attachments/file/${attachmentId}`,{headers:authHeader(userId)});
    assert.match(file.headers.get('content-disposition'),/^attachment/);
    const text = await file.text();
    assert.equal(text, 'preview-by-token');
  });

  // ==================== 白盒测试 ====================

  await t.test('[白盒] 恶意 file_path 不应读取 uploads 目录外文件', async () => {
    cleanupAttachments(userId);
    const result = db.prepare(`
      INSERT INTO attachments (user_id, note_id, filename, original_name, file_path, file_size, mime_type, category)
      VALUES (?, NULL, 'evil.txt', 'evil.txt', ?, 10, 'text/plain', 'text')
    `).run(userId, '/uploads/../../../package.json');
    const evilId = result.lastInsertRowid;
    const token = jwt.sign({ v: 0, id: userId, role: 'user' }, JWT_SECRET);

    const res = await fetch(`${baseUrl}/api/attachments/file/${evilId}`,{headers:{Authorization:'Bearer '+token}});
    assert.equal(res.status, 404);

    db.prepare('DELETE FROM attachments WHERE id = ?').run(evilId);
  });

  await t.test('[白盒] 删除附件应同时移除磁盘文件', async () => {
    cleanupAttachments(userId);
    const uploaded = await uploadTextFile(baseUrl, userId);
    const attachmentId = uploaded.data.id;
    const row = db.prepare('SELECT file_path FROM attachments WHERE id = ?').get(attachmentId);
    const rel = row.file_path.replace(/^\/+/, '');
    const diskPath = path.resolve(path.dirname(UPLOAD_DIR), rel);
    assert.ok(fs.existsSync(diskPath));

    await requestJson(
      baseUrl,
      'DELETE',
      `/api/attachments/${attachmentId}`,
      null,
      authHeader(userId)
    );
    assert.equal(fs.existsSync(diskPath), false);
  });

  await t.test('[白盒] 越权用户无法删除或关联他人附件', async () => {
    cleanupAttachments(userId);
    cleanupAttachments(otherUserId);
    const uploaded = await uploadTextFile(baseUrl, userId);
    const attachmentId = uploaded.data.id;
    const otherNoteId = insertNote(otherUserId);

    const hijackLink = await requestJson(
      baseUrl,
      'PUT',
      `/api/attachments/${attachmentId}/link`,
      { noteId: otherNoteId },
      authHeader(otherUserId)
    );
    assert.equal(hijackLink.body.code, 404);

    const hijackDelete = await requestJson(
      baseUrl,
      'DELETE',
      `/api/attachments/${attachmentId}`,
      null,
      authHeader(otherUserId)
    );
    assert.equal(hijackDelete.body.code, 404);

    const still = db.prepare('SELECT id FROM attachments WHERE id = ?').get(attachmentId);
    assert.ok(still);
  });

  await t.test('[白盒] 批量关联仅更新当前用户附件', async () => {
    cleanupAttachments(userId);
    cleanupNotes(userId);
    const noteId = insertNote(userId);
    const a1 = await uploadTextFile(baseUrl, userId);
    const a2 = await uploadTextFile(baseUrl, userId);

    const batch = await requestJson(
      baseUrl,
      'PUT',
      '/api/attachments/link-batch',
      { noteId, attachmentIds: [a1.data.id, a2.data.id] },
      authHeader(userId)
    );
    assert.equal(batch.body.code, 200);
    assert.equal(batch.body.data.count, 2);

    const linked = db.prepare(
      'SELECT COUNT(*) as c FROM attachments WHERE user_id = ? AND note_id = ?'
    ).get(userId, noteId);
    assert.equal(linked.c, 2);
  });

  await t.test('[白盒] 不支持的扩展名应被 multer 过滤器拒绝', async () => {
    cleanupAttachments(userId);
    const tmpExe = path.join(os.tmpdir(), `qn-test-${Date.now()}.exe`);
    fs.writeFileSync(tmpExe, Buffer.from([0x4d, 0x5a]));
    try {
      const form = new FormData();
      form.append(
        'file',
        new Blob([fs.readFileSync(tmpExe)], { type: 'application/octet-stream' }),
        'bad.exe'
      );
      const response = await fetch(`${baseUrl}/api/attachments/upload`, {
        method: 'POST',
        headers: authHeader(userId),
        body: form,
      });
      const body = await response.json();
      assert.equal(body.code, 400);
      assert.match(body.message, /不支持|文件类型/i);
    } finally {
      if (fs.existsSync(tmpExe)) fs.unlinkSync(tmpExe);
    }
  });
});
