#!/usr/bin/env node
/**
 * Installs (or with --remove, removes) the test mu-plugins on the disposable test site named by
 * WACDMG_E2E_WP_PATH (environment or tests/e2e/.env.local):
 *
 *   tests/php/mock-provider.php  -> wp-content/mu-plugins/wacdmg-mock-provider.php
 *   tests/php/test-fixtures.php  -> wp-content/mu-plugins/wacdmg-test-fixtures.php
 *
 *   node tests/bin/setup-test-site.mjs
 *   node tests/bin/setup-test-site.mjs --remove
 *
 * It never edits wp-config.php. Both files do nothing unless the site defines
 * WACDMG_TEST_SITE as true, so it stops if that line is missing.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const env = require('../e2e/lib/env.js');

const here = dirname(fileURLToPath(import.meta.url));
const site = resolve(env.wpPath());
const mu = join(site, 'wp-content', 'mu-plugins');
const files = [
    [join(here, '..', 'php', 'mock-provider.php'), join(mu, 'wacdmg-mock-provider.php')],
    [join(here, '..', 'php', 'test-fixtures.php'), join(mu, 'wacdmg-test-fixtures.php')],
];

if (process.argv.includes('--remove')) {
    for (const [, to] of files) {
        rmSync(to, { force: true });
        console.log(`removed ${to}`);
    }
    process.exit(0);
}

const config = [join(site, 'wp-config.php'), join(site, '..', 'wp-config.php')].find((f) => existsSync(f));
if (!config) {
    console.error(`No wp-config.php found for ${site}.`);
    process.exit(2);
}
if (!/define\(\s*['"]WACDMG_TEST_SITE['"]\s*,\s*true\s*\)/.test(readFileSync(config, 'utf8'))) {
    console.error(`${config} does not mark the site as disposable. If this really is a throwaway test site, add:\n\n  define( 'WACDMG_TEST_SITE', true );\n`);
    process.exit(2);
}
mkdirSync(mu, { recursive: true });
for (const [from, to] of files) {
    copyFileSync(from, to);
    console.log(`installed ${to}`);
}
