// Makes `node --test web/tests/` work: Node opens a folder by running its index.js.
// This loads every *.test.mjs file next to it.
const fs = require('node:fs');
for (const file of fs.readdirSync(__dirname)) if (file.endsWith('.test.mjs')) import('./' + file);
