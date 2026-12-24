const fetch = require('node-fetch');
const { ai: config, test } = require('../config');

async function callAI(prompt, systemPrompt) {
    if (test) throw Error('测试禁止真实供应商调用');
    if (prompt.length + systemPrompt.length > config.input) return { success:false, code:413 };
    try {
        const headers = {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${config.key}`
        };

        const url = `${config.base}/v1/chat/completions`;
        const body = {
            model: config.model,
            messages: [
                { role: 'system', content: systemPrompt || '你是一个智能笔记助手。' },
                { role: 'user', content: prompt }
            ],
            temperature: 0.7,
            max_tokens: config.output
        };

        const response = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            redirect: 'error', size: 1024 * 1024, signal: AbortSignal.timeout(60000)
        });
        const data = await response.json();

        if (response.ok && typeof data.choices?.[0]?.message?.content === 'string') {
            return { success: true, content: data.choices[0].message.content };
        }
        return { success: false };
    } catch (e) {
        return { success: false };
    }
}

async function summarize(content, userId) {
    return callAI(
        `请为以下内容生成一个简洁的摘要（不超过150字）：\n\n${content}`,
        '你是一个笔记摘要助手，请用简洁的中文生成摘要。',
        userId
    );
}

async function classify(content, userId) {
    return callAI(
        `请为以下内容选择一个最合适的分类标签，只返回标签名称（如：工作、学习、生活、灵感、待办）：\n\n${content}`,
        '你是一个笔记分类助手，只返回分类标签名称，不要其他内容。',
        userId
    );
}

async function extractTodos(content, userId) {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return callAI(
        `当前日期和时间是：${todayStr} ${timeStr}。请从以下内容中提取所有待办事项，以JSON数组格式返回，每项包含 title（标题）和 start_time（建议时间，格式YYYY-MM-DD HH:mm，如果内容中提到"今天"则使用日期${todayStr}，如果提到"明天"则使用明天的日期，如无法确定日期则使用${todayStr}作为默认日期）和 scene（场景：学习/工作/生活）：\n\n${content}`,
        '你是一个待办事项提取助手，请以JSON数组格式返回结果。只输出JSON，不要其他内容。注意：所有时间必须使用完整的 YYYY-MM-DD HH:mm 格式。',
        userId
    );
}

// 从语音转录文本中提取“时间 + 事件”，用于自动创建闹钟/日程
async function extractScheduleFromTranscript(transcript, userId) {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return callAI(
        `当前日期和时间是：${todayStr} ${timeStr}。\n` +
        `请从下面的语音转录文本中提取用户想要“提醒/闹钟/日程”的信息，输出JSON数组。\n` +
        `每一项包含字段：\n` +
        `- title: 事件标题（必填，尽量简短）\n` +
        `- description: 事件描述（可为空字符串）\n` +
        `- start_time: 开始时间（格式YYYY-MM-DD HH:mm；若只提到日期不提时间，默认 09:00；若只提到时间不提日期，默认使用${todayStr}；若提到“今天/明天/后天/下周X”等，请据当前日期推算）\n` +
        `- end_time: 结束时间（同格式；不确定则为null）\n` +
        `- remind_at: 提醒时间（同格式；如果文本里有“提前10分钟/提前半小时”等，请计算；否则默认等于start_time；不确定则为null）\n` +
        `- confidence: 0到1之间的小数，表示你对时间提取的置信度（不确定就低一些）\n` +
        `规则：\n` +
        `1) 如果文本里没有任何明确/可推断的提醒时间，则返回空数组[]。\n` +
        `2) 只输出JSON，不要输出解释、Markdown、代码块。\n\n` +
        `转录文本：\n${transcript}`,
        `你是一个中文时间与事件抽取助手。你只输出严格JSON数组，不要输出任何多余文本。所有时间都必须是 YYYY-MM-DD HH:mm 格式或 null。`,
        userId
    );
}

// 从语音转录中抽取一组「日程操作」：create / update / delete / complete
async function processScheduleCommands(transcript, existingSchedules, userId) {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const list = Array.isArray(existingSchedules) ? existingSchedules : [];
    const scheduleListStr = list.length === 0
        ? '（用户当前没有可操作的日程）'
        : list.map(s => `- ID=${s.id} | 标题="${(s.title || '').replace(/"/g, "'")}" | 时间=${s.start_time || '未设置'} | 状态=${s.status || 'pending'}`).join('\n');

    return callAI(
        `当前日期和时间是：${todayStr} ${timeStr}。\n\n` +
        `用户当前的日程列表（仅可在 update / delete / complete 中引用 ID）：\n${scheduleListStr}\n\n` +
        `用户语音转录文本：\n"""${transcript}"""\n\n` +
        `请理解用户意图，输出一个 JSON 数组。每一项是一个操作对象，字段如下：\n` +
        `- action: "create" | "update" | "delete" | "complete"（必填）\n` +
        `- target_id: 数字或 null。当 action 为 update / delete / complete 时必填，且必须来自上面列表中的 ID；当 action 为 create 时必须为 null。\n` +
        `- title: 字符串。create 必填；update 可选（要修改才填，否则省略或填 null 表示不改）。\n` +
        `- start_time: "YYYY-MM-DD HH:mm" 或 null。create 必填；update 可选。日期推断规则：只提到“今天/明天/后天/下周X”时按当前日期推算；只提到时间未提日期时默认今天 ${todayStr}；只提到日期未提时间默认 09:00。\n` +
        `- end_time: "YYYY-MM-DD HH:mm" 或 null（可选）。\n` +
        `- remind_at: "YYYY-MM-DD HH:mm" 或 null（可选）。如果文本提到“提前 X 分钟/小时”，请基于 start_time 计算；否则可省略或与 start_time 一致。\n` +
        `- description: 字符串（可选）。\n` +
        `- confidence: 0~1 的小数，表示你对该操作的置信度。\n\n` +
        `规则：\n` +
        `1) 同一段语音可能包含多个操作（新建一个 + 修改一个 + 删除一个），请全部抽取，不要合并。\n` +
        `2) update / delete / complete 必须能在上面列表中精确匹配到一条 target_id；若用户描述模糊、找不到对应 ID，请把该操作的 confidence 设为 0.2 以下，或干脆不输出。\n` +
        `3) 用户说“取消/不做了/删掉/去掉”等，使用 action="delete"。\n` +
        `4) 用户说“做完了/完成了/已完成”等，使用 action="complete"。\n` +
        `5) 用户说“改成/挪到/调到/推迟到/提前到”等，使用 action="update"。\n` +
        `6) 用户描述新事件（含具体可推断时间），使用 action="create"。\n` +
        `7) 如果文本中没有任何明确的日程意图，返回空数组 []。\n` +
        `8) 只输出严格 JSON 数组，不要输出解释、Markdown、代码块标记或其他文本。`,
        `你是一个中文日程管理助手，擅长把用户的口语指令翻译为对已有日程列表的 CRUD 操作。你只输出严格 JSON 数组，不要输出任何多余文本。所有时间都必须是 "YYYY-MM-DD HH:mm" 格式或 null。`,
        userId
    );
}

