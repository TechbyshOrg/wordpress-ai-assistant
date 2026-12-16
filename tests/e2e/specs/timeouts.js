'use strict';
/**
 * Slow and timed-out AI requests (mocked provider, simulated; no real provider is called):
 * - while a request is running, the generate controls are disabled and a second click sends nothing;
 * - a provider timeout shows the server's message (names the wait and a fix) and the controls recover;
 * - a web server or proxy cut-off (HTML 504, no JSON) shows the hosting time-limit message;
 * - Bulk Fill: one timed-out field does not stop the run, other products finish, and "Retry"
 *   requests only the missing field; nothing is written before Apply.
 *
 * Products created here are deleted at the end.
 */
const { launch, login, unexpectedErrors, shot } = require('../lib/browser');
const { evalPhp } = require('../lib/wp');

const php = (s) => s.replace(/\n\s*/g, ' ');
const evalJson = (code) => JSON.parse(evalPhp(code));

module.exports = async ({ check, info, step }) => {
    const s = await launch();
    const { page, base } = s;
    const cleanup = [];
    const errors = [];

    const ids = evalJson(php(`
        $mk = function ( $title ) { $id = wp_insert_post( array( 'post_type' => 'product', 'post_status' => 'draft', 'post_title' => $title, 'post_content' => '' ) ); wp_set_object_terms( $id, 'simple', 'product_type' ); return $id; };
        echo wp_json_encode( array( 'simple' => $mk( 'E2E Timeout product' ), 'a' => $mk( 'E2E Timeout bulk A' ), 'b' => $mk( 'E2E Timeout bulk B' ) ) );`));
    cleanup.push(() => evalPhp(`foreach ( array( ${ids.simple}, ${ids.a}, ${ids.b} ) as $id ) { wp_delete_post( $id, true ); }`));

    // Count generation requests leaving the browser.
    const sent = [];
    page.on('request', (req) => {
        if (/\/wacdmg\/v1\/generate-/.test(req.url()) && req.method() === 'POST') {
            let body = {};
            try { body = JSON.parse(req.postData() || '{}'); } catch (e) { /* not JSON */ }
            sent.push({ path: new URL(req.url()).pathname.replace(/.*\/wacdmg\/v1/, ''), postId: body.post_id, task: body.task });
        }
    });
    page.on('pageerror', (e) => errors.push(String(e)));

    const openProduct = async (id) => {
        await page.goto(`${base}/wp-admin/post.php?post=${id}&action=edit`);
        await page.waitForSelector('#wacdmg-write-with-ai', { timeout: 30000 });
    };
    const startDescription = async () => {
        await page.click('#wacdmg-write-with-ai');
        await page.locator('.wacdmg-menu-item[data-action="gen-desc"]:visible').first().click();
        await page.locator('.wacdmg-compose button[data-action="generate"]').click();
    };

    try {
        await login(s);

        // ------------------------------------------------------------------ Duplicate submissions
        await step('slow request: controls disabled, a second click sends nothing (simulated 5 s answer)', async () => {
            await s.scenario('slow');
            await openProduct(ids.simple);
            sent.length = 0;
            await startDescription();
            await page.waitForTimeout(500);
            const trigger = page.locator('#wacdmg-write-with-ai');
            check(await trigger.isDisabled(), 'slow: "Write with AI" is disabled while the request runs');
            const generate = page.locator('.wacdmg-compose button[data-action="generate"]');
            const generateGone = (await generate.count()) === 0 || await generate.isDisabled();
            check(generateGone, 'slow: Generate cannot be pressed again while the request runs');
            // Try anyway: a disabled control fires no click, so no second request may leave.
            await trigger.click({ force: true, timeout: 1000 }).catch(() => {});
            if (await generate.count()) {
                await generate.click({ force: true, timeout: 1000 }).catch(() => {});
            }
            await shot(page, 'timeouts-slow-busy');
            await page.waitForSelector('.wacdmg-review button[data-action="discard"]', { timeout: 30000 });
            check(sent.filter((r) => r.path === '/generate-description').length === 1, 'slow: exactly one generation request was sent', JSON.stringify(sent));
            check(!(await trigger.isDisabled()), 'slow: controls are enabled again after the answer');
            await page.click('.wacdmg-review button[data-action="discard"]').catch(() => {});
        });

        // ------------------------------------------------------------------ Provider timeout
        await step('provider timeout: actionable message, controls recover', async () => {
            await s.scenario('timeout');
            await openProduct(ids.simple);
            await startDescription();
            const notice = page.locator('.wacdmg-notice, .notice-error, [role="alert"]').filter({ hasText: 'seconds' }).first();
            await notice.waitFor({ timeout: 30000 });
            const text = (await notice.innerText()).replace(/\s+/g, ' ');
            check(/did not answer within 120 seconds/.test(text) && /faster model/.test(text), 'timeout: message names the 120-second wait and a fix', text);
            check(!(await page.locator('#wacdmg-write-with-ai').isDisabled()), 'timeout: "Write with AI" is enabled again');
            check(evalPhp(`echo get_post_field( 'post_content', ${ids.simple} );`) === '', 'timeout: product unchanged');
            await shot(page, 'timeouts-provider-timeout');
        });

        // ------------------------------------------------------------------ Gateway cut-off
        await step('web server or proxy cut-off (HTML 504): hosting time-limit message', async () => {
            await s.scenario('ok');
            await openProduct(ids.simple);
            await page.route('**/wacdmg/v1/generate-description*', (route) => route.fulfill({ status: 504, contentType: 'text/html', body: '<html><body><h1>504 Gateway Time-out</h1></body></html>' }));
            await startDescription();
            const notice = page.locator('.wacdmg-notice, .notice-error, [role="alert"]').filter({ hasText: 'web server stopped waiting' }).first();
            await notice.waitFor({ timeout: 30000 }).catch(() => {});
            const text = (await notice.count()) ? (await notice.innerText()).replace(/\s+/g, ' ') : '';
            check(/error 504/.test(text) && /at least 2 minutes/.test(text), 'gateway: message explains the hosting time limit', text || '(no message found)');
            check(!(await page.locator('#wacdmg-write-with-ai').isDisabled()), 'gateway: controls are enabled again');
            await page.unroute('**/wacdmg/v1/generate-description*');
        });

        // ------------------------------------------------------------------ Bulk Fill recovery
        await step('bulk fill: one timed-out field, the run continues, Retry asks only for that field', async () => {
            await s.scenario('ok');
            // Product A's description request reaches the server with the mock's "timeout" scenario (header read by the test-only mock), so the server's real timeout path runs.
            const timeoutA = async (route) => {
                const req = route.request();
                let body = {};
                try { body = JSON.parse(req.postData() || '{}'); } catch (e) { /* not JSON */ }
                if (Number(body.post_id) === ids.a) {
                    return route.continue({ headers: { ...req.headers(), 'x-wacdmg-mock-scenario': 'timeout' } });
                }
                return route.continue();
            };
            await page.route('**/wacdmg/v1/generate-description*', timeoutA);
            await page.goto(`${base}/wp-admin/edit.php?post_type=product&post_status=draft`);
            await page.check(`#cb-select-${ids.a}`);
            await page.check(`#cb-select-${ids.b}`);
            await page.selectOption('#bulk-action-selector-top', 'wacdmg_fill_empty');
            await Promise.all([page.waitForNavigation(), page.click('#doaction')]);
            await page.waitForFunction(() => document.querySelectorAll('.wacdmg-bulk-item').length === 2, null, { timeout: 20000 });
            sent.length = 0;
            await page.click('#wacdmg-bulk-generate');
            await page.waitForSelector('#wacdmg-bulk-retry', { timeout: 90000 });
            const firstRun = sent.slice();
            const rowA = page.locator(`.wacdmg-bulk-item[data-product-id="${ids.a}"]`);
            const rowB = page.locator(`.wacdmg-bulk-item[data-product-id="${ids.b}"]`);
            check(/Partly generated/.test(await rowA.innerText()), 'bulk: product A is "Partly generated" after its description timed out', await rowA.innerText());
            check(!/Partly|Failed|Stopped/i.test(await rowB.innerText()), 'bulk: product B finished (the run did not stop)', await rowB.innerText());
            check(firstRun.filter((r) => r.postId === ids.a && r.task === 'description').length === 1, 'bulk: the timed-out field was requested once (no automatic retry)', JSON.stringify(firstRun));
            check(!(await page.locator('#wacdmg-bulk-generate, #wacdmg-bulk-retry').first().isDisabled()), 'bulk: buttons enabled after the run');
            await rowA.locator('.wacdmg-bulk-toggle').click();
            const rowText = (await rowA.innerText()).replace(/\s+/g, ' ');
            check(/120 seconds/.test(rowText), 'bulk: the row shows the timeout message', rowText.slice(0, 300));
            await shot(page, 'timeouts-bulk-partial');
            check(evalPhp(`echo get_post_field( 'post_content', ${ids.a} ) . '|' . get_post_field( 'post_content', ${ids.b} );`) === '|', 'bulk: nothing written before Apply');

            await page.unroute('**/wacdmg/v1/generate-description*', timeoutA);
            sent.length = 0;
            await page.click('#wacdmg-bulk-retry');
            await page.waitForFunction(() => !document.querySelector('#wacdmg-bulk-retry') && !!document.querySelector('#wacdmg-bulk-apply:not([disabled])'), null, { timeout: 60000 });
            check(sent.length === 1 && sent[0].postId === ids.a && sent[0].task === 'description', 'bulk: Retry requested only the missing field of product A', JSON.stringify(sent));
            check(!/Partly|Failed/i.test(await rowA.innerText()), 'bulk: product A complete after Retry', await rowA.innerText());
        });

        // The 502 (provider timeout) and 504 (gateway) responses above are triggered on purpose.
        const unexpected = unexpectedErrors([...s.errors, ...errors]).filter((e) => !/status of 50[24]|HTTP 50[24] \/index\.php\/wp-json\/wacdmg\/v1\/generate-description/.test(e));
        check(unexpected.length === 0, 'timeouts: no unexpected console errors or HTTP 5xx', unexpected.slice(0, 4).join(' || '));
    } finally {
        await s.scenario('ok').catch(() => {});
        await s.close();
        for (const fn of cleanup.reverse()) {
            try { await fn(); } catch (e) { info(`cleanup: ${e.message}`); }
        }
    }
};
