module.exports = function limit(max, backoff = false) {
    const clients = new Map();
    setInterval(() => {
        for (const [ip, row] of clients) if (row.until < Date.now()) clients.delete(ip);
    }, 60000).unref();
    return (req, res, next) => {
        const now = Date.now();
        let row = clients.get(req.ip);
        if (!row || row.until < now) {
            row = { until: now + 60000, count: 0, failures: 0, retry: 0 };
            clients.set(req.ip, row);
        }
        if (++row.count > max || now < row.retry) return res.status(429).json({ code: 429, message: '操作频繁，请稍后重试' });
        if (backoff) res.on('finish', () => {
            if (res.statusCode >= 400 && ++row.failures >= 3) row.retry = Date.now() + Math.min(30000, 1000 * 2 ** (row.failures - 3));
        });
        next();
    };
};
