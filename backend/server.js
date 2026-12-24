const config = require('./config');
if (config.prod && !require('node:fs').statSync(config.uploads,{throwIfNoEntry:false})?.isDirectory()) {
    throw Error('请检查 UPLOAD_DIR');
}
const db = require('./db');
const express = require('express');
const path = require('node:path');
const app = express();
app.disable('x-powered-by');
if (config.prod) app.set('trust proxy', 'loopback');
app.use((req,res,next) => {
    res.set({
        'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer',
        'X-Frame-Options':'DENY', 'Cache-Control':'no-store',
        'Content-Security-Policy': "object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    });
    if (req.headers.origin && !config.origins.includes(req.headers.origin)) return res.status(403).json({code:403,message:'来源未授权'});
    next();
});
app.use(require('cors')({ origin:config.origins }));
const { authMiddleware, permit } = require('./middleware/auth');
app.use('/api/ai/upload-base64',authMiddleware,permit('ai'),permit('upload'),express.json({limit:'15mb',inflate:false}));
app.use('/api/notes/backup/restore',authMiddleware,express.json({limit:'10mb',inflate:false}));
app.use('/api/auth',express.json({limit:'8kb',inflate:false}));
app.use(express.json({ limit:'2mb', inflate:false }));
app.get('/api/health', (req,res) => res.json({code:200,ok:!!db.prepare('SELECT 1').get()}));
for (const name of ['auth','notes','schedules','tags','ai','admin','voice','attachments','share']) {
    app.use('/api/' + name, require('./routes/' + name));
}
app.get('/admin.js',(req,res) => res.sendFile(path.resolve(__dirname,'../admin.js')));
app.get('/admin',(req,res,next) => {
    res.set('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    next();
});
app.get('/admin', (req,res) => res.sendFile(path.resolve(__dirname,'../admin.html')));
app.use(['/admin-assets','/uploads','/api'], (req,res) => res.status(404).json({code:404,message:'未找到'}));
const dist = path.resolve(__dirname,'../frontend/dist');
app.use(express.static(dist));
app.get('*',(req,res) => res.sendFile(path.join(dist,'index.html')));
app.use((err,req,res,next) => {
    if (res.headersSent) return res.destroy();
    const code = err.status === 413 ? 413 : err.status === 400 || err.name === 'MulterError' ? 400 : 500;
    if (code === 500) console.error('请求处理异常',req.method);
    res.status(code).json({code,message:code === 500 ? '服务异常' : '请求格式或大小不符合要求'});
});
if (require.main === module) {
    const server = app.listen(config.port,config.host);
    const stopVoice = require('./routes/voice').attach(server);
    for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => {
        stopVoice();
        server.close(() => { db.close(); process.exit(0); });
        setTimeout(() => process.exit(1),70000).unref();
    });
}
module.exports = app;
