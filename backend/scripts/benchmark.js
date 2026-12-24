process.env.NODE_ENV = 'test';
const {once} = require('node:events');
const db = require('../db');
const app = require('../server');
const jwt = require('jsonwebtoken');
const server = app.listen(0,'127.0.0.1');

async function measure() {
    await once(server,'listening');
    const id = db.prepare("INSERT INTO users(username,password_hash) VALUES ('demo','-')").run().lastInsertRowid;
    const headers = {Authorization:'Bearer '+jwt.sign({id,v:0},require('../config').secret)};
    const insert = db.prepare('INSERT INTO notes(user_id,title,content) VALUES (?,?,?)');
    let n = 0;
    for (const total of [100,1000,10000]) {
        db.transaction(() => {
            while (n < total) insert.run(id,'会议'+(++n),'会议纪要'.repeat(50));
        })();
        for (const query of ['', '?view=brief&limit=3']) {
            const samples = [];
            let size;
            for (let i=0;i<6;i++) {
                const start = performance.now();
                const res = await fetch('http://127.0.0.1:'+server.address().port+'/api/notes'+query,{headers});
                const bytes = await res.arrayBuffer();
                if (i) samples.push(performance.now()-start);
                const body = JSON.parse(Buffer.from(bytes));
                if (body.data.length !== (query ? 3 : total)) throw Error('记录数不符');
                size = bytes.byteLength;
            }
            console.log(total,query||'all',size,samples.sort((a,b)=>a-b)[2].toFixed(2));
        }
    }
}
measure().finally(()=>server.close());
