'use strict';
/**
 * Block editor (mocked providers): paragraph, heading and list extensions, translation keeping
 * inline markup, undo/redo, save and reopen without invalid blocks, the image alt panel, and the
 * product AI panel (products switched to the block editor by tests/php/test-fixtures.php).
 */
const { launch, login, unexpectedErrors, shot } = require('../lib/browser');
const { evalPhp, evalJson } = require('../lib/wp');

const php = (s) => s.replace(/\n\s*/g, ' ');

async function openEditor(page, base, id) {
    await page.goto(`${base}/wp-admin/post.php?post=${id}&action=edit`);
    await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/editor') && wp.data.select('core/editor').getCurrentPostId()
        && wp.data.select('core/block-editor').getBlocks().length > 0, null, { timeout: 30000 });
    await page.evaluate(() => { try { wp.data.dispatch('core/preferences').set('core/edit-post', 'welcomeGuide', false); } catch (e) { /* older WP */ } });
}

/** Select the n-th block of a type and open its inspector panel with the given title. */
async function blockPanel(page, name, title, n = 0) {
    await page.evaluate(({ name: bn, n: idx }) => {
        const b = wp.data.select('core/block-editor').getBlocks().filter((x) => x.name === bn)[idx];
        wp.data.dispatch('core/block-editor').selectBlock(b.clientId);
        try { wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/block'); } catch (e) { /* older WP */ }
    }, { name, n });
    // WordPress 6.2+ splits the inspector into tabs; list and image blocks open on another tab,
    // and the AI panels are under "Settings".
    await page.waitForTimeout(500);
    const settingsTab = page.locator('.block-editor-block-inspector [role="tab"][aria-label="Settings"][aria-selected="false"]');
    if (await settingsTab.count()) {
        await settingsTab.click();
    }
    const toggle = page.locator(`button.components-panel__body-toggle:has-text("${title}")`);
    await toggle.waitFor({ timeout: 15000 });
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
        await toggle.click();
    }
    return page.locator(`.components-panel__body:has(button.components-panel__body-toggle:has-text("${title}"))`);
}

const content = (page) => page.evaluate(() => wp.data.select('core/editor').getEditedPostContent());
const allValid = (page) => page.evaluate(() => {
    const walk = (bs) => bs.every((b) => b.isValid !== false && walk(b.innerBlocks || []));
    return walk(wp.data.select('core/block-editor').getBlocks());
});
async function save(page) {
    await page.evaluate(() => wp.data.dispatch('core/editor').savePost());
    await page.waitForFunction(() => !wp.data.select('core/editor').isSavingPost(), null, { timeout: 30000 });
    await page.waitForTimeout(800);
}

