'use strict';
/**
 * Design review screenshots (not a test; excluded from the default run). Captures the plugin's
 * screens and states with synthetic data and the "realistic" mock provider at 1440x900, plus
 * narrow (390/360 px), right-to-left (Arabic, when the core language pack is installed) and
 * colour-scheme views, and writes index.md and shots.json (file, title, 2.1.2 counterpart).
 *
 *   WACDMG_DESIGN_OUT=<folder> node run.js design-evidence
 *
 * Keys are typed into password fields and shown masked after reload; no real key is used.
 * Anything that cannot be captured is listed in the index with the reason, never faked.
 * The deactivation request and the feedback AJAX call are intercepted, so nothing is sent and
 * the plugin stays active. Restores settings, usage, locale and colour scheme; removes fixtures.
 */
const fs = require('fs');
const path = require('path');
const env = require('../lib/env');
const { launch, login } = require('../lib/browser');
const { wp, evalPhp, evalJson } = require('../lib/wp');

const GOOD_KEY = 'sk-test-DESIGN-REVIEW-0000000000000000';
const BAD_KEY = 'sk-test-DESIGN-REVIEW-INVALID-000000000';
const SOURCE_HTML = '<!-- wp:paragraph --><p>Soft organic cotton crew-neck tee with a relaxed fit. Read the <a href="https://example.test/care">care guide</a>.</p><!-- /wp:paragraph -->';
const PLUGIN_FILE = 'wacdmg-ai-content-assistant/wacdmg-ai-content-assistant.php';
const php = (s) => s.replace(/\n\s*/g, ' ');

