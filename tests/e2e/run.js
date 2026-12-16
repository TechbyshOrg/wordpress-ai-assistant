'use strict';
/**
 * Browser test runner.
 *
 *   node run.js                 run every spec except the design-* screenshot specs
 *   node run.js seo editors     run the named specs (files in specs/)
 *
 * Needs a disposable test site; see tests/README.md.
 */
const fs = require('fs');
const path = require('path');
const { assertDisposableSite } = require('./lib/wp');
const report = require('./lib/report');

(async () => {
    const dir = path.join(__dirname, 'specs');
    const all = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, '')).sort();
    const wanted = process.argv.slice(2).length ? process.argv.slice(2) : all.filter((n) => !n.startsWith('design-'));
    const unknown = wanted.filter((n) => !all.includes(n));
    if (unknown.length) {
        console.error(`Unknown spec(s): ${unknown.join(', ')}. Available: ${all.join(', ')}`);
        process.exit(2);
    }
    try {
        assertDisposableSite();
    } catch (e) {
        console.error(e.message);
        process.exit(2);
    }
    for (const name of wanted) {
        console.log(`\n=== ${name}`);
        // eslint-disable-next-line global-require, import/no-dynamic-require
        await require(path.join(dir, name))(report);
    }
    process.exit(report.summary() ? 1 : 0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