module.exports = async ({ check, info, step }) => {
    const s = await launch();
    const { page, base } = s;
    const cleanup = [];
    const source = [
        '<!-- wp:paragraph --><p>Light linen shirt.</p><!-- /wp:paragraph -->',
        '<!-- wp:heading --><h2 class="wp-block-heading">Care <em>guide</em></h2><!-- /wp:heading -->',
        '<!-- wp:list --><ul class="wp-block-list"><!-- wp:list-item --><li>Wash <strong>cold</strong></li><!-- /wp:list-item --><!-- wp:list-item --><li>Dry flat</li><!-- /wp:list-item --></ul><!-- /wp:list -->',
    ].join('\n\n');
    try {
        const id = Number(evalPhp(`echo wp_insert_post( wp_slash( array( 'post_title' => 'E2E blocks', 'post_status' => 'draft', 'post_content' => ${JSON.stringify(source)} ) ) );`));
        cleanup.push(() => evalPhp(`wp_delete_post( ${id}, true );`));
        await login(s);

        await step('paragraph: preview, replace, undo, redo', async () => {
            await s.scenario('html');
            await openEditor(page, base, id);
            const panel = await blockPanel(page, 'core/paragraph', 'AI Content Generator');
            const sel = panel.locator('select').first();
            const opts = await sel.locator('option').evaluateAll((o) => o.map((x) => x.value));
            await sel.selectOption(opts.find((v) => v && !/prompt/.test(v)));
            const before = await content(page);
            await panel.locator('button:has-text("Generate Content")').click();
            const replaceBtn = panel.getByRole('button', { name: 'Replace', exact: true });
            await replaceBtn.waitFor({ timeout: 20000 });
            check(before === await content(page), 'paragraph: unchanged after generation');
            check(await panel.getByRole('button', { name: 'Add below', exact: true }).count() === 1, 'paragraph: populated paragraph offers Add below and Replace');
            await replaceBtn.click();
            const confirm = panel.locator('.wacdmg-confirm');
            await confirm.waitFor({ timeout: 5000 });
            check(before === await content(page), 'paragraph: Replace asks for an inline confirmation first (no browser dialog)', (await confirm.innerText()).slice(0, 100));
            await confirm.locator('[data-confirm]').click();
            await page.waitForTimeout(600);
            const replaced = await content(page);
            check(/Mock/.test(replaced) && !/<script/i.test(replaced) && await allValid(page), 'paragraph: replaced with sanitized, valid blocks');
            await page.evaluate(() => wp.data.dispatch('core/editor').undo());
            await page.waitForTimeout(400);
            check(await content(page) === before, 'paragraph: undo restores the original');
            await page.evaluate(() => wp.data.dispatch('core/editor').redo());
            await page.waitForTimeout(400);
            check(await content(page) === replaced, 'paragraph: redo re-applies the AI text');
            await page.evaluate(() => wp.data.dispatch('core/editor').undo());
        });

        await step('heading: translation keeps inline markup', async () => {
            await s.scenario('translate_ok');
            const panel = await blockPanel(page, 'core/heading', 'AI Content Assistant');
            await panel.locator('select').first().selectOption('translate');
            await panel.locator('button:has-text("Generate Content")').click();
            await page.waitForSelector('button:has-text("Replace block text")', { timeout: 20000 });
            await page.click('button:has-text("Replace block text")');
            await page.waitForTimeout(500);
            const h = await page.evaluate(() => wp.data.select('core/block-editor').getBlocks().find((b) => b.name === 'core/heading').attributes.content.toString());
            check(/CARE/.test(h) && /<em>GUIDE<\/em>/.test(h), 'heading: translated with <em> kept', h);
        });

        await step('list: translation replaces the whole list as valid blocks; non-list output refused', async () => {
            const panel = await blockPanel(page, 'core/list', 'AI Content Assistant');
            await panel.locator('select').first().selectOption('translate');
            await panel.locator('button:has-text("Generate Content")').click();
            await page.waitForSelector('button:has-text("Replace block text")', { timeout: 20000 });
            await page.click('button:has-text("Replace block text")');
            await page.waitForTimeout(600);
            const list = await page.evaluate(() => {
                const l = wp.data.select('core/block-editor').getBlocks().find((b) => b.name === 'core/list');
                return { items: l.innerBlocks.map((i) => i.attributes.content.toString()), valid: l.isValid !== false };
            });
            check(list.items.length === 2 && /<strong>COLD<\/strong>/.test(list.items[0]) && list.valid, 'list: two translated items, <strong> kept, valid block', JSON.stringify(list.items));

            await s.scenario('ok');
            const p2 = await blockPanel(page, 'core/list', 'AI Content Assistant');
            await p2.locator('select').first().selectOption('improve');
            const before = await content(page);
            await p2.locator('button:has-text("Generate Content")').click();
            await page.waitForSelector('button:has-text("Replace block text")', { timeout: 20000 });
            await page.click('button:has-text("Replace block text")');
            await page.waitForTimeout(500);
            check(await content(page) === before, 'list: output that is not a list is refused, list unchanged');
            await p2.locator('button:has-text("Discard")').click().catch(() => {});
        });

        await step('save and reopen: content kept, no invalid blocks', async () => {
            await save(page);
            const saved = evalPhp(`echo get_post_field( 'post_content', ${id} );`);
            check(/<em>GUIDE<\/em>/.test(saved) && /<strong>COLD<\/strong>/.test(saved), 'save: translated heading and list stored');
            await openEditor(page, base, id);
            check(await allValid(page), 'reopen: every block is valid (no "unexpected content" warning)');
            check((await page.locator('.block-editor-warning').count()) === 0, 'reopen: no block warnings shown');
        });

        await step('image alt panel: alt set on the block, Media Library alt untouched', async () => {
            await s.scenario('ok');
            const img = evalJson(php(`require_once ABSPATH . 'wp-admin/includes/image.php';
                $im = imagecreatetruecolor( 32, 32 ); $up = wp_upload_dir(); $f = $up['path'] . '/wacdmg-e2e-block.png'; imagepng( $im, $f );
                $a = wp_insert_attachment( array( 'post_title' => 'E2E block img', 'post_mime_type' => 'image/png', 'post_status' => 'inherit' ), $f );
                wp_update_attachment_metadata( $a, wp_generate_attachment_metadata( $a, $f ) );
                echo wp_json_encode( array( 'id' => $a, 'url' => wp_get_attachment_url( $a ) ) );`));
            cleanup.push(() => evalPhp(`wp_delete_attachment( ${img.id}, true );`));
            await page.evaluate((im) => {
                const b = wp.blocks.createBlock('core/image', { id: im.id, url: im.url, alt: '' });
                wp.data.dispatch('core/block-editor').insertBlocks(b);
            }, img);
            const panel = await blockPanel(page, 'core/image', 'AI Alt Text');
            await panel.locator('button:has-text("Write alt text")').click();
            const insertAlt = panel.getByRole('button', { name: 'Insert', exact: true });
            await insertAlt.waitFor({ timeout: 20000 });
            check(await page.evaluate(() => wp.data.select('core/block-editor').getBlocks().find((b) => b.name === 'core/image').attributes.alt) === '', 'image: suggestion is reviewed first, alt not set before Insert');
            await insertAlt.click();
            await page.waitForFunction(() => wp.data.select('core/block-editor').getBlocks().find((b) => b.name === 'core/image').attributes.alt, null, { timeout: 20000 });
            const alt = await page.evaluate(() => wp.data.select('core/block-editor').getBlocks().find((b) => b.name === 'core/image').attributes.alt);
            check(alt === 'Mock AI output.', 'image: alt attribute set on the block', alt);
            check(evalPhp(`echo get_post_meta( ${img.id}, '_wp_attachment_image_alt', true );`) === '', 'image: Media Library alt not changed');
            await page.evaluate(() => wp.data.dispatch('core/editor').undo());
            await page.waitForTimeout(400);
            check(await page.evaluate(() => wp.data.select('core/block-editor').getBlocks().find((b) => b.name === 'core/image').attributes.alt) === '', 'image: undo removes the generated alt');
        });

        await step('product panel: review, insert valid blocks, translation keeps block markup', async () => {
            evalPhp(`update_option( 'wacdmg_test_product_blocks', 1 );`);
            cleanup.push(() => evalPhp(`delete_option( 'wacdmg_test_product_blocks' );`));
            const prodSrc = '<!-- wp:paragraph {"className":"note"} --><p class="note">Soft shirt. See <a href="https://example.test/care">care</a>.</p><!-- /wp:paragraph -->';
            const pid = Number(evalPhp(`echo wp_insert_post( wp_slash( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => 'E2E block product', 'post_content' => ${JSON.stringify(prodSrc)} ) ) );`));
            cleanup.push(() => evalPhp(`wp_delete_post( ${pid}, true );`));
            await s.scenario('translate_ok');
            await openEditor(page, base, pid);
            await page.evaluate(() => { try { wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/document'); } catch (e) { /* older WP */ } });
            const toggle = page.locator('button.components-panel__body-toggle:has-text("AI Product Assistant")');
            await toggle.waitFor({ timeout: 20000 });
            if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
                await toggle.click();
            }
            const panel = page.locator('.components-panel__body:has(button.components-panel__body-toggle:has-text("AI Product Assistant"))');
            await panel.locator('#wacdmg-product-write-ai').click();
            await page.locator('[data-action="translate"]:visible').first().click();
            const replaceT = panel.getByRole('button', { name: 'Replace with translation', exact: true });
            await replaceT.waitFor({ timeout: 20000 });
            await shot(page, 'product-panel-review');
            const unchanged = await content(page);
            let nativeDialog = false;
            page.once('dialog', (d) => { nativeDialog = true; d.dismiss(); });
            await replaceT.click();
            const confirm = panel.locator('.wacdmg-confirm');
            await confirm.waitFor({ timeout: 5000 });
            check(!nativeDialog && await content(page) === unchanged, 'product panel: Replace asks for an inline confirmation first (no browser dialog)');
            await confirm.locator('[data-confirm]').click();
            await page.waitForTimeout(800);
            const c = await content(page);
            check(c.includes('<!-- wp:paragraph {"className":"note"} -->') && c.includes('class="note"') && c.includes('href="https://example.test/care"') && /SOFT SHIRT/.test(c), 'product panel: translation keeps block attributes, class and link', c.slice(0, 200));
            check(await allValid(page), 'product panel: blocks valid after Replace');
        });

        const errs = unexpectedErrors(s.errors);
        check(errs.length === 0, 'gutenberg: no unexpected console errors or HTTP 5xx', errs.slice(0, 4).join(' || '));
    } finally {
        await s.close();
        for (const fn of cleanup.reverse()) {
            try { fn(); } catch (e) { info(`cleanup: ${e.message}`); }
        }
    }
};
