process.env.NODE_ENV='test';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db');
const {search} = require('../services/knowledge');
test('中文来源集、用户隔离和索引生命周期',()=>{
    const add = db.prepare("INSERT INTO users(username,password_hash) VALUES (?,'-')");
    const a = add.run('甲').lastInsertRowid, b = add.run('乙').lastInsertRowid;
    const insert = db.prepare('INSERT INTO notes(user_id,title,content) VALUES(?,?,?)');
    const samples = [
        ['会议纪要','前端组会周三八点开始','前端组会几点？'],
        ['出差','车票放在蓝色文件夹','车票在哪里？'],
        ['操作指南','运行 pnpm check 完成验证','pnpm check'],
        ['项目记录','演示地点在报告厅','演示地点在哪？']
    ];
    const ids = samples.map(([title,text])=>insert.run(a,title,text).lastInsertRowid);
    insert.run(b,'前端组会','车票');
    for (const [i,[,text,q]] of samples.entries()) {
        const sources = search(db,a,q);
        assert.deepEqual(sources.map(row=>row.id),[ids[i]]);
        assert.equal(sources[0].excerpt,text);
    }
    assert.deepEqual(search(db,a,'不存在的主题'),[]);
    const query = () => search(db,a,'前端组会');
    db.prepare("UPDATE notes SET content='替换正文' WHERE id=?").run(ids[0]);
    assert.deepEqual(query(),[]);
    db.prepare("UPDATE notes SET title='前端组会' WHERE id=?").run(ids[0]);
    assert.equal(query().length,1);
    db.prepare("UPDATE notes SET deleted_at=CURRENT_TIMESTAMP WHERE id=?").run(ids[0]);
    assert.deepEqual(query(),[]);
    db.prepare('UPDATE notes SET deleted_at=NULL WHERE id=?').run(ids[0]);
    assert.equal(query().length,1);
    db.prepare('DELETE FROM notes WHERE id=?').run(ids[0]);
    assert.deepEqual(query(),[]);
});
