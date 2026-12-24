const { randomUUID } = require('node:crypto');
const config = require('../config');
const costs = require('../costs');

async function provider(messages,signal) {
    if (config.test) throw Error('测试禁止真实调用');
    const {base,key,model,output} = config.ai;
    const response = await fetch(base+'/v1/chat/completions',{
        method:'POST', signal, redirect:'error',
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify({model,messages,max_tokens:output,stream:true})
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream'))
        throw Error('上游响应异常');
    return response.body;
}

// 仅转发模型正文，第三方错误及其他元数据留在服务端。
async function* deltas(body) {
    const decoder = new TextDecoder('utf-8',{fatal:true});
    let buffer = '', bytes = 0;
    for await (const chunk of body) {
        bytes += chunk.length;
        if (bytes > 2*1024*1024) throw Error('响应过大');
        buffer += decoder.decode(chunk,{stream:true});
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop();
        for (const event of events) {
            const data = event.split(/\r?\n/).filter(line=>line.startsWith('data:'))
                .map(line=>line.slice(5).trimStart()).join('\n');
            if (!data) continue;
            if (data.trim() === '[DONE]') return;
            const parsed = JSON.parse(data);
            if (parsed.error) throw Error('上游异常');
            const text = parsed.choices?.[0]?.delta?.content;
            if (typeof text === 'string' && text) yield text;
        }
    }
    throw Error('响应中断');
}

async function stream(req,res) {
    const messages = req.body?.messages;
    if (!Array.isArray(messages) || !messages.length || messages.length > 15 ||
        messages.some(m=>!['user','assistant'].includes(m?.role) || typeof m.content !== 'string') ||
        JSON.stringify(messages).length > config.ai.input)
        return res.status(400).json({code:400,message:'消息格式错误或上下文过长，请清空会话或缩短选区'});
    const ticket = costs.reserve(req.user,'ai',req.get('Idempotency-Key') || randomUUID());
    if (ticket.code) return res.status(ticket.code).json(ticket);
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]);
    res.on('close',()=>controller.abort());
    let ok = false;
    try {
        const body = await module.exports.provider(messages.map(({role,content})=>({role,content})),signal);
        res.set({'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
        let received = false;
        for await (const text of deltas(body)) {
            if (signal.aborted || costs.check(req.user,'ai')) throw Error('已停止');
            received = true;
            res.write('data: '+JSON.stringify({text})+'\n\n');
        }
        if (!received) throw Error('空响应');
        res.end('data: [DONE]\n\n');
        ok = true;
    } catch {
        if (!res.destroyed) {
            if (res.headersSent) res.end('data: {"error":true}\n\n');
            else res.status(503).json({code:503,message:'生成失败，请稍后重试'});
        }
    } finally {
        controller.abort();
        ticket.finish(ok);
    }
}
module.exports = {stream,provider,deltas};
