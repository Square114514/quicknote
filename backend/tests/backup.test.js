process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db');
const restore = require('../backup');

test('预览不写入，保留回收站，兼容旧版，去重并在非法行时整批回滚', () => {
    const owner = db.prepare("INSERT INTO users(username,password_hash) VALUES ('fixture','-')").run().lastInsertRowid;
    const row = { title:'会议', deleted_at:'2026-12-01', is_pinned:1 };
    const file = { formatVersion:2, notes:[row,row] };
    const count = () => db.prepare('SELECT count(*) n FROM notes').get().n;
    assert.deepEqual(restore(db,owner,file,true), {count:1,deleted:1,skipped:1});
    assert.equal(count(),0);
    restore(db,owner,file);
    assert.equal(restore(db,owner,file).count,0);
    assert.throws(() => restore(db,owner,{notes:[{title:'新记录'},{title:4}]}));
    assert.equal(count(),1);
    assert.equal(restore(db,owner,{notes:[{title:'旧版'}]}).count,1);
});
