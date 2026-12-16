'use strict';
/**
 * Real SEO plugin integrations: Yoast SEO, Rank Math, All in One SEO, SEOPress (free versions,
 * installed but inactive on the test site). Each runs alone. For each one, on a WooCommerce
 * product (classic editor) and a post (block editor):
 * existing values -> generate (no write) -> discard (no write) -> edit + apply -> plugin storage,
 * plugin editor state and frontend output -> Update twice -> values kept, unrelated meta kept.
 * Product category terms (Term Assistant) are covered where the free plugin supports term SEO.
 */
const { evalPhp, evalJson, activateOnly, wp } = require('../lib/wp');
const { launch, login, unexpectedErrors, shot } = require('../lib/browser');

const FAMILY = ['wordpress-seo', 'seo-by-rank-math', 'all-in-one-seo-pack', 'wp-seopress'];

const PLUGINS = {
    yoast: {
        slug: 'wordpress-seo',
        keys: ['_yoast_wpseo_title', '_yoast_wpseo_metadesc', '_yoast_wpseo_focuskw'],
        unrelated: { '_yoast_wpseo_canonical': 'https://example.test/canonical-yoast', '_yoast_wpseo_meta-robots-nofollow': '1' },
        editorValue: `(() => { const s = wp.data.select('yoast-seo/editor'); return s ? [s.getSnippetEditorTitle(), s.getSnippetEditorDescription(), s.getFocusKeyphrase()] : null; })()`,
        termSupported: true,
    },
    rankmath: {
        slug: 'seo-by-rank-math',
        keys: ['rank_math_title', 'rank_math_description', 'rank_math_focus_keyword'],
        unrelated: { rank_math_canonical_url: 'https://example.test/canonical-rm', rank_math_breadcrumb_title: 'Crumb RM' },
        editorValue: `(() => { const s = wp.data.select('rank-math'); return s ? [s.getTitle(), s.getDescription(), s.getKeywords()] : null; })()`,
        setup: () => {
            // Same as clicking "Skip" on Rank Math's registration screen and finishing its wizard.
            wp(['option', 'update', 'rank_math_registration_skip', '1']);
            wp(['option', 'update', 'rank_math_wizard_completed', '1']);
        },
        termSupported: true,
    },
    aioseo: {
        slug: 'all-in-one-seo-pack',
        model: true,
        editorValue: `(() => { const h = Array.from(document.querySelectorAll('[id^="aioseo"]')).find((e) => e.__vue_app__); const s = h && h.__vue_app__.config.globalProperties.$pinia._s.get('PostEditorStore'); return s ? [s.currentPost.title, s.currentPost.description, (s.currentPost.keyphrases && s.currentPost.keyphrases.focus || {}).keyphrase] : null; })()`,
        termSupported: false, // Term SEO is an AIOSEO Pro feature.
    },
    seopress: {
        slug: 'wp-seopress',
        keys: ['_seopress_titles_title', '_seopress_titles_desc', '_seopress_analysis_target_kw'],
        unrelated: { _seopress_robots_canonical: 'https://example.test/canonical-sp', _seopress_social_fb_title: 'FB SP' },
        editorValue: `(() => { const t = document.getElementById('seopress-meta-title'); const d = document.getElementById('seopress-meta-description'); const k = document.querySelector('input[name="_seopress_analysis_target_kw"]'); return t ? [t.value, d && d.value, k && k.value] : null; })()`,
        termSupported: true,
        // Block editor: SEOPress loads and saves its own sidebar over REST, so no form fields exist to sync.
        blockEditorHasForm: false,
    },
};

const php = (s) => JSON.stringify(s); // PHP accepts JSON string literals for plain text.

function seed(name, postType, title) {
    const p = PLUGINS[name];
    const id = Number(evalPhp(`echo wp_insert_post( wp_slash( array( 'post_type' => ${php(postType)}, 'post_status' => 'publish', 'post_title' => ${php(title)}, 'post_content' => ${php(postType === 'post' ? '<!-- wp:paragraph -->\n<p>Synthetic article body.</p>\n<!-- /wp:paragraph -->' : 'Synthetic product body.')} ) ) );`));
    if (p.model) {
        evalPhp(`\\AIOSEO\\Plugin\\Common\\Models\\Post::savePost( ${id}, array( 'title' => 'Old ${name} title', 'description' => 'Old ${name} description', 'keyphrases' => array( 'focus' => array( 'keyphrase' => 'old keyword', 'score' => 0, 'analysis' => array() ), 'additional' => array() ), 'canonical_url' => 'https://example.test/canonical-aioseo', 'robots_default' => false, 'robots_nofollow' => true ) ); echo 1;`);
    } else {
        const values = { [p.keys[0]]: `Old ${name} title`, [p.keys[1]]: `Old ${name} description`, [p.keys[2]]: 'old keyword', ...p.unrelated };
        evalPhp(Object.entries(values).map(([k, v]) => `update_post_meta( ${id}, ${php(k)}, ${php(v)} );`).join(' ') + ' echo 1;');
    }
    return id;
}

