const test = require('node:test');
const assert = require('node:assert/strict');
const {score} = require('../scripts/evaluate');
test('模型评测按全部样例统计，格式错误计失败，缺少延迟和执行次数不虚报为零',()=>{
    const result = score({
        negation:{raw:'[]'}, repeat:{raw:'bad json'}, missing:{raw:'[]'},
        move:{raw:JSON.stringify([{action:'update',target_id:2,confidence:1,start_time:'2027-01-06 08:00'}])},
        overnight:{raw:JSON.stringify([{action:'create',title:'值班',confidence:1,start_time:'2027-01-04 23:00'}])}
    });
    assert.deepEqual(result,{count:5,structure:0.8,action:0.8,time:0.5,firstMsMedian:null,duplicateRate:null});
    const measured=score({move:{firstMs:250,executions:2},missing:{firstMs:100,executions:0}});
    assert.equal(measured.firstMsMedian,175);
    assert.equal(measured.duplicateRate,0.5);
});
