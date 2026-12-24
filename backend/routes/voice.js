const crypto = require('node:crypto');
const router = require('express').Router();
const WebSocket = require('ws');
const config = require('../config');
const XFYUN_CONFIG = config.voice;
const costs = require('../costs');
const { authMiddleware, permit, current } = require('../middleware/auth');

function signedURL() {
    const host = 'iat-api.xfyun.cn';
    const path = '/v2/iat';
    const date = new Date().toUTCString(); // RFC1123 格式

    // 1. 构造 signature_origin
    const signatureOrigin = `host: ${host}\ndate: ${date}\nGET ${path} HTTP/1.1`;

    // 2. HMAC-SHA256 签名
    const signatureSha = crypto
        .createHmac('sha256', XFYUN_CONFIG.secret)
        .update(signatureOrigin)
        .digest('base64');

    // 3. 构造 authorization_origin
    const authorizationOrigin = `api_key="${XFYUN_CONFIG.key}", algorithm="hmac-sha256", headers="host date request-line", signature="${signatureSha}"`;

    // 4. Base64 编码
    const authorization = Buffer.from(authorizationOrigin).toString('base64');

    // 5. 构造最终 URL
    const wsUrl = `wss://${host}${path}?authorization=${encodeURIComponent(authorization)}&date=${encodeURIComponent(date)}&host=${encodeURIComponent(host)}`;

    return wsUrl;
}
const tickets = new Map();
router.get('/ws-url',authMiddleware,permit('voice'),require('../middleware/limit')(10),(req,res) => {
    const denied = costs.check(req.user,'voice');
    if (denied) return res.status(denied.code).json(denied);
    const key = crypto.randomUUID();
    tickets.set(key,{user:req.user,request:req.get('Idempotency-Key') || key});
    setTimeout(() => tickets.delete(key),15000).unref();
    res.json({code:200,data:{url:'/api/voice/stream?ticket='+key}});
});
function relay(client,user,grant,connect) {
    const start = Date.now();
    let frames = 0, bytes = 0, first = true, ended = false, done = false;
    let upstream;
    try { upstream = connect(signedURL()); }
    catch { grant.finish(false); client.close(1011); return; }
    const timer = setTimeout(() => finish(false),config.voice.session * 1000);
    const recheck = setInterval(() => { if (costs.check(user,'voice')) finish(false); },1000);
    function finish(ok) {
        if (done) return;
        done = true;
        clearInterval(recheck);
        clearTimeout(timer);
        grant.finish(ok,Math.max(bytes/32000,(Date.now()-start)/1000));
        upstream.terminate();
        client.close(ok ? 1000 : 1011);
    }
    client.on('error',() => finish(false)).on('close',() => finish(false));
    upstream.on('error',() => finish(false)).on('close',() => finish(false));
    upstream.on('open',() => client.send(JSON.stringify({ready:true})));
    upstream.on('message',buffer => {
        try {
            const {code,data} = JSON.parse(buffer);
            if (code !== 0) return finish(false);
            client.send(JSON.stringify({code,data:{status:data.status,result:data.result}}));
            if (data.status === 2) finish(true);
        } catch { finish(false); }
    });
    client.on('message',buffer => {
        try {
            const {audio,status} = JSON.parse(buffer).data;
            if (++frames > (Date.now()-start)/10 + 100 || ended || upstream.readyState !== 1 || typeof audio !== 'string' ||
                !/^[A-Za-z0-9+/]*={0,2}$/.test(audio) || (first ? status !== 0 : ![1,2].includes(status))) return finish(false);
            const pcm = Buffer.from(audio,'base64');
            bytes += pcm.length;
            if ((!pcm.length && status !== 2) || bytes > config.voice.session * 32000 ||
                bytes > (Date.now()-start+2000)*32 || upstream.bufferedAmount > 128000) return finish(false);
            const frame = {data:{audio:pcm.toString('base64'),status,encoding:'raw',format:'audio/L16;rate=16000'}};
            if (first) {
                frame.common = {app_id:config.voice.appId};
                frame.business = {language:'zh_cn',domain:'iat',accent:'mandarin',vad_eos:3000,dwa:'wpgs'};
            }
            first = false;
            ended = status === 2;
            upstream.send(JSON.stringify(frame));
        } catch { finish(false); }
    });
}
router.attach = (server, connect = url => {
    if (config.test) throw Error('测试禁止连接供应商');
    return new WebSocket(url,{handshakeTimeout:8000,maxPayload:256*1024});
}) => {
    const wss = new WebSocket.Server({noServer:true,maxPayload:32768});
    server.on('upgrade',(req,socket,head) => {
        try {
            const url = new URL(req.url,'http://localhost');
            const key = url.searchParams.get('ticket');
            const ticket = tickets.get(key);
            if (url.pathname !== '/api/voice/stream' || !ticket ||
                (req.headers.origin && !config.origins.includes(req.headers.origin))) return socket.destroy();
            tickets.delete(key);
            const user = current(ticket.user.id,ticket.user.token_version);
            if (!user) return socket.destroy();
            wss.handleUpgrade(req,socket,head,client => {
                client.on('error',() => client.terminate());
                const grant = costs.reserve(user,'voice',ticket.request);
                if (grant.code) return client.close(1008,grant.message);
                relay(client,user,grant,connect);
            });
        } catch { socket.destroy(); }
    });
    return () => { for (const client of wss.clients) client.terminate(); wss.close(); };
};
module.exports = router;
