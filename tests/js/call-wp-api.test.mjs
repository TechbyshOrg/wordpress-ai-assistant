// Unit tests for callWpApi (app/src/utils/callWpApi.js, identical copy in block-app):
// how a web server or proxy cut-off (HTML 502/504/524) and a plugin timeout (JSON) are reported,
// and that the browser never abandons a request on a timer of its own (the server's provider
// timeout, 120 seconds by default, decides).
//
// The file imports @wordpress/i18n, so it is evaluated with small stand-ins for __ and sprintf.
//
//   node --test tests/js/call-wp-api.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(repo, p), 'utf8');

const src = read('app/src/utils/callWpApi.js');
assert.ok(/^import \{ __, sprintf \} from '@wordpress\/i18n';/m.test(src), 'unexpected import line in callWpApi.js');
const body = src.replace(/^import .*$/m, '').replace(/^export /gm, '');
const factory = new Function('__', 'sprintf', 'fetch', 'wacdmgAdmin', `${body}\nreturn { callWpApi, describeApiError, GATEWAY_TIMEOUT_STATUSES };`);
const __ = (s) => s;
const sprintf = (f, ...a) => { let i = 0; return f.replace(/%[ds]/g, () => String(a[i++])); };

const respond = (status, text) => async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(text),
});
const api = (status, text) => factory(__, sprintf, respond(status, text), { apiBaseUrl: '/wp-json/wacdmg/v1', rest_nonce: 'n' });
const failure = async (status, text) => {
    const { callWpApi } = api(status, text);
    try {
        await callWpApi('/generate-description', 'POST', { task: 'description' });
    } catch (e) {
        return e;
    }
    assert.fail('expected the request to fail');
};

test('the two copies of callWpApi.js are identical', () => {
    assert.equal(read('block-app/src/utils/callWpApi.js'), src);
});

for (const status of [502, 504, 524]) {
    test(`HTML ${status} from a web server or proxy: hosting time-limit message, code gateway_timeout`, async () => {
        const e = await failure(status, '<html><body>Gateway Time-out</body></html>');
        assert.equal(e.code, 'gateway_timeout');
        assert.equal(e.status, status);
        assert.match(e.message, new RegExp(`web server stopped waiting before the AI answered \\(error ${status}\\)`));
        assert.match(e.message, /at least 2 minutes/);
    });
}

test('plugin timeout (JSON 502 from the plugin): the server message and code are kept', async () => {
    const e = await failure(502, JSON.stringify({ success: false, data: { message: 'OpenAI did not answer within 120 seconds.', error_code: 'timeout' } }));
    assert.equal(e.code, 'timeout');
    assert.equal(e.message, 'OpenAI did not answer within 120 seconds.');
});

test('other HTML errors keep the generic message', async () => {
    const e = await failure(503, '<html>Maintenance</html>');
    assert.equal(e.code, '');
    assert.equal(e.message, 'The request failed (error 503).');
});

test('the browser sets no request timer of its own (the server timeout decides)', () => {
    for (const p of ['app/src/utils/callWpApi.js', 'app/src/utils/generationRequest.js', 'block-app/src/utils/generationRequest.js', 'assets/js/field-assistant.js', 'assets/js/media-alt.js']) {
        const code = read(p);
        assert.doesNotMatch(code, /AbortSignal\.timeout|signal:\s*AbortSignal|\btimeout\s*:/, `${p} must not time out requests on its own`);
    }
    for (const p of ['app/src/utils/generationRequest.js', 'block-app/src/utils/generationRequest.js']) {
        assert.doesNotMatch(read(p), /setTimeout/, `${p} must not abort on a timer`);
    }
});
