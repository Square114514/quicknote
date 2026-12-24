process.env.NODE_ENV = 'test';
/**
 * 日程路由接口测试（白盒 / 集成）
 *
 * 覆盖：鉴权、CRUD、重复规则校验、按日期筛选、越权访问
 *
 * 运行：cd backend && npm test -- tests/schedules.routes.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const { createServer } = require('node:http');

const db = require('../db');
const schedulesRouter = require('../routes/schedules');
const { JWT_SECRET } = require('../middleware/auth');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/schedules', schedulesRouter);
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

test('Schedules routes should work as expected', async (t) => {
  const username = `sched_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const otherUsername = `sched_other_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const insertUser = db.prepare(
    'INSERT INTO users (username, password_hash, role, nickname) VALUES (?, ?, ?, ?)'
  );
  const userResult = insertUser.run(username, 'hash', 'user', 'Sched Tester');
  const otherResult = insertUser.run(otherUsername, 'hash', 'user', 'Other');
  const userId = Number(userResult.lastInsertRowid);
  const otherUserId = Number(otherResult.lastInsertRowid);

  const app = buildApp();
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const cleanup = (uid) => {
    db.prepare('DELETE FROM schedules WHERE user_id = ?').run(uid);
  };

  t.after(() => {
    cleanup(userId);
    cleanup(otherUserId);
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(userId, otherUserId);
    server.close();
  });

  cleanup(userId);
  cleanup(otherUserId);

  await t.test('草案整批回滚，重复确认只写一次，撤销校验用户和版本', async () => {
    const create = {action:'create',title:'晨会',start_time:'2027-01-01 08:00',confidence:0.9};
    const send = (operations, key='schedule-key-001', user=userId, action='confirm') =>
      request(baseUrl,'POST','/api/schedules/'+action,{timezone:'Asia/Shanghai',operations},
        {...authHeader(user),'Idempotency-Key':key});
    const rows = () => db.prepare('SELECT * FROM schedules WHERE user_id=?').all(userId);
    assert.equal((await send([create,{...create,start_time:'2027-02-30 09:00'}])).code,409);
    assert.equal(rows().length,0);
    const pair = await Promise.all([send([create]),send([create])]);
    assert.deepEqual(pair.map(x=>x.data.count),[1,1]);
    assert.equal(rows().length,1);
    const [row] = rows();
    const del = {action:'delete',target_id:row.id,version:require('../services/commands').hash(row),confidence:1};
    assert.equal((await send([del],'schedule-key-002')).code,409);
    del.confirmDelete = true;
    assert.equal((await send([del],'schedule-key-002',otherUserId)).code,409);
    assert.equal((await send([del],'schedule-key-002')).code,200);
    assert.equal(rows().length,0);
    assert.equal((await send([],'schedule-key-002',userId,'undo')).code,200);
    assert.deepEqual(rows(),[row]);
    db.prepare("UPDATE schedules SET title='已变更' WHERE id=?").run(row.id);
    assert.equal((await send([del],'schedule-key-003')).code,409);
    assert.equal((await send([],'schedule-key-001',userId,'undo')).code,409);
  });

  await t.test('should reject unauthenticated requests', async () => {
    const res = await fetch(`${baseUrl}/api/schedules`);
    assert.equal(res.status, 401);
  });

  await t.test('POST / should validate title and create schedule', async () => {
    cleanup(userId);
    const missing = await request(baseUrl, 'POST', '/api/schedules', { title: '' }, authHeader(userId));
    assert.equal(missing.code, 400);

    const created = await request(
      baseUrl,
      'POST',
      '/api/schedules',
      {
        title: '团队会议',
        description: '讨论进度',
        start_time: '2099-06-01 10:00:00',
        remind_at: '2099-06-01 09:50:00',
        repeat_type: 'weekly',
        repeat_weekday: 1,
        source: 'manual',
      },
      authHeader(userId)
    );
    assert.equal(created.code, 200);
    assert.equal(created.data.title, '团队会议');
    assert.equal(created.data.repeat_type, 'weekly');
    assert.equal(created.data.repeat_weekday, 1);
    assert.equal(created.data.status, 'pending');
  });

  await t.test('POST /batch should create multiple schedules', async () => {
    cleanup(userId);
    const body = await request(
      baseUrl,
      'POST',
      '/api/schedules/batch',
      {
        items: [
          { title: '晨跑', start_time: '2099-11-01 08:00', remind_at: '2099-11-01 07:30', repeat_type: 'none' },
          { title: '晨跑', start_time: '2099-11-02 08:00', remind_at: '2099-11-02 07:30', repeat_type: 'none' },
        ],
      },
      authHeader(userId)
    );
    assert.equal(body.code, 200);
    assert.equal(body.data.count, 2);
    assert.equal(body.data.created.length, 2);
    const rows = db.prepare('SELECT COUNT(*) as c FROM schedules WHERE user_id = ?').get(userId);
    assert.equal(rows.c, 2);
  });

  await t.test('POST /batch should reject empty items', async () => {
    cleanup(userId);
    const body = await request(
      baseUrl,
      'POST',
      '/api/schedules/batch',
      { items: [] },
      authHeader(userId)
    );
    assert.equal(body.code, 400);
  });

  await t.test('POST /batch should reject over limit', async () => {
    cleanup(userId);
    const items = Array.from({ length: 101 }, (_, i) => ({
      title: `item-${i}`,
      start_time: '2099-12-01 09:00',
      repeat_type: 'none',
    }));
    const body = await request(
      baseUrl,
      'POST',
      '/api/schedules/batch',
      { items },
      authHeader(userId)
    );
    assert.equal(body.code, 400);
    assert.match(body.message, /100/);
  });

  await t.test('POST / should reject invalid weekly repeat weekday', async () => {
    cleanup(userId);
    const bad = await request(
      baseUrl,
      'POST',
      '/api/schedules',
      { title: '错误重复', repeat_type: 'weekly', repeat_weekday: 9 },
      authHeader(userId)
    );
    assert.equal(bad.code, 400);
    assert.match(bad.message, /星期/);
  });

  await t.test('GET / should filter by status and date', async () => {
    cleanup(userId);
    db.prepare(
      `INSERT INTO schedules (user_id, title, start_time, status, source)
       VALUES (?, '待办A', '2099-07-01 09:00:00', 'pending', 'manual')`
    ).run(userId);
    db.prepare(
      `INSERT INTO schedules (user_id, title, start_time, status, source)
       VALUES (?, '已完成B', '2099-07-01 14:00:00', 'done', 'manual')`
    ).run(userId);
    db.prepare(
      `INSERT INTO schedules (user_id, title, start_time, status, source)
       VALUES (?, '其他日', '2099-07-02 09:00:00', 'pending', 'manual')`
    ).run(userId);

    const all = await request(baseUrl, 'GET', '/api/schedules', null, authHeader(userId));
    assert.equal(all.code, 200);
    assert.equal(all.data.length, 3);

    const pending = await request(
      baseUrl,
      'GET',
      '/api/schedules?status=pending',
      null,
      authHeader(userId)
    );
    assert.equal(pending.data.length, 2);

    const byDate = await request(
      baseUrl,
      'GET',
      '/api/schedules?date=2099-07-01',
      null,
      authHeader(userId)
    );
    assert.equal(byDate.data.length, 2);
    assert.ok(byDate.data.every((s) => s.start_time.startsWith('2099-07-01')));
  });

  await t.test('PUT /:id should update fields and return 404 for missing', async () => {
    cleanup(userId);
    const insert = db.prepare(
      `INSERT INTO schedules (user_id, title, start_time, status, source)
       VALUES (?, '原名称', '2099-08-01 10:00:00', 'pending', 'manual')`
    ).run(userId);
    const id = insert.lastInsertRowid;

    const updated = await request(
      baseUrl,
      'PUT',
      `/api/schedules/${id}`,
      { title: '新名称', start_time: '2099-08-01 15:00:00', status: 'done' },
      authHeader(userId)
    );
    assert.equal(updated.code, 200);
    assert.equal(updated.data.title, '新名称');
    assert.equal(updated.data.status, 'done');

    const missing = await request(
      baseUrl,
      'PUT',
      '/api/schedules/999999',
      { title: '不存在' },
      authHeader(userId)
    );
    assert.equal(missing.code, 404);
  });

  await t.test('DELETE /:id should remove schedule', async () => {
    cleanup(userId);
    const insert = db.prepare(
      `INSERT INTO schedules (user_id, title, start_time, status, source)
       VALUES (?, '待删除', '2099-09-01 10:00:00', 'pending', 'manual')`
    ).run(userId);
    const id = insert.lastInsertRowid;

    const del = await request(baseUrl, 'DELETE', `/api/schedules/${id}`, null, authHeader(userId));
    assert.equal(del.code, 200);

    const row = db.prepare('SELECT id FROM schedules WHERE id = ?').get(id);
    assert.equal(row, undefined);
  });

  await t.test('should not allow cross-user access', async () => {
    cleanup(userId);
    cleanup(otherUserId);
    const insert = db.prepare(
      `INSERT INTO schedules (user_id, title, start_time, status, source)
       VALUES (?, '用户A的日程', '2099-10-01 10:00:00', 'pending', 'manual')`
    ).run(userId);
    const id = insert.lastInsertRowid;

    const hijack = await request(
      baseUrl,
      'PUT',
      `/api/schedules/${id}`,
      { title: '越权修改' },
      authHeader(otherUserId)
    );
    assert.equal(hijack.code, 404);

    const still = db.prepare('SELECT title FROM schedules WHERE id = ?').get(id);
    assert.equal(still.title, '用户A的日程');
  });
});
