const Database = require('better-sqlite3');
const config = require('./config');
const db = new Database(config.dbPath, { fileMustExist: config.prod });
if (config.prod && !db.prepare("SELECT 1 FROM sqlite_master WHERE name='users'").get()
    && require.main?.filename !== require.resolve('./scripts/init-db')) throw Error('不是已有速记通数据库');
if (db.pragma('user_version', { simple: true }) > 1) throw Error('数据库版本过高');
// 启用 WAL 模式提升性能
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// 建表
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT DEFAULT 'user' CHECK(role IN ('user','premium','admin')),
    nickname TEXT DEFAULT '',
    avatar TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT DEFAULT '',
    content TEXT DEFAULT '',
    summary TEXT DEFAULT '',
    category TEXT DEFAULT '未分类',
    tags TEXT DEFAULT '',
    is_voice INTEGER DEFAULT 0,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS schedule_actions (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL, digest TEXT NOT NULL, changes TEXT NOT NULL,
    undone INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id,request_id)
  );

  CREATE TABLE IF NOT EXISTS schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    note_id INTEGER,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    start_time DATETIME,
    end_time DATETIME,
    remind_at DATETIME,
    repeat_type TEXT NOT NULL DEFAULT 'none' CHECK(repeat_type IN ('none','daily','weekly')),
    repeat_weekday INTEGER CHECK(repeat_weekday BETWEEN 0 AND 6),
    source TEXT DEFAULT 'manual' CHECK(source IN ('manual','ai_extract','ai_plan')),
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending','done')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    color TEXT DEFAULT '#6C63FF',
    usage_count INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT DEFAULT '通用',
    content TEXT DEFAULT '',
    usage_count INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active' CHECK(status IN ('active','disabled')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT UNIQUE NOT NULL,
    value TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    value TEXT DEFAULT '',
    UNIQUE(user_id, key),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS ai_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS deleted_notes_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    category TEXT,
    deleted_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS note_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    note_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    version_number INTEGER NOT NULL,
    trigger_type TEXT NOT NULL DEFAULT 'manual',
    title TEXT DEFAULT '',
    content TEXT DEFAULT '',
    summary TEXT DEFAULT '',
    category TEXT DEFAULT '未分类',
    tags TEXT DEFAULT '',
    is_pinned INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(note_id, version_number)
  );

  -- 附件表：支持文件/图片插入笔记
  CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    note_id INTEGER,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size INTEGER DEFAULT 0,
    mime_type TEXT DEFAULT '',
    category TEXT DEFAULT 'other',
    thumbnail_path TEXT,
    description TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE SET NULL
  );

  -- 附件索引
  CREATE INDEX IF NOT EXISTS idx_attachments_user ON attachments(user_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_note ON attachments(note_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_category ON attachments(category);

  -- 分享表：笔记/日程短链接分享
  CREATE TABLE IF NOT EXISTS shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('note','schedule')),
    user_id INTEGER NOT NULL,
    resource_id INTEGER,
    payload TEXT NOT NULL,
    expires_at DATETIME,
    view_count INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_shares_code ON shares(code);

  -- 性能优化索引
  CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id);
  CREATE INDEX IF NOT EXISTS idx_note_versions_note ON note_versions(note_id, user_id, version_number DESC);
  CREATE INDEX IF NOT EXISTS idx_schedules_user ON schedules(user_id);
  CREATE INDEX IF NOT EXISTS idx_ai_usage_user ON ai_usage(user_id);
`);

// 兼容旧库：补建 shares 表（分享功能）
const sharesTable = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='shares'`).get();
if (!sharesTable) {
  db.exec(`
    CREATE TABLE shares (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('note','schedule')),
      user_id INTEGER NOT NULL,
      resource_id INTEGER,
      payload TEXT NOT NULL,
      expires_at DATETIME,
      view_count INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_shares_code ON shares(code);
  `);
}

