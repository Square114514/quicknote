process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once, EventEmitter } = require('node:events');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');
const config = require('../config');
const db = require('../db');
const ai = require('../services/aiService');
const costs = require('../costs');
const app = require('../server');
const admin = 1, alice = 2, bob = 3;
const auth = id => ({ Authorization:'Bearer '+jwt.sign({id,v:0},config.secret) });
let server, base, stop, calls = 0, sockets = 0;
async function request(id,path,method='GET',body,key) {
    const response = await fetch(base+'/api/'+path,{
        method,headers:{...auth(id),'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},
        body:JSON.stringify(body)
    });
    return response.json();
}
const ask = (id,key) => request(id,'ai/summarize','POST',{content:'example'},key);
test.before(async () => {
    assert.match(config.dbPath,/^\/tmp\/quicknote-test-/);
    for (const role of ['admin','premium','user']) db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,'test',?)").run(role,role);
    server = app.listen(0,'127.0.0.1');
    await once(server,'listening');
    base = 'http://127.0.0.1:'+server.address().port;
    stop = require('../routes/voice').attach(server,() => {
        sockets++;
        const peer = new EventEmitter();
        peer.readyState = 1;
        peer.terminate = () => {};
        peer.send = frame => {
            const {common} = JSON.parse(frame);
            assert.equal(common.app_id,'mock-id');
            peer.emit('message',JSON.stringify({code:0,data:{status:2,result:{sn:1}}}));
        };
        setImmediate(() => peer.emit('open'));
        return peer;
    });
    ai.summarize = async () => {
        calls++;
        await new Promise(resolve=>setTimeout(resolve,20));
        return {success:true,content:'mock'};
    };
});
test.after(() => { stop(); server.close(); });
test('registration ignores privileged fields, private paths and upgrade are closed',async () => {
    const registration = await request(bob,'auth/register','POST',{username:'newuser',password:'test-only-password',role:'admin',ai_enabled:1});
    const {user} = registration.data;
    assert.deepEqual([user.role,user.ai_enabled,user.voice_enabled,user.upload_enabled],['user',0,0,0]);
    assert.equal((await request(bob,'auth/upgrade','POST')).code,404);
    assert.equal((await request(bob,'admin/users/3','PUT',{role:'admin'})).code,403);
    assert.equal((await request(admin,'admin/users/1','PUT',{disabled:1})).code,409);
    assert.equal((await request(admin,'admin/users/1','PUT',{role:'user'})).code,409);
    assert.equal((await request(admin,'admin/users/1','DELETE')).code,409);
    for (const path of ['/admin-assets/backend/quicknote.db','/admin-assets/backend/server.js','/uploads/thumbnails/1/x.jpg']) {
        assert.equal((await fetch(base+path)).status,404);
    }
    assert.equal((await request(bob,'tags','POST',{name:'new'})).code,403);
});
test('private ownership, share preview and revocation', async () => {
    const note = (await request(alice,'notes','POST',{title:'fixture'})).data;
    assert.equal((await request(bob,'notes/'+note.id)).code,404);
    assert.equal((await request(bob,'notes/'+note.id+'/versions')).code,404);
    const share = (await request(alice,'share/note/'+note.id,'POST')).data;
    const preview = async () => (await fetch(base+'/api/share/preview/'+share.code)).json();
    assert.equal((await preview()).code,200);
    assert.equal((await request(bob,'share/'+share.code,'DELETE')).code,404);
    assert.equal((await request(alice,'share/'+share.code,'DELETE')).code,200);
    assert.equal((await preview()).code,404);
});
test('permission, switch, missing budgets and unauthorised multipart fail closed',async () => {
    assert.equal((await ask(alice)).code,403);
    assert.equal((await ask(admin)).code,503);
    Object.assign(config.ai,{key:'mock-not-returned',enabled:true});
    assert.equal((await ask(admin)).code,503);
    for (const path of ['attachments/upload','ai/upload','ai/upload-base64','voice/ws-url']) {
        assert.equal((await request(alice,path,path==='voice/ws-url'?'GET':'POST')).code,403);
    }
    assert.equal(calls,0);
    for (const [id,path] of [[admin,'admin/settings'],[alice,'ai/settings'],[admin,'ai/settings']]) {
        assert.ok(!JSON.stringify(await request(id,path)).includes(config.ai.key));
    }
});
test('20 concurrent requests, multiple users including admin, one global unit',async () => {
    db.exec('UPDATE users SET ai_enabled=1');
    Object.assign(config.ai,{day:1,month:1});
    const results = await Promise.all(Array.from({length:20},(_,i)=>ask(1+i%3,'test'+i)));
    assert.equal(results.filter(r=>r.code===200).length,1);
    assert.equal(calls,1);
    assert.equal((await ask(admin)).code,402);
});
test('timeouts, duplicate IDs, interrupted leases and revoked sessions',async () => {
    Object.assign(config.ai,{day:10,month:10,rate:10});
    ai.summarize = async () => { calls++; throw Error('mock timeout'); };
    assert.equal((await ask(alice,'timeout')).code,503);
    assert.equal((await ask(alice,'timeout')).code,409);
    assert.equal(calls,2);
    const user = require('../middleware/auth').find.get(alice);
    costs.reserve(user,'ai','lost');
    db.exec("UPDATE cost_log SET started=0 WHERE request_id='lost'");
    config.ai.month = 3;
    assert.equal((await ask(admin)).code,402);
    assert.equal((await request(admin,'admin/users/2','PUT',{ai_enabled:0})).code,200);
    assert.equal((await ask(alice)).code,401);
    assert.equal(calls,2);
});
test('voice relay opens only once and never exposes provider signing URL',async () => {
    Object.assign(config.voice,{enabled:true,month:100,day:100,key:'mock-key',secret:'mock-secret',appId:'mock-id'});
    const result = await request(admin,'voice/ws-url');
    assert.match(result.data.url,/^\/api\/voice\/stream\?ticket=[\w-]+$/);
    const url = base.replace('http','ws')+result.data.url;
    const client = new WebSocket(url);
    client.on('message',message => {
        if (JSON.parse(message).ready) client.send(JSON.stringify({data:{audio:'AAAA',status:0}}));
    });
    assert.equal((await once(client,'close'))[0],1000);
    await once(new WebSocket(url),'error');
    assert.equal(sockets,1);
    assert.equal(db.prepare("SELECT status FROM cost_log WHERE kind='voice'").get().status,'ok');
});
test('upload signatures and ownership, resource tickets cannot authorize other endpoints', async () => {
    const upload = async (bytes,type,name) => {
        const form = new FormData();
        form.append('file',new Blob([bytes],{type}),name);
        return (await fetch(base+'/api/attachments/upload',{method:'POST',headers:auth(admin),body:form})).json();
    };
    assert.equal((await upload('<html>','image/png','fake.png')).code,400);
    const file = await upload('safe','text/plain','safe.txt');
    const path = base+'/api/attachments/file/'+file.data.id;
    assert.equal((await fetch(path,{headers:auth(bob)})).status,404);
    const audio = Buffer.alloc(64);
    audio.write('RIFF'); audio.write('WAVEfmt ',8);
    const saved = await upload(audio,'audio/wav','recording.wav');
    const result = await request(admin,'attachments/ticket/'+saved.data.id,'POST');
    const token = result.data.ticket;
    assert.equal((await fetch(path+'?ticket='+token)).status,401);
    assert.equal((await fetch(base+'/api/attachments/file/'+saved.data.id+'?ticket='+token)).status,200);
    assert.equal((await fetch(base+'/api/notes',{headers:{Authorization:'Bearer '+token}})).status,401);
});
test('admin switches, upload double permission, password reset and lockout',async () => {
    const baseBefore = config.ai.base;
    await request(admin,'admin/settings','PUT',{ai:false,ai_base_url:'https://invalid.example'});
    assert.equal(config.ai.base,baseBefore);
    assert.equal((await ask(admin)).code,503);
    await request(admin,'admin/settings','PUT',{ai:true});
    assert.equal((await request(bob,'ai/upload-base64','POST',{filename:'a.txt',fileData:'YQ=='})).code,403);
    assert.equal((await request(admin,'admin/users/3/password','PUT',{password:'temporary-fixture'})).code,200);
    assert.equal((await request(bob,'auth/me')).code,401);
    const session = await request(bob,'auth/login','POST',{username:'user',password:'temporary-fixture'});
    assert.equal(session.code,200);
    await request(admin,'admin/users/3','PUT',{disabled:true});
    assert.equal((await fetch(base+'/api/auth/me',{headers:{Authorization:'Bearer '+session.data.token}})).status,401);
    for (let i=0;i<3;i++) assert.equal((await request(bob,'auth/login','POST',{username:'user',password:'temporary-fixture'})).code,400);
    assert.equal((await request(bob,'auth/login','POST',{username:'user',password:'temporary-fixture'})).code,429);
});
test('origin, headers, storage and per-user frequency constraints',async () => {
    const health = await fetch(base+'/api/health');
    assert.equal(health.headers.get('x-content-type-options'),'nosniff');
    assert.equal((await fetch(base+'/api/health',{headers:{Origin:'https://invalid.example'}})).status,403);
    config.storage.user = 0;
    assert.equal((await request(admin,'attachments/upload','POST',{data:1})).code,413);
    config.ai.rate = 1;
    config.ai.day = config.ai.month = 100;
    db.exec("UPDATE cost_log SET started=0 WHERE kind='ai'");
    const user = require('../middleware/auth').find.get(admin);
    const charge = costs.reserve(user,'ai','rate-first');
    charge.finish(true);
    assert.equal(costs.reserve(user,'ai','rate-second').code,429);
});
