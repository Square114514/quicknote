process.env.NODE_ENV = 'test';
const config = require('../config');
config.origins.push('http://127.0.0.1:43137');
const server = require('../server').listen(43137, '127.0.0.1');
process.once('SIGTERM', () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
});
