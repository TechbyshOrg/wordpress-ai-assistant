'use strict';
/**
 * Browser session helpers (playwright-core, no bundled browser download).
 */
const fs = require('fs');
const path = require('path');
const env = require('./env');

let playwright;
try {
    playwright = require('playwright-core');
} catch (e) {
    throw new Error('Run "npm install" in tests/e2e first.');
}

async function launch({ width = 1440, height = 900 } = {}) {
    const opts = { headless: !env.headed() };
    if (env.browser()) {
        opts.executablePath = env.browser();
    } else {
        opts.channel = env.channel();
    }
    const browser = await playwright.chromium.launch(opts);
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const base = env.url();
    const errors = [];
    const apiCalls = [];
    const bodies = [];
    page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`[${page.url().replace(base, '')}] ${m.text()}`);
    });
    page.on('pageerror', (e) => errors.push(`[${page.url().replace(base, '')}] pageerror ${e.message}`));
    page.on('request', (r) => {
        const m = r.url().match(/wacdmg(?:\/|%2F)v1(?:\/|%2F)([a-z-]+)/);
        if (m) apiCalls.push(m[1]);
    });
    page.on('response', async (r) => {
        if (r.status() >= 500) {
            errors.push(`[${page.url().replace(base, '')}] HTTP ${r.status()} ${r.url().replace(base, '')}`);
        }
        if (/wacdmg/.test(r.url())) {
            try { bodies.push(await r.text()); } catch (e) { /* navigation */ }
        }
    });
    return {
        browser, context, page, base, errors, apiCalls, bodies,
        /** Mock provider scenario for the following requests (cookie read by the mock mu-plugin). */
        scenario: (s) => context.addCookies([{ name: 'wacdmg_mock_scenario', value: s, url: base }]),
        close: () => browser.close(),
    };
}

async function login(session, user = env.user(), pass = env.pass()) {
    const { page, base } = session;
    await page.goto(`${base}/wp-login.php`);
    await page.fill('#user_login', user);
    await page.fill('#user_pass', pass);
    await Promise.all([page.waitForNavigation(), page.click('#wp-submit')]);
    if (/wp-login\.php/.test(page.url())) {
        throw new Error(`Login failed for ${user}.`);
    }
}

/** Console errors that are not ours to fix (browser policy notices, expected HTTP status lines). */
// AIOSEO's spell checker tries to download a dictionary, which the offline test site blocks.
// Elementor 4 requests its own "angie/v1" route, which is not registered on this site (seen with this
// plugin deactivated as well), and reports it as an uncaught "HTTP error 404 ... rest_no_route".
// Generic "status of 500" console lines are dropped because every 5xx is also logged with its URL.
const IGNORED_CONSOLE = /favicon|Permissions policy violation: unload|\[AIOSEO SpellChecker\]|aioseo\/v1\/spell-checker\/download-dictionary|action=elementor\] pageerror HTTP error 404: \{"code":"rest_no_route"|Failed to load resource: the server responded with a status of (400|401|403|404|409|429|500|502)/;

const unexpectedErrors = (errors) => errors.filter((e) => !IGNORED_CONSOLE.test(e));

const shot = async (target, name) => {
    const dir = path.join(env.artifacts(), 'screens');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${name}.png`);
    await target.screenshot({ path: file });
    return file;
};

module.exports = { launch, login, unexpectedErrors, shot };
