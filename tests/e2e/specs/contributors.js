'use strict';
/**
 * "Allow Contributors to use AI" (mocked provider): the Settings checkbox (off by default, saved,
 * reloaded), the one-time upgrade notice (shown to administrators only, "Open the setting" link,
 * permanent dismissal with the X and with the no-JavaScript link), and what a Contributor sees in
 * the block editor with the setting off and on (the AI tools load only when allowed, and a
 * generation request is refused or accepted by the server accordingly).
 *
 * The saved settings, the notice state and the test users are restored or removed at the end.
 */
const crypto = require('crypto');
const { launch, login, unexpectedErrors, shot } = require('../lib/browser');
const { evalPhp } = require('../lib/wp');

const php = (s) => s.replace(/\n\s*/g, ' ');

module.exports = async ({ check, info, step }) => {
    const s = await launch();
    const { page, base } = s;
    const cleanup = [];
    const errors = [];
    const admin = (q) => `${base}/wp-admin/admin.php?page=${q}`;
    const allowed = () => evalPhp(`$c = get_option( 'wacdmg_ai_creds', array() ); echo empty( $c['allow_contributors'] ) ? 'off' : 'on';`);
    const noticeState = () => evalPhp(`echo (string) get_option( 'wacdmg_contributor_notice', '' );`);

    // Kept in memory only (never logged): restored at the end.
    const savedCreds = evalPhp(`echo base64_encode( maybe_serialize( get_option( 'wacdmg_ai_creds', array() ) ) );`);
    const savedNotice = noticeState();
    cleanup.push(() => evalPhp(php(`update_option( 'wacdmg_ai_creds', maybe_unserialize( base64_decode( '${savedCreds}' ) ) );
        ${savedNotice ? `update_option( 'wacdmg_contributor_notice', '${savedNotice}' );` : `delete_option( 'wacdmg_contributor_notice' );`}`)));

    // Disposable users with random passwords (never printed).
    const pass = crypto.randomBytes(18).toString('base64url');
    const makeUser = (login_, role) => Number(evalPhp(php(`$u = get_user_by( 'login', '${login_}' );
        if ( $u ) { wp_set_password( '${pass}', $u->ID ); $u->set_role( '${role}' ); echo $u->ID; }
        else { echo wp_insert_user( array( 'user_login' => '${login_}', 'user_pass' => '${pass}', 'user_email' => '${login_}@example.test', 'role' => '${role}' ) ); }`)));
    const contribId = makeUser('wacdmg_e2e_contrib', 'contributor');
    const editorId = makeUser('wacdmg_e2e_editor', 'editor');
    cleanup.push(() => evalPhp(`require_once ABSPATH . 'wp-admin/includes/user.php'; wp_delete_user( ${contribId} ); wp_delete_user( ${editorId} );`));
    const draftId = Number(evalPhp(`echo wp_insert_post( array( 'post_title' => 'Contributor AI draft', 'post_content' => '<!-- wp:paragraph --><p>Hello</p><!-- /wp:paragraph -->', 'post_status' => 'draft', 'post_author' => ${contribId} ) );`));
    cleanup.push(() => evalPhp(`wp_delete_post( ${draftId}, true );`));

    const setAllowed = (on) => evalPhp(`$c = get_option( 'wacdmg_ai_creds', array() ); $c['allow_contributors'] = ${on ? 'true' : 'false'}; update_option( 'wacdmg_ai_creds', $c );`);

    try {
        await login(s);
        await s.scenario('ok');
        setAllowed(false);

        // ------------------------------------------------------------------ Settings
        await step('settings: checkbox off by default, saved and reloaded', async () => {
            await page.goto(`${admin('wacdmg-settings')}#usage`);
            const box = page.locator('#wacdmg-allow-contributors');
            await box.waitFor({ timeout: 20000 });
            check(!(await box.isChecked()), 'settings: "Allow Contributors to use AI" is off by default');
            const label = await page.locator('label:has(#wacdmg-allow-contributors)').innerText();
            check(/Allow Contributors to use AI/.test(label), 'settings: label text', label);
            check(/configured AI provider and usage allowance/.test(await page.locator('#wpbody').innerText()), 'settings: description text shown');
            await box.check();
            await page.click('button[data-action="save-settings"]');
            await page.waitForFunction(() => !document.querySelector('button[data-action="save-settings"]:not([disabled])'), null, { timeout: 15000 }).catch(() => {});
            await page.waitForTimeout(800);
            check(allowed() === 'on', 'settings: saving stores the setting', allowed());
            await page.reload();
            await box.waitFor({ timeout: 20000 });
            check(await box.isChecked(), 'settings: the checkbox is checked after reload');
            await shot(page, 'contributors-setting-on');
            await box.uncheck();
            await page.click('button[data-action="save-settings"]');
            await page.waitForTimeout(1500);
            check(allowed() === 'off', 'settings: unchecking and saving turns it off', allowed());
        });

        // ------------------------------------------------------------------ Notice
        await step('notice: administrator sees it, link opens the setting, X dismisses permanently', async () => {
            evalPhp(`update_option( 'wacdmg_contributor_notice', 'pending' );`);
            await page.goto(`${base}/wp-admin/index.php`);
            const notice = page.locator('#wacdmg-contributor-notice');
            check(await notice.count() === 1, 'notice: shown on the Dashboard while pending');
            const text = (await notice.innerText()).replace(/\s+/g, ' ');
            check(/AI access for Contributors is now disabled by default/.test(text), 'notice: wording', text.slice(0, 200));
            await shot(page, 'contributors-notice');
            await page.goto(`${base}/wp-admin/edit.php`);
            check(await page.locator('#wacdmg-contributor-notice').count() === 0, 'notice: not shown on unrelated screens (Posts list)');
            await page.goto(`${base}/wp-admin/index.php`);
            await Promise.all([page.waitForNavigation(), notice.getByRole('link', { name: /Open the setting/ }).click()]);
            await page.locator('#wacdmg-allow-contributors').waitFor({ timeout: 20000 });
            check(/page=wacdmg-settings/.test(page.url()) && await page.locator('#wacdmg-allow-contributors').isVisible(), 'notice: "Open the setting" opens Settings with the checkbox visible', page.url());
            check(noticeState() === 'pending', 'notice: opening the setting alone does not dismiss it');

            await page.goto(`${base}/wp-admin/index.php`);
            await page.locator('#wacdmg-contributor-notice .notice-dismiss').click();
            await page.waitForTimeout(1500);
            check(noticeState() === 'done', 'notice: the X button stores the dismissal', noticeState());
            await page.reload();
            check(await page.locator('#wacdmg-contributor-notice').count() === 0, 'notice: stays hidden after reload');
            await page.goto(`${base}/wp-admin/plugins.php`);
            check(await page.locator('#wacdmg-contributor-notice').count() === 0, 'notice: stays hidden on the Plugins screen');
        });

        await step('notice: the "Dismiss" link works without JavaScript and rejects a missing nonce', async () => {
            evalPhp(`update_option( 'wacdmg_contributor_notice', 'pending' );`);
            const bad = await page.goto(`${base}/wp-admin/admin-post.php?action=wacdmg_dismiss_contributor_notice`);
            check(noticeState() === 'pending' && bad.status() >= 400, 'notice: a request without a valid nonce changes nothing', `${bad.status()} ${noticeState()}`);
            await page.goto(`${base}/wp-admin/plugins.php`);
            await Promise.all([page.waitForNavigation(), page.locator('#wacdmg-contributor-notice a', { hasText: 'Dismiss' }).click()]);
            check(noticeState() === 'done' && /plugins\.php/.test(page.url()), 'notice: the link dismisses and returns to the same screen', page.url().replace(base, ''));
        });

        // ------------------------------------------------------------------ Contributor and editor sessions
        const asUser = async (userLogin, fn) => {
            const u = await launch();
            try {
                await login(u, userLogin, pass);
                await u.scenario('ok');
                await fn(u);
            } finally {
                errors.push(...u.errors);
                await u.close();
            }
        };
        const editorState = async (u) => {
            await u.page.goto(`${base}/wp-admin/post.php?post=${draftId}&action=edit`);
            await u.page.waitForFunction(() => window.wp && window.wp.data && window.wp.data.select('core/editor'), null, { timeout: 30000 });
            await u.page.waitForTimeout(1500);
            return u.page.evaluate(async () => {
                const loaded = !!document.querySelector('script[src*="block-enhancer"]') && typeof window.wacdmgAdmin === 'object';
                const res = await fetch(`${window.wpApiSettings ? window.wpApiSettings.root : '/wp-json/'}wacdmg/v1/generate-description`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': window.wpApiSettings ? window.wpApiSettings.nonce : '' },
                    body: JSON.stringify({ prompt: 'Write one sentence about tea.' }),
                });
                return { loaded, status: res.status };
            });
        };

        await step('contributor: setting off: no AI tools and the server refuses', async () => {
            setAllowed(false);
            evalPhp(`update_option( 'wacdmg_contributor_notice', 'pending' );`);
            await asUser('wacdmg_e2e_contrib', async (u) => {
                const st = await editorState(u);
                check(!st.loaded, 'contributor (off): the block-editor AI tools are not loaded');
                check(st.status === 403, 'contributor (off): generate-description refused', String(st.status));
                await u.page.goto(`${base}/wp-admin/index.php`);
                check(await u.page.locator('#wacdmg-contributor-notice').count() === 0, 'contributor: never sees the upgrade notice');
            });
        });

        await step('contributor: setting on: AI tools load and the server accepts', async () => {
            setAllowed(true);
            await asUser('wacdmg_e2e_contrib', async (u) => {
                const st = await editorState(u);
                check(st.loaded, 'contributor (on): the block-editor AI tools are loaded');
                check(st.status === 200, 'contributor (on): generate-description accepted', String(st.status));
                await shot(u.page, 'contributors-editor-on');
            });
            setAllowed(false);
        });

        await step('editor: unaffected and never sees the notice', async () => {
            await asUser('wacdmg_e2e_editor', async (u) => {
                await u.page.goto(`${base}/wp-admin/index.php`);
                check(await u.page.locator('#wacdmg-contributor-notice').count() === 0, 'editor: does not see the upgrade notice');
                const st = await editorState(u);
                check(st.loaded && st.status === 200, 'editor (setting off): AI tools load and generation is accepted', JSON.stringify(st));
            });
        });

        const errs = unexpectedErrors([...s.errors, ...errors]);
        check(errs.length === 0, 'contributors: no unexpected console errors or HTTP 5xx', errs.slice(0, 4).join(' || '));
    } finally {
        await s.close();
        for (const fn of cleanup.reverse()) {
            try { await fn(); } catch (e) { info(`cleanup: ${e.message}`); }
        }
    }
};
