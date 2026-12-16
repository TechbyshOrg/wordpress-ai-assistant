'use strict';
/**
 * Quick smoke check for the oldest supported WordPress (6.0), or any disposable test site:
 * runs tests/php/smoke.php through WP-CLI, then checks that the Settings page and the block
 * editor panels render without console errors. Mocked providers only.
 *
 *   WACDMG_E2E_URL=... WACDMG_E2E_WP_PATH=... node run.js smoke
 */
const path = require('path');
const { launch, login, unexpectedErrors, shot } = require('../lib/browser');
const { wp } = require('../lib/wp');

module.exports = async ({ check, info, step }) => {
    await step('PHP smoke (tests/php/smoke.php)', async () => {
        const out = wp(['eval-file', path.resolve(__dirname, '..', '..', 'php', 'smoke.php')], { allowFail: true });
        String(out || '').split(/\r?\n/).filter((l) => /^(PASS|FAIL) /.test(l)).forEach((l) => check(l.startsWith('PASS'), `smoke: ${l.slice(5)}`));
        const result = String(out || '').match(/Result: .*/);
        info(result ? result[0] : 'smoke.php printed no result line');
        check(!!result, 'smoke: smoke.php ran to the end');
    });

    const s = await launch();
    const { page, base } = s;
    try {
        await login(s);
        await s.scenario('ok');
        await step('Settings page and block editor panels render', async () => {
            await Promise.all([
                page.waitForResponse((r) => /get-settings/.test(r.url())),
                page.goto(`${base}/wp-admin/admin.php?page=wacdmg-settings`),
            ]);
            await page.waitForSelector('button[data-action="save-and-test"]', { timeout: 20000 });
            await page.waitForTimeout(800);
            const badge = await page.locator('button[data-action="save-and-test"]').locator('xpath=..').locator('.wacdmg-status').textContent();
            info(`smoke: settings badge: ${badge}`);
            check(/Connected|Saved, not tested/.test(badge), 'smoke: Settings page renders with the saved configuration', badge);
            await shot(page, 'smoke-settings');

            await page.goto(`${base}/wp-admin/post-new.php`);
            await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/editor') && wp.data.select('core/editor').getCurrentPostId(), null, { timeout: 30000 });
            await page.evaluate(() => {
                try {
                    if (wp.data.select('core/edit-post').isFeatureActive('welcomeGuide')) {
                        wp.data.dispatch('core/edit-post').toggleFeature('welcomeGuide');
                    }
                } catch (e) { /* not on every version */ }
                try { wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/document'); } catch (e) { /* idem */ }
            });
            await page.waitForTimeout(2000);
            check(await page.locator('button.components-panel__body-toggle:has-text("AI SEO Assistant")').count() === 1, 'smoke: block editor shows the AI SEO document panel');
            await page.evaluate(() => {
                const b = wp.blocks.createBlock('core/paragraph', { content: 'Hello from the smoke test' });
                wp.data.dispatch('core/block-editor').insertBlocks(b);
                wp.data.dispatch('core/block-editor').selectBlock(b.clientId);
                wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/block');
            });
            await page.waitForTimeout(1500);
            // Newer WordPress versions open some blocks on a "Styles" inspector tab; the panel is under "Settings".
            const settingsTab = page.locator('.block-editor-block-inspector [role="tab"]:has-text("Settings")');
            if (await settingsTab.count()) {
                await settingsTab.first().click();
                await page.waitForTimeout(500);
            }
            check(await page.locator('button.components-panel__body-toggle:has-text("AI Content Generator")').count() === 1, 'smoke: paragraph block shows the AI Content Generator panel');
            await shot(page, 'smoke-block-editor');
            const errs = unexpectedErrors(s.errors);
            check(errs.length === 0, 'smoke: no console errors or HTTP 5xx', errs.slice(0, 4).join(' || '));
        });
    } finally {
        await s.close();
    }
};