function read(name, id) {
    const p = PLUGINS[name];
    if (p.model) {
        return evalJson(`$m = \\AIOSEO\\Plugin\\Common\\Models\\Post::getPost( ${id} ); $k = is_string( $m->keyphrases ) ? json_decode( $m->keyphrases, true ) : json_decode( wp_json_encode( $m->keyphrases ), true );
            echo wp_json_encode( array( 'title' => (string) $m->title, 'desc' => (string) $m->description, 'kw' => (string) ( $k['focus']['keyphrase'] ?? '' ), 'unrelated' => array( (string) $m->canonical_url, (bool) $m->robots_nofollow ) ) );`);
    }
    const unrelatedKeys = Object.keys(p.unrelated);
    return evalJson(`echo wp_json_encode( array( 'title' => get_post_meta( ${id}, ${php(p.keys[0])}, true ), 'desc' => get_post_meta( ${id}, ${php(p.keys[1])}, true ), 'kw' => get_post_meta( ${id}, ${php(p.keys[2])}, true ), 'unrelated' => array( ${unrelatedKeys.map((k) => `get_post_meta( ${id}, ${php(k)}, true )`).join(', ')} ) ) );`);
}

async function frontend(session, id) {
    const url = evalPhp(`echo get_permalink( ${id} );`);
    const html = await (await session.page.request.get(url)).text();
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const desc = (html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i) || [])[1] || '';
    return { title: title.trim(), desc };
}

async function waitForNote(page) {
    const sel = '#wacdmg-description-container .wacdmg-notice.is-success, #wacdmg-description-container .wacdmg-notice.is-warning, #wacdmg-description-container .wacdmg-notice.is-error';
    await page.waitForSelector(sel, { timeout: 30000 });
    return (await page.locator(sel).first().textContent()) || '';
}

// Classic and term screens: open a "Write with AI" menu, pick the action, then Generate in the compose box.
async function runAction(page, menuId, action) {
    await page.click(`#${menuId}`);
    await page.locator(`.wacdmg-menu-item[data-action="${action}"]:visible`).first().click();
    await page.locator('.wacdmg-compose button[data-action="generate"]').click();
}

async function classicProduct(session, name, { check, info }) {
    const { page } = session;
    const p = PLUGINS[name];
    const id = seed(name, 'product', `SEO ${name} product`);
    const before = read(name, id);
    const edited = { title: `Edited ${name} product title`, desc: `Edited ${name} product description for review.`, kw: 'synthetic hoodie' };

    await page.goto(`${session.base}/wp-admin/post.php?post=${id}&action=edit`);
    await page.waitForSelector('#wacdmg-more-ai', { timeout: 30000 });
    await page.waitForTimeout(2500); // SEO plugin editors initialise after load.
    const seoReview = page.locator('.wacdmg-review:has(button[data-action="apply-seo"])');
    await runAction(page, 'wacdmg-more-ai', 'seo');
    await seoReview.waitFor({ timeout: 30000 });
    check(JSON.stringify(read(name, id)) === JSON.stringify(before), `${name} classic: generating leaves stored SEO unchanged`);
    await seoReview.locator('button[data-action="discard"]').click();
    check(JSON.stringify(read(name, id)) === JSON.stringify(before), `${name} classic: discard leaves stored SEO unchanged`);

    await runAction(page, 'wacdmg-more-ai', 'seo');
    await seoReview.waitFor({ timeout: 30000 });
    await seoReview.getByRole('textbox', { name: 'SEO title', exact: true }).fill(edited.title);
    await seoReview.getByRole('textbox', { name: 'Meta description', exact: true }).fill(edited.desc);
    await seoReview.getByRole('textbox', { name: 'Focus keyword', exact: true }).fill(edited.kw);
    await seoReview.locator('button[data-action="apply-seo"]').click();
    const note = await waitForNote(page);
    const afterApply = read(name, id);
    check(afterApply.title === edited.title && afterApply.desc === edited.desc && afterApply.kw === edited.kw, `${name} classic: applied values reach ${name} storage`, JSON.stringify(afterApply));
    check(/fields on this screen were updated/.test(note), `${name} classic: SEO plugin editor on the screen updated`, note);
    const editor = await page.evaluate(p.editorValue);
    check(editor && editor[0] === edited.title && editor[1] === edited.desc, `${name} classic: ${name}'s own editor shows the applied values`, JSON.stringify(editor));
    await shot(page.locator('#wacdmg-description-container'), `seo-${name}-classic-applied`);

    for (const round of [1, 2]) {
        await Promise.all([page.waitForNavigation({ timeout: 60000 }), page.click('#publish')]);
        await page.waitForSelector('#publish', { timeout: 30000 });
        const now = read(name, id);
        check(now.title === edited.title && now.desc === edited.desc && now.kw === edited.kw, `${name} classic: values kept after product Update #${round}`, JSON.stringify(now));
    }
    const finalValues = read(name, id);
    check(JSON.stringify(finalValues.unrelated) === JSON.stringify(before.unrelated), `${name} classic: unrelated SEO meta unchanged`, JSON.stringify([before.unrelated, finalValues.unrelated]));
    const fe = await frontend(session, id);
    check(fe.title.includes(edited.title), `${name} classic: frontend <title> uses the applied title`, fe.title);
    check(fe.desc === edited.desc, `${name} classic: frontend meta description uses the applied description`, fe.desc);
    info(`${name} classic note: ${note}`);
}

