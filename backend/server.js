// 加载环境变量（必须在最前面）
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');
const os = require('os');

// 初始化数据库
require('./db');

const app = express();
const PORT = 3001;

// 中间件
app.use(cors({
    origin: process.env.CORS_ORIGIN || true, // 生产环境应限制为实际域名
    credentials: true
}));
app.use(express.json({ limit: '10mb' }));

// API 路由（放在静态文件之前，优先匹配）
app.use('/api/auth', require('./routes/auth'));
app.use('/api/notes', require('./routes/notes'));
app.use('/api/schedules', require('./routes/schedules'));
app.use('/api/tags', require('./routes/tags'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/voice', require('./routes/voice'));
app.use('/api/attachments', require('./routes/attachments'));
app.use('/api/share', require('./routes/share'));

// 静态文件服务 - 附件访问（仅限缩略图等公开资源，文件下载走认证API）
const uploadsPath = path.join(__dirname, 'uploads');
app.use('/uploads/thumbnails', express.static(path.join(uploadsPath, 'thumbnails')));

// 管理后台入口
app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, '../admin.html'));
});

// 管理后台静态文件
app.use('/admin-assets', express.static(path.join(__dirname, '../')));

// App 端：提供构建后的前端文件
const appDistPath = path.join(__dirname, '../frontend/dist');
app.use(express.static(appDistPath));

// SPA fallback：所有非 API、非 admin 的请求都返回 index.html
app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path === '/admin') return next();
    const indexPath = path.join(appDistPath, 'index.html');
    res.sendFile(indexPath, (err) => {
        if (err) {
            res.status(503).type('html').send(`<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"/><title>QuickNote</title></head>
<body style="font-family:sans-serif;padding:32px;line-height:1.6;">
<h2>前端尚未构建</h2>
<p>请任选一种方式访问：</p>
<ul>
<li>开发模式：在 <code>frontend</code> 目录运行 <code>npm run dev</code>，打开 <a href="http://localhost:5173">http://localhost:5173</a></li>
<li>生产模式：在 <code>frontend</code> 目录运行 <code>npm run build</code> 后刷新本页</li>
</ul>
</body></html>`);
        }
    });
});

// 错误处理
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ code: 500, message: '服务器内部错误' });
});

// 获取本机 IP
function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'localhost';
}

app.listen(PORT, '0.0.0.0', () => {
    const ip = getLocalIP();
    console.log('');
    console.log('  ╔══════════════════════════════════════╗');
    console.log('  ║    QuickNote 速记通 · 服务已启动      ║');
    console.log('  ╠══════════════════════════════════════╣');
    console.log(`  ║  📱 App:   http://${ip}:${PORT}    ║`);
    console.log(`  ║  💻 管理:  http://${ip}:${PORT}/admin ║`);
    console.log(`  ║  🏠 本地:  http://localhost:${PORT}     ║`);
    console.log('  ╚══════════════════════════════════════╝');
    console.log('');
    console.log('  📱 手机访问：连接同一 WiFi，打开上方 App 地址');
    console.log('  💡 安装到桌面：浏览器菜单 → "添加到主屏幕"');
    console.log('');
});