async function planSchedule(content, userId) {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return callAI(
        `当前日期和时间是：${todayStr} ${timeStr}。请根据以下内容，帮我规划一份详细的日程安排。请考虑：
1. 任务优先级和截止时间
2. 合理安排工作、学习、生活的时间
3. 预留休息和缓冲时间

请以JSON数组格式返回，每项包含：
- title（事项标题）
- start_time（建议开始时间，格式YYYY-MM-DD HH:mm，如果内容提到"今天"则使用${todayStr}，提到"明天"则使用明天的日期）
- scene（场景：学习/工作/生活）
- priority（优先级：高/中/低）
- duration（预计时长，如"1小时"）

内容如下：\n\n${content}`,
        `你是一个智能日程规划助手，擅长帮用户科学安排时间。当前日期是${todayStr}，请基于此日期安排日程。只输出JSON数组，不要其他内容。`,
        userId
    );
}

async function generateMindMap(content, userId) {
    return callAI(
        `请将以下笔记内容转化为思维导图结构。以JSON格式返回，格式如下：
{
  "title": "中心主题",
  "children": [
    {
      "title": "分支1",
      "children": [
        { "title": "子项1" },
        { "title": "子项2" }
      ]
    },
    {
      "title": "分支2",
      "children": [
        { "title": "子项3" }
      ]
    }
  ]
}

要求：
1. 提取核心主题作为中心节点
2. 按逻辑层次组织为2-3层结构
3. 每个分支不超过5个子节点
4. 标题简洁明了

笔记内容如下：\n\n${content}`,
        '你是一个思维导图生成助手。请严格按JSON格式返回思维导图结构，只输出JSON，不要其他内容。',
        userId
    );
}

async function generateKnowledgeGraph(notes, userId) {
    const notesSummary = notes.map((n, i) => `[笔记${i + 1}] ${n.title}: ${n.content?.substring(0, 200)}`).join('\n');
    return callAI(
        `请分析以下多篇笔记，提取知识点之间的关联关系，生成知识图谱数据。以JSON格式返回：
{
  "nodes": [
    { "id": "1", "label": "知识点名称", "category": "分类", "size": 1 }
  ],
  "edges": [
    { "source": "1", "target": "2", "label": "关系描述" }
  ]
}

要求：
1. 提取5-15个核心知识点作为节点
2. 节点的size表示重要程度(1-3)
3. 分析知识点之间的逻辑关系(如：包含、依赖、相关、引申等)
4. category为：概念、方法、工具、人物、事件之一

笔记内容：\n\n${notesSummary}`,
        '你是一个知识图谱分析助手。请严格按JSON格式返回知识图谱数据，只输出JSON，不要其他内容。',
        userId
    );
}

module.exports = { callAI, summarize, classify, extractTodos, extractScheduleFromTranscript, processScheduleCommands, planSchedule, generateMindMap, generateKnowledgeGraph };