async function blockPost(session, name, { check }) {
    const { page } = session;
    const p = PLUGINS[name];
    const id = seed(name, 'post', `SEO ${name} post`);
    const before = read(name, id);
    const edited = { title: `Edited ${name} post title`, desc: `Edited ${name} post description for review.`, kw: 'synthetic article' };

    await page.goto(`${session.base}/wp-admin/post.php?post=${id}&action=edit`);
    await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/editor') && wp.data.select('core/editor').getCurrentPostId(), null, { timeout: 30000 });
    await page.evaluate(() => {
        try { wp.data.dispatch('core/preferences').set('core/edit-post', 'welcomeGuide', false); } catch (e) { /* older WP */ }
        try { wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/document'); } catch (e) { /* ignore */ }
    });
    await page.waitForTimeout(2500);
    const toggle = page.locator('button.components-panel__body-toggle:has-text("AI SEO Assistant")');
    await toggle.waitFor({ timeout: 20000 });
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    const panel = page.locator('.components-panel__body:has-text("AI SEO Assistant")');
    await panel.locator('button:has-text("Generate SEO Meta")').click();
    await panel.locator('button:has-text("Apply selected")').waitFor({ timeout: 30000 });
    check(JSON.stringify(read(name, id)) === JSON.stringify(before), `${name} block: generating leaves stored SEO unchanged`);
    await panel.getByRole('textbox', { name: 'SEO title', exact: true }).fill(edited.title);
    await panel.getByRole('textbox', { name: 'Meta description', exact: true }).fill(edited.desc);
    await panel.getByRole('textbox', { name: 'Focus keyword', exact: true }).fill(edited.kw);
    await panel.locator('button:has-text("Apply selected")').click();
    const resultNotice = panel.locator('.components-notice').filter({ hasText: /^(Notice)?\s*(Saved:|Not saved|Could not)/ });
    await resultNotice.first().waitFor({ timeout: 30000 });
    const note = (await resultNotice.first().textContent()) || '';
    const afterApply = read(name, id);
    check(afterApply.title === edited.title && afterApply.desc === edited.desc && afterApply.kw === edited.kw, `${name} block: applied values reach ${name} storage`, JSON.stringify(afterApply));
    if (p.blockEditorHasForm === false) {
        check(!/Reload this page/.test(note), `${name} block: no stale-form warning where ${name} has no form fields`, note);
    } else {
        check(/fields on this screen were updated/.test(note), `${name} block: SEO plugin editor updated`, note);
        const editor = await page.evaluate(p.editorValue);
        check(editor && editor[0] === edited.title && editor[1] === edited.desc, `${name} block: ${name}'s own editor shows the applied values`, JSON.stringify(editor));
    }
    await shot(panel, `seo-${name}-block-applied`);

    for (const round of [1, 2]) {
        // A content edit so the editor really saves (and submits meta boxes) like a user would.
        await page.evaluate((r) => wp.data.dispatch('core/editor').editPost({ excerpt: `Synthetic excerpt ${r}` }), round);
        await page.evaluate(() => wp.data.dispatch('core/editor').savePost());
        await page.waitForFunction(() => {
            const ed = wp.data.select('core/editor');
            const ep = wp.data.select('core/edit-post');
            return !ed.isSavingPost() && !ed.isAutosavingPost() && !(ep && ep.isSavingMetaBoxes && ep.isSavingMetaBoxes());
        }, null, { timeout: 60000 });
        await page.waitForTimeout(1500);
        const now = read(name, id);
        check(now.title === edited.title && now.desc === edited.desc && now.kw === edited.kw, `${name} block: values kept after post save #${round}`, JSON.stringify(now));
    }
    await page.reload();
    await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/editor').getCurrentPostId(), null, { timeout: 30000 });
    const finalValues = read(name, id);
    check(JSON.stringify(finalValues.unrelated) === JSON.stringify(before.unrelated), `${name} block: unrelated SEO meta unchanged`, JSON.stringify([before.unrelated, finalValues.unrelated]));
    const fe = await frontend(session, id);
    check(fe.title.includes(edited.title) && fe.desc === edited.desc, `${name} block: frontend title and description use the applied values`, JSON.stringify(fe));
}

async function term(session, name, { check, info }) {
    const { page } = session;
    const termId = Number(evalPhp(`$t = wp_insert_term( 'SEO ${name} category ' . wp_generate_password( 4, false ), 'product_cat' ); echo is_wp_error( $t ) ? 0 : $t['term_id'];`));
    const readTerm = () => evalJson(`$w = new WACDMG_SEO(); echo wp_json_encode( $w->wacdmg_get_existing_term_seo_meta( ${termId}, 'product_cat' ) );`);
    await page.goto(`${session.base}/wp-admin/term.php?taxonomy=product_cat&tag_ID=${termId}&post_type=product`);
    await page.waitForSelector('#wacdmg-term-ai', { timeout: 30000 });
    await page.waitForTimeout(2000);
    await runAction(page, 'wacdmg-term-ai', 'seo');
    const apply = page.locator('#wacdmg-term-container button[data-action="apply-seo"]');
    await apply.waitFor({ timeout: 30000 });
    const title = `Edited ${name} category title`;
    await page.locator('#wacdmg-term-container').getByRole('textbox', { name: 'SEO title', exact: true }).fill(title);
    await apply.click();
    await page.waitForTimeout(3000);
    const status = (await page.locator('#wacdmg-term-container').textContent()) || '';
    const applied = readTerm();
    if (!PLUGINS[name].termSupported) {
        check(applied.seo_title !== title && /Nothing was saved/.test(status) && !/Saved:/.test(status), `${name} term: unsupported term SEO is refused, not claimed as saved`, status.slice(-240));
        return;
    }
    check(applied.seo_title === title, `${name} term: applied title reaches ${name} term storage`, JSON.stringify(applied));
    await Promise.all([page.waitForLoadState('networkidle'), page.click('#edittag input[type="submit"], #edittag button[type="submit"]')]);
    await page.waitForTimeout(2000);
    const after = readTerm();
    check(after.seo_title === title, `${name} term: title kept after the term form Update`, JSON.stringify(after));
    info(`${name} term status: ${status.slice(-200)}`);
}

module.exports = async (report) => {
    const { step, check } = report;
    const only = (process.env.WACDMG_E2E_SEO || 'yoast,rankmath,aioseo,seopress').split(',');
    const session = await launch();
    try {
        await login(session);
        await session.scenario('ok');
        for (const name of only) {
            activateOnly([PLUGINS[name].slug], FAMILY);
            if (PLUGINS[name].setup) PLUGINS[name].setup();
            // Let one admin page view absorb any "welcome wizard" redirect set on activation.
            await session.page.goto(`${session.base}/wp-admin/`);
            await session.page.goto(`${session.base}/wp-admin/`);
            const withShot = (label, fn) => async () => {
                try {
                    await fn();
                } catch (e) {
                    await shot(session.page, `fail-seo-${name}-${label}`).catch(() => {});
                    throw e;
                }
            };
            await step(`${name} classic product flow`, withShot('classic', () => classicProduct(session, name, report)));
            await step(`${name} block post flow`, withShot('block', () => blockPost(session, name, report)));
            await step(`${name} term flow`, withShot('term', () => term(session, name, report)));
        }
        const errs = unexpectedErrors(session.errors);
        check(errs.length === 0, 'seo: no unexpected JS console errors', errs.slice(0, 4).join(' || '));
    } finally {
        activateOnly([], FAMILY);
        await session.close();
    }
};
