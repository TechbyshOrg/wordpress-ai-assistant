'use strict';
/**
 * Phase 3 screenshots and visual QA (not a test of behaviour; excluded from the default run).
 * Captures the screens added or changed in 2.2.0 phase 3: Content Overview states, writing
 * preferences, template preview and variables, token usage, provider error details, the classic
 * editor toolbar and status menu, review hints and editing modes, Bulk Fill conflicts and
 * placeholders, mobile navigation, and right-to-left layouts. Also measures layout problems
 * (horizontal overflow, the apply bar covering content) and records them as checks.
 *
 *   WACDMG_DESIGN_OUT=<folder> node run.js design-phase3
 *
 * All AI output comes from the local mock provider; no provider is contacted. Data is synthetic
 * (tests/php/product-fixtures.php) and removed afterwards; settings, usage and locale are restored.
 */
const fs = require('fs');
const path = require('path');
const env = require('../lib/env');
const { launch, login } = require('../lib/browser');
const { evalPhp, evalJson } = require('../lib/wp');

const php = (s) => s.replace(/\n\s*/g, ' ');
const PLUGIN_DIR = 'wp-content/plugins/wacdmg-ai-content-assistant';

module.exports = async ({ check, info }) => {
    const out = path.resolve(process.env.WACDMG_DESIGN_OUT || path.join(env.artifacts(), 'design-phase3'));
    fs.mkdirSync(out, { recursive: true });
    const shots = [];
    const notes = [];
    const qa = [];
    const backup = evalPhp(php(`echo base64_encode( wp_json_encode( array(
        'creds' => get_option( 'wacdmg_ai_creds' ), 'usage' => get_option( 'wacdmg_usage' ),
        'writing' => get_option( 'wacdmg_writing_preferences' ), 'templates' => get_option( 'wacdmg_templates' ) ) ) );`));
    const adminId = Number(evalPhp(`$u = get_user_by( 'login', getenv( 'WACDMG_E2E_USER' ) ?: 'admin' ); echo $u ? $u->ID : 1;`));

    const fx = evalJson(php(`require_once ABSPATH . '${PLUGIN_DIR}/tests/php/product-fixtures.php'; echo wp_json_encode( wacdmg_fixtures_create() );`));
    // A product changed by someone else during Bulk Fill, and three empty products without images.
    const bulk = evalJson(php(`$o = array(); foreach ( array( 'Recycled Wool Throw', 'Stoneware Mug', 'Bamboo Cutting Board' ) as $t ) {
        $id = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => $t, 'post_content' => '' ) );
        wp_set_object_terms( $id, 'simple', 'product_type' ); update_post_meta( $id, '_wacdmg_fixture', 'design' ); $o[] = $id; } echo wp_json_encode( $o );`));
    const cleanup = () => evalPhp(php(`require_once ABSPATH . '${PLUGIN_DIR}/tests/php/product-fixtures.php'; wacdmg_fixtures_delete();
        foreach ( array( ${bulk.join(',')} ) as $id ) { wp_delete_post( $id, true ); }
        delete_option( 'wacdmg_content_insights' ); delete_option( 'wacdmg_content_insights_stale' ); delete_transient( 'wacdmg_content_insights_lock' );`));

    const s = await launch({ width: 1440, height: 900 });
    const { page, base } = s;
    const admin = (q) => `${base}/wp-admin/admin.php?page=${q}`;
    const capture = async (file, title, { full = false, note = '', target = page, before = '', p = page, size = '1440x900' } = {}) => {
        await p.waitForTimeout(400);
        await target.screenshot({ path: path.join(out, file), fullPage: full });
        shots.push({ file, title, note, before, size: `${size} ${target === p ? (full ? 'full page' : 'viewport') : 'element'}` });
    };
    const attempt = async (title, fn) => {
        try {
            await fn();
        } catch (e) {
            notes.push({ title, reason: `Not captured: ${e.message.split('\n')[0].slice(0, 200)}` });
            info(`phase3: ${title} not captured: ${e.message.split('\n')[0]}`);
        }
    };
    const qaCheck = (cond, name, detail = '') => {
        qa.push({ name, ok: !!cond, detail });
        check(cond, `visual QA: ${name}`, detail);
    };
    const center = (loc) => loc.first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const overflow = (p) => p.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: window.innerWidth }));
    const openProduct = async (id, p = page) => {
        await p.goto(`${base}/wp-admin/post.php?post=${id}&action=edit`);
        await p.waitForSelector('#wacdmg-write-with-ai', { timeout: 30000 });
        await p.waitForTimeout(800);
    };
    const runAction = async (menuId, action, p = page) => {
        await p.click(`#${menuId}`);
        await p.locator(`.wacdmg-menu-item[data-action="${action}"]:visible`).first().click();
        await p.locator('.wacdmg-compose button[data-action="generate"]').click();
    };

    try {
        await login(s);
        await s.scenario('realistic');
        evalPhp(`delete_option( 'wacdmg_content_insights' ); delete_option( 'wacdmg_content_insights_stale' ); delete_option( 'wacdmg_writing_preferences' );`);

        // ------------------------------------------------------------------ Content Overview
        await attempt('Content Overview: not calculated', async () => {
            await page.goto(admin('wacdmg-overview'));
            await page.waitForSelector('#wacdmg-insights-title', { timeout: 20000 });
            await center(page.locator('.wacdmg-insights'));
            const calls = s.apiCalls.filter((c) => c === 'content-insights-scan').length;
            qaCheck(calls === 0, 'Overview does not start a scan on page load', String(calls));
            await capture('P01-overview-insights-none.png', 'Content Overview before the first check: nothing is scanned until you ask', { before: '05-overview-dashboard.png' });
        });
        await attempt('Content Overview: running', async () => {
            // Hold the "continue" request so the progress state stays on screen.
            let release;
            const held = new Promise((r) => { release = r; });
            await page.route('**/content-insights-scan*', async (route) => {
                if (/"action":"continue"/.test(route.request().postData() || '')) {
                    await held;
                }
                await route.continue();
            });
            await page.click('button[data-action="scan-content"]');
            await page.waitForSelector('.wacdmg-insights-progress', { timeout: 20000 });
            await center(page.locator('.wacdmg-insights'));
            await capture('P02-overview-insights-running.png', 'Content Overview while checking: progress in batches, button disabled');
            release();
            await page.unroute('**/content-insights-scan*');
            await page.waitForSelector('.wacdmg-insights-table', { timeout: 60000 });
        });
        await attempt('Content Overview: done', async () => {
            await center(page.locator('.wacdmg-insights'));
            await capture('P03-overview-insights-done.png', 'Content Overview counts with links to the products, the images and Bulk Fill (first 20); calculated time');
        });
        await attempt('Content Overview: products list', async () => {
            const link = page.locator('.wacdmg-insights-table tr[data-metric="missing_description"] a').first();
            await Promise.all([page.waitForNavigation(), link.click()]);
            await page.waitForSelector('.wacdmg-insight-notice', { timeout: 20000 });
            await capture('P04-insights-products-list.png', 'Products list filtered to "without a description", with the count, calculated time and "Show all"');
        });
        await attempt('Content Overview: stale', async () => {
            evalPhp(`wp_update_post( array( 'ID' => ${fx.minimal}, 'post_content' => 'Edited after the check.' ) );`);
            await page.goto(admin('wacdmg-overview'));
            await page.waitForSelector('.wacdmg-insights-table', { timeout: 20000 });
            await center(page.locator('.wacdmg-insights'));
            await capture('P05-overview-insights-stale.png', 'Content Overview after a product changed: "Refresh counts" suggested; old counts still shown');
            evalPhp(`wp_update_post( array( 'ID' => ${fx.minimal}, 'post_content' => '' ) );`);
        });

        // ------------------------------------------------------------------ Settings: writing preferences
        await attempt('Writing preferences', async () => {
            await page.goto(admin('wacdmg-settings'));
            await page.waitForSelector('button[data-section="writing"]', { timeout: 20000 });
            await page.click('button[data-section="writing"]');
            await page.waitForTimeout(500);
            await page.locator('details.wacdmg-disclosure summary').first().click();
            await page.fill('input[id$="-audience"]', 'Home cooks who want durable kitchen tools');
            await page.fill('input[id$="-brand"]', 'Northfield Goods');
            await page.fill('textarea[id$="-voice"]', 'Warm and plain-spoken; short sentences; no slang.');
            await page.fill('input[id$="-avoid"]', 'cheap, best ever');
            await capture('P06-settings-writing-advanced.png', 'Writing Preferences with brand voice and advanced options, character counts', { full: true, before: '12-settings-writing.png' });
            await page.locator('details.wacdmg-disclosure summary').nth(1).click();
            await center(page.locator('details.wacdmg-disclosure').nth(1));
            await capture('P07-settings-what-is-sent.png', '"What is sent to your AI provider": only what each task needs; prices, SKUs, stock, notes and private fields never by default');
            await page.click('button[data-action="save-settings"], .wacdmg-settings-actions .button-primary');
            await page.waitForTimeout(1200);
            await page.click('button[data-action="reset-writing"]');
            await center(page.locator('.wacdmg-confirm'));
            await capture('P08-settings-writing-reset.png', 'Reset writing preferences asks for confirmation in the page; tone and language are kept');
            await page.locator('.wacdmg-confirm').getByRole('button', { name: 'Reset preferences' }).click();
            await page.waitForTimeout(800);
        });

        // ------------------------------------------------------------------ Templates
        await attempt('Template preview', async () => {
            await page.goto(admin('wacdmg-content-templates'));
            await page.waitForSelector('.wacdmg-template-name', { timeout: 20000 });
            await page.locator('.wacdmg-template-name').first().click();
            await page.waitForSelector('.wacdmg-template-preview .wacdmg-prompt-preview', { timeout: 15000 });
            await center(page.locator('.wacdmg-template-detail'));
            await capture('P09-template-preview.png', 'Selecting a template name previews it, filled from a sample product (no AI request)', { before: '18-templates-search-preview.png' });
            await page.locator('.wacdmg-list-item').first().locator('.wacdmg-list-actions button[aria-haspopup="menu"]').click();
            await page.waitForTimeout(300);
            await capture('P10-template-row-menu.png', 'Row menu: Edit, Duplicate, Copy prompt (Restore original or Delete where they apply)', { before: '17-templates.png' });
            await page.keyboard.press('Escape');
        });
        await attempt('Template editor', async () => {
            await page.click('.wacdmg-page-title .button-primary');
            await page.waitForSelector('textarea[id$="-prompt"]', { timeout: 10000 });
            await page.fill('input[id$="-name"]', 'Gift guide blurb');
            await page.fill('textarea[id$="-prompt"]', 'Write a short gift-guide blurb for {{product_name}} aimed at {{target_audience}}. Mention {{materail}} if known. ');
            await page.click('button[id$="-insert"]');
            await page.waitForTimeout(300);
            await capture('P11-template-insert-variable.png', 'Template editor: "Insert variable" menu grouped by product and any content; misspelled {{materail}} flagged', { full: true });
            await page.keyboard.press('Escape');
            await page.click('button[data-action="preview-template"]');
            await page.waitForSelector('.wacdmg-template-preview .wacdmg-prompt-preview', { timeout: 15000 });
            await center(page.locator('.wacdmg-template-preview'));
            await capture('P12-template-editor-preview.png', 'Unsaved template previewed with a sample product; unknown variable listed; full request size shown');
        });

        // ------------------------------------------------------------------ Usage tokens
        await attempt('Usage tokens', async () => {
            evalPhp(php(`delete_option( 'wacdmg_usage' ); wp_set_current_user( ${adminId} );
                foreach ( array( 'realistic', 'realistic', 'realistic', 'no_usage' ) as $sc ) {
                    update_option( 'wacdmg_mock_scenario', $sc );
                    $r = new WP_REST_Request( 'POST', '/wacdmg/v1/generate-description' );
                    $r->set_param( 'task', 'description' ); $r->set_param( 'post_id', ${fx.tee} ); $r->set_param( 'post_type', 'product' );
                    rest_do_request( $r );
                }
                delete_option( 'wacdmg_mock_scenario' );`));
            await page.goto(admin('wacdmg-usage-log'));
            await page.waitForSelector('.wacdmg-token-split, .wacdmg-facts', { timeout: 20000 });
            await page.waitForTimeout(800);
            await capture('P13-usage-tokens.png', 'Usage Log: tokens reported by the provider (input / output), with requests that reported none counted, never estimated', { full: true, before: '19-usage-log.png' });
        });

        // ------------------------------------------------------------------ Classic editor
        await attempt('Classic toolbar and status', async () => {
            await openProduct(fx.minimal);
            await center(page.locator('#wp-content-media-buttons'));
            await capture('P14-classic-toolbar.png', 'Classic editor: "Write with AI", "More AI tools" and the content status next to Add Media', { before: '21-classic-write-with-ai.png' });
            await page.click('#wacdmg-content-status');
            await page.waitForTimeout(300);
            await capture('P15-classic-status-menu.png', 'Content status menu: missing, short and filled fields, each with its action (replaces the "Empty: …" list)');
            await page.keyboard.press('Escape');
        });
        await attempt('Review: limited context', async () => {
            await runAction('wacdmg-write-with-ai', 'gen-desc');
            await page.waitForSelector('.wacdmg-review .wacdmg-review-hints', { timeout: 20000 });
            await center(page.locator('.wacdmg-review'));
            await capture('P16-review-limited.png', 'Product with few details: the suggestion is kept short and the review says why');
        });
        await attempt('Review: unsupported claims', async () => {
            await s.scenario('claims');
            await openProduct(fx.tee);
            await runAction('wacdmg-write-with-ai', 'gen-desc');
            await page.waitForSelector('.wacdmg-review .wacdmg-hint.is-warning', { timeout: 20000 });
            await center(page.locator('.wacdmg-review'));
            await capture('P17-review-claims.png', 'Suggestion with claims the product data does not support (warranty, origin, shipping): flagged for review', { before: '25-classic-review.png' });
            await s.scenario('realistic');
        });
        await attempt('Review: edit modes', async () => {
            await openProduct(fx.tee);
            await runAction('wacdmg-write-with-ai', 'gen-desc');
            const review = page.locator('.wacdmg-review').first();
            await review.locator('.wacdmg-segment[data-mode="visual"]').waitFor({ timeout: 20000 });
            await review.locator('.wacdmg-segment[data-mode="visual"]').click();
            await review.locator('.wacdmg-visual-editor').click();
            await page.keyboard.press('End');
            await page.keyboard.type(' Edited by the reviewer.');
            await center(review);
            await capture('P18-review-visual-edit.png', 'Edit mode: light visual editing (bold, italic, list) with "Restore suggestion"');
            await review.locator('.wacdmg-segment[data-mode="source"]').click();
            await center(review);
            await capture('P19-review-html-source.png', 'HTML mode: the sanitized source, for advanced edits');
        });
        await attempt('Provider error details', async () => {
            await s.scenario('invalid_key');
            await openProduct(fx.tee);
            await runAction('wacdmg-write-with-ai', 'gen-desc');
            await page.waitForSelector('#wacdmg-description-container .wacdmg-notice.is-error .wacdmg-error-details', { timeout: 20000 });
            await page.click('#wacdmg-description-container .wacdmg-error-details summary');
            await center(page.locator('#wacdmg-description-container .wacdmg-notice.is-error'));
            await capture('P20-error-details.png', 'Provider error: short explanation and next step first; the provider\'s own message under "Technical details"', { before: '32-classic-error.png' });
            const text = await page.locator('#wacdmg-description-container .wacdmg-notice.is-error').innerText();
            qaCheck(!/sk-test|VALIDKEY|SECRET/i.test(text), 'error notice shows no key material', text.slice(0, 120));
            await s.scenario('realistic');
        });

        // ------------------------------------------------------------------ Bulk Fill
        await attempt('Bulk Fill: ready', async () => {
            await page.goto(admin(`wacdmg-bulk-products&wacdmg_ids=${bulk.join(',')}`));
            await page.waitForFunction((n) => document.querySelectorAll('.wacdmg-bulk-item').length === n, bulk.length, { timeout: 20000 });
            qaCheck(await page.locator('.wacdmg-bulk-thumb.is-placeholder .dashicons-format-image').count() === bulk.length, 'products without an image show the WordPress image placeholder');
            await capture('P21-bulk-ready.png', 'Bulk Fill: counts (selected, with fields to fill, generated, awaiting review) and image placeholders', { before: '42-bulk-ready.png' });
        });
        await attempt('Bulk Fill: conflict', async () => {
            for (const label of ['Tags', 'Categories', 'SEO title and description']) {
                const box = page.locator('.wacdmg-fieldset label', { hasText: label }).locator('input');
                if (await box.count() && await box.isChecked()) await box.uncheck();
            }
            await page.click('#wacdmg-bulk-generate');
            await page.waitForSelector('#wacdmg-bulk-apply:not([disabled])', { timeout: 120000 });
            await page.waitForFunction(() => !document.getElementById('wacdmg-bulk-stop'), null, { timeout: 120000 });
            qaCheck(await page.locator('.wacdmg-bulk-config-summary').count() === 1, 'settings collapse to a summary once generation starts');
            await page.evaluate(() => window.scrollTo(0, 0));
            await capture('P22-bulk-config-summary.png', 'After generating: the settings collapse to one summary line with "Change"');
            evalPhp(`wp_update_post( array( 'ID' => ${bulk[1]}, 'post_content' => '<p>Written by a colleague meanwhile.</p>' ) );`);
            await page.click('#wacdmg-bulk-apply');
            await page.waitForSelector('.wacdmg-applybar dl', { timeout: 30000 });
            const row = page.locator(`.wacdmg-bulk-item[data-product-id="${bulk[1]}"]`);
            const toggle = row.locator('.wacdmg-bulk-toggle');
            if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
            await row.locator('.wacdmg-bulk-compare').waitFor({ timeout: 10000 });
            await center(row.locator('.wacdmg-bulk-compare'));
            await capture('P23-bulk-conflict.png', 'Conflict: the description changed after it was checked; current text shown next to the suggestion, left unticked', { before: '46-bulk-applied.png' });
            // The sticky apply bar must not cover the last row.
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            await page.waitForTimeout(300);
            const boxes = await page.evaluate(() => {
                const items = document.querySelectorAll('.wacdmg-bulk-item');
                const last = items[items.length - 1];
                const bar = document.querySelector('.wacdmg-applybar');
                return { last: last ? last.getBoundingClientRect().bottom : 0, bar: bar ? bar.getBoundingClientRect().top : 99999 };
            });
            qaCheck(boxes.last <= boxes.bar + 1, 'apply bar does not cover the last product at the end of the page', JSON.stringify(boxes));
            await capture('P24-bulk-applied.png', 'After Apply: applied, kept, conflicts and failed counts; the bar sits below the last product');
        });

        // ------------------------------------------------------------------ Narrow screens
        for (const width of [390, 360]) {
            const ctx = await s.browser.newContext({ viewport: { width, height: 844 } });
            const np = await ctx.newPage();
            np.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()));
            await login({ page: np, base });
            await ctx.addCookies([{ name: 'wacdmg_mock_scenario', value: 'realistic', url: base }]);
            const ncap = (file, title, opts = {}) => capture(file, title, { ...opts, p: np, target: opts.target || np, size: `${width}x844` });
            await attempt(`Narrow ${width} overview`, async () => {
                await np.goto(admin('wacdmg-overview'));
                await np.waitForSelector('#wacdmg-insights-title', { timeout: 20000 });
                const o = await overflow(np);
                qaCheck(o.scroll <= o.view + 1, `no horizontal overflow on Overview at ${width} px`, JSON.stringify(o));
                qaCheck(await np.locator('.wacdmg-nav-secondary').isHidden() && await np.locator('.wacdmg-nav-more').isVisible(), `secondary links move under "More" at ${width} px`);
                const navFit = await np.evaluate(() => { const n = document.querySelector('.wacdmg-page-nav .wacdmg-nav'); return n ? { scroll: n.scrollWidth, view: n.clientWidth } : null; });
                qaCheck(navFit && navFit.scroll <= navFit.view + 1, `all page tabs visible without scrolling at ${width} px`, JSON.stringify(navFit));
                await np.click('.wacdmg-nav-more > summary');
                await ncap(`P25-nav-more-${width}.png`, `Page navigation at ${width} px: Image Generator and Usage Log under "More"`, { before: width === 390 ? 'N1-overview-390.png' : 'N7-overview-360.png' });
                await np.click('.wacdmg-nav-more > summary');
                await np.locator('.wacdmg-insights').evaluate((el) => el.scrollIntoView({ block: 'start' }));
                await ncap(`P26-insights-${width}.png`, `Content Overview at ${width} px: rows stack, actions wrap`);
            });
            await attempt(`Narrow ${width} settings`, async () => {
                await np.goto(admin('wacdmg-settings'));
                await np.waitForSelector('.wacdmg-subnav-select select', { timeout: 20000 });
                qaCheck(await np.locator('.wacdmg-subnav').isHidden(), `settings sections use a select at ${width} px`);
                await np.selectOption('.wacdmg-subnav-select select', 'writing');
                await np.waitForTimeout(400);
                const o = await overflow(np);
                qaCheck(o.scroll <= o.view + 1, `no horizontal overflow on Settings at ${width} px`, JSON.stringify(o));
                await ncap(`P27-settings-select-${width}.png`, `Settings at ${width} px: section chosen from a list`, { before: width === 390 ? 'N2-settings-390.png' : '' });
            });
            await attempt(`Narrow ${width} templates`, async () => {
                await np.goto(admin('wacdmg-content-templates'));
                await np.waitForSelector('.wacdmg-template-name', { timeout: 20000 });
                const o = await overflow(np);
                qaCheck(o.scroll <= o.view + 1, `no horizontal overflow on Templates at ${width} px`, JSON.stringify(o));
                await ncap(`P28-templates-${width}.png`, `Templates at ${width} px with row menus`, { before: width === 360 ? 'N6-templates-360.png' : '' });
            });
            await attempt(`Narrow ${width} bulk`, async () => {
                evalPhp(`foreach ( array( ${bulk.join(',')} ) as $id ) { wp_update_post( array( 'ID' => $id, 'post_content' => '', 'post_excerpt' => '' ) ); }`);
                await np.goto(admin(`wacdmg-bulk-products&wacdmg_ids=${bulk.join(',')}`));
                await np.waitForSelector('#wacdmg-bulk-generate', { timeout: 20000 });
                await np.click('#wacdmg-bulk-generate');
                await np.waitForSelector('#wacdmg-bulk-apply:not([disabled])', { timeout: 120000 });
                await np.waitForFunction(() => !document.getElementById('wacdmg-bulk-stop'), null, { timeout: 120000 });
                await np.locator('.wacdmg-bulk-toggle').first().click();
                const o = await overflow(np);
                qaCheck(o.scroll <= o.view + 1, `no horizontal overflow on Bulk Fill at ${width} px`, JSON.stringify(o));
                await np.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
                await np.waitForTimeout(300);
                const b = await np.evaluate(() => {
                    const items = document.querySelectorAll('.wacdmg-bulk-item');
                    const last = items[items.length - 1];
                    const bar = document.querySelector('.wacdmg-applybar');
                    return { last: last ? last.getBoundingClientRect().bottom : 0, bar: bar ? bar.getBoundingClientRect().top : 99999 };
                });
                qaCheck(b.last <= b.bar + 1, `apply bar does not cover the last product at ${width} px`, JSON.stringify(b));
                await ncap(`P29-bulk-${width}.png`, `Bulk Fill review at ${width} px, scrolled to the end: the apply bar sits under the last product`, { before: width === 390 ? 'N4-bulk-review-390.png' : '' });
            });
            await ctx.close();
        }

        // ------------------------------------------------------------------ Right to left
        const langs = evalPhp(`echo implode( ',', get_available_languages() );`).split(',');
        for (const [code, name] of [['ar', 'Arabic'], ['fa_IR', 'Persian']]) {
            if (!langs.includes(code)) {
                notes.push({ title: `RTL ${name}`, reason: `Not captured: the ${name} core language pack (${code}) is not installed on the test site.` });
                continue;
            }
            evalPhp(`update_user_meta( ${adminId}, 'locale', '${code}' );`);
            try {
                await attempt(`RTL ${name} overview`, async () => {
                    await page.goto(admin('wacdmg-overview'));
                    await page.waitForSelector('#wacdmg-insights-title', { timeout: 20000 });
                    await center(page.locator('.wacdmg-insights'));
                    await capture(`P30-rtl-${code}-insights.png`, `Content Overview with the admin in ${name} (right to left)`,
                        { note: 'Plugin strings stay in English (no translation shipped); WordPress strings are translated.', before: code === 'ar' ? 'R1-rtl-overview.png' : '' });
                });
                await attempt(`RTL ${name} templates`, async () => {
                    await page.goto(admin('wacdmg-content-templates'));
                    await page.waitForSelector('.wacdmg-template-name', { timeout: 20000 });
                    await page.locator('.wacdmg-template-name').first().click();
                    await page.waitForSelector('.wacdmg-template-preview .wacdmg-prompt-preview', { timeout: 15000 });
                    await capture(`P31-rtl-${code}-templates.png`, `Template preview in ${name} right-to-left layout`);
                });
                await attempt(`RTL ${name} review`, async () => {
                    await openProduct(fx.multilingual);
                    await runAction('wacdmg-write-with-ai', 'gen-desc');
                    await page.waitForSelector('.wacdmg-review .wacdmg-segment', { timeout: 20000 });
                    await center(page.locator('.wacdmg-review'));
                    await capture(`P32-rtl-${code}-review.png`, `Product review (multilingual fixture) in ${name} right-to-left layout`, { before: code === 'ar' ? 'R3-rtl-product-review.png' : '' });
                });
            } finally {
                evalPhp(`delete_user_meta( ${adminId}, 'locale' );`);
            }
        }

        // 502 on a generate route is the plugin's classified provider-error status,
        // produced on purpose by the invalid_key screenshot step (P20).
        const unexpected = s.errors.filter((e) => !/favicon|Permissions policy|status of (400|401|403|404|409|429|500|502)|HTTP 502 [^ ]*wacdmg\/v1\/generate-/.test(e));
        qaCheck(unexpected.length === 0, 'no unexpected browser console errors during the run', unexpected.slice(0, 3).join(' | '));
    } finally {
        await s.close();
        try { cleanup(); } catch (e) { info(`cleanup: ${e.message}`); }
        evalPhp(php(`$b = json_decode( base64_decode( '${backup}' ), true );
            foreach ( array( 'creds' => 'wacdmg_ai_creds', 'usage' => 'wacdmg_usage', 'writing' => 'wacdmg_writing_preferences', 'templates' => 'wacdmg_templates' ) as $k => $o ) {
                if ( isset( $b[ $k ] ) && false !== $b[ $k ] && null !== $b[ $k ] ) { update_option( $o, $b[ $k ] ); } else { delete_option( $o ); }
            }`));
    }

    const version = evalPhp('echo get_bloginfo( "version" ), " / WooCommerce ", defined( "WC_VERSION" ) ? WC_VERSION : "-", " / PHP ", PHP_VERSION;');
    fs.writeFileSync(path.join(out, 'phase3-shots.json'), JSON.stringify({ captured: new Date().toISOString(), environment: version, shots, notes, qa }, null, 2));
    info(`phase3: ${shots.length} screenshots, ${qa.filter((q) => !q.ok).length} visual QA problem(s), ${notes.length} note(s) in ${out}`);
    check(shots.length >= 30, 'phase3: at least 30 screenshots captured', String(shots.length));
};
