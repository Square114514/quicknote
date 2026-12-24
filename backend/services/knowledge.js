function initialize(db) {
    db.transaction(() => {
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='note_search'").get()) return;
        db.exec(`
            CREATE VIRTUAL TABLE note_search USING fts5(title, content, tokenize='trigram');
            INSERT INTO note_search(rowid,title,content)
                SELECT id,title,content FROM notes WHERE deleted_at IS NULL;
            CREATE TRIGGER note_search_insert AFTER INSERT ON notes WHEN new.deleted_at IS NULL BEGIN
                INSERT INTO note_search(rowid,title,content) VALUES(new.id,new.title,new.content);
            END;
            CREATE TRIGGER note_search_update AFTER UPDATE OF title,content,deleted_at ON notes BEGIN
                DELETE FROM note_search WHERE rowid=old.id;
                INSERT INTO note_search(rowid,title,content)
                    SELECT new.id,new.title,new.content WHERE new.deleted_at IS NULL;
            END;
            CREATE TRIGGER note_search_delete AFTER DELETE ON notes BEGIN
                DELETE FROM note_search WHERE rowid=old.id;
            END;
        `);
    }).immediate();
}

// 短词没有三元组，回退到用户自己的笔记内做子串匹配。
function search(db,user,question) {
    const phrase = question.trim().replace(/[？?。]+$/u,'').replace(/(在哪里|在哪|是什么|是什么时候|什么时候|几点|有哪些|是多少|怎么做)$/u,'').trim();
    if (!phrase) return [];
    const long = [...phrase].length >= 3;
    const rows = long ? db.prepare(`
        SELECT n.id,n.title,n.content FROM note_search f JOIN notes n ON n.id=f.rowid
        WHERE note_search MATCH ? AND n.user_id=? AND n.deleted_at IS NULL
        ORDER BY rank,n.id DESC LIMIT 5`).all('"'+phrase.replaceAll('"','""')+'"',user) :
        db.prepare(`SELECT id,title,content FROM notes WHERE user_id=? AND deleted_at IS NULL
          AND (instr(lower(title),lower(?)) OR instr(lower(content),lower(?)))
          ORDER BY updated_at DESC,id DESC LIMIT 5`).all(user,phrase,phrase);
    return rows.map(({id,title,content})=>{
        const text = content || '';
        const match = text.toLowerCase().indexOf(phrase.toLowerCase());
        const start = Math.max(0,match-40);
        return {id,title,excerpt:text.slice(start,start+180),start};
    });
}
module.exports = {initialize,search};
