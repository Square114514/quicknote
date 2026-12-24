const config = require('../config');
const fs = require('node:fs');
fs.mkdirSync(config.uploads, { recursive: true, mode: 0o700 });
fs.closeSync(fs.openSync(config.dbPath, 'wx', 0o600));
require('../db').close();
