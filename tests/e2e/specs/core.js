'use strict';
/**
 * Core flows in a real browser (mocked providers): Settings save rules, the classic product
 * editor (review before apply, append, translation keeping block markup, SEO review), and
 * WooCommerce variations including one added on the page.
 *
 * Creates its own synthetic products and restores the provider settings it changes.
 */
const { launch, login, unexpectedErrors, shot } = require('../lib/browser');
const { evalPhp, evalJson } = require('../lib/wp');

const GOOD_KEY = 'sk-test-VALIDKEY-1234567890abcdef';
const BAD_KEY = 'sk-test-invalid-SECRET1234567890';
const SOURCE_HTML = '<!-- wp:paragraph --><p>Soft cotton shirt for easy care. Read the <a href="https://example.test/care">care guide</a>.</p><!-- /wp:paragraph -->\n[sample_shortcode id="3"]';

const php = (s) => s.replace(/\n\s*/g, ' ');

module.exports = async ({ check, info, step }) => {
    const credsBackup = evalPhp('echo base64_encode( wp_json_encode( get_option( "wacdmg_ai_creds" ) ) );');
    const connBackup = evalPhp('echo base64_encode( wp_json_encode( get_option( "wacdmg_connection_status" ) ) );');
    const ids = evalJson(php(`
        $simple = wp_insert_post( wp_slash( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'E2E Linen Shirt',
            'post_content' => ${JSON.stringify(SOURCE_HTML)} ) ) );
        wp_set_object_terms( $simple, 'simple', 'product_type' );
        $p = new WC_Product_Variable(); $p->set_name( 'E2E Variable Tee' ); $p->set_status( 'draft' );
        $a = new WC_Product_Attribute(); $a->set_name( 'Size' ); $a->set_options( array( 'S', 'M', 'L' ) ); $a->set_visible( true ); $a->set_variation( true );
        $p->set_attributes( array( $a ) ); $var = $p->save();
        foreach ( array( 's', 'm' ) as $s ) { $v = new WC_Product_Variation(); $v->set_parent_id( $var ); $v->set_attributes( array( 'size' => strtoupper( $s ) ) ); $v->set_regular_price( '10' ); $v->save(); }
        echo wp_json_encode( array( 'simple' => $simple, 'variable' => $var ) );`));
    info(`fixtures: ${JSON.stringify(ids)}`);

    const s = await launch();
    const { page, base, apiCalls, bodies } = s;
    const cleanup = [];
    const creds = () => evalJson('echo wp_json_encode( get_option( "wacdmg_ai_creds" ) ?: new stdClass() );');
    const editorHtml = () => page.evaluate(() => (window.tinymce && tinymce.get('content') && !tinymce.get('content').isHidden()
        ? tinymce.get('content').getContent() : document.getElementById('content').value));

    try {
        await login(s);

        // ------------------------------------------------------------------ Settings
        evalPhp('delete_option( "wacdmg_ai_creds" ); delete_option( "wacdmg_connection_status" );');
        const saveTest = 'button[data-action="save-and-test"]';
        const keyInput = () => page.getByLabel('API key', { exact: true });
        const openSettings = async (hash = '') => {
            await Promise.all([page.waitForResponse((r) => /get-settings/.test(r.url())), page.goto(`${base}/wp-admin/admin.php?page=wacdmg-settings${hash}`)]);
            await page.waitForSelector(saveTest, { timeout: 20000 });
            await page.waitForTimeout(600);
        };
        const badge = () => page.locator(saveTest).locator('xpath=..').locator('.wacdmg-status').textContent();
        const result = () => page.locator('.wacdmg-connection .wacdmg-notice').last();

        await step('settings: failed Save & Test saves nothing', async () => {
            await openSettings();
            check(/Not connected/i.test(await badge()), 'settings: fresh install shows "Not connected"', await badge());
            await s.scenario('invalid_key');
            await keyInput().fill(BAD_KEY);
            const before = apiCalls.filter((c) => c === 'save-and-test').length;
            await page.locator(saveTest).dblclick();
            await page.waitForSelector('.wacdmg-connection .wacdmg-notice.is-error', { timeout: 20000 });
            const msg = await result().textContent();
            check(apiCalls.filter((c) => c === 'save-and-test').length - before === 1, 'settings: a double click sends one Save & Test request');
            check(/API key/i.test(msg) && /not saved/i.test(msg) && !msg.includes('SECRET1234567890'), 'settings: invalid key error inline, nothing saved, key not echoed', msg.slice(0, 160));
            check(!creds().chatgpt_key, 'settings: failed test stored no key');
            check(!/^Connected/.test(await badge()), 'settings: never shows Connected after a failed test', await badge());
        });

        await step('settings: successful Save & Test', async () => {
            await s.scenario('ok');
            await keyInput().fill(GOOD_KEY);
            await page.click(saveTest);
            await page.waitForSelector('.wacdmg-connection .wacdmg-notice.is-success', { timeout: 20000 });
            check(/^Connected/.test(await badge()), 'settings: Connected after a successful test', await badge());
            check(creds().chatgpt_key === GOOD_KEY, 'settings: successful test saved the key');
            await page.click(saveTest);
            await page.waitForSelector('.wacdmg-connection .wacdmg-notice', { timeout: 20000 });
            await page.waitForTimeout(500);
            check(!(await page.locator(saveTest).isDisabled()), 'settings: button released after the request (no stuck lock)');
        });

        await step('settings: masked key, stale badge, plain save keeps credentials', async () => {
            await openSettings();
            const val = await keyInput().inputValue();
            check(!val.includes('VALIDKEY-1234567890'), 'settings: reloaded key field is masked');
            await keyInput().fill('sk-test-another-key-000000000000');
            check(/Changed/i.test(await badge()), 'settings: editing the key marks it "Changed: not tested yet"', await badge());
            await page.click('button[data-section="usage"]');
            await page.getByLabel('Daily request limit').fill('9077'); // high, so later steps never hit the daily limit
            await page.click('button[data-action="save-settings"]');
            await page.waitForSelector('.wacdmg-settings .wacdmg-panel > .wacdmg-notice', { timeout: 20000 });
            const msg = await page.locator('.wacdmg-settings .wacdmg-panel > .wacdmg-notice').textContent();
            const c = creds();
            check(c.chatgpt_key === GOOD_KEY && Number(c.rate_limit_day) === 9077, 'settings: plain Save keeps the tested key and saves the unrelated setting', JSON.stringify({ rate: c.rate_limit_day }));
            check(/provider changes were not saved/i.test(msg) && /Save & test connection/i.test(msg), 'settings: plain Save says the key change was not saved', msg.slice(0, 160));
            await page.click('button[data-section="provider"]');
            check(await keyInput().inputValue() === 'sk-test-another-key-000000000000', 'settings: the typed key survives switching sections');
        });

        await step('settings: switch provider and back keeps both keys; remove key', async () => {
            await openSettings();
            await page.getByLabel('Provider', { exact: true }).selectOption('gemini');
            await keyInput().fill('AIza-test-gemini-key-0000000000000');
            await page.click(saveTest);
            await page.waitForSelector('.wacdmg-connection .wacdmg-notice.is-success', { timeout: 20000 });
            let c = creds();
            check(c.provider === 'gemini' && c.gemini_key && c.chatgpt_key === GOOD_KEY, 'settings: Gemini saved, OpenAI key kept', `provider=${c.provider}`);
            await page.getByLabel('Provider', { exact: true }).selectOption('chatgpt');
            await page.click(saveTest);
            await page.waitForFunction(() => /^Connected/.test((document.querySelector('button[data-action="save-and-test"]').parentNode.querySelector('.wacdmg-status') || {}).textContent || ''), null, { timeout: 20000 });
            c = creds();
            check(c.provider === 'chatgpt' && c.gemini_key && c.chatgpt_key === GOOD_KEY, 'settings: back to OpenAI with its saved key, Gemini key kept');
            await page.getByLabel('Provider', { exact: true }).selectOption('gemini');
            await page.click('.wacdmg-connection button:has-text("Remove key")');
            const confirm = page.locator('.wacdmg-connection .wacdmg-confirm');
            check(await confirm.count() === 1, 'settings: Remove key asks for an inline confirmation (no browser dialog)');
            check(creds().gemini_key, 'settings: nothing removed before the confirmation');
            await confirm.locator('button').first().click();
            await page.waitForTimeout(1500);
            c = creds();
            check(!c.gemini_key && c.chatgpt_key === GOOD_KEY && c.provider === 'chatgpt', 'settings: "Remove key" removes only the Gemini key');
            await page.getByLabel('Provider', { exact: true }).selectOption('chatgpt');
            await shot(page, 'core-settings');
        });

        // ------------------------------------------------------------------ Classic product editor
        const openProduct = async (id) => {
            await page.goto(`${base}/wp-admin/post.php?post=${id}&action=edit`);
            await page.waitForSelector('#wacdmg-write-with-ai', { timeout: 30000 });
        };
        // Choose an action in one of the editor menus, then Generate in the compose panel.
        const runAction = async (menuId, action) => {
            await page.click(`#${menuId}`);
            await page.locator(`.wacdmg-menu-item[data-action="${action}"]:visible`).first().click();
            await page.locator('.wacdmg-compose button[data-action="generate"]').click();
        };
        const review = '.wacdmg-review';

        await step('classic: generation is a preview; Add below keeps existing content', async () => {
            await openProduct(ids.simple);
            const before = await editorHtml();
            await s.scenario('html');
            await runAction('wacdmg-write-with-ai', 'gen-desc');
            await page.waitForSelector(`${review} button[data-action="replace"]`, { timeout: 20000 });
            check(before === (await editorHtml()), 'classic: editor unchanged after generation');
            const preview = await page.locator(review).first().innerHTML();
            check(!/<script/i.test(preview), 'classic: preview contains no <script>');
            await page.click(`${review} button[data-action="append"]`);
            const after = await editorHtml();
            check(after.includes('<!-- wp:paragraph -->') && after.includes('href="https://example.test/care"') && after.includes('[sample_shortcode id="3"]'), 'classic: Add below keeps the existing block comment, link and shortcode', after.slice(0, 200));
            check(/Mock/.test(after) && !/<script/i.test(after), 'classic: appended text is sanitized');
            check(evalPhp(`echo get_post_field( 'post_content', ${ids.simple} );`) === SOURCE_HTML.replace(/\r/g, ''), 'classic: nothing written to the database before Update');
        });

        await step('classic: translation keeps block comments, link and shortcode', async () => {
            await openProduct(ids.simple);
            await s.scenario('translate_ok');
            await runAction('wacdmg-write-with-ai', 'translate');
            await page.waitForSelector(`${review} button[data-action="replace"]`, { timeout: 20000 });
            info('translation preview: ' + JSON.stringify((await page.locator(review).first().innerText()).slice(0, 300)));
            const unchanged = await editorHtml();
            await page.click(`${review} button[data-action="replace"]`);
            const confirm = page.locator(`${review} .wacdmg-confirm`);
            const confirmText = (await confirm.count()) ? await confirm.innerText() : '';
            check(/replace/i.test(confirmText) && (await editorHtml()) === unchanged, 'translation: Replace asks for confirmation (inline) before overwriting', confirmText.slice(0, 120));
            await confirm.locator('button').first().click();
            await page.waitForTimeout(500);
            const html = await editorHtml();
            check(html.includes('<!-- wp:paragraph -->') && html.includes('<!-- /wp:paragraph -->'), 'translation: block comments kept after Replace', html.slice(0, 200));
            check(html.includes('href="https://example.test/care"') && html.includes('[sample_shortcode id="3"]') && /SOFT COTTON/.test(html), 'translation: text translated, link and shortcode kept', JSON.stringify(html.slice(0, 400)));
            await s.scenario('translate_broken');
            await openProduct(ids.simple);
            await runAction('wacdmg-write-with-ai', 'translate');
            await page.waitForTimeout(3500);
            const feedback = (await page.locator('.wacdmg-notice.is-error, [role="alert"]').allTextContents()).join(' | ');
            check(/lost some formatting|not changed/i.test(feedback), 'translation: broken output refused with a clear message', feedback.slice(0, 200));
            check(!(await page.locator(`${review} button[data-action="replace"]`).count()), 'translation: no Replace offered for refused output');
        });

        await step('classic: SEO review then apply; discard writes nothing', async () => {
            await s.scenario('ok');
            await openProduct(ids.simple);
            await runAction('wacdmg-more-ai', 'seo');
            await page.waitForSelector('button[data-action="apply-seo"]', { timeout: 20000 });
            // Read through the plugin's SEO reader: the key depends on the active SEO plugin
            // (_wacdmg_seo_title only when none is active).
            const read = () => evalPhp(`$m = ( new WACDMG_SEO() )->wacdmg_get_existing_seo_meta( ${ids.simple} ); echo $m['seo_title'];`);
            check(read() === '', 'SEO: nothing saved before Apply');
            await page.locator(`${review} input[type="text"]`).first().fill('E2E reviewed SEO title');
            await page.click('button[data-action="apply-seo"]');
            await page.waitForSelector('.wacdmg-notice.is-success, .wacdmg-notice.is-warning', { timeout: 20000 });
            check(read() === 'E2E reviewed SEO title', 'SEO: edited value saved after Apply', read());
            await openProduct(ids.simple);
            await runAction('wacdmg-more-ai', 'seo');
            await page.waitForSelector('button[data-action="apply-seo"]', { timeout: 20000 });
            await page.locator(`${review} input[type="text"]`).first().fill('Should not be saved');
            await page.click(`${review} button[data-action="discard"]`);
            check(read() === 'E2E reviewed SEO title', 'SEO: Discard leaves the saved value untouched');
        });

        await step('classic: checklist, tags and attributes reach the product after Update', async () => {
            await s.scenario('ok');
            const pid = Number(evalPhp(php(`$id = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'E2E Terms Shirt', 'post_content' => '' ) );
                wp_set_object_terms( $id, 'simple', 'product_type' ); wp_set_object_terms( $id, array( 'existing-tag' ), 'product_tag' ); echo $id;`)));
            cleanup.push(() => evalPhp(`wp_delete_post( ${pid}, true );`));
            await openProduct(pid);
            await page.waitForTimeout(1500);
            // The content status menu (next to Add Media) lists the missing description.
            const status = page.locator('#wacdmg-content-status');
            check(/fields? to fill/i.test(await status.innerText()), 'checklist: status button counts the fields to fill', await status.innerText());
            await status.click();
            const descItem = page.locator('.wacdmg-menu-item[data-action="status-description"]');
            check(/Description/.test(await descItem.innerText()) && /Missing/i.test(await descItem.innerText()), 'checklist: missing description listed for an empty product', await descItem.innerText());
            await page.keyboard.press('Escape');
            await runAction('wacdmg-more-ai', 'tags');
            await page.waitForSelector('button[data-action="apply-choices"]', { timeout: 20000 });
            await page.click('button[data-action="apply-choices"]');
            await page.waitForTimeout(500);
            const tagBox = await page.evaluate(() => (document.querySelector('#tax-input-product_tag, textarea[name="tax_input[product_tag]"]') || {}).value || document.querySelector('#product_tag .tagchecklist')?.innerText || '');
            check(/cotton/i.test(tagBox), 'tags: added to the tags box for review', tagBox.replace(/\s+/g, ' ').slice(0, 80));
            await runAction('wacdmg-more-ai', 'attributes');
            await page.waitForSelector('button[data-action="apply-choices"]', { timeout: 20000 });
            await page.click('button[data-action="apply-choices"]');
            await page.waitForTimeout(800);
            check(evalPhp(`echo implode( ',', wp_get_object_terms( ${pid}, 'product_tag', array( 'fields' => 'names' ) ) );`) === 'existing-tag', 'tags: nothing assigned before Update');
            await Promise.all([page.waitForNavigation({ timeout: 60000 }), page.click('#publish')]);
            const tags = evalPhp(`echo implode( ',', wp_get_object_terms( ${pid}, 'product_tag', array( 'fields' => 'names', 'orderby' => 'name' ) ) );`);
            check(/existing-tag/.test(tags) && /cotton/i.test(tags) && /Summer Wear/i.test(tags) && (tags.match(/cotton/gi) || []).length === 1, 'tags: assigned after Update, existing kept, no duplicates', tags);
            const attrs = evalJson(`$p = wc_get_product( ${pid} ); $o = array(); foreach ( $p->get_attributes() as $a ) { $o[ $a->get_name() ] = implode( '|', $a->get_options() ); } echo wp_json_encode( $o ?: new stdClass() );`);
            check(attrs.Material === 'Cotton' && attrs.Fit === 'Regular', 'attributes: saved to the product after Update', JSON.stringify(attrs));
        });

        // ------------------------------------------------------------------ Variations
        // Field controls: "Write with AI" opens a menu; an action opens the compose box; Generate.
        const fieldAction = async (scope, action) => {
            await scope.locator('.wacdmg-field-ai-trigger').click();
            await scope.locator(`.wacdmg-field-ai[data-action="${action}"]`).click();
            await scope.locator('.wacdmg-field-ai-go').click();
        };
        await step('variations: right target, one row each, added variation', async () => {
            await s.scenario('ok');
            await openProduct(ids.variable);
            await page.click('.variations_tab a');
            await page.waitForSelector('.woocommerce_variation', { timeout: 20000 });
            const vars = page.locator('.woocommerce_variation');
            await vars.nth(0).locator('h3').click();
            await vars.nth(1).locator('h3').click();
            await page.evaluate(() => jQuery('#woocommerce-product-data').trigger('woocommerce_variations_loaded'));
            await page.waitForTimeout(500);
            check((await vars.nth(1).locator('.wacdmg-field-ai-row').count()) === 1, 'variations: one AI row per variation after a reload event');
            const before = apiCalls.length;
            await fieldAction(vars.nth(1), 'generate');
            await vars.nth(1).locator('.wacdmg-field-ai-review').waitFor({ timeout: 20000 });
            check(apiCalls.length - before === 1, 'variations: one request per click');
            const reviewed = await vars.nth(1).locator('.wacdmg-field-ai-review textarea').inputValue();
            await vars.nth(1).locator('.wacdmg-field-ai-review textarea').fill(`${reviewed} (edited)`);
            await vars.nth(1).locator('.wacdmg-field-ai-review button.button-primary').click();
            const d0 = await vars.nth(0).locator('textarea[name^="variable_description"]').inputValue();
            const d1 = await vars.nth(1).locator('textarea[name^="variable_description"]').inputValue();
            check(d1 === `${reviewed} (edited)` && d0 === '', 'variations: second variation filled with the edited text, first untouched');

            // Add a variation on the page (WooCommerce "Add manually").
            const count = await vars.count();
            page.once('dialog', (d) => d.accept());
            const addBtn = page.locator('button.add_variation_manually');
            if (await addBtn.count()) {
                await addBtn.click();
            } else {
                await page.selectOption('select.variation_actions', 'add_variation');
                await page.click('.do_variation_action');
            }
            await page.waitForFunction((n) => document.querySelectorAll('.woocommerce_variation').length > n, count, { timeout: 20000 });
            const added = page.locator('.woocommerce_variation').first();
            await added.locator('h3').click();
            const rows = await added.locator('.wacdmg-field-ai-row').count();
            check(rows === 1, 'variations: a newly added variation gets one AI row', `rows=${rows}`);
            await fieldAction(added, 'generate');
            await added.locator('.wacdmg-field-ai-review').waitFor({ timeout: 20000 });
            await added.locator('.wacdmg-field-ai-review button.button-primary').click();
            const addedText = await added.locator('textarea[name^="variable_description"]').inputValue();
            check(addedText.length > 0, 'variations: the added variation is filled');
            check(await added.evaluate((el) => el.classList.contains('variation-needs-update')), 'variations: WooCommerce marks the added variation as changed');
            await shot(page, 'core-variations');
        });

        await step('overview: a check interrupted by a page reload can be continued', async () => {
            const insightsBackup = evalPhp('echo base64_encode( wp_json_encode( get_option( "wacdmg_content_insights" ) ) );');
            cleanup.push(() => evalPhp(php(`
                $o = json_decode( base64_decode( '${insightsBackup}' ), true ); $o ? update_option( 'wacdmg_content_insights', $o, false ) : delete_option( 'wacdmg_content_insights' );
                delete_transient( 'wacdmg_content_insights_lock' );`)));
            // A check that was started and then abandoned: the state start() stores before its first
            // batch (on a large store the page can be closed at any point after this).
            evalPhp(php(`
                WACDMG_Content_Insights::start();
                $st = get_option( 'wacdmg_content_insights' );
                $st['status'] = 'running'; $st['cursor'] = 0; $st['processed'] = 0; $st['calculated_at'] = 0; $st['seen_images'] = array();
                $st['counts'] = array_map( function () { return 0; }, $st['counts'] );
                $st['ids'] = array_map( function () { return array(); }, $st['ids'] );
                update_option( 'wacdmg_content_insights', $st, false );
                delete_transient( 'wacdmg_content_insights_lock' );`));
            const scansBefore = apiCalls.filter((c) => c === 'content-insights-scan').length;
            await page.goto(`${base}/wp-admin/admin.php?page=wacdmg-overview`);
            await page.waitForSelector('#wacdmg-insights-title', { timeout: 20000 });
            const btn = page.locator('[data-action="scan-content"]');
            await btn.waitFor({ timeout: 10000 });
            const notice = (await page.locator('.wacdmg-insights .wacdmg-notice.is-warning').textContent().catch(() => '')) || '';
            check(/stopped/i.test(notice) && /Continue/i.test(notice), 'overview: an interrupted check is reported, not shown as still running', notice.trim().slice(0, 140));
            check(!(await btn.isDisabled()) && /Continue checking/.test(await btn.textContent()), 'overview: the button is enabled and offers "Continue checking"');
            check(apiCalls.filter((c) => c === 'content-insights-scan').length === scansBefore, 'overview: opening the page does not continue the check by itself');
            await btn.click();
            await page.waitForSelector('#wacdmg-insights-meta', { timeout: 60000 });
            const state = evalJson('echo wp_json_encode( WACDMG_Content_Insights::get_state() );');
            check(state.status === 'done' && state.processed === state.total && state.total > 0 && /Refresh counts/.test(await btn.textContent()), 'overview: "Continue checking" finishes the counts', `status ${state.status}, ${state.processed}/${state.total}`);
        });

        // ------------------------------------------------------------------ Global
        const leaked = bodies.filter((b) => b.includes('VALIDKEY-1234567890') || b.includes('SECRET1234567890'));
        check(leaked.length === 0, 'core: no full API key in any plugin response seen by the browser', `${leaked.length} hit(s)`);
        const errs = unexpectedErrors(s.errors);
        check(errs.length === 0, 'core: no unexpected console errors or HTTP 5xx', errs.slice(0, 4).join(' || '));
    } finally {
        await s.close();
        for (const fn of cleanup.reverse()) {
            try { fn(); } catch (e) { info(`cleanup: ${e.message}`); }
        }
        evalPhp(php(`
            $c = json_decode( base64_decode( '${credsBackup}' ), true ); $c ? update_option( 'wacdmg_ai_creds', $c ) : delete_option( 'wacdmg_ai_creds' );
            $k = json_decode( base64_decode( '${connBackup}' ), true ); $k ? update_option( 'wacdmg_connection_status', $k ) : delete_option( 'wacdmg_connection_status' );
            foreach ( array( ${ids.simple}, ${ids.variable} ) as $id ) {
                foreach ( get_children( array( 'post_parent' => $id, 'post_type' => 'product_variation' ) ) as $ch ) { wp_delete_post( $ch->ID, true ); }
                wp_delete_post( $id, true );
            }`));
    }
};
