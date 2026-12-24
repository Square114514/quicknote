if (process.argv[2] !== '--confirm') throw Error('需 --confirm 永久删除回收站超过30天的记录');
const db = require('../db');
console.log(db.prepare("DELETE FROM notes WHERE datetime(deleted_at)<=datetime('now','-30 days')").run().changes);
