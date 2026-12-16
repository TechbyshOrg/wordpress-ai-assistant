'use strict';
/**
 * Real editor integrations (mocked providers): Media Library alt text, Term Assistant, Bulk Fill,
 * ACF, Meta Box, Elementor and Polylang. Each plugin is activated for its block and deactivated
 * after; synthetic posts, terms, images, field groups and languages are removed at the end.
 */
const { launch, login, unexpectedErrors, shot } = require('../lib/browser');
const { wp, evalPhp, evalJson } = require('../lib/wp');

const php = (s) => s.replace(/\n\s*/g, ' ');
const meta = (id, key) => evalPhp(`echo get_post_meta( ${id}, '${key}', true );`);

/** Wait for the block editor and its meta boxes to finish saving. */
async function savePost(page) {
    await page.evaluate(() => wp.data.dispatch('core/editor').savePost());
    await page.waitForFunction(() => {
        const ed = wp.data.select('core/editor');
        const mb = wp.data.select('core/edit-post');
        return !ed.isSavingPost() && !(mb && mb.isSavingMetaBoxes && mb.isSavingMetaBoxes());
    }, null, { timeout: 30000 });
    await page.waitForTimeout(800);
}

async function openBlockEditor(page, base, id, { metaBoxes = false } = {}) {
    await page.goto(`${base}/wp-admin/post.php?post=${id}&action=edit`);
    await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/editor') && wp.data.select('core/editor').getCurrentPostId(), null, { timeout: 30000 });
    await page.evaluate(() => {
        try { wp.data.dispatch('core/preferences').set('core/edit-post', 'welcomeGuide', false); } catch (e) { /* older WP */ }
    });
    if (metaBoxes) {
        // WordPress 6.7+ keeps classic meta boxes in a collapsed bottom pane.
        // The resize handle overlaps the toggle, so activate it directly instead of a pointer click.
        await page.waitForTimeout(1500);
        await page.evaluate(() => {
            const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Meta Boxes' && x.getAttribute('aria-expanded') === 'false');
            if (b) { b.click(); }
        });
        await page.waitForTimeout(1200);
    }
}

/**
 * Field controls: "Write with AI" opens a menu (a row with one action opens the compose box
 * directly), the action opens the compose box, Generate requests a suggestion.
 */
async function fieldRequest(row, action = 'generate') {
    const trigger = row.locator('.wacdmg-field-ai-trigger');
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    const item = row.locator(`.wacdmg-field-ai-menu:not([hidden]) .wacdmg-field-ai[data-action="${action}"]`);
    if (await item.count()) {
        await item.click();
    }
    await row.locator('.wacdmg-field-ai-go').click();
}

/** Press the primary review action, then accept the inline confirmation when one is shown. */
async function pressPrimary(review) {
    await review.locator('.wacdmg-field-ai-review-actions button:is(.button-primary, .is-primary)').click();
    const yes = review.locator('.wacdmg-confirm button:is(.button-primary, .is-primary)');
    if (await yes.count()) {
        await yes.click();
    }
}

/** Request a suggestion for a field, wait for its review box, optionally edit, then press the primary action. */
async function fieldAi(page, row, { action = 'generate', edit = null } = {}) {
    await fieldRequest(row, action);
    const review = page.locator('.wacdmg-field-ai-review').first();
    await review.waitFor({ timeout: 20000 });
    const text = await review.locator('textarea').inputValue();
    if (edit !== null) {
        await review.locator('textarea').fill(edit);
    }
    await pressPrimary(review);
    return text;
}