module.exports = async ({ check, info }) => {
    const out = path.resolve(process.env.WACDMG_DESIGN_OUT || path.join(env.artifacts(), 'design-review'));
    fs.mkdirSync(out, { recursive: true });
    const shots = [];
    const notes = [];
    const backup = evalPhp(php(`echo base64_encode( wp_json_encode( array(
        'creds' => get_option( 'wacdmg_ai_creds' ), 'conn' => get_option( 'wacdmg_connection_status' ),
        'usage' => get_option( 'wacdmg_usage' ), 'dismissed' => get_option( 'wacdmg_setup_dismissed' ) ) ) );`));
    const adminId = Number(evalPhp(`$u = get_user_by( 'login', getenv( 'WACDMG_E2E_USER' ) ?: 'admin' ); echo $u ? $u->ID : 1;`));
    const cleanup = [];

    // Synthetic shop data: a simple product with a description, a variable product, three empty
    // products for Bulk Fill, a post, an image and a product category.
    const ids = evalJson(php(`
        $simple = wp_insert_post( wp_slash( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'Organic Cotton Crew Tee', 'post_content' => ${JSON.stringify(SOURCE_HTML)} ) ) );
        wp_set_object_terms( $simple, 'simple', 'product_type' );
        $empty = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'Merino Wool Beanie', 'post_content' => '' ) );
        wp_set_object_terms( $empty, 'simple', 'product_type' );
        $p = new WC_Product_Variable(); $p->set_name( 'Everyday Tee' ); $p->set_status( 'draft' );
        $a = new WC_Product_Attribute(); $a->set_name( 'Colour' ); $a->set_options( array( 'Sand', 'Navy' ) ); $a->set_visible( true ); $a->set_variation( true );
        $p->set_attributes( array( $a ) ); $var = $p->save();
        foreach ( array( 'Sand', 'Navy' ) as $c ) { $v = new WC_Product_Variation(); $v->set_parent_id( $var ); $v->set_attributes( array( 'colour' => $c ) ); $v->set_regular_price( '24' ); $v->save(); }
        $bulk = array();
        foreach ( array( 'Linen Trousers', 'Wool Scarf', 'Canvas Tote Bag' ) as $t ) { $b = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => $t, 'post_content' => '' ) ); wp_set_object_terms( $b, 'simple', 'product_type' ); $bulk[] = $b; }
        $post = wp_insert_post( wp_slash( array( 'post_title' => 'How to care for organic cotton', 'post_status' => 'draft', 'post_content' => '<!-- wp:paragraph --><p>Wash organic cotton in cool water and dry it flat.</p><!-- /wp:paragraph -->' ) ) );
        require_once ABSPATH . 'wp-admin/includes/image.php';
        $im = imagecreatetruecolor( 480, 320 ); imagefill( $im, 0, 0, imagecolorallocate( $im, 214, 204, 186 ) );
        $up = wp_upload_dir(); $f = $up['path'] . '/wacdmg-design-tee.png'; imagepng( $im, $f );
        $img = wp_insert_attachment( array( 'post_title' => 'Folded tee', 'post_mime_type' => 'image/png', 'post_status' => 'inherit' ), $f );
        wp_update_attachment_metadata( $img, wp_generate_attachment_metadata( $img, $f ) );
        update_post_meta( $img, '_wp_attachment_image_alt', 'tee' );
        $t = wp_insert_term( 'Organic Basics ' . wp_rand( 100, 999 ), 'product_cat', array( 'description' => 'Everyday basics.' ) );
        $term = is_wp_error( $t ) ? 0 : $t['term_id'];
        echo wp_json_encode( compact( 'simple', 'empty', 'var', 'bulk', 'post', 'img', 'term' ) );`));
    cleanup.push(() => evalPhp(php(`
        foreach ( array( ${ids.simple}, ${ids.empty}, ${ids.var}, ${ids.bulk.join(',')}, ${ids.post} ) as $id ) {
            foreach ( get_children( array( 'post_parent' => $id, 'post_type' => 'product_variation' ) ) as $ch ) { wp_delete_post( $ch->ID, true ); }
            wp_delete_post( $id, true );
        }
        wp_delete_attachment( ${ids.img}, true ); if ( ${ids.term} ) { wp_delete_term( ${ids.term}, 'product_cat' ); }`)));

    const s = await launch({ width: 1440, height: 900 });
    const { page, base } = s;
    const admin = (q) => `${base}/wp-admin/admin.php?page=${q}`;
    // Never deactivate or send feedback while the survey is captured.
    await page.route(/plugins\.php\?.*action=deactivate/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Intercepted.</body></html>' }));
    await page.route('**/wp-admin/admin-ajax.php', (route) => (/(^|&)action=wacdmg_deactivation_feedback(&|$)/.test(route.request().postData() || '')
        ? route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' })
        : route.continue()));

    const capture = async (file, title, { full = false, note = '', target = page, before = '' } = {}) => {
        await page.waitForTimeout(450);
        await target.screenshot({ path: path.join(out, file), fullPage: full });
        shots.push({ file, title, note, before, size: target === page ? `1440x900 ${full ? 'full page' : 'viewport'}` : '1440x900 element' });
    };
    const attempt = async (title, fn) => {
        try {
            await fn();
        } catch (e) {
            notes.push({ title, reason: `Not captured: ${e.message.split('\n')[0].slice(0, 200)}` });
            info(`design: ${title} not captured: ${e.message.split('\n')[0]}`);
        }
    };
    const center = (loc) => loc.first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const openSettings = async (section = '', p = page) => {
        await p.goto(admin('wacdmg-settings'));
        await p.waitForSelector('button[data-action="save-and-test"]', { state: 'attached', timeout: 20000 });
        if (section) await p.click(`button[data-section="${section}"]`);
        await p.waitForTimeout(700);
    };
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
    const openBlock = async (id) => {
        await page.goto(`${base}/wp-admin/post.php?post=${id}&action=edit`);
        await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/editor') && wp.data.select('core/editor').getCurrentPostId()
            && wp.data.select('core/block-editor').getBlocks().length > 0, null, { timeout: 30000 });
        await page.evaluate(() => { try { wp.data.dispatch('core/preferences').set('core/edit-post', 'welcomeGuide', false); } catch (e) { /* older WP */ } });
    };
    const dialogs = [];
    page.on('dialog', (d) => { if (d.type() === 'beforeunload') { d.accept(); return; } dialogs.push(d.message()); d.dismiss(); });

    try {
        await login(s);
        await s.scenario('realistic');
        evalPhp('delete_option( "wacdmg_usage" );');

        // ------------------------------------------------------------------ Overview
        evalPhp('delete_option( "wacdmg_ai_creds" ); delete_option( "wacdmg_connection_status" ); delete_option( "wacdmg_setup_dismissed" );');
        await attempt('Overview setup', async () => {
            await page.goto(admin('wacdmg-overview'));
            await page.waitForSelector('.wacdmg-onboarding button[data-action="save-and-test"]', { timeout: 20000 });
            await capture('01-overview-setup.png', 'Overview on a fresh install: provider setup with key link, three steps and the billing note', { before: '01-landing-ai-assistant.png' });
        });
        await attempt('Overview setup error', async () => {
            await s.scenario('invalid_key');
            await page.locator('.wacdmg-onboarding').getByLabel('API key', { exact: true }).fill(BAD_KEY);
            await page.click('.wacdmg-onboarding button[data-action="save-and-test"]');
            await page.waitForSelector('.wacdmg-onboarding .wacdmg-notice.is-error', { timeout: 20000 });
            await capture('02-overview-setup-error.png', 'Setup: rejected key explained inline with a recovery hint; nothing saved, key not echoed', { before: '06-settings-error.png' });
        });
        await attempt('Overview dismissed', async () => {
            await page.click('button[data-action="dismiss-setup"]');
            await page.waitForSelector('#wacdmg-status-title', { timeout: 10000 });
            await capture('03-overview-setup-skipped.png', 'Setup skipped: status page says "Not connected" with "Connect a provider"');
            await page.getByRole('button', { name: 'Connect a provider' }).click();
            await page.locator('.wacdmg-onboarding').waitFor({ timeout: 10000 });
        });
        await attempt('Overview connected', async () => {
            await s.scenario('realistic');
            await page.locator('.wacdmg-onboarding').getByLabel('API key', { exact: true }).fill(GOOD_KEY);
            await page.click('.wacdmg-onboarding button[data-action="save-and-test"]');
            await page.waitForSelector('#wacdmg-connected-title', { timeout: 30000 });
            await capture('04-overview-connected.png', 'Setup succeeded: "You are connected" with next steps', { before: '05-settings-success.png' });
        });
        await attempt('Overview dashboard', async () => {
            await page.goto(admin('wacdmg-overview'));
            await page.waitForSelector('#wacdmg-status-title', { timeout: 20000 });
            await capture('05-overview-dashboard.png', 'Overview once connected: provider status, usage today and shortcuts (no provider request on load)', { before: '01-landing-ai-assistant.png' });
        });

        // ------------------------------------------------------------------ Settings
        await attempt('Settings provider', async () => {
            await openSettings();
            await capture('06-settings-provider.png', 'Settings, AI Provider: connected, key masked, Remove key', { full: true, before: '02-settings-full.png' });
        });
        await attempt('Settings provider change', async () => {
            await page.getByLabel('Provider', { exact: true }).selectOption('claude');
            await page.waitForTimeout(600);
            await capture('07-settings-provider-change.png', 'Provider switched to Anthropic Claude (not saved until Save & test)', { before: '03-settings-provider-selection.png' });
            await page.getByLabel('Provider', { exact: true }).selectOption('chatgpt');
        });
        await attempt('Settings error', async () => {
            await s.scenario('no_credit');
            await page.getByLabel('API key', { exact: true }).fill(BAD_KEY);
            await page.click('button[data-action="save-and-test"]');
            await page.waitForSelector('.wacdmg-connection .wacdmg-notice.is-error', { timeout: 20000 });
            await center(page.locator('.wacdmg-connection .wacdmg-notice.is-error'));
            await capture('08-settings-error.png', 'Save & test with an account without credit: inline error with what to do next; previous setup kept', { before: '06-settings-error.png' });
            await s.scenario('realistic');
        });
        await attempt('Settings success', async () => {
            await page.getByLabel('API key', { exact: true }).fill(GOOD_KEY);
            await page.click('button[data-action="save-and-test"]');
            await page.waitForSelector('.wacdmg-connection .wacdmg-notice.is-success', { timeout: 20000 });
            await capture('09-settings-success.png', 'Save & test succeeded: "Connected" and saved', { before: '05-settings-success.png' });
        });
        await attempt('Settings model', async () => {
            await openSettings();
            const model = page.locator('.wacdmg-connection select').nth(1);
            await model.focus();
            await capture('10-settings-model.png', 'Model field (focused) loaded live from the provider (mocked list)', { before: '07-settings-model-selection.png',
                note: 'The open list of a native <select> is drawn by the operating system and does not appear in browser screenshots.' });
        });
        await attempt('Settings remove key', async () => {
            await page.click('.wacdmg-connection button:has-text("Remove key")');
            await page.waitForSelector('.wacdmg-connection .wacdmg-confirm', { timeout: 5000 });
            await center(page.locator('.wacdmg-connection .wacdmg-confirm'));
            await capture('11-settings-remove-key-confirm.png', 'Remove key asks for confirmation in the page (no browser dialog)');
            await page.locator('.wacdmg-connection .wacdmg-confirm').getByRole('button', { name: 'Cancel' }).click();
        });
        for (const [section, file, title] of [
            ['writing', '12-settings-writing.png', 'Writing Preferences: tone, length, language, audience; brand voice and advanced options; what is sent'],
            ['image', '13-settings-image.png', 'Image Generation settings'],
            ['seo', '14-settings-seo.png', 'SEO Integration: detected SEO plugin and auto SEO meta'],
            ['usage', '15-settings-usage.png', 'Usage & Limits: daily limit'],
            ['advanced', '16-settings-advanced.png', 'Advanced: keep data on uninstall'],
        ]) {
            await attempt(`Settings ${section}`, async () => {
                await openSettings(section);
                await capture(file, title);
            });
        }

        // ------------------------------------------------------------------ Secondary pages
        await attempt('Templates', async () => {
            await page.goto(admin('wacdmg-content-templates'));
            await page.waitForSelector('.wacdmg-search', { timeout: 20000 });
            await capture('17-templates.png', 'Templates grouped by type, with search and Built-in / Edited / Custom labels');
            await page.fill('.wacdmg-search', 'seo');
            await page.locator('.wacdmg-list-item').first().locator('.wacdmg-template-name').click();
            await page.waitForSelector('.wacdmg-template-preview .wacdmg-prompt-preview', { timeout: 15000 });
            await capture('18-templates-search-preview.png', 'Templates filtered by "seo"; selecting a name previews the template and a sample-filled version (no AI request)');
        });
        await attempt('Usage log', async () => {
            await page.goto(admin('wacdmg-usage-log'));
            await page.waitForSelector('.wacdmg-nav', { timeout: 20000 });
            await page.waitForTimeout(1200);
            await capture('19-usage-log.png', 'Usage Log (secondary page, reached from Overview and Settings)');
        });
        await attempt('Image generator', async () => {
            await page.goto(admin('wacdmg-image-generator'));
            await page.waitForSelector('.wacdmg-nav', { timeout: 20000 });
            await page.waitForTimeout(1200);
            await capture('20-image-generator.png', 'Image Generator (secondary page)');
        });

        // ------------------------------------------------------------------ Classic product editor
        await attempt('Classic product bar', async () => {
            await openProduct(ids.simple);
            await center(page.locator('#wacdmg-description-container'));
            await capture('21-classic-write-with-ai.png', 'Classic product editor: "Write with AI" and the content status next to Add Media', { before: '08-classic-product-ai.png' });
            await page.click('#wacdmg-write-with-ai');
            await page.waitForTimeout(300);
            await capture('22-classic-menu.png', 'Write with AI menu: description actions; other tools under "More AI tools"');
            await page.locator('.wacdmg-menu-item[data-action="gen-desc"]:visible').click();
            await page.waitForSelector('.wacdmg-compose', { timeout: 5000 });
            await capture('23-classic-compose.png', 'Compose panel: tone, language and optional instructions before generating');
        });
        await attempt('Classic loading', async () => {
            await s.scenario('slow_realistic');
            await page.locator('.wacdmg-compose button[data-action="generate"]').click();
            await page.waitForTimeout(1200);
            await capture('24-classic-loading.png', 'Generating, with Cancel (answer delayed by the mock)', { before: '09-classic-loading.png' });
            await page.waitForSelector('.wacdmg-review button[data-action="append"]', { timeout: 30000 });
            await s.scenario('realistic');
        });
        await attempt('Classic review', async () => {
            await center(page.locator('.wacdmg-review'));
            await capture('25-classic-review.png', 'Review of a description over existing text: Add below (primary), Replace, Retry, Discard; nothing changed yet', { before: '10-classic-preview.png' });
            await page.click('.wacdmg-review button[data-action="replace"]');
            await page.waitForSelector('.wacdmg-review .wacdmg-confirm', { timeout: 5000 });
            await center(page.locator('.wacdmg-review .wacdmg-confirm'));
            await capture('26-classic-replace-confirm.png', 'Replace asks for confirmation inside the review (2.1.2 used a browser dialog)');
            await page.locator('.wacdmg-review .wacdmg-confirm').getByRole('button', { name: 'Cancel' }).click();
        });
        await attempt('Classic translation', async () => {
            await openProduct(ids.simple);
            await runAction('wacdmg-write-with-ai', 'translate');
            await page.waitForSelector('.wacdmg-review button[data-action="replace"]', { timeout: 20000 });
            await center(page.locator('.wacdmg-review'));
            await capture('27-classic-translation.png', 'Translation review: Replace with translation, Copy, Retry, Discard; link and block markup kept', { before: '12-classic-translation.png' });
        });
        await attempt('Classic SEO', async () => {
            await openProduct(ids.simple);
            await runAction('wacdmg-more-ai', 'seo');
            await page.waitForSelector('button[data-action="apply-seo"]', { timeout: 20000 });
            await center(page.locator('.wacdmg-review'));
            await capture('28-classic-seo-review.png', 'SEO review: pick fields, edit with character counts, "Apply selected"', { before: '13-classic-seo-review.png' });
        });
        await attempt('Classic tags', async () => {
            await openProduct(ids.simple);
            await runAction('wacdmg-more-ai', 'tags');
            await page.waitForSelector('button[data-action="apply-choices"]', { timeout: 20000 });
            await center(page.locator('button[data-action="apply-choices"]'));
            await capture('29-classic-tags-review.png', 'Suggested tags as checkable chips, next to the Tags box');
        });
        await attempt('Classic attributes', async () => {
            await openProduct(ids.simple);
            await runAction('wacdmg-more-ai', 'attributes');
            await page.waitForSelector('button[data-action="apply-choices"]', { timeout: 20000 });
            await center(page.locator('button[data-action="apply-choices"]'));
            await capture('30-classic-attributes-review.png', 'Suggested attributes open in the Attributes tab of Product data');
        });
        await attempt('Classic empty product', async () => {
            await openProduct(ids.empty);
            await runAction('wacdmg-write-with-ai', 'gen-desc');
            await page.waitForSelector('.wacdmg-review button[data-action="insert"]', { timeout: 20000 });
            await center(page.locator('.wacdmg-review'));
            await capture('31-classic-review-empty.png', 'Review for an empty description: Insert is the only primary action');
        });
        await attempt('Classic error', async () => {
            await s.scenario('no_credit');
            await openProduct(ids.simple);
            const n = dialogs.length;
            await runAction('wacdmg-write-with-ai', 'gen-desc');
            await page.waitForSelector('#wacdmg-description-container .wacdmg-notice.is-error', { timeout: 20000 });
            await center(page.locator('#wacdmg-description-container .wacdmg-notice.is-error'));
            await capture('32-classic-error.png', 'Provider error shown inline with what to do and a Settings link (2.1.2 used alert())');
            if (dialogs.length > n) notes.push({ title: 'Classic error', reason: `Unexpected browser dialog: ${dialogs.slice(n).join(' | ')}` });
            await s.scenario('realistic');
        });

        // ------------------------------------------------------------------ Variations and terms
        await attempt('Variation', async () => {
            await openProduct(ids.var);
            await page.click('.variations_tab a');
            await page.waitForSelector('.woocommerce_variation', { timeout: 20000 });
            const v = page.locator('.woocommerce_variation').first();
            await v.locator('h3').click();
            await v.locator('.wacdmg-field-ai-trigger').click();
            await v.locator('.wacdmg-field-ai[data-action="generate"]').click();
            await v.locator('.wacdmg-field-ai-compose').waitFor({ timeout: 5000 });
            await center(v.locator('.wacdmg-field-ai-compose'));
            await capture('33-variation-compose.png', 'Variation description: compact "Write with AI" and its compose box');
            await v.locator('.wacdmg-field-ai-go').click();
            await v.locator('.wacdmg-field-ai-review').waitFor({ timeout: 20000 });
            await center(v.locator('.wacdmg-field-ai-review'));
            await capture('34-variation-review.png', 'Variation review: Insert, Retry, Discard for that variation only', { before: '14-variation-review.png' });
        });
        await attempt('Term assistant', async () => {
            await page.goto(`${base}/wp-admin/term.php?taxonomy=product_cat&tag_ID=${ids.term}&post_type=product`);
            await page.waitForSelector('#wacdmg-term-ai', { timeout: 20000 });
            await runAction('wacdmg-term-ai', 'generate');
            await page.waitForSelector('#wacdmg-term-container .wacdmg-review', { timeout: 20000 });
            await center(page.locator('#wacdmg-term-container .wacdmg-review'));
            await capture('35-term-review.png', 'Product category: AI description reviewed before it replaces the current one');
        });

        // ------------------------------------------------------------------ Block editor
        const blockPanel = async (title) => {
            await page.evaluate(() => {
                const b = wp.data.select('core/block-editor').getBlocks().find((x) => x.name === 'core/paragraph');
                wp.data.dispatch('core/block-editor').selectBlock(b.clientId);
                wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/block');
            });
            await page.waitForTimeout(500);
            const tab = page.locator('.block-editor-block-inspector [role="tab"][aria-label="Settings"][aria-selected="false"]');
            if (await tab.count()) await tab.click();
            const toggle = page.locator(`button.components-panel__body-toggle:has-text("${title}")`);
            await toggle.waitFor({ timeout: 15000 });
            if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
            return page.locator(`.components-panel__body:has(button.components-panel__body-toggle:has-text("${title}"))`);
        };
        await attempt('Block SEO panel', async () => {
            await openBlock(ids.post);
            await page.evaluate(() => { wp.data.dispatch('core/block-editor').clearSelectedBlock(); wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/document'); });
            const toggle = page.locator('button.components-panel__body-toggle:has-text("AI SEO Assistant")');
            await toggle.waitFor({ timeout: 15000 });
            if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
            const panel = page.locator('.components-panel__body:has(button.components-panel__body-toggle:has-text("AI SEO Assistant"))');
            await panel.locator('button:has-text("Generate SEO Meta")').click();
            await panel.locator('button:has-text("Apply selected")').waitFor({ timeout: 20000 });
            await toggle.evaluate((el) => el.scrollIntoView({ block: 'start' }));
            await capture('36-block-seo-review.png', 'Block editor SEO panel: per-field selection and "Apply selected"', { before: '15-gutenberg-seo-panel.png' });
        });
        await attempt('Block paragraph', async () => {
            await openBlock(ids.post);
            const panel = await blockPanel('AI Content Generator');
            const sel = panel.locator('select').first();
            const opts = await sel.locator('option').evaluateAll((o) => o.map((x) => x.value));
            await sel.selectOption(opts.find((v) => v && !/prompt/.test(v)));
            await panel.locator('button:has-text("Generate Content")').click();
            await panel.getByRole('button', { name: 'Add below', exact: true }).waitFor({ timeout: 20000 });
            await center(panel.getByRole('button', { name: 'Add below', exact: true }));
            await capture('37-block-paragraph-review.png', 'Paragraph block: suggestion with Add below, Replace, Retry, Discard', { before: '16-block-generation-preview.png' });
        });
        await attempt('Block error', async () => {
            await s.scenario('no_credit');
            await openBlock(ids.post);
            const panel = await blockPanel('AI Content Generator');
            const sel = panel.locator('select').first();
            const opts = await sel.locator('option').evaluateAll((o) => o.map((x) => x.value));
            await sel.selectOption(opts.find((v) => v && !/prompt/.test(v)));
            await panel.locator('button:has-text("Generate Content")').click();
            await panel.locator('.components-notice.is-error').waitFor({ timeout: 20000 });
            await panel.evaluate((el) => el.scrollIntoView({ block: 'start' }));
            await capture('38-block-error.png', 'Block sidebar error: no credit, with an "Open Settings" action', { before: '24-error-state-block-editor.png' });
            await s.scenario('realistic');
        });
        await attempt('Block product panel', async () => {
            evalPhp(`update_option( 'wacdmg_test_product_blocks', 1 );`);
            cleanup.push(() => evalPhp(`delete_option( 'wacdmg_test_product_blocks' );`));
            await openBlock(ids.simple);
            await page.evaluate(() => { try { wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/document'); } catch (e) { /* older WP */ } });
            const toggle = page.locator('button.components-panel__body-toggle:has-text("AI Product Assistant")');
            await toggle.waitFor({ timeout: 20000 });
            if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
            await toggle.evaluate((el) => el.scrollIntoView({ block: 'start' }));
            await page.click('#wacdmg-product-write-ai');
            await page.waitForTimeout(400);
            await capture('39-block-product-menu.png', 'Product block editor panel: "Write with AI" menu grouped by Description, Short text, Organize, SEO and images');
            await page.keyboard.press('Escape');
            evalPhp(`delete_option( 'wacdmg_test_product_blocks' );`);
        });
        await attempt('Block image alt', async () => {
            await openBlock(ids.post);
            await page.evaluate((im) => {
                const url = im.url;
                wp.data.dispatch('core/block-editor').insertBlocks(wp.blocks.createBlock('core/image', { id: im.id, url, alt: '' }));
            }, { id: ids.img, url: evalPhp(`echo wp_get_attachment_url( ${ids.img} );`) });
            await page.evaluate(() => {
                const b = wp.data.select('core/block-editor').getBlocks().find((x) => x.name === 'core/image');
                wp.data.dispatch('core/block-editor').selectBlock(b.clientId);
                wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/block');
            });
            await page.waitForTimeout(500);
            const tab = page.locator('.block-editor-block-inspector [role="tab"][aria-label="Settings"][aria-selected="false"]');
            if (await tab.count()) await tab.click();
            const toggle = page.locator('button.components-panel__body-toggle:has-text("AI Alt Text")');
            await toggle.waitFor({ timeout: 15000 });
            if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
            const panel = page.locator('.components-panel__body:has(button.components-panel__body-toggle:has-text("AI Alt Text"))');
            await panel.locator('button:has-text("Write alt text")').click();
            await panel.getByRole('button', { name: 'Insert', exact: true }).waitFor({ timeout: 20000 });
            await center(panel);
            await capture('40-block-image-alt-review.png', 'Image block: alt text suggestion reviewed before Insert');
        });

        // ------------------------------------------------------------------ Bulk Fill
        await attempt('Bulk selection', async () => {
            await page.goto(`${base}/wp-admin/edit.php?post_type=product&post_status=draft`);
            for (const id of ids.bulk) await page.check(`#cb-select-${id}`);
            await page.selectOption('#bulk-action-selector-top', 'wacdmg_fill_empty');
            await capture('41-bulk-products-list.png', 'Products list: products ticked and "AI fill empty content" chosen', { before: '17a-bulk-fill-selection-products-list.png' });
            await Promise.all([page.waitForNavigation(), page.click('#doaction')]);
            await page.waitForFunction((n) => document.querySelectorAll('.wacdmg-bulk-item').length === n, ids.bulk.length, { timeout: 20000 });
            await capture('42-bulk-ready.png', 'Bulk Fill: fields to fill, tone, language and each product with its empty fields', { before: '17b-bulk-fill-selection.png' });
        });
        await attempt('Bulk progress', async () => {
            await s.scenario('slow_realistic');
            await page.click('#wacdmg-bulk-generate');
            await page.waitForTimeout(1500);
            await capture('43-bulk-progress.png', 'Generating: progress, current product and "Stop remaining"', { before: '18-bulk-fill-progress.png' });
            await page.click('#wacdmg-bulk-stop');
            await page.waitForTimeout(300);
            await capture('44-bulk-stop-confirm.png', 'Stop remaining asks for confirmation; finished results are kept');
            await page.locator('.wacdmg-progress .wacdmg-confirm').getByRole('button', { name: 'Cancel' }).click();
            await s.scenario('realistic');
            await page.waitForSelector('#wacdmg-bulk-apply:not([disabled])', { timeout: 180000 });
            await page.waitForFunction(() => !document.getElementById('wacdmg-bulk-stop'), null, { timeout: 180000 });
        });
        await attempt('Bulk review', async () => {
            const first = page.locator('.wacdmg-bulk-item').first();
            const toggle = first.locator('.wacdmg-bulk-toggle');
            if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
            await capture('45-bulk-review.png', 'Review: one product expanded with editable suggestions and checkboxes; "Apply selected" bar', { before: '19-bulk-fill-review.png' });
        });
        await attempt('Bulk applied', async () => {
            evalPhp(`wp_update_post( array( 'ID' => ${ids.bulk[1]}, 'post_content' => 'Written by a colleague meanwhile.' ) );`);
            await page.click('#wacdmg-bulk-apply');
            await page.waitForSelector('.wacdmg-applybar dl', { timeout: 30000 });
            // The apply bar is sticky: scroll to the end and capture the viewport, so it sits under the rows.
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            await page.waitForTimeout(200);
            await capture('46-bulk-applied.png', 'After Apply: applied, kept, conflict and failed counts; the changed product shows its current text and stays unticked');
        });
        await attempt('Bulk empty', async () => {
            await page.goto(admin('wacdmg-bulk-products'));
            await page.waitForSelector('.wacdmg-empty', { timeout: 20000 });
            await capture('47-bulk-empty.png', 'Bulk Fill opened without products: how to start, link to Products', { before: '24b-empty-state-bulk-fill.png' });
        });
        await attempt('Bulk over limit', async () => {
            const many = [...ids.bulk, ...Array.from({ length: 19 }, (_, i) => ids.bulk[0] + 5000 + i)].join(',');
            await page.goto(admin(`wacdmg-bulk-products&wacdmg_ids=${many}`));
            await page.waitForSelector('.wacdmg-notice', { timeout: 20000 });
            await capture('48-bulk-over-limit.png', '22 selected: the 20-product limit and the 2 products not loaded are stated');
        });

        // ------------------------------------------------------------------ Media Library
        await attempt('Media Library', async () => {
            await page.goto(`${base}/wp-admin/upload.php?item=${ids.img}`);
            await page.waitForSelector('.wacdmg-gen-alt-btn', { timeout: 20000 });
            await page.click('.wacdmg-gen-alt-btn');
            await page.waitForSelector('.wacdmg-media-review', { timeout: 20000 });
            await capture('49-media-alt-review.png', 'Media Library: alt text suggestion with Replace, Retry, Discard; the saved alt is unchanged', { before: '20-media-library-alt-review.png' });
        });

        // ------------------------------------------------------------------ Deactivation survey
        await attempt('Deactivation modal', async () => {
            await page.goto(`${base}/wp-admin/plugins.php`);
            await page.click(`tr[data-plugin="${PLUGIN_FILE}"] .deactivate a`);
            await page.waitForSelector('#wacdmg-df-modal .wacdmg-df-dialog', { state: 'visible', timeout: 10000 });
            await capture('50-feedback-modal.png', 'Deactivation survey: "Could you tell us why you\'re leaving?"; Skip & Deactivate always available', { before: '23-deactivation-modal.png' });
            await page.check('#wacdmg-df-reason-better_plugin');
            await page.check('#wacdmg-df-fu-better_plugin-no_api_key');
            await capture('51-feedback-followup.png', '"I found a better plugin" with its follow-up choices and optional plugin name; consent off by default');
            await page.check('#wacdmg-df-reason-not_working');
            await capture('52-feedback-technical.png', '"I had a technical problem" follow-ups');
            await page.keyboard.press('Escape');
        });

        // ------------------------------------------------------------------ Elementor
        await attempt('Elementor', async () => {
            wp(['plugin', 'activate', 'elementor']);
            cleanup.push(() => wp(['plugin', 'deactivate', 'elementor'], { allowFail: true }));
            const data = JSON.stringify([{ id: 'd0ffee1', elType: 'container', settings: {}, isInner: false, elements: [
                { id: 'd1ffee1', elType: 'widget', widgetType: 'heading', settings: { title: 'Summer basics' }, elements: [] }] }]);
            const id = Number(evalPhp(php(`$id = wp_insert_post( array( 'post_type' => 'page', 'post_title' => 'Summer landing page', 'post_status' => 'draft' ) );
                update_post_meta( $id, '_elementor_edit_mode', 'builder' ); update_post_meta( $id, '_elementor_template_type', 'wp-page' );
                update_post_meta( $id, '_elementor_data', wp_slash( '${data}' ) ); echo $id;`)));
            cleanup.push(() => evalPhp(`wp_delete_post( ${id}, true );`));
            await page.goto(`${base}/wp-admin/post.php?post=${id}&action=elementor`);
            if (await page.locator('text=Continue as a guest').count()) {
                await page.click('text=Continue as a guest');
                await page.waitForTimeout(3000);
                await page.goto(`${base}/wp-admin/post.php?post=${id}&action=elementor`);
            }
            await page.waitForFunction(() => { try { return !!(window.elementor && window.$e && elementor.getContainer('d1ffee1')); } catch (e) { return false; } }, null, { timeout: 60000 });
            await page.evaluate(() => $e.run('document/elements/select', { container: elementor.getContainer('d1ffee1') }));
            await page.waitForSelector('#elementor-controls textarea[data-setting="title"]', { timeout: 20000 });
            await page.click('#elementor-controls textarea[data-setting="title"]');
            const box = page.locator('#wacdmg-elementor-ai');
            await box.locator('.wacdmg-field-ai-trigger').click();
            await box.locator('.wacdmg-field-ai[data-action="improve"]').click();
            await box.locator('.wacdmg-field-ai-go').click();
            await page.waitForSelector('#wacdmg-elementor-ai .wacdmg-field-ai-review', { timeout: 20000 });
            await capture('53-elementor-review.png', 'Elementor: AI writing box for the selected Title field and its review', { before: '21-elementor-review.png' });
        });

        // ------------------------------------------------------------------ ACF
        await attempt('ACF', async () => {
            wp(['plugin', 'activate', 'advanced-custom-fields']);
            cleanup.push(() => wp(['plugin', 'deactivate', 'advanced-custom-fields'], { allowFail: true }));
            evalPhp(php(`acf_import_field_group( array( 'key' => 'group_wacdmg_design', 'title' => 'Product story', 'fields' => array(
                array( 'key' => 'field_wacdmg_design_text', 'label' => 'Tagline', 'name' => 'design_tagline', 'type' => 'text' ),
                array( 'key' => 'field_wacdmg_design_area', 'label' => 'Story', 'name' => 'design_story', 'type' => 'textarea' ) ),
                'location' => array( array( array( 'param' => 'post_type', 'operator' => '==', 'value' => 'post' ) ) ) ) );`));
            cleanup.push(() => evalPhp(`$g = acf_get_field_group( 'group_wacdmg_design' ); if ( $g ) { acf_delete_field_group( $g['ID'] ); }`));
            await openBlock(ids.post);
            await page.waitForTimeout(1500);
            await page.evaluate(() => {
                const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Meta Boxes' && x.getAttribute('aria-expanded') === 'false');
                if (b) b.click();
            });
            await page.waitForTimeout(1200);
            const row = page.locator('.acf-field[data-name="design_tagline"]');
            await row.locator('.wacdmg-field-ai-trigger').scrollIntoViewIfNeeded();
            await row.locator('.wacdmg-field-ai-trigger').click();
            await page.waitForTimeout(300);
            await capture('54-acf-menu.png', 'ACF text field: "Write with AI" menu (Write new text, Improve, Translate)');
            await row.locator('.wacdmg-field-ai[data-action="generate"]').click();
            await row.locator('.wacdmg-field-ai-go').click();
            await page.locator('.wacdmg-field-ai-review').first().waitFor({ timeout: 20000 });
            await center(page.locator('.wacdmg-field-ai-review'));
            await capture('55-acf-review.png', 'ACF field review box', { before: '22-acf-field-review.png',
                note: 'Meta Box fields use the same controls (checked in the integrations spec).' });
        });

        // ------------------------------------------------------------------ Colour scheme
        await attempt('Colour scheme', async () => {
            const saved = evalPhp(`echo get_user_option( 'admin_color', ${adminId} );`);
            evalPhp(`update_user_meta( ${adminId}, 'admin_color', 'ocean' );`);
            try {
                await page.goto(admin('wacdmg-overview'));
                await page.waitForSelector('#wacdmg-status-title', { timeout: 20000 });
                await capture('56-scheme-ocean-overview.png', 'Overview with the "Ocean" admin colour scheme: accent follows the scheme');
            } finally {
                evalPhp(saved ? `update_user_meta( ${adminId}, 'admin_color', '${saved}' );` : `delete_user_meta( ${adminId}, 'admin_color' );`);
            }
        });

        // ------------------------------------------------------------------ Narrow screens
        const narrowShots = async (width) => {
            const ctx = await s.browser.newContext({ viewport: { width, height: 844 } });
            const np = await ctx.newPage();
            np.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()));
            await login({ page: np, base });
            await ctx.addCookies([{ name: 'wacdmg_mock_scenario', value: 'realistic', url: base }]);
            const ncap = async (file, title, { full = true, before = '' } = {}) => {
                await np.waitForTimeout(450);
                await np.screenshot({ path: path.join(out, file), fullPage: full });
                shots.push({ file, title, note: '', before, size: `${width}x844 ${full ? 'full page' : 'viewport'}` });
            };
            return { ctx, np, ncap };
        };
        {
            const { ctx, np, ncap } = await narrowShots(390);
            await attempt('Narrow overview', async () => {
                await np.goto(admin('wacdmg-overview'));
                await np.waitForSelector('#wacdmg-status-title', { timeout: 20000 });
                await ncap('N1-overview-390.png', 'Overview at 390 px');
            });
            await attempt('Narrow settings', async () => {
                await openSettings('', np);
                await ncap('N2-settings-390.png', 'Settings at 390 px: section list above the form', { before: 'N1-narrow-settings.png' });
            });
            await attempt('Narrow review', async () => {
                await openProduct(ids.simple, np);
                await runAction('wacdmg-write-with-ai', 'gen-desc', np);
                await np.waitForSelector('.wacdmg-review button[data-action="append"]', { timeout: 20000 });
                await np.locator('.wacdmg-review').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
                await ncap('N3-classic-review-390.png', 'Classic editor review at 390 px', { full: false, before: 'N2-narrow-classic-review.png' });
            });
            await attempt('Narrow Bulk Fill', async () => {
                evalPhp(`foreach ( array( ${ids.bulk.join(',')} ) as $id ) { wp_update_post( array( 'ID' => $id, 'post_content' => '', 'post_excerpt' => '' ) ); }`);
                await np.goto(admin(`wacdmg-bulk-products&wacdmg_ids=${ids.bulk.join(',')}`));
                await np.waitForSelector('#wacdmg-bulk-generate', { timeout: 20000 });
                await np.click('#wacdmg-bulk-generate');
                await np.waitForSelector('#wacdmg-bulk-apply:not([disabled])', { timeout: 120000 });
                await np.waitForFunction(() => !document.getElementById('wacdmg-bulk-stop'), null, { timeout: 120000 });
                await np.locator('.wacdmg-bulk-toggle').first().click();
                await ncap('N4-bulk-review-390.png', 'Bulk Fill review at 390 px', { before: 'N3-narrow-bulk-fill-review.png' });
            });
            await attempt('Narrow feedback', async () => {
                await np.route(/plugins\.php\?.*action=deactivate/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'Intercepted.' }));
                await np.goto(`${base}/wp-admin/plugins.php`);
                await np.click(`tr[data-plugin="${PLUGIN_FILE}"] .deactivate a`);
                await np.waitForSelector('#wacdmg-df-modal .wacdmg-df-dialog', { state: 'visible', timeout: 10000 });
                await np.check('#wacdmg-df-reason-missing_feature');
                await ncap('N5-feedback-390.png', 'Deactivation survey at 390 px', { full: false });
                await np.keyboard.press('Escape');
            });
            await ctx.close();
        }
        {
            const { ctx, np, ncap } = await narrowShots(360);
            await attempt('Narrow templates', async () => {
                await np.goto(admin('wacdmg-content-templates'));
                await np.waitForSelector('.wacdmg-search', { timeout: 20000 });
                await ncap('N6-templates-360.png', 'Templates at 360 px', { full: false });
            });
            await attempt('Narrow overview 360', async () => {
                await np.goto(admin('wacdmg-overview'));
                await np.waitForSelector('#wacdmg-status-title', { timeout: 20000 });
                await ncap('N7-overview-360.png', 'Overview at 360 px');
            });
            await ctx.close();
        }

        // ------------------------------------------------------------------ RTL
        const haveAr = evalPhp(`echo in_array( 'ar', get_available_languages(), true ) ? 'yes' : 'no';`) === 'yes';
        if (!haveAr) {
            notes.push({ title: 'RTL', reason: 'Not captured: the Arabic core language pack is not installed on the test site.' });
        } else {
            evalPhp(`update_user_meta( ${adminId}, 'locale', 'ar' );`);
            try {
                await attempt('RTL overview', async () => {
                    await page.goto(admin('wacdmg-overview'));
                    await page.waitForSelector('#wacdmg-status-title', { timeout: 20000 });
                    await capture('R1-rtl-overview.png', 'Overview with the admin in Arabic (right to left)',
                        { note: 'Plugin strings stay in English: the plugin has no Arabic translation yet; WordPress strings are Arabic.' });
                });
                await attempt('RTL settings', async () => {
                    await openSettings();
                    await capture('R2-rtl-settings.png', 'Settings in right-to-left layout');
                });
                await attempt('RTL product', async () => {
                    await openProduct(ids.simple);
                    await runAction('wacdmg-write-with-ai', 'gen-desc');
                    await page.waitForSelector('.wacdmg-review button[data-action="append"]', { timeout: 20000 });
                    await center(page.locator('.wacdmg-review'));
                    await capture('R3-rtl-product-review.png', 'Classic product review in right-to-left layout');
                });
                await attempt('RTL bulk', async () => {
                    await page.goto(admin(`wacdmg-bulk-products&wacdmg_ids=${ids.bulk.join(',')}`));
                    await page.waitForSelector('#wacdmg-bulk-generate', { timeout: 20000 });
                    await capture('R4-rtl-bulk.png', 'Bulk Fill in right-to-left layout');
                });
            } finally {
                evalPhp(`delete_user_meta( ${adminId}, 'locale' );`);
            }
        }
    } finally {
        await s.close();
        for (const fn of cleanup.reverse()) {
            try { fn(); } catch (e) { info(`cleanup: ${e.message}`); }
        }
        evalPhp(php(`$b = json_decode( base64_decode( '${backup}' ), true );
            foreach ( array( 'creds' => 'wacdmg_ai_creds', 'conn' => 'wacdmg_connection_status', 'usage' => 'wacdmg_usage', 'dismissed' => 'wacdmg_setup_dismissed' ) as $k => $o ) {
                if ( isset( $b[ $k ] ) && false !== $b[ $k ] && null !== $b[ $k ] ) { update_option( $o, $b[ $k ] ); } else { delete_option( $o ); }
            }`));
    }

    // ------------------------------------------------------------------ Index
    const version = evalPhp('echo get_bloginfo( "version" ), " / WooCommerce ", defined( "WC_VERSION" ) ? WC_VERSION : "-", " / PHP ", PHP_VERSION;');
    fs.writeFileSync(path.join(out, 'shots.json'), JSON.stringify({ captured: new Date().toISOString(), environment: version, shots, notes }, null, 2));
    const lines = [
        '# AI Product Descriptions & SEO Meta for WooCommerce: 2.2.0 design review screenshots',
        '',
        `Captured ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC on a disposable local test site (WordPress ${version}), branch feature/2.2.0-ui-modernization (version header still 2.1.1).`,
        '',
        '- Viewport 1440x900 unless marked. No annotations; images are unedited browser screenshots.',
        '- All AI output comes from a local mock ("realistic" scenario: synthetic shop copy); no AI provider was contacted.',
        '- Products, posts, images and keys are synthetic. Keys were typed into password fields and are shown masked.',
        '- The deactivation request and the feedback AJAX call were intercepted in the browser: nothing was sent and the plugin stayed active.',
        '',
        '| File | Screen / state | Capture | 2.1.2 counterpart | Note |',
        '|---|---|---|---|---|',
        ...shots.map((x) => `| ${x.file} | ${x.title.replace(/\|/g, '/')} | ${x.size} | ${x.before || '(new)'} | ${x.note.replace(/\|/g, '/')} |`),
        '',
        '## Not captured as images',
        '',
        ...(notes.length ? notes.map((n) => `- **${n.title}**: ${n.reason.replace(/\n/g, ' ')}`) : ['- None.']),
        '',
    ];
    fs.writeFileSync(path.join(out, 'index.md'), lines.join('\n'));
    info(`design: ${shots.length} screenshots in ${out}; ${notes.length} note(s)`);
    check(shots.length >= 38, 'design: at least 38 screenshots captured', String(shots.length));
};
