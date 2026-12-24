process.env.NODE_ENV = 'test';
/**
 * 笔记新功能测试：回收站、版本历史、置顶排序
 *
 * 黑盒：只通过 HTTP 入参/出参验证行为，不关心内部实现。
 * 白盒：结合数据库状态校验分支（自动快照阈值、版本号、trigger_type、软删除字段等）。
 *
 * 运行：cd backend && npm test -- tests/notes.new-features.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const { createServer } = require('node:http');

const db = require('../db');
const notesRouter = require('../routes/notes');
const { JWT_SECRET } = require('../middleware/auth');

const SNAPSHOT_CONTENT_THRESHOLD = 50;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/notes', notesRouter);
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

function insertNote(userId, fields = {}) {
  const result = db.prepare(
    'INSERT INTO notes (user_id, title, content, category, tags, is_pinned) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    userId,
    fields.title ?? '测试标题',
    fields.content ?? '初始正文',
    fields.category ?? '未分类',
    fields.tags ?? '',
    fields.is_pinned ? 1 : 0
  );
  return Number(result.lastInsertRowid);
}

test('Notes new features', async (t) => {
  const username = `note_feat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const otherUsername = `note_other_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const insertUser = db.prepare(
    'INSERT INTO users (username, password_hash, role, nickname) VALUES (?, ?, ?, ?)'
  );
  const userResult = insertUser.run(username, 'hash', 'user', 'Note Tester');
  const otherResult = insertUser.run(otherUsername, 'hash', 'user', 'Other');
  const userId = Number(userResult.lastInsertRowid);
  const otherUserId = Number(otherResult.lastInsertRowid);

  const app = buildApp();
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const cleanup = (uid) => {
    const noteIds = db.prepare('SELECT id FROM notes WHERE user_id = ?').all(uid).map((r) => r.id);
    for (const nid of noteIds) {
      db.prepare('DELETE FROM note_versions WHERE note_id = ?').run(nid);
    }
    db.prepare('DELETE FROM notes WHERE user_id = ?').run(uid);
    db.prepare('DELETE FROM deleted_notes_log WHERE user_id = ?').run(uid);
  };

  t.after(() => {
    cleanup(userId);
    cleanup(otherUserId);
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(userId, otherUserId);
    server.close();
  });

  cleanup(userId);
  cleanup(otherUserId);

  await t.test('跨标签页旧版本写入及快照均被拒绝', async () => {
    const path = '/api/notes/' + insertNote(userId);
    const send = (revision, content) => request(baseUrl, 'PUT', path, {revision, content, snapshot:true}, authHeader(userId));
    assert.equal((await send(0, '最新')).data.revision, 1);
    const stale = await send(0, '过期');
    assert.equal(stale.code, 409);
    assert.equal(stale.data.content, '最新');
    assert.equal((await request(baseUrl,'POST',path+'/versions',{revision:0},authHeader(userId))).code,409);
    assert.equal((await request(baseUrl,'GET',path+'/versions',null,authHeader(userId))).data.length,1);
  });

  await t.test('摘要列表分页、全文兼容和按用户统计', async () => {
    cleanup(userId);
    insertNote(otherUserId);
    for (let i=0; i<4; i++) insertNote(userId,{content:'字'.repeat(100)});
    const get = query => request(baseUrl,'GET','/api/notes'+query,null,authHeader(userId));
    const first = await get('?limit=3&view=brief');
    assert.equal(first.data.length,3);
    assert.equal(first.data[0].content.length,80);
    assert.equal(first.hasMore,true);
    const second = await get('?limit=3&offset=3');
    assert.equal(second.data.length,1);
    assert.equal(second.data[0].content.length,100);
    assert.equal((await get('/stats')).data.notes,4);
    assert.equal((await get('?limit=-1')).code,400);
    cleanup(userId);
  });

  // ==================== 黑盒测试 ====================

  await t.test('[黑盒] 未登录应返回 401', async () => {
    const res = await fetch(`${baseUrl}/api/notes`);
    assert.equal(res.status, 401);
  });

  await t.test('[黑盒] 软删除后列表不可见，回收站可见', async () => {
    cleanup(userId);
    const created = await request(
      baseUrl,
      'POST',
      '/api/notes',
      { title: '待删笔记', content: '正文' },
      authHeader(userId)
    );
    assert.equal(created.code, 200);
    const noteId = created.data.id;

    const del = await request(baseUrl, 'DELETE', `/api/notes/${noteId}`, null, authHeader(userId));
    assert.equal(del.code, 200);
    assert.match(del.message, /回收站/);

    const list = await request(baseUrl, 'GET', '/api/notes', null, authHeader(userId));
    assert.equal(list.code, 200);
    assert.equal(list.data.length, 0);

    const trash = await request(baseUrl, 'GET', '/api/notes/trash/list', null, authHeader(userId));
    assert.equal(trash.code, 200);
    assert.equal(trash.data.length, 1);
    assert.equal(trash.data[0].title, '待删笔记');
    assert.ok(trash.data[0].days_in_trash >= 0);
  });

  await t.test('[黑盒] 回收站恢复与彻底删除', async () => {
    cleanup(userId);
    const noteId = insertNote(userId, { title: '回收站条目' });
    db.prepare('UPDATE notes SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?').run(noteId);

    const restored = await request(
      baseUrl,
      'PUT',
      `/api/notes/trash/${noteId}/restore`,
      null,
      authHeader(userId)
    );
    assert.equal(restored.code, 200);
    assert.equal(restored.data.deleted_at, null);

    db.prepare('UPDATE notes SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?').run(noteId);
    const purge = await request(
      baseUrl,
      'DELETE',
      `/api/notes/trash/${noteId}`,
      null,
      authHeader(userId)
    );
    assert.equal(purge.code, 200);
    const row = db.prepare('SELECT id FROM notes WHERE id = ?').get(noteId);
    assert.equal(row, undefined);
  });

  await t.test('[黑盒] 清空回收站', async () => {
    cleanup(userId);
    const id1 = insertNote(userId, { title: 'a' });
    const id2 = insertNote(userId, { title: 'b' });
    db.prepare('UPDATE notes SET deleted_at = CURRENT_TIMESTAMP WHERE id IN (?, ?)').run(id1, id2);

    const empty = await request(
      baseUrl,
      'DELETE',
      '/api/notes/trash/empty/all',
      null,
      authHeader(userId)
    );
    assert.equal(empty.code, 200);
    assert.match(empty.message, /2/);

    const trash = await request(baseUrl, 'GET', '/api/notes/trash/list', null, authHeader(userId));
    assert.equal(trash.data.length, 0);
  });

  await t.test('[黑盒] 版本历史接口：列表与手动保存', async () => {
    cleanup(userId);
    const noteId = insertNote(userId, { title: '版本笔记', content: 'v0' });

    const empty = await request(
      baseUrl,
      'GET',
      `/api/notes/${noteId}/versions`,
      null,
      authHeader(userId)
    );
    assert.equal(empty.code, 200);
    assert.equal(empty.data.length, 0);

    const saved = await request(
      baseUrl,
      'POST',
      `/api/notes/${noteId}/versions`,
      { trigger_type: 'manual' },
      authHeader(userId)
    );
    assert.equal(saved.code, 200);
    assert.equal(saved.data.version_number, 1);
    assert.equal(saved.data.trigger_type, 'manual');

    const list = await request(
      baseUrl,
      'GET',
      `/api/notes/${noteId}/versions`,
      null,
      authHeader(userId)
    );
    assert.equal(list.data.length, 1);
  });

  await t.test('[黑盒] 置顶笔记应排在列表前面', async () => {
    cleanup(userId);
    const normalId = insertNote(userId, { title: '普通', is_pinned: 0 });
    const pinnedId = insertNote(userId, { title: '置顶', is_pinned: 0 });
    await request(
      baseUrl,
      'PUT',
      `/api/notes/${pinnedId}`,
      { is_pinned: true },
      authHeader(userId)
    );
    db.prepare("UPDATE notes SET updated_at = datetime('now', '-1 hour') WHERE id = ?").run(normalId);

    const list = await request(baseUrl, 'GET', '/api/notes', null, authHeader(userId));
    assert.equal(list.data[0].id, pinnedId);
    assert.equal(list.data[0].is_pinned, 1);
  });

  await t.test('[黑盒] 搜索应转义 LIKE 通配符', async () => {
    cleanup(userId);
    insertNote(userId, { title: '100%完成', content: 'x' });
    insertNote(userId, { title: '无关', content: 'x' });

    const found = await request(
      baseUrl,
      'GET',
      '/api/notes?search=100%25',
      null,
      authHeader(userId)
    );
    assert.equal(found.data.length, 1);
    assert.equal(found.data[0].title, '100%完成');
  });

  await t.test('[黑盒] 越权用户无法操作他人回收站/版本', async () => {
    cleanup(userId);
    cleanup(otherUserId);
    const noteId = insertNote(userId, { title: '私有' });
    db.prepare('UPDATE notes SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?').run(noteId);

    const hijackRestore = await request(
      baseUrl,
      'PUT',
      `/api/notes/trash/${noteId}/restore`,
      null,
      authHeader(otherUserId)
    );
    assert.equal(hijackRestore.code, 404);

    const hijackVersions = await request(
      baseUrl,
      'GET',
      `/api/notes/${noteId}/versions`,
      null,
      authHeader(otherUserId)
    );
    assert.equal(hijackVersions.code, 404);
  });

  // ==================== 白盒测试 ====================

  await t.test('[白盒] 正文变更未超过阈值且无元数据变更时不应自动快照', async () => {
    cleanup(userId);
    const base = 'x'.repeat(60);
    const noteId = insertNote(userId, { title: '阈值', content: base });

    const smallPatch = await request(
      baseUrl,
      'PUT',
      `/api/notes/${noteId}`,
      { content: base + 'abc' },
      authHeader(userId)
    );
    assert.equal(smallPatch.code, 200);

    const versions = db.prepare(
      'SELECT * FROM note_versions WHERE note_id = ? ORDER BY version_number'
    ).all(noteId);
    assert.equal(versions.length, 0);
  });

  await t.test('[白盒] 正文变更超过阈值应写入 auto_update 版本', async () => {
    cleanup(userId);
    const base = 'a'.repeat(SNAPSHOT_CONTENT_THRESHOLD);
    const noteId = insertNote(userId, { title: '大改', content: base });

    const bigPatch = await request(
      baseUrl,
      'PUT',
      `/api/notes/${noteId}`,
      { content: base + 'b'.repeat(SNAPSHOT_CONTENT_THRESHOLD + 1) },
      authHeader(userId)
    );
    assert.equal(bigPatch.code, 200);

    const versions = db.prepare(
      'SELECT trigger_type, version_number FROM note_versions WHERE note_id = ?'
    ).all(noteId);
    assert.equal(versions.length, 1);
    assert.equal(versions[0].trigger_type, 'auto_update');
    assert.equal(versions[0].version_number, 1);
  });

  await t.test('[白盒] 仅修改标题也应触发自动快照', async () => {
    cleanup(userId);
    const noteId = insertNote(userId, { title: '原标题', content: '稳定正文' });

    await request(
      baseUrl,
      'PUT',
      `/api/notes/${noteId}`,
      { title: '新标题' },
      authHeader(userId)
    );

    const version = db.prepare(
      'SELECT title, trigger_type FROM note_versions WHERE note_id = ?'
    ).get(noteId);
    assert.ok(version);
    assert.equal(version.title, '新标题');
    assert.equal(version.trigger_type, 'auto_update');
  });

  await t.test('[白盒] 软删除前应强制写入 before_delete 版本', async () => {
    cleanup(userId);
    const noteId = insertNote(userId, { title: '删除前', content: '保留快照' });

    await request(baseUrl, 'DELETE', `/api/notes/${noteId}`, null, authHeader(userId));

    const version = db.prepare(
      'SELECT trigger_type, title FROM note_versions WHERE note_id = ?'
    ).get(noteId);
    assert.ok(version);
    assert.equal(version.trigger_type, 'before_delete');
    assert.equal(version.title, '删除前');

    const note = db.prepare('SELECT deleted_at FROM notes WHERE id = ?').get(noteId);
    assert.ok(note.deleted_at);

    const logCount = db.prepare(
      'SELECT COUNT(*) as c FROM deleted_notes_log WHERE user_id = ?'
    ).get(userId).c;
    assert.ok(logCount >= 1);
  });

  await t.test('[白盒] 手动保存版本应递增 version_number', async () => {
    cleanup(userId);
    const noteId = insertNote(userId, { title: '手动', content: 'c1' });

    await request(
      baseUrl,
      'POST',
      `/api/notes/${noteId}/versions`,
      { trigger_type: 'manual' },
      authHeader(userId)
    );
    await request(
      baseUrl,
      'POST',
      `/api/notes/${noteId}/versions`,
      { trigger_type: 'manual' },
      authHeader(userId)
    );

    const maxVer = db.prepare(
      'SELECT MAX(version_number) as m FROM note_versions WHERE note_id = ?'
    ).get(noteId);
    assert.equal(maxVer.m, 2);
  });

  await t.test('[白盒] 相同内容重复自动更新不应产生重复版本', async () => {
    cleanup(userId);
    const noteId = insertNote(userId, { title: '去重', content: 'a'.repeat(100) });

    const payload = { content: 'b'.repeat(200) };
    await request(baseUrl, 'PUT', `/api/notes/${noteId}`, payload, authHeader(userId));
    const countAfterFirst = db.prepare(
      'SELECT COUNT(*) as c FROM note_versions WHERE note_id = ?'
    ).get(noteId).c;
    assert.equal(countAfterFirst, 1);

    await request(baseUrl, 'PUT', `/api/notes/${noteId}`, payload, authHeader(userId));
    const countAfterSecond = db.prepare(
      'SELECT COUNT(*) as c FROM note_versions WHERE note_id = ?'
    ).get(noteId).c;
    assert.equal(countAfterSecond, 1);
  });
});
