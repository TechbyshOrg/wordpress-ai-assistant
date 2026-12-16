'use strict';
/**
 * 2.2.0 interface (mocked providers): Overview onboarding and dismissal, navigation and old
 * URLs, Templates, classic review states (edit, discard, stale result, duplicate requests,
 * keyboard), Bulk Fill (review, edit, conflicts, limit, empty state, stop and retry), the
 * deactivation feedback modal (follow-ups, skip, consent; the AJAX call is intercepted in the
 * browser, so nothing is sent), mobile widths, RTL with the official Arabic language pack,
 * plugin JS/PHP translation loading and a non-default admin colour scheme.
 *
 * Saved settings, the setup flag, the admin's locale and colour scheme are restored at the end.
 */
const { launch, login, unexpectedErrors, shot } = require('../lib/browser');
const { evalPhp, evalJson } = require('../lib/wp');

const php = (s) => s.replace(/\n\s*/g, ' ');
const PLUGIN_FILE = 'wacdmg-ai-content-assistant/wacdmg-ai-content-assistant.php';

/** Widest element overflow on the page, in CSS pixels (0 = no horizontal scrolling). */
const overflow = (page) => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));

module.exports = async ({ check, info, step }) => {
    const s = await launch();
    const { page, base } = s;
    const cleanup = [];
    const admin = (q) => `${base}/wp-admin/admin.php?page=${q}`;

    // Kept in memory only (never logged): restored at the end.
    const savedCreds = evalPhp(`echo base64_encode( maybe_serialize( get_option( 'wacdmg_ai_creds', array() ) ) );`);
    const savedDismissed = evalPhp(`echo (int) get_option( 'wacdmg_setup_dismissed', 0 );`);
    const adminId = Number(evalPhp(`$u = get_user_by( 'login', getenv( 'WACDMG_E2E_USER' ) ?: 'admin' ); echo $u ? $u->ID : 1;`));
    cleanup.push(() => evalPhp(php(`update_option( 'wacdmg_ai_creds', maybe_unserialize( base64_decode( '${savedCreds}' ) ) );
        ${savedDismissed === '1' ? "update_option( 'wacdmg_setup_dismissed', 1 );" : "delete_option( 'wacdmg_setup_dismissed' );"}`)));

    try {
        await login(s);
        await s.scenario('ok');

        // ------------------------------------------------------------------ Onboarding
        await step('onboarding: shown when no provider is set up; skip and reopen', async () => {
            evalPhp(`delete_option( 'wacdmg_ai_creds' ); delete_option( 'wacdmg_setup_dismissed' );`);
            await page.goto(`${base}/wp-admin/index.php`);
            check(/\/wp-admin\/(index\.php)?$/.test(new URL(page.url()).pathname), 'onboarding: no forced redirect away from the Dashboard', page.url());
            await page.goto(admin('wacdmg-overview'));
            const setup = page.locator('.wacdmg-onboarding');
            // The provider form appears once the saved settings have loaded.
            await setup.locator('button[data-action="save-and-test"]').waitFor({ timeout: 20000 });
            check(await setup.locator('button[data-action="save-and-test"]').count() === 1, 'onboarding: provider, key and "Save & test connection" on the Overview');
            check(await setup.getByLabel('API key', { exact: true }).count() === 1, 'onboarding: API key field present');
            check(await setup.locator('a[target="_blank"][href^="https://"]').count() >= 1, 'onboarding: link to get an API key from the provider');
            check(await page.locator('.wacdmg-steps li').count() === 3, 'onboarding: three steps');
            const aside = await page.locator('.wacdmg-overview aside').innerText();
            check(/billing|bill/i.test(aside) && /provider/i.test(aside), 'onboarding: billing and privacy note shown', aside.slice(0, 160));
            check(!/free tier|free credits/i.test(await page.locator('#wpbody').innerText()), 'onboarding: no unverified free-tier claims');
            await shot(page, 'ui-onboarding');

            await page.click('button[data-action="dismiss-setup"]');
            await page.waitForSelector('#wacdmg-status-title', { timeout: 10000 });
            await page.waitForTimeout(800);
            check(evalPhp(`echo (int) get_option( 'wacdmg_setup_dismissed', 0 );`) === '1', 'onboarding: "Skip setup for now" is remembered');
            await page.reload();
            await page.waitForSelector('#wacdmg-status-title', { timeout: 20000 });
            check(await page.locator('.wacdmg-onboarding').count() === 0, 'onboarding: stays dismissed after a reload');
            check(/Not connected/.test(await page.locator('#wpbody').innerText()), 'onboarding: dismissed dashboard says "Not connected"');
            await page.getByRole('button', { name: 'Connect a provider' }).click();
            await page.locator('.wacdmg-onboarding').waitFor({ timeout: 10000 });
            await page.waitForTimeout(800);
            check(evalPhp(`echo (int) get_option( 'wacdmg_setup_dismissed', 0 );`) === '0', 'onboarding: "Connect a provider" brings setup back');
        });

        await step('onboarding: Save & test success shows next steps', async () => {
            const setup = page.locator('.wacdmg-onboarding');
            await setup.getByLabel('API key', { exact: true }).fill('sk-test-onboarding-0123456789abcdef');
            await setup.locator('button[data-action="save-and-test"]').click();
            await page.waitForSelector('#wacdmg-connected-title', { timeout: 30000 });
            const text = await page.locator('.wacdmg-overview').innerText();
            check(/You are connected/.test(text) && await page.locator('.wacdmg-links a').count() >= 2, 'onboarding: success state with next actions', text.slice(0, 160));
            check(!/sk-test-onboarding-0123456789abcdef/.test(await page.content()), 'onboarding: the key is not shown back on the page');
            await shot(page, 'ui-onboarding-connected');
        });

        await step('overview: configured dashboard makes no external requests', async () => {
            const external = [];
            // The admin bar's own avatar (WordPress core) loads from Gravatar; anything else would come from this page.
            const onReq = (r) => { const h = new URL(r.url()).hostname; if (!/^(localhost|127\.0\.0\.1)$/.test(h) && !/(^|\.)gravatar\.com$/.test(h)) external.push(h); };
            page.on('request', onReq);
            const calls = s.apiCalls.length;
            await page.goto(admin('wacdmg-overview'));
            await page.waitForSelector('#wacdmg-status-title', { timeout: 20000 });
            await page.waitForTimeout(1000);
            page.off('request', onReq);
            check(external.length === 0, 'overview: no requests to other hosts', external.join(', '));
            const newCalls = s.apiCalls.slice(calls);
            check(!newCalls.some((c) => /test-connection|fetch-models|generate/.test(c)), 'overview: no provider calls on page load', newCalls.join(', '));
            check(/Connected/.test(await page.locator('#wpbody').innerText()), 'overview: shows the connection status');
        });

        // ------------------------------------------------------------------ Navigation
        await step('navigation: four primary items, two secondary, old URLs still open', async () => {
            await page.goto(admin('wacdmg-overview'));
            const primary = await page.locator('.wacdmg-nav > li > a').allTextContents();
            check(JSON.stringify(primary.map((t) => t.trim())) === JSON.stringify(['Overview', 'Bulk Fill', 'Templates', 'Settings']), 'navigation: Overview, Bulk Fill, Templates, Settings', JSON.stringify(primary));
            const secondary = (await page.locator('.wacdmg-nav-secondary a').allTextContents()).map((t) => t.trim());
            check(secondary.includes('Image Generator') && secondary.includes('Usage Log'), 'navigation: Image Generator and Usage Log as secondary links', JSON.stringify(secondary));
            check(await page.locator('.wacdmg-nav a[aria-current="page"]').innerText() === 'Overview', 'navigation: current page marked with aria-current');
            const side = (await page.locator('#toplevel_page_wacdmg-overview .wp-submenu a').allTextContents()).map((t) => t.trim()).filter(Boolean);
            check(!side.includes('Image Generator') && !side.includes('Usage Log') && side.includes('Settings'), 'navigation: sidebar keeps secondary pages out', JSON.stringify(side));
            for (const slug of ['wacdmg-settings', 'wacdmg-image-generator', 'wacdmg-usage-log', 'wacdmg-content-templates', 'wacdmg-bulk-products']) {
                const res = await page.goto(admin(slug));
                const body = await page.locator('body').innerText();
                check(res.status() === 200 && !/not allowed to access this page/i.test(body), `navigation: old URL page=${slug} opens`, String(res.status()));
            }
        });

        // ------------------------------------------------------------------ Templates
        await step('templates: search, grouping and preview', async () => {
            await page.goto(admin('wacdmg-content-templates'));
            await page.waitForSelector('.wacdmg-search', { timeout: 20000 });
            await page.waitForSelector('.wacdmg-list-item', { timeout: 20000 });
            const all = await page.locator('.wacdmg-list-item').count();
            check(all > 1 && await page.locator('h3.wacdmg-panel-title').count() > 1, 'templates: grouped by type', `${all} templates`);
            await page.fill('.wacdmg-search', 'seo');
            await page.waitForTimeout(300);
            const filtered = await page.locator('.wacdmg-list-item').count();
            check(filtered > 0 && filtered < all, 'templates: search narrows the list', `${filtered} of ${all}`);
            await page.fill('.wacdmg-search', 'zzzz-no-match');
            await page.waitForTimeout(300);
            check(/No templates match/.test(await page.locator('#wpbody').innerText()), 'templates: empty search result explained');
            await page.fill('.wacdmg-search', '');
            // Selecting a template name previews it: the template, then a server-filled sample (no AI request).
            const nameBtn = page.locator('.wacdmg-list-item').first().locator('.wacdmg-template-name');
            const aiBefore = s.apiCalls.filter((c) => /^generate-/.test(c)).length;
            await nameBtn.click();
            await page.waitForSelector('.wacdmg-template-preview .wacdmg-prompt-preview', { timeout: 15000 });
            check(await page.locator('.wacdmg-template-detail > .wacdmg-prompt-preview').count() === 1, 'templates: selecting the name shows the prompt');
            check(/sample product/i.test(await page.locator('.wacdmg-template-preview').innerText()), 'templates: preview is filled from a sample product');
            check(s.apiCalls.filter((c) => /^generate-/.test(c)).length === aiBefore, 'templates: preview sends no generation request');
            check(await nameBtn.getAttribute('aria-expanded') === 'true', 'templates: the name button reports aria-expanded');
            // Row menu: Edit, Duplicate, Copy (and Restore/Delete where they apply).
            await page.locator('.wacdmg-list-item').first().locator('.wacdmg-list-actions button[aria-haspopup="menu"]').click();
            const rowItems = await page.locator('.wacdmg-menu-popover .wacdmg-menu-item').allInnerTexts();
            check(['Edit', 'Duplicate', 'Copy prompt'].every((l) => rowItems.some((t) => t.trim().startsWith(l))), 'templates: row menu has Edit, Duplicate and Copy', rowItems.join(' | '));
            await page.keyboard.press('Escape');
        });

        // ------------------------------------------------------------------ Classic review
        const productId = Number(evalPhp(`$id = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'UI review shirt', 'post_content' => '<p>Original text.</p>' ) ); wp_set_object_terms( $id, 'simple', 'product_type' ); echo $id;`));
        cleanup.push(() => evalPhp(`wp_delete_post( ${productId}, true );`));
        const editorHtml = () => page.evaluate(() => (window.tinymce && tinymce.get('content') && !tinymce.get('content').isHidden() ? tinymce.get('content').getContent() : document.getElementById('content').value));
        const setEditor = (html) => page.evaluate((h) => { if (window.tinymce && tinymce.get('content') && !tinymce.get('content').isHidden()) { tinymce.get('content').setContent(h); } else { document.getElementById('content').value = h; } }, html);
        const openProduct = async () => {
            await page.goto(`${base}/wp-admin/post.php?post=${productId}&action=edit`);
            await page.waitForSelector('#wacdmg-write-with-ai', { timeout: 30000 });
            await page.waitForTimeout(800);
        };

        await step('classic: menu keyboard, one request per Generate, edit and discard', async () => {
            await openProduct();
            const trigger = page.locator('#wacdmg-write-with-ai');
            await trigger.focus();
            await page.keyboard.press('ArrowDown');
            await page.waitForTimeout(200);
            check(await trigger.getAttribute('aria-expanded') === 'true', 'keyboard: ArrowDown opens the menu');
            const focusedItem = await page.evaluate(() => document.activeElement && document.activeElement.className);
            check(/wacdmg-menu-item/.test(focusedItem || ''), 'keyboard: focus moves into the menu', focusedItem);
            await page.keyboard.press('Escape');
            await page.waitForTimeout(200);
            check(await trigger.getAttribute('aria-expanded') !== 'true' && await page.evaluate(() => document.activeElement && document.activeElement.id) === 'wacdmg-write-with-ai', 'keyboard: Escape closes the menu and returns focus');

            await trigger.click();
            await page.locator('.wacdmg-menu-item[data-action="gen-desc"]:visible').click();
            const before = s.apiCalls.filter((c) => c === 'generate-description').length;
            await page.locator('.wacdmg-compose button[data-action="generate"]').dblclick();
            await page.waitForSelector('.wacdmg-review button[data-action="append"]', { timeout: 20000 });
            const sent = s.apiCalls.filter((c) => c === 'generate-description').length - before;
            check(sent === 1, 'classic: a double click sends one generation request', String(sent));

            const review = page.locator('.wacdmg-review').first();
            check(await review.locator('.wacdmg-segment[data-mode="preview"][aria-pressed="true"]').count() === 1, 'review: opens as a rendered preview');
            check(await review.locator('textarea').count() === 0, 'review: no HTML source is shown by default');
            await review.locator('.wacdmg-segment[data-mode="visual"]').click();
            check(await review.locator('.wacdmg-visual-editor[contenteditable="true"]').count() === 1, 'review: Edit offers light visual editing');
            await review.locator('.wacdmg-segment[data-mode="source"]').click();
            const editor = review.locator('textarea');
            check(await editor.count() === 1, 'review: HTML shows an editable source text area');
            await editor.fill('<p>Edited in review.</p>');
            check(await review.locator('button[data-action="restore-suggestion"]').count() === 1, 'review: the original suggestion can be restored after editing');
            await review.locator('.wacdmg-segment[data-mode="preview"]').click();
            check(/Edited in review/.test(await review.innerText()), 'review: Preview shows the edited text');
            await review.locator('button[data-action="discard"]').click();
            check(await page.locator('.wacdmg-review').count() === 0 && /Original text/.test(await editorHtml()), 'review: Discard closes it and leaves the editor unchanged');
        });

        await step('classic: a stale result asks before replacing', async () => {
            await page.click('#wacdmg-write-with-ai');
            await page.locator('.wacdmg-menu-item[data-action="gen-desc"]:visible').click();
            await page.locator('.wacdmg-compose button[data-action="generate"]').click();
            const review = page.locator('.wacdmg-review').first();
            await review.locator('button[data-action="replace"]').waitFor({ timeout: 20000 });
            await setEditor('<p>Changed while the suggestion was open.</p>');
            await review.locator('button[data-action="replace"]').click();
            const confirm = review.locator('.wacdmg-confirm');
            await confirm.waitFor({ timeout: 5000 });
            const text = await confirm.innerText();
            check(/changed after this suggestion/i.test(text), 'stale: Replace warns that the field changed', text.slice(0, 120));
            await shot(page.locator('#wacdmg-description-container'), 'ui-stale-confirm');
            await confirm.getByRole('button', { name: 'Cancel' }).click();
            check(/Changed while the suggestion/.test(await editorHtml()), 'stale: Cancel keeps the newer text');
            await review.locator('button[data-action="discard"]').click();
        });

        // ------------------------------------------------------------------ Bulk Fill
        const bulk = evalJson(php(`$ids = array();
            foreach ( array( 'UI Bulk A', 'UI Bulk B', 'UI Bulk C' ) as $t ) { $id = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => $t, 'post_content' => '' ) ); wp_set_object_terms( $id, 'simple', 'product_type' ); $ids[] = $id; }
            echo wp_json_encode( $ids );`));
        cleanup.push(() => evalPhp(`foreach ( array( ${bulk.join(',')} ) as $id ) { wp_delete_post( $id, true ); }`));
        const content = (id) => evalPhp(`echo get_post_field( 'post_content', ${id} );`);

        await step('bulk: empty state and the 20-product limit', async () => {
            await page.goto(admin('wacdmg-bulk-products'));
            await page.waitForSelector('.wacdmg-empty', { timeout: 20000 });
            check(await page.locator('.wacdmg-empty a.button-primary').count() === 1, 'bulk: empty state links to Products');
            const many = Array.from({ length: 22 }, (_, i) => bulk[0] + 1000 + i).join(',');
            await page.goto(admin(`wacdmg-bulk-products&wacdmg_ids=${many}`));
            await page.waitForSelector('.wacdmg-notice', { timeout: 20000 });
            const notices = await page.locator('.wacdmg-notice').allTextContents();
            check(notices.some((t) => /up to 20 products/.test(t) && /2 selected products were not loaded/.test(t)), 'bulk: products over the limit are reported, not dropped silently', notices.join(' | ').slice(0, 200));
        });

        await step('bulk: generate, edit, conflict detection and summary', async () => {
            await page.goto(admin(`wacdmg-bulk-products&wacdmg_ids=${bulk.join(',')}`));
            await page.waitForFunction(() => document.querySelectorAll('.wacdmg-bulk-item').length === 3, null, { timeout: 20000 });
            // Description and excerpt only keeps the run short.
            for (const label of ['Tags', 'Categories', 'SEO title and description']) {
                const box = page.locator('.wacdmg-fieldset label', { hasText: label }).locator('input');
                if (await box.count() && await box.isChecked()) await box.uncheck();
            }
            await page.click('#wacdmg-bulk-generate');
            await page.waitForSelector('#wacdmg-bulk-apply:not([disabled])', { timeout: 90000 });
            check(content(bulk[0]) === '', 'bulk: nothing written before Apply');
            const first = page.locator(`.wacdmg-bulk-item[data-product-id="${bulk[0]}"]`);
            const toggle = first.locator('.wacdmg-bulk-toggle');
            if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
            check(await toggle.getAttribute('aria-expanded') === 'true', 'bulk: rows expand for review (aria-expanded)');
            check(await first.locator('.wacdmg-bulk-field[data-field="content"] .wacdmg-segment[data-mode="preview"][aria-pressed="true"]').count() === 1, 'bulk: the description opens as a rendered preview');
            await first.locator('.wacdmg-bulk-field[data-field="content"] .wacdmg-segment[data-mode="source"]').click();
            await first.locator('.wacdmg-bulk-field[data-field="content"] textarea').fill('<p>Edited bulk description.</p>');
            await shot(page, 'ui-bulk-review');
            // Someone else writes product B's description after the scan.
            evalPhp(`wp_update_post( array( 'ID' => ${bulk[1]}, 'post_content' => 'Written elsewhere meanwhile' ) );`);
            await page.click('#wacdmg-bulk-apply');
            await page.waitForSelector('.wacdmg-applybar dl', { timeout: 30000 });
            const summary = await page.locator('.wacdmg-applybar dl').innerText();
            check(/Edited bulk description/.test(content(bulk[0])), 'bulk: the edited value is the one saved', content(bulk[0]).slice(0, 80));
            check(content(bulk[1]) === 'Written elsewhere meanwhile', 'bulk: a description changed after the scan is not overwritten');
            check(/Conflicts\s*1/.test(summary) && /Applied\s*[1-9]/.test(summary), 'bulk: summary reports applied fields and the conflict', summary.replace(/\s+/g, ' '));
            const rowB = await page.locator(`.wacdmg-bulk-item[data-product-id="${bulk[1]}"]`).innerText();
            check(/changed after it was checked/i.test(rowB), 'bulk: the conflicting product explains what happened', rowB.replace(/\s+/g, ' ').slice(0, 200));
            // The response carries the new fingerprint, so the conflicting field must not stay ticked.
            const ticked = await page.locator(`.wacdmg-bulk-item[data-product-id="${bulk[1]}"] input[type="checkbox"]:checked`).count();
            check(ticked === 0, 'bulk: the conflicting field is unticked, so a second Apply cannot overwrite the newer text', String(ticked));
            check(await page.locator('#wacdmg-bulk-apply').count() === 0, 'bulk: nothing is left selected to apply after the conflict');
        });

        await step('bulk: Stop remaining, then retry', async () => {
            evalPhp(`foreach ( array( ${bulk.join(',')} ) as $id ) { wp_update_post( array( 'ID' => $id, 'post_content' => '', 'post_excerpt' => '' ) ); }`);
            await s.scenario('slow');
            await page.goto(admin(`wacdmg-bulk-products&wacdmg_ids=${bulk.join(',')}`));
            await page.waitForFunction(() => document.querySelectorAll('.wacdmg-bulk-item').length === 3, null, { timeout: 20000 });
            for (const label of ['Short description', 'Tags', 'Categories', 'SEO title and description']) {
                const box = page.locator('.wacdmg-fieldset label', { hasText: label }).locator('input');
                if (await box.count() && await box.isChecked()) await box.uncheck();
            }
            await page.click('#wacdmg-bulk-generate');
            await page.waitForSelector('#wacdmg-bulk-stop', { timeout: 10000 });
            await page.click('#wacdmg-bulk-stop');
            await page.locator('.wacdmg-progress .wacdmg-confirm button').first().click();
            await page.waitForSelector('#wacdmg-bulk-retry', { timeout: 30000 });
            const statuses = await page.locator('.wacdmg-bulk-item').allInnerTexts();
            check(statuses.some((t) => /stopped/i.test(t)), 'bulk: products not reached are marked stopped', statuses.map((t) => t.replace(/\s+/g, ' ').slice(0, 60)).join(' | '));
            await s.scenario('ok');
            await page.click('#wacdmg-bulk-retry');
            await page.waitForFunction(() => !document.getElementById('wacdmg-bulk-retry') && !document.getElementById('wacdmg-bulk-stop'), null, { timeout: 60000 });
            check(await page.locator('#wacdmg-bulk-apply:not([disabled])').count() === 1, 'bulk: retry finishes the remaining products');
        });

        await step('bulk: mobile layout (390 and 360) has no horizontal scrolling', async () => {
            for (const width of [390, 360]) {
                await page.setViewportSize({ width, height: 800 });
                await page.waitForTimeout(400);
                check(await overflow(page) <= 1, `bulk: no horizontal overflow at ${width}px`, String(await overflow(page)));
            }
            await shot(page, 'ui-bulk-mobile');
            await page.setViewportSize({ width: 1440, height: 900 });
        });

        // ------------------------------------------------------------------ Responsive
        await step('responsive: Overview, Settings and Templates at 1024, 782, 390 and 360', async () => {
            for (const slug of ['wacdmg-overview', 'wacdmg-settings', 'wacdmg-content-templates']) {
                await page.goto(admin(slug));
                await page.waitForSelector('.wacdmg-nav', { timeout: 20000 });
                await page.waitForTimeout(600);
                const bad = [];
                for (const width of [1024, 782, 390, 360]) {
                    await page.setViewportSize({ width, height: 800 });
                    await page.waitForTimeout(300);
                    const o = await overflow(page);
                    if (o > 1) bad.push(`${width}px:${o}`);
                }
                check(bad.length === 0, `responsive: ${slug} has no horizontal overflow`, bad.join(' '));
                await page.setViewportSize({ width: 1440, height: 900 });
            }
        });

        // ------------------------------------------------------------------ Feedback
        const feedbackCalls = [];
        const deactivations = [];
        await page.route('**/wp-admin/admin-ajax.php', async (route) => {
            const body = route.request().postData() || '';
            if (/(^|&)action=wacdmg_deactivation_feedback(&|$)/.test(body)) {
                feedbackCalls.push(new URLSearchParams(body));
                return route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true,"data":{"intercepted":true}}' });
            }
            return route.continue();
        });
        await page.route(/plugins\.php\?action=deactivate/, (route) => {
            deactivations.push(route.request().url());
            return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Deactivation intercepted by the test.</body></html>' });
        });
        cleanup.push(() => page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {}));
        const openModal = async () => {
            await page.goto(`${base}/wp-admin/plugins.php`);
            const link = page.locator(`tr[data-plugin="${PLUGIN_FILE}"] .deactivate a`);
            await link.click();
            await page.locator('#wacdmg-df-modal:not([hidden])').waitFor({ timeout: 10000 });
            return link;
        };

        await step('feedback: question, follow-ups, consent off by default; nothing leaves the browser', async () => {
            await openModal();
            check(await page.locator('#wacdmg-df-title').innerText() === 'Could you tell us why you\'re leaving?', 'feedback: heading');
            check(!(await page.locator('#wacdmg-df-consent').isChecked()), 'feedback: consent is off by default');
            check(await page.locator('.wacdmg-df-skip').isEnabled(), 'feedback: Skip & Deactivate is always available');
            await page.check('#wacdmg-df-reason-better_plugin');
            const chips = page.locator('[data-wacdmg-df-detail="better_plugin"] .wacdmg-df-chip');
            check(await chips.count() === 8 && await chips.first().isVisible(), 'feedback: "better plugin" shows its follow-up choices');
            await page.check('#wacdmg-df-reason-missing_feature');
            check(await page.locator('[data-wacdmg-df-detail="missing_feature"] .wacdmg-df-chip').count() === 9 && !(await chips.first().isVisible()), 'feedback: switching reason shows only that reason\'s follow-ups');
            await page.check('#wacdmg-df-reason-not_working');
            check(await page.locator('[data-wacdmg-df-detail="not_working"] .wacdmg-df-chip').count() === 6, 'feedback: "technical problem" follow-ups');
            await page.check('#wacdmg-df-reason-better_plugin');
            await page.check('#wacdmg-df-fu-better_plugin-no_api_key');
            await page.fill('[data-wacdmg-df-detail="better_plugin"] [data-wacdmg-df-role="competitor"]', 'Example Plugin');
            await shot(page.locator('.wacdmg-df-dialog'), 'ui-feedback-followup');
            await page.click('.wacdmg-df-submit');
            await page.waitForTimeout(1500);
            const sent = feedbackCalls[feedbackCalls.length - 1];
            check(!!sent && sent.get('reason') === 'better_plugin' && sent.get('follow_up') === 'no_api_key' && sent.get('competitor') === 'Example Plugin' && sent.get('consent') === '0', 'feedback: reason, follow-up and plugin name sent to admin-ajax (intercepted)', sent ? `${sent.get('reason')}/${sent.get('follow_up')}/${sent.get('consent')}` : 'no call');
            check(deactivations.length === 1, 'feedback: continues to deactivation after Submit (intercepted)');
        });

        await step('feedback: Skip sends nothing; Escape closes and returns focus', async () => {
            const before = feedbackCalls.length;
            const link = await openModal();
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
            check(await page.locator('#wacdmg-df-modal[hidden]').count() === 1, 'feedback: Escape closes the modal');
            check(await link.evaluate((el) => el === document.activeElement), 'feedback: focus returns to the Deactivate link');
            await link.click();
            await page.locator('#wacdmg-df-modal:not([hidden])').waitFor({ timeout: 10000 });
            await page.check('#wacdmg-df-reason-temporary');
            await page.click('.wacdmg-df-skip');
            await page.waitForTimeout(1200);
            check(feedbackCalls.length === before, 'feedback: Skip & Deactivate sends no feedback');
            check(deactivations.length === 2, 'feedback: Skip deactivates (intercepted)');
            check(evalPhp(`echo in_array( '${PLUGIN_FILE}', (array) get_option( 'active_plugins', array() ), true ) ? 'yes' : 'no';`) === 'yes', 'feedback: the plugin is still active (deactivation was only simulated)');
        });
        await page.unrouteAll({ behavior: 'ignoreErrors' });

        // ------------------------------------------------------------------ Localization and RTL
        await step('localization: plugin PHP and JS strings load from a language pack; RTL layout', async () => {
            const haveAr = evalPhp(`echo in_array( 'ar', get_available_languages(), true ) ? 'yes' : 'no';`);
            if (haveAr !== 'yes') {
                info('localization: Arabic core language pack not installed on the test site; skipped (see tests/README.md).');
                return;
            }
            // A two-string test translation for this plugin, in the site's language directory.
            const md5 = evalPhp(`echo md5( 'assets/js/app.js' );`);
            evalPhp(php(`$d = WP_LANG_DIR . '/plugins'; wp_mkdir_p( $d );
                file_put_contents( $d . '/wacdmg-ai-content-assistant-ar.l10n.php', '<?php return ' . var_export( array( 'domain' => 'wacdmg-ai-content-assistant', 'language' => 'ar', 'messages' => array( 'Overview' => 'نظرة عامة' ) ), true ) . ';' );
                file_put_contents( $d . '/wacdmg-ai-content-assistant-ar-${md5}.json', wp_json_encode( array( 'locale_data' => array( 'messages' => array( '' => array( 'domain' => 'messages', 'lang' => 'ar' ), 'Shortcuts' => array( 'اختصارات' ) ) ) ) ) );
                echo 1;`));
            cleanup.push(() => evalPhp(`$d = WP_LANG_DIR . '/plugins'; @unlink( $d . '/wacdmg-ai-content-assistant-ar.l10n.php' ); @unlink( $d . '/wacdmg-ai-content-assistant-ar-${md5}.json' );`));
            evalPhp(`update_user_meta( ${adminId}, 'locale', 'ar' );`);
            cleanup.push(() => evalPhp(`delete_user_meta( ${adminId}, 'locale' );`));
            evalPhp(`update_option( 'wacdmg_setup_dismissed', 1 );`);
            await page.goto(admin('wacdmg-overview'));
            await page.waitForSelector('#wacdmg-shortcuts-title', { timeout: 20000 });
            check(await page.evaluate(() => document.documentElement.dir) === 'rtl', 'RTL: admin renders right-to-left in Arabic');
            check(await page.locator('.wacdmg-nav a[aria-current="page"]').innerText() === 'نظرة عامة', 'localization: PHP string translated (navigation)');
            check(await page.locator('#wacdmg-shortcuts-title').innerText() === 'اختصارات', 'localization: JS string translated in the React app');
            const dir = await page.locator('.wacdmg-overview').evaluate((el) => getComputedStyle(el).direction);
            check(dir === 'rtl', 'RTL: plugin layout inherits right-to-left', dir);
            check(await overflow(page) <= 1, 'RTL: no horizontal overflow');
            await shot(page, 'ui-rtl-overview');
            await page.goto(admin('wacdmg-settings'));
            await page.waitForSelector('button[data-action="save-and-test"]', { timeout: 20000 });
            check(await overflow(page) <= 1, 'RTL: Settings has no horizontal overflow');
            await shot(page, 'ui-rtl-settings');
            await page.goto(`${base}/wp-admin/post.php?post=${productId}&action=edit`);
            await page.waitForSelector('#wacdmg-write-with-ai', { timeout: 30000 });
            await page.click('#wacdmg-write-with-ai');
            const menuBox = await page.locator('.wacdmg-menu').first().boundingBox();
            const vw = await page.evaluate(() => window.innerWidth);
            check(menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= vw, 'RTL: the Write with AI menu stays on screen', JSON.stringify(menuBox));
            await shot(page, 'ui-rtl-product');
            await page.keyboard.press('Escape');
            evalPhp(`delete_user_meta( ${adminId}, 'locale' );`);
        });

        // ------------------------------------------------------------------ Colour scheme
        await step('colour scheme: plugin accent follows the admin colour scheme', async () => {
            const accent = async () => {
                await page.goto(admin('wacdmg-settings'));
                await page.waitForSelector('button[data-action="save-and-test"]', { timeout: 20000 });
                return page.locator('button[data-action="save-and-test"]').evaluate((el) => getComputedStyle(el).backgroundColor);
            };
            const fresh = await accent();
            const savedScheme = evalPhp(`echo get_user_option( 'admin_color', ${adminId} );`);
            evalPhp(`update_user_meta( ${adminId}, 'admin_color', 'ocean' );`);
            cleanup.push(() => evalPhp(savedScheme ? `update_user_meta( ${adminId}, 'admin_color', '${savedScheme}' );` : `delete_user_meta( ${adminId}, 'admin_color' );`));
            const ocean = await accent();
            await shot(page, 'ui-scheme-ocean');
            check(fresh !== ocean, 'colour scheme: primary button colour changes with the scheme', `${fresh} -> ${ocean}`);
            evalPhp(savedScheme ? `update_user_meta( ${adminId}, 'admin_color', '${savedScheme}' );` : `delete_user_meta( ${adminId}, 'admin_color' );`);
        });

        // The page the test serves in place of a real deactivation aborts the admin's view transition; that error is the test's own.
        const errs = unexpectedErrors(s.errors).filter((e) => !(/action=deactivate/.test(e) && /Transition was aborted/.test(e)));
        check(errs.length === 0, 'ui: no unexpected console errors or HTTP 5xx', errs.slice(0, 4).join(' || '));
    } finally {
        await s.close();
        for (const fn of cleanup.reverse()) {
            try { await fn(); } catch (e) { info(`cleanup: ${e.message}`); }
        }
    }
};