module.exports = async ({ check, info, step }) => {
    const s = await launch();
    const { page, base } = s;
    const cleanup = [];
    try {
        await login(s);
        await s.scenario('ok');

        // ------------------------------------------------------------------ Media Library
        const imgs = evalJson(php(`
            require_once ABSPATH . 'wp-admin/includes/image.php'; $ids = array();
            foreach ( array( 'red' => array( 200, 30, 30 ), 'blue' => array( 30, 60, 200 ) ) as $n => $c ) {
                $im = imagecreatetruecolor( 64, 64 ); imagefill( $im, 0, 0, imagecolorallocate( $im, $c[0], $c[1], $c[2] ) );
                $up = wp_upload_dir(); $f = $up['path'] . "/wacdmg-e2e-$n.png"; imagepng( $im, $f );
                $id = wp_insert_attachment( array( 'post_title' => "E2E $n", 'post_mime_type' => 'image/png', 'post_status' => 'inherit' ), $f );
                wp_update_attachment_metadata( $id, wp_generate_attachment_metadata( $id, $f ) ); $ids[ $n ] = $id;
            }
            update_post_meta( $ids['red'], '_wp_attachment_image_alt', 'Existing red alt' );
            echo wp_json_encode( $ids );`));
        cleanup.push(() => evalPhp(`wp_delete_attachment( ${imgs.red}, true ); wp_delete_attachment( ${imgs.blue}, true );`));
        const alt = (id) => meta(id, '_wp_attachment_image_alt');

        await step('media: grid modal reviews before writing; Discard keeps the existing alt', async () => {
            await page.goto(`${base}/wp-admin/upload.php?item=${imgs.red}`);
            await page.waitForSelector('.wacdmg-gen-alt-btn', { timeout: 20000 });
            await page.click('.wacdmg-gen-alt-btn');
            await page.waitForSelector('.wacdmg-media-review', { timeout: 20000 });
            check(alt(imgs.red) === 'Existing red alt', 'media: existing alt unchanged after generation (review only)');
            check(await page.inputValue('#attachment-details-two-column-alt-text') === 'Existing red alt', 'media: alt field unchanged until Use');
            check(/^Replace$/.test((await page.locator('.wacdmg-media-review button[data-action="apply"]').textContent()).trim()), 'media: existing alt offers "Replace", not a silent overwrite');
            await shot(page, 'media-review');
            await page.click('.wacdmg-media-review button[data-action="discard"]');
            await page.waitForTimeout(800);
            check(alt(imgs.red) === 'Existing red alt', 'media: Discard leaves the saved alt untouched');
        });

        await step('media: Replace writes the reviewed text to this image only', async () => {
            await page.click('.wacdmg-gen-alt-btn');
            await page.waitForSelector('.wacdmg-media-review', { timeout: 20000 });
            await page.fill('.wacdmg-media-review textarea', 'Reviewed red square');
            await page.click('.wacdmg-media-review button[data-action="apply"]');
            await page.waitForTimeout(2500); // the media modal saves on change
            check(alt(imgs.red) === 'Reviewed red square', 'media: reviewed alt saved by the modal after Replace', alt(imgs.red));
            check(alt(imgs.blue) === '', 'media: the other image is untouched');
        });

        await step('media: switching image while generating writes nothing to the wrong image', async () => {
            await page.goto(`${base}/wp-admin/upload.php?item=${imgs.blue}`);
            await page.waitForSelector('.wacdmg-gen-alt-btn', { timeout: 20000 });
            await page.click('.wacdmg-gen-alt-btn');
            // Open the neighbouring image while the request runs.
            await page.locator('.media-modal button.left:not([disabled]), .media-modal button.right:not([disabled])').first().click();
            await page.waitForTimeout(3000);
            check(alt(imgs.blue) === '' && alt(imgs.red) === 'Reviewed red square', 'media: no alt written to either image after switching');
            check(!(await page.locator('.wacdmg-media-review').count()) || (await page.locator('.attachment-details').getAttribute('data-id')) === null, 'media: no stale review box shown for the new image');
        });

        await step('media: attachment edit screen fills the alt field; saved on Update', async () => {
            await page.goto(`${base}/wp-admin/post.php?post=${imgs.blue}&action=edit`);
            await page.waitForSelector('.wacdmg-gen-alt-btn', { timeout: 20000 });
            await page.click('.wacdmg-gen-alt-btn');
            await page.waitForSelector('.wacdmg-media-review', { timeout: 20000 });
            check(/^Insert$/.test((await page.locator('.wacdmg-media-review button[data-action="apply"]').textContent()).trim()), 'media: empty alt offers "Insert"');
            await page.click('.wacdmg-media-review button[data-action="apply"]');
            check(await page.inputValue('#attachment_alt') === 'Mock AI output.', 'media: edit screen alt field filled');
            check(alt(imgs.blue) === '', 'media: nothing saved before Update');
            await Promise.all([page.waitForNavigation(), page.click('#publish')]);
            check(alt(imgs.blue) === 'Mock AI output.', 'media: saved after Update and kept on reload', alt(imgs.blue));
        });

        // ------------------------------------------------------------------ Term Assistant
        await step('term assistant: preview, apply to the description, saved on Update', async () => {
            const term = evalJson(`$t = wp_insert_term( 'E2E Linen ' . wp_rand(), 'product_cat', array( 'description' => 'Old category text' ) ); echo wp_json_encode( $t );`);
            cleanup.push(() => evalPhp(`wp_delete_term( ${term.term_id}, 'product_cat' );`));
            await page.goto(`${base}/wp-admin/term.php?taxonomy=product_cat&tag_ID=${term.term_id}&post_type=product`);
            await page.waitForSelector('#wacdmg-term-ai', { timeout: 20000 });
            await page.waitForTimeout(800);
            await page.click('#wacdmg-term-ai');
            await page.locator('.wacdmg-menu-item[data-action="generate"]:visible').click();
            await page.locator('#wacdmg-term-container .wacdmg-compose button[data-action="generate"]').click();
            const termReview = page.locator('#wacdmg-term-container .wacdmg-review');
            await termReview.locator('button[data-action="replace"]').waitFor({ timeout: 20000 });
            const desc = () => evalPhp(`echo term_description( ${term.term_id}, 'product_cat' );`);
            check(/Old category text/.test(desc()), 'term: nothing saved after generation');
            let nativeDialog = false;
            page.once('dialog', (d) => { nativeDialog = true; d.dismiss(); });
            await termReview.locator('button[data-action="replace"]').click();
            const termConfirm = termReview.locator('.wacdmg-confirm');
            await termConfirm.waitFor({ timeout: 5000 });
            const confirmText = await termConfirm.innerText();
            check(!nativeDialog && /Replace/.test(confirmText), 'term: Replace asks for an inline confirmation (no browser dialog)', confirmText.slice(0, 100));
            await termConfirm.locator('button').first().click();
            await page.waitForTimeout(500);
            const field = await page.evaluate(() => (window.tinymce && tinymce.get('description') ? tinymce.get('description').getContent() : (document.getElementById('description') || {}).value));
            check(/Mock AI output/.test(field || ''), 'term: description field filled', String(field).slice(0, 80));
            await Promise.all([page.waitForLoadState('load'), page.click('#edittag input[type="submit"], #edittag button[type="submit"]')]);
            await page.waitForTimeout(1000);
            check(/Mock AI output/.test(desc()), 'term: description saved on Update');
        });

        // ------------------------------------------------------------------ Bulk Fill
        await step('bulk fill: generate, review, apply only empty fields', async () => {
            const p = evalJson(php(`
                $a = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'E2E Bulk empty', 'post_content' => '' ) );
                $b = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'E2E Bulk filled', 'post_content' => 'Keep this description.', 'post_excerpt' => '' ) );
                echo wp_json_encode( array( 'a' => $a, 'b' => $b ) );`));
            cleanup.push(() => evalPhp(`wp_delete_post( ${p.a}, true ); wp_delete_post( ${p.b}, true );`));
            // The real entry point: Products list -> Bulk actions -> AI fill empty content.
            await page.goto(`${base}/wp-admin/edit.php?post_type=product&post_status=draft`);
            await page.check(`#cb-select-${p.a}`);
            await page.check(`#cb-select-${p.b}`);
            await page.selectOption('#bulk-action-selector-top', 'wacdmg_fill_empty');
            await Promise.all([page.waitForNavigation(), page.click('#doaction')]);
            await page.waitForSelector('#wacdmg-bulk-generate', { timeout: 20000 });
            info(`bulk: landed on ${page.url().replace(base, '')}`);
            await page.waitForFunction(() => document.querySelectorAll('.wacdmg-bulk-item').length === 2, null, { timeout: 20000 });
            await page.click('#wacdmg-bulk-generate');
            await page.waitForSelector('#wacdmg-bulk-apply:not([disabled])', { timeout: 60000 });
            check(evalPhp(`echo get_post_field( 'post_content', ${p.a} );`) === '', 'bulk: nothing written before Apply');
            await shot(page, 'bulk-review');
            await page.click('#wacdmg-bulk-apply');
            await page.waitForSelector('.wacdmg-applybar dl', { timeout: 30000 });
            check(/Mock AI output/.test(evalPhp(`echo get_post_field( 'post_content', ${p.a} );`)), 'bulk: empty description filled after Apply');
            check(evalPhp(`echo get_post_field( 'post_content', ${p.b} );`) === 'Keep this description.', 'bulk: existing description kept');
        });

        // ------------------------------------------------------------------ ACF
        await step('ACF: text and textarea fields, review, save and reopen', async () => {
            wp(['plugin', 'activate', 'advanced-custom-fields']);
            cleanup.push(() => wp(['plugin', 'deactivate', 'advanced-custom-fields'], { allowFail: true }));
            evalPhp(php(`acf_import_field_group( array( 'key' => 'group_wacdmg_e2e', 'title' => 'WACDMG E2E ACF', 'fields' => array(
                array( 'key' => 'field_wacdmg_e2e_text', 'label' => 'E2E ACF text', 'name' => 'e2e_acf_text', 'type' => 'text' ),
                array( 'key' => 'field_wacdmg_e2e_area', 'label' => 'E2E ACF textarea', 'name' => 'e2e_acf_area', 'type' => 'textarea' ) ),
                'location' => array( array( array( 'param' => 'post_type', 'operator' => '==', 'value' => 'post' ) ) ) ) );`));
            cleanup.push(() => evalPhp(`$g = acf_get_field_group( 'group_wacdmg_e2e' ); if ( $g ) { acf_delete_field_group( $g['ID'] ); }`));
            const id = Number(evalPhp(`$id = wp_insert_post( array( 'post_title' => 'E2E ACF post', 'post_status' => 'draft', 'post_content' => '<!-- wp:paragraph --><p>Body</p><!-- /wp:paragraph -->' ) ); update_post_meta( $id, 'e2e_acf_area', 'Existing ACF note' ); update_post_meta( $id, '_e2e_acf_area', 'field_wacdmg_e2e_area' ); echo $id;`));
            cleanup.push(() => evalPhp(`wp_delete_post( ${id}, true );`));
            await openBlockEditor(page, base, id, { metaBoxes: true });
            const textRow = page.locator('.acf-field[data-name="e2e_acf_text"]');
            await textRow.locator('.wacdmg-field-ai-trigger').first().waitFor({ state: 'attached', timeout: 20000 });
            await textRow.scrollIntoViewIfNeeded();
            check((await textRow.locator('.wacdmg-field-ai-row').count()) === 1, 'ACF: one AI row on the text field');
            await fieldAi(page, textRow, { edit: 'ACF reviewed value' });
            check(await textRow.locator('input[type="text"]').inputValue() === 'ACF reviewed value', 'ACF: text field filled with the reviewed value');
            const areaRow = page.locator('.acf-field[data-name="e2e_acf_area"]');
            await fieldRequest(areaRow, 'generate');
            await page.locator('.wacdmg-field-ai-review').first().waitFor({ timeout: 20000 });
            await page.locator('.wacdmg-field-ai-review button[data-action="append"]').click();
            const area = await areaRow.locator('textarea').first().inputValue();
            check(area.startsWith('Existing ACF note') && /Mock AI output/.test(area), 'ACF: "Add below" keeps the existing value', area);
            check(meta(id, 'e2e_acf_text') === '', 'ACF: nothing saved before Save');
            await savePost(page);
            check(meta(id, 'e2e_acf_text') === 'ACF reviewed value' && /Mock AI output/.test(meta(id, 'e2e_acf_area')), 'ACF: values saved with the post');
            await openBlockEditor(page, base, id, { metaBoxes: true });
            await textRow.locator('input[type="text"]').waitFor({ state: 'attached', timeout: 20000 });
            check(await textRow.locator('input[type="text"]').inputValue() === 'ACF reviewed value', 'ACF: value shown after reopening');
        });

        // ------------------------------------------------------------------ Meta Box
        await step('Meta Box: text and textarea fields, review, save', async () => {
            wp(['plugin', 'activate', 'meta-box']);
            evalPhp(`update_option( 'wacdmg_test_metabox', 1 );`);
            cleanup.push(() => { evalPhp(`delete_option( 'wacdmg_test_metabox' );`); wp(['plugin', 'deactivate', 'meta-box'], { allowFail: true }); });
            const id = Number(evalPhp(`echo wp_insert_post( array( 'post_title' => 'E2E Meta Box post', 'post_status' => 'draft' ) );`));
            cleanup.push(() => evalPhp(`wp_delete_post( ${id}, true );`));
            await openBlockEditor(page, base, id, { metaBoxes: true });
            const row = page.locator('.rwmb-field:has(#e2e_mb_text)');
            await row.locator('.wacdmg-field-ai-trigger').first().waitFor({ state: 'attached', timeout: 20000 });
            await row.scrollIntoViewIfNeeded();
            check((await row.locator('.wacdmg-field-ai-row').count()) === 1, 'Meta Box: one AI row on the text field');
            await fieldAi(page, row, { edit: 'MB reviewed value' });
            check(await page.inputValue('#e2e_mb_text') === 'MB reviewed value', 'Meta Box: text field filled');
            const area = page.locator('.rwmb-field:has(#e2e_mb_textarea)');
            await fieldAi(page, area);
            check(/Mock AI output/.test(await page.inputValue('#e2e_mb_textarea')), 'Meta Box: textarea filled');
            await savePost(page);
            check(meta(id, 'e2e_mb_text') === 'MB reviewed value', 'Meta Box: value saved with the post', meta(id, 'e2e_mb_text'));
        });

        // ------------------------------------------------------------------ Elementor
        await step('Elementor: review, write to the captured field, refuse a moved target, save', async () => {
            wp(['plugin', 'activate', 'elementor']);
            cleanup.push(() => wp(['plugin', 'deactivate', 'elementor'], { allowFail: true }));
            const data = JSON.stringify([{ id: 'c0ffee1', elType: 'container', settings: {}, isInner: false, elements: [
                { id: 'h0ffee1', elType: 'widget', widgetType: 'heading', settings: { title: 'Old heading' }, elements: [] },
                { id: 'h0ffee2', elType: 'widget', widgetType: 'heading', settings: { title: 'Second heading' }, elements: [] }] }]);
            const id = Number(evalPhp(php(`$id = wp_insert_post( array( 'post_type' => 'page', 'post_title' => 'E2E Elementor page', 'post_status' => 'draft' ) );
                update_post_meta( $id, '_elementor_edit_mode', 'builder' ); update_post_meta( $id, '_elementor_template_type', 'wp-page' );
                update_post_meta( $id, '_elementor_data', wp_slash( '${data}' ) ); echo $id;`)));
            cleanup.push(() => evalPhp(`wp_delete_post( ${id}, true );`));
            const notFound = [];
            const on404 = (r) => { if (r.status() === 404) notFound.push(r.url().replace(base, '')); };
            page.on('response', on404);
            const open = async () => {
                await page.goto(`${base}/wp-admin/post.php?post=${id}&action=elementor`);
                if (await page.locator('text=Continue as a guest').count()) {
                    await page.click('text=Continue as a guest'); // Elementor's first-run screen; no account
                    await page.waitForTimeout(3000);
                    await page.goto(`${base}/wp-admin/post.php?post=${id}&action=elementor`);
                }
                await page.waitForFunction(() => { try { return !!(window.elementor && window.$e && elementor.getContainer && elementor.getContainer('h0ffee1')); } catch (e) { return false; } }, null, { timeout: 60000 });
            };
            const select = async (cid) => {
                await page.evaluate((c) => $e.run('document/elements/select', { container: elementor.getContainer(c) }), cid);
                await page.waitForSelector('#elementor-controls textarea[data-setting="title"]', { timeout: 20000 });
                await page.click('#elementor-controls textarea[data-setting="title"]');
            };
            const title = (cid) => page.evaluate((c) => elementor.getContainer(c).settings.get('title'), cid);
            const box = page.locator('#wacdmg-elementor-ai');
            await open();
            await select('h0ffee1');
            await fieldRequest(box, 'generate');
            const review = page.locator('.wacdmg-field-ai-review').first();
            await review.waitFor({ timeout: 20000 });
            check(await title('h0ffee1') === 'Old heading', 'Elementor: widget unchanged after generation (review only)');
            await review.locator('textarea').fill('Reviewed Elementor heading');
            await review.locator('.wacdmg-field-ai-review-actions button:is(.button-primary, .is-primary)').click();
            check(await title('h0ffee1') === 'Old heading' && await review.locator('.wacdmg-confirm').count() === 1, 'Elementor: Replace over existing text asks for an inline confirmation first');
            await review.locator('.wacdmg-confirm button:is(.button-primary, .is-primary)').click();
            await page.waitForTimeout(800);
            check(await title('h0ffee1') === 'Reviewed Elementor heading', 'Elementor: Replace writes the reviewed text to the selected heading', await title('h0ffee1'));
            await shot(page, 'elementor');

            // Generate for the first heading, then open the second heading before Replace.
            // Elementor re-renders its panel content on a widget switch; the AI box sits beside it,
            // so the pending review survives and Replace must refuse the replaced field.
            await select('h0ffee1');
            await fieldRequest(box, 'improve');
            await page.locator('.wacdmg-field-ai-review').first().waitFor({ timeout: 20000 });
            await select('h0ffee2');
            check(await page.locator('#wacdmg-elementor-ai').count() === 1, 'Elementor: exactly one AI box after switching widgets');
            const pendingReview = page.locator('#wacdmg-elementor-ai .wacdmg-field-ai-review').first();
            const pending = pendingReview.locator('.wacdmg-field-ai-review-actions button:is(.button-primary, .is-primary)');
            check(await pending.count() === 1, 'Elementor: the review is still open after switching widgets');
            if (await pending.count()) {
                await pressPrimary(pendingReview);
                await page.waitForTimeout(800);
                const status = await box.locator('.wacdmg-field-ai-status').textContent();
                check(/no longer open/.test(status), 'Elementor: Replace refused with a clear message when the field moved', status);
            }
            check(await title('h0ffee2') === 'Second heading', 'Elementor: text generated for one field is never written to another field', await title('h0ffee2'));
            check(await title('h0ffee1') === 'Reviewed Elementor heading', 'Elementor: original field not changed by the refused write');
            // Discard the refused review, then a fresh generation on the newly selected widget still works.
            await page.locator('#wacdmg-elementor-ai .wacdmg-field-ai-review button[data-action="discard"]').click();
            check(await page.locator('#wacdmg-elementor-ai .wacdmg-field-ai-review').count() === 0, 'Elementor: Discard closes the refused review');
            await fieldRequest(box, 'generate');
            const again = page.locator('#wacdmg-elementor-ai .wacdmg-field-ai-review').first();
            await again.waitFor({ timeout: 20000 });
            await again.locator('textarea').fill('Second heading reviewed');
            await pressPrimary(again);
            await page.waitForTimeout(800);
            check(await title('h0ffee2') === 'Second heading reviewed', 'Elementor: generation after a switch writes to the newly selected heading', `${await title('h0ffee2')} | status: ${await box.locator('.wacdmg-field-ai-status').textContent()} | target: ${await box.locator('.wacdmg-elementor-target').textContent()}`);
            check(await title('h0ffee1') === 'Reviewed Elementor heading', 'Elementor: first heading still unchanged');

            await page.evaluate(() => $e.run('document/save/update'));
            await page.waitForTimeout(4000);
            check(evalPhp(`echo get_post_meta( ${id}, '_elementor_data', true );`).includes('Reviewed Elementor heading'), 'Elementor: saved to the page data');
            page.off('response', on404);
            const ours = notFound.filter((u) => /wacdmg/.test(u));
            info(`Elementor: HTTP 404s seen: ${notFound.length} (plugin routes: ${ours.length}) ${notFound.slice(0, 3).join(' ')}`);
            check(ours.length === 0, 'Elementor: no 404 from this plugin\'s routes');
        });

        // ------------------------------------------------------------------ Polylang
        await step('Polylang: translate into the linked translation; original unchanged; reopen', async () => {
            wp(['plugin', 'activate', 'polylang']);
            cleanup.push(() => wp(['plugin', 'deactivate', 'polylang'], { allowFail: true }));
            const src = '<!-- wp:paragraph --><p>Linen shirt. See the <a href="https://example.test/size">size chart</a>.</p><!-- /wp:paragraph -->';
            const ids = evalJson(php(`
                $l = PLL()->model->languages;
                foreach ( array( array( 'name' => 'English', 'slug' => 'en', 'locale' => 'en_US', 'rtl' => false, 'term_group' => 0 ), array( 'name' => 'Deutsch', 'slug' => 'de', 'locale' => 'de_DE', 'rtl' => false, 'term_group' => 1 ) ) as $a ) { if ( ! $l->get( $a['slug'] ) ) { $l->add( $a ); } }
                $o = get_option( 'polylang' ); $o['post_types'] = array_values( array_unique( array_merge( (array) ( $o['post_types'] ?? array() ), array( 'product' ) ) ) ); update_option( 'polylang', $o );
                $en = wp_insert_post( wp_slash( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'E2E PLL shirt', 'post_content' => ${JSON.stringify(src)} ) ) );
                $de = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'E2E PLL Hemd', 'post_content' => 'Alter Text' ) );
                pll_set_post_language( $en, 'en' ); pll_set_post_language( $de, 'de' ); pll_save_post_translations( array( 'en' => $en, 'de' => $de ) );
                echo wp_json_encode( array( 'en' => $en, 'de' => $de ) );`));
            cleanup.push(() => evalPhp(`wp_delete_post( ${ids.en}, true ); wp_delete_post( ${ids.de}, true );`));
            const content = (pid) => evalPhp(`echo get_post_field( 'post_content', ${pid} );`);
            await s.scenario('translate_ok');
            await page.goto(`${base}/wp-admin/post.php?post=${ids.en}&action=edit`);
            await page.waitForSelector('#wacdmg-write-with-ai', { timeout: 30000 });
            // Other plugins' admin pointers ("Got it" / "Dismiss" tooltips) can cover the editor; close them like a user would.
            for (const close of await page.locator('.wp-pointer:visible a.close').all()) {
                await close.click().catch(() => {});
            }
            try {
                await page.click('#wacdmg-write-with-ai', { timeout: 15000 });
            } catch (e) {
                await shot(page, 'fail-polylang-menu').catch(() => {});
                info(`Polylang: menu click failed on ${page.url().replace(base, '')}: ${JSON.stringify(await page.evaluate(() => { const b = document.getElementById('wacdmg-write-with-ai'); const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { rect: [r.x, r.y, r.width, r.height], disabled: b.disabled, top: t && (t.id || t.className || t.tagName) }; }))}`);
                throw e;
            }
            await page.locator('.wacdmg-menu-item[data-action="translate-for"]:visible').first().click();
            const langSelect = page.locator('.wacdmg-compose select:has(option[value="de"])').first();
            const langs = await langSelect.locator('option').evaluateAll((o) => o.map((x) => x.value).filter(Boolean));
            check(langs.includes('de'), 'Polylang: the German translation is offered', JSON.stringify(langs));
            await langSelect.selectOption('de');
            await page.locator('.wacdmg-compose button[data-action="generate"]').click();
            const saveBtn = page.locator('.wacdmg-review button[data-action="save-translation"]');
            await saveBtn.waitFor({ timeout: 20000 });
            check(/Save to Deutsch translation/.test(await saveBtn.textContent()), 'Polylang: review offers "Save to Deutsch translation"');
            check(content(ids.de) === 'Alter Text', 'Polylang: translation unchanged before Save');
            let nativeDialog = false;
            page.once('dialog', (d) => { nativeDialog = true; d.dismiss(); });
            await saveBtn.click();
            const plConfirm = page.locator('.wacdmg-review .wacdmg-confirm');
            await plConfirm.waitFor({ timeout: 5000 });
            check(!nativeDialog && content(ids.de) === 'Alter Text', 'Polylang: Save asks for an inline confirmation first');
            await plConfirm.locator('button').first().click();
            await page.waitForTimeout(3000);
            const de = content(ids.de);
            check(/LINEN SHIRT/.test(de) && de.includes('<!-- wp:paragraph -->') && de.includes('href="https://example.test/size"'), 'Polylang: German post saved with blocks and link kept', de.slice(0, 160));
            check(content(ids.en) === src, 'Polylang: original (English) post unchanged');
            check(evalPhp(`echo pll_get_post_language( ${ids.de} );`) === 'de' && evalPhp(`echo pll_get_post( ${ids.en}, 'de' );`) === String(ids.de), 'Polylang: language and translation link intact');
            await page.goto(`${base}/wp-admin/post.php?post=${ids.de}&action=edit`);
            await page.waitForSelector('#content', { state: 'attached', timeout: 30000 });
            const shown = await page.evaluate(() => (window.tinymce && tinymce.get('content') ? tinymce.get('content').getContent() : document.getElementById('content').value));
            check(/LINEN SHIRT/.test(shown), 'Polylang: translated text shown when the German product is reopened');
            await s.scenario('ok');
        });

        const errs = unexpectedErrors(s.errors);
        check(errs.length === 0, 'integrations: no unexpected console errors or HTTP 5xx', errs.slice(0, 4).join(' || '));
    } finally {
        await s.close();
        for (const fn of cleanup.reverse()) {
            try { fn(); } catch (e) { info(`cleanup: ${e.message}`); }
        }
    }
};
