process.env.NODE_ENV='test';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {deltas} = require('../services/chat');
const parse = input => Array.fromAsync(deltas([...Buffer.from(input)].map(n=>Buffer.from([n]))));
test('流式响应仅提取正文，断流不返回成功',async()=>{
    const text='data: {"choices":[{"delta":{"content":"开会"}}]}\r\n\r\n';
    assert.deepEqual(await parse(text+'data: [DONE]\n\n'),['开会']);
    await assert.rejects(parse(text));
    await assert.rejects(parse('data: bad\n\n'));
});
