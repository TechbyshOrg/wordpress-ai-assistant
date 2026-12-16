'use strict';
/**
 * Test-site configuration from environment variables (or tests/e2e/.env.local, which is git-ignored).
 * Nothing here has a machine-specific default: the suite refuses to run until it is pointed at a
 * site that was explicitly marked disposable (see tests/README.md).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const localEnv = path.join(__dirname, '..', '.env.local');
if (fs.existsSync(localEnv)) {
    fs.readFileSync(localEnv, 'utf8').split(/\r?\n/).forEach((line) => {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
        if (m && !(m[1] in process.env)) {
            process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
        }
    });
}

const need = (name) => {
    const v = process.env[name];
    if (!v) {
        throw new Error(`Set ${name} (see tests/README.md).`);
    }
    return v;
};

module.exports = {
    url: () => need('WACDMG_E2E_URL').replace(/\/+$/, ''),
    wpPath: () => need('WACDMG_E2E_WP_PATH'),
    user: () => need('WACDMG_E2E_USER'),
    pass: () => need('WACDMG_E2E_PASS'),
    // "wp" on PATH by default; or the path to wp-cli.phar together with WACDMG_E2E_PHP.
    wpCli: () => process.env.WACDMG_E2E_WP_CLI || 'wp',
    php: () => process.env.WACDMG_E2E_PHP || '',
    // A Chrome/Chromium/Edge executable. Without it the installed Microsoft Edge or Chrome is used.
    browser: () => process.env.WACDMG_E2E_BROWSER || '',
    channel: () => process.env.WACDMG_E2E_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome'),
    artifacts: () => process.env.WACDMG_E2E_ARTIFACTS || path.join(os.tmpdir(), 'wacdmg-e2e'),
    headed: () => process.env.WACDMG_E2E_HEADED === '1',
};