// 兼容旧数据库：为 schedules 增加 note_id 并补齐外键
// SQLite 对已存在表追加外键限制支持很弱，这里用"重建表"方式确保约束存在且不丢数据。
const schedulesCols = db.prepare(`PRAGMA table_info('schedules')`).all();
const hasNoteId = schedulesCols.some((c) => c.name === 'note_id');
const hasRepeatType = schedulesCols.some((c) => c.name === 'repeat_type');
const hasRepeatWeekday = schedulesCols.some((c) => c.name === 'repeat_weekday');
const schedulesFks = db.prepare(`PRAGMA foreign_key_list('schedules')`).all();
const hasNoteFk = schedulesFks.some((fk) => fk.table === 'notes' && fk.from === 'note_id');
if (!hasNoteId || !hasNoteFk || !hasRepeatType || !hasRepeatWeekday) {
  db.exec(`
    BEGIN;
    CREATE TABLE IF NOT EXISTS schedules__new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      note_id INTEGER,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      start_time DATETIME,
      end_time DATETIME,
      remind_at DATETIME,
      repeat_type TEXT NOT NULL DEFAULT 'none' CHECK(repeat_type IN ('none','daily','weekly')),
      repeat_weekday INTEGER CHECK(repeat_weekday BETWEEN 0 AND 6),
      source TEXT DEFAULT 'manual' CHECK(source IN ('manual','ai_extract','ai_plan')),
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending','done')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE SET NULL
    );
    INSERT INTO schedules__new (id, user_id, note_id, title, description, start_time, end_time, remind_at, repeat_type, repeat_weekday, source, status, created_at)
    SELECT
      id,
      user_id,
      ${hasNoteId ? 'note_id' : 'NULL'},
      title,
      description,
      start_time,
      end_time,
      remind_at,
      ${hasRepeatType ? 'repeat_type' : "'none'"},
      ${hasRepeatWeekday ? 'repeat_weekday' : 'NULL'},
      source,
      status,
      created_at
    FROM schedules;
    DROP TABLE schedules;
    ALTER TABLE schedules__new RENAME TO schedules;
    COMMIT;
  `);
}

// 兼容旧数据库：为 notes 表添加 deleted_at 字段（回收站功能）
const notesCols = db.prepare(`PRAGMA table_info('notes')`).all();
if (!notesCols.some(c => c.name === 'revision')) {
  db.exec('ALTER TABLE notes ADD COLUMN revision INTEGER NOT NULL DEFAULT 0');
}
const hasDeletedAt = notesCols.some((c) => c.name === 'deleted_at');
if (!hasDeletedAt) {
  db.exec(`ALTER TABLE notes ADD COLUMN deleted_at DATETIME DEFAULT NULL;`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notes_deleted ON notes(deleted_at);`);
}

// 兼容旧数据库：置顶字段
const hasIsPinned = db.prepare(`PRAGMA table_info('notes')`).all().some((c) => c.name === 'is_pinned');
if (!hasIsPinned) {
  db.exec(`ALTER TABLE notes ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notes_user_pinned ON notes(user_id, is_pinned);`);
}

db.transaction(() => {
  if (db.pragma('user_version', { simple: true }) === 1) return;
  const columns = db.pragma('table_info(users)').map(c => c.name);
  for (const name of ['disabled','token_version','ai_enabled','voice_enabled','upload_enabled']) {
    if (!columns.includes(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`);
  }
  db.exec(`
    CREATE TABLE cost_log (
      user_id INTEGER, kind TEXT, request_id TEXT, day TEXT, started INTEGER,
      units INTEGER, status TEXT, PRIMARY KEY(user_id,kind,request_id)
    );
    CREATE INDEX cost_day ON cost_log(kind,day);
    CREATE INDEX cost_started ON cost_log(kind,started);
    CREATE INDEX IF NOT EXISTS idx_schedules_user ON schedules(user_id);
    PRAGMA user_version=1;
  `);
}).immediate();

const defaultSettings = [
  ['app_name', 'QuickNote 速记通'],
];
const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of defaultSettings) {
  insertSetting.run(k, v);
}

// 初始化默认标签
const defaultTags = [
  ['工作', '#ef4444'],
  ['学习', '#3b82f6'],
  ['生活', '#10b981'],
  ['灵感', '#f59e0b'],
  ['待办', '#8b5cf6'],
];
const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name, color) VALUES (?, ?)');
for (const [n, c] of defaultTags) {
  insertTag.run(n, c);
}

// 初始化默认模板
const defaultTemplates = [
  ['会议记录', '工作', '## 会议主题\n\n## 参会人员\n\n## 会议内容\n\n## 待办事项\n'],
  ['读书笔记', '学习', '## 书名\n\n## 作者\n\n## 核心观点\n\n## 个人感悟\n'],
  ['日记', '生活', '## 今日心情\n\n## 今日事件\n\n## 明日计划\n'],
  ['项目计划', '工作', '## 项目目标\n\n## 里程碑\n\n## 任务分解\n\n## 风险点\n'],
];
const insertTemplate = db.prepare('INSERT OR IGNORE INTO templates (name, category, content) VALUES (?, ?, ?)');
const templateExists = db.prepare('SELECT COUNT(*) as c FROM templates').get();
if (templateExists.c === 0) {
  for (const [n, cat, cont] of defaultTemplates) {
    insertTemplate.run(n, cat, cont);
  }
}

require('./services/knowledge').initialize(db);
module.exports = db;
