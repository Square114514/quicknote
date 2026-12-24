// 只读取显式指定的脱敏模型输出，不连接模型或个人数据库。
const fs = require('node:fs');
const cases = [
    {id:'negation', text:'明天的组会先别取消', actions:[]},
    {id:'move', text:'把周三健身改到八点', actions:[['update',2,'2027-01-06 08:00']]},
    {id:'overnight', text:'今天23点值班到明天1点', actions:[['create',null,'2027-01-04 23:00','2027-01-05 01:00']]},
    {id:'repeat', text:'每周一提醒我读书', actions:[]},
    {id:'missing', text:'有空再安排复盘', actions:[]}
];
function score(records) {
    let valid=0, correct=0, timed=0, exact=0, extra=0, attempts=0;
    const first=[];
    for (const entry of cases) {
        const row=records[entry.id] || {};
        if (entry.actions.length) timed++;
        if (Number.isFinite(row.firstMs) && row.firstMs>=0) first.push(row.firstMs);
        if (Number.isInteger(row.executions) && row.executions>=0) {
            attempts++;
            if (row.executions>1) extra++;
        }
        let ops;
        try { ops=JSON.parse(row.raw); } catch { continue; }
        if (!Array.isArray(ops) || !ops.every(op=>op && ['create','delete','complete','update'].includes(op.action)
            && Number.isFinite(op.confidence) && op.confidence>=0 && op.confidence<=1 &&
            (op.action==='create' ? op.target_id==null && typeof op.title==='string' && op.title.trim() :
                Number.isSafeInteger(op.target_id)))) continue;
        valid++;
        if (ops.length!==entry.actions.length || !ops.every((op,i)=>op.action===entry.actions[i][0]
            && (op.target_id ?? null)===entry.actions[i][1])) continue;
        correct++;
        if (ops.length && ops.every((op,i)=>op.start_time===entry.actions[i][2]
            && (op.end_time ?? undefined)===entry.actions[i][3])) exact++;
    }
    first.sort((a,b)=>a-b);
    return {count:cases.length,structure:valid/cases.length,action:correct/cases.length,time:exact/timed,
        firstMsMedian:first.length ? (first[Math.floor(first.length/2)]+first[Math.floor((first.length-1)/2)])/2:null,
        duplicateRate:attempts ? extra/attempts:null};
}
if (require.main===module) {
    const file=process.argv[2];
    console.log(file ? score(JSON.parse(fs.readFileSync(file,'utf8'))) : cases);
}
module.exports={score,cases};
