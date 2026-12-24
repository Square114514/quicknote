const fs = require('node:fs');
const db = require('./db');
const { storage, uploads } = require('./config');
const MiB = 1024 ** 2;
const pending = new Map();

// 生产服务为单进程。在接收 multipart 前为整个请求预留空间，含表单开销。
function space(req,res,next) {
    const bytes = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > storage.batch * MiB + 65536)
        return res.status(413).json({code:413,message:'上传大小无效或超限'});
    const id = req.user.id;
    const disk = fs.statfsSync(uploads);
    const used = db.prepare('SELECT sum(file_size) total,sum(file_size*(user_id=?)) own FROM attachments').get(id);
    const site = [...pending.values()].reduce((a,b) => a+b,0);
    const own = pending.get(id) || 0;
    if (used.total+site+bytes > storage.site*MiB || used.own+own+bytes > storage.user*MiB ||
        disk.bavail*disk.bsize-site-bytes < storage.reserve*MiB)
        return res.status(413).json({code:413,message:'存储额度或磁盘空间不足'});
    pending.set(id,own+bytes);
    res.once('close',() => {
        const left = pending.get(id)-bytes;
        if (left) pending.set(id,left);
        else pending.delete(id);
    });
    next();
}
function boundedOffice(file) {
    return new Promise(resolve => {
        require('yauzl').open(file,{lazyEntries:true},(err,zip) => {
            if (err) return resolve(false);
            let size = 0;
            zip.on('error',() => resolve(false));
            zip.on('entry',entry => {
                size += entry.uncompressedSize;
                if (zip.entryCount > 2000 || size > 64*MiB) { zip.close(); return resolve(false); }
                zip.readEntry();
            });
            zip.on('end',() => resolve(true));
            zip.readEntry();
        });
    });
}
async function matches(file,ext) {
    try {
        if (['.txt','.md'].includes(ext)) {
            const bytes = fs.readFileSync(file);
            return !bytes.includes(0) && require('node:buffer').isUtf8(bytes);
        }
        if (['.docx','.xlsx','.pptx'].includes(ext) && !await boundedOffice(file)) return false;
        const {fileTypeFromFile} = await import('file-type');
        const type = await fileTypeFromFile(file);
        if (!type) return false;
        if (['.doc','.xls','.ppt'].includes(ext)) return type.ext === 'cfb';
        const aliases = {'.jpeg':'jpg','.heif':'heic','.ogg':'opus'};
        return '.'+type.ext === ext || aliases[ext] === type.ext;
    } catch { return false; }
}
module.exports = {matches,space};
