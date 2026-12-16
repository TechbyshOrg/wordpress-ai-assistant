'use strict';
/**
 * The deactivation feedback receiver (docs/feedback-apps-script.gs) checked against what the
 * plugin sends. The script is loaded in a Node vm with no Apps Script services, and only its
 * pure validate() function is called: nothing is sent anywhere.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');
const source = fs.readFileSync(path.join(root, 'docs', 'feedback-apps-script.gs'), 'utf8');
const context = {};
vm.createContext(context);
// const declarations stay script-scoped in a vm, so expose what the tests need.
vm.runInContext(`${source}\nthis.validate = validate; this.ALLOWED_REASONS = ALLOWED_REASONS; this.ALLOWED_PLUGINS = ALLOWED_PLUGINS;`, context);

const phpSource = fs.readFileSync(path.join(root, 'includes', 'class-wacdmg-deactivation-feedback.php'), 'utf8');
const reasonsBlock = phpSource.slice(phpSource.indexOf('function get_reasons'), phpSource.indexOf('function get_followups'));
const phpReasons = [...reasonsBlock.matchAll(/^\s*'([a-z_]+)'\s*=>\s*array\(/gm)].map((m) => m[1]);

const payload = (over = {}) => ({
    token: 'x',
    plugin: 'wacdmg-ai-content-assistant',
    plugin_version: '2.1.1',
    reason: 'better_plugin',
    details: 'Follow-up: no_api_key | Plugin: Example Plugin | Note: Wanted hosted AI.',
    wp_version: '7.1.4',
    php_version: '8.2.26',
    locale: 'pt_BR',
    multisite: 'no',
    active_theme: 'Twenty Twenty-Five',
    site_url: '',
    admin_email: '',
    ...over,
});

test('every reason the plugin offers is accepted by the receiver', () => {
    assert.ok(phpReasons.length >= 8, `parsed reasons: ${phpReasons.join(',')}`);
    for (const r of phpReasons) {
        assert.ok(context.ALLOWED_REASONS.includes(r), `receiver rejects reason ${r}`);
    }
    assert.ok(context.ALLOWED_PLUGINS.includes('wacdmg-ai-content-assistant'));
});

test('structured follow-up details are stored unchanged in the Details column', () => {
    const row = context.validate(payload());
    assert.ok(row, 'payload rejected');
    assert.strictEqual(row[2], 'better_plugin');
    assert.strictEqual(row[3], 'Follow-up: no_api_key | Plugin: Example Plugin | Note: Wanted hosted AI.');
    assert.strictEqual(row[9], '');
    assert.strictEqual(row[10], '');
});

test('a reason alone (empty details) is accepted', () => {
    const row = context.validate(payload({ reason: 'temporary', details: '' }));
    assert.ok(row);
    assert.strictEqual(row[3], '');
});

test('details are capped at 1000 characters and formula-like text is neutralised', () => {
    const row = context.validate(payload({ details: 'x'.repeat(1500) }));
    assert.strictEqual(row[3].length, 1000);
    const formula = context.validate(payload({ details: '=HYPERLINK("http://example.test")' }));
    assert.notStrictEqual(formula[3].charAt(0), '=');
});

test('unknown reasons or plugins are refused', () => {
    assert.strictEqual(context.validate(payload({ reason: 'made_up' })), null);
    assert.strictEqual(context.validate(payload({ plugin: 'other-plugin' })), null);
});

test('site URL and email are kept only when valid (they are sent only with consent)', () => {
    const row = context.validate(payload({ site_url: 'https://shop.example.test', admin_email: 'owner@example.test' }));
    assert.strictEqual(row[9], 'https://shop.example.test');
    assert.strictEqual(row[10], 'owner@example.test');
    const bad = context.validate(payload({ site_url: 'javascript:alert(1)', admin_email: 'not an email' }));
    assert.strictEqual(bad[9], '');
    assert.strictEqual(bad[10], '');
});
