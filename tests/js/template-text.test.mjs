// Unit tests for fillTemplateVariables (app/src/utils/variables.js, identical copy in block-app)
// and charCount (app/src/components/Assist/index.jsx).
//
// Both live in files that import WordPress packages or JSX, so the functions are read from the
// source files and evaluated on their own. The extraction fails loudly if their shape changes.
//
//   node --test tests/js/template-text.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(repo, p), 'utf8');

const appVars = read('app/src/utils/variables.js');
const blockVars = read('block-app/src/utils/variables.js');

const legacySrc = appVars.match(/const LEGACY_TEMPLATE_NAMES = \{[^}]*\};/);
const fillSrc = appVars.match(/export const fillTemplateVariables = \(template, values = \{\}\) => \{[\s\S]*?\n\};/);
assert.ok(legacySrc && fillSrc, 'fillTemplateVariables or LEGACY_TEMPLATE_NAMES not found in app/src/utils/variables.js');
const fillTemplateVariables = new Function(`${legacySrc[0]}\n${fillSrc[0].replace('export const', 'const')}\nreturn fillTemplateVariables;`)();

const assistSrc = read('app/src/components/Assist/index.jsx');
const countSrc = assistSrc.match(/export const charCount = \(value\) => \{[\s\S]*?\n\};/);
assert.ok(countSrc, 'charCount not found in app/src/components/Assist/index.jsx');
const makeCharCount = (intl) => new Function('Intl', `${countSrc[0].replace('export const', 'const')}\nreturn charCount;`)(intl);
const charCount = makeCharCount(Intl);
const charCountNoSegmenter = makeCharCount({}); // Browsers without Intl.Segmenter.

test('variables.js is identical in app and block-app', () => {
    assert.equal(blockVars, appVars);
});

// ------------------------------------------------------------------ fillTemplateVariables

test('empty template and empty values', () => {
    assert.equal(fillTemplateVariables(''), '');
    assert.equal(fillTemplateVariables(null), '');
    assert.equal(fillTemplateVariables(undefined, { title: 'X' }), '');
    assert.equal(fillTemplateVariables('{{title}}', {}), '');
    assert.equal(fillTemplateVariables('Plain text, no variables.'), 'Plain text, no variables.');
});

test('known variable without a value is removed and spaces collapse', () => {
    assert.equal(fillTemplateVariables('Write about {{title}} for {{target_audience}} readers.', { title: 'Tea' }), 'Write about Tea for readers.');
    assert.equal(fillTemplateVariables('{{focus_keyword}}  first', { focus_keyword: null }), 'first');
});

test('unknown variable is removed, never sent as a placeholder', () => {
    const out = fillTemplateVariables('Write {{colour_name}} copy for {{title}}.', { title: 'Mug' });
    assert.equal(out, 'Write copy for Mug.');
    assert.doesNotMatch(out, /\{\{|\}\}/);
});

test('repeated variables are all replaced', () => {
    assert.equal(fillTemplateVariables('{{title}} — {{title}} — {{ title }}', { title: 'Lamp' }), 'Lamp — Lamp — Lamp');
});

test('names are case-insensitive and may have spaces inside the braces', () => {
    assert.equal(fillTemplateVariables('{{TITLE}} / {{ Product_Name }}', { title: 'Desk' }), 'Desk / Desk');
});

test('2.1 bracket names still work, in any case', () => {
    const tpl = 'Name [PRODUCT_NAME], title [title], content [Content], keywords [KEYWORDS].';
    assert.equal(
        fillTemplateVariables(tpl, { title: 'Scarf', description: 'Merino wool.', focus_keyword: 'wool scarf' }),
        'Name Scarf, title Scarf, content Merino wool., keywords wool scarf.',
    );
    assert.equal(fillTemplateVariables('[KEYWORDS] only', {}), 'only');
    // Only the four documented names are aliases.
    assert.equal(fillTemplateVariables('[PRICE] stays', {}), '[PRICE] stays');
});

test('title and product_name fill each other', () => {
    assert.equal(fillTemplateVariables('{{product_name}}', { title: 'A' }), 'A');
    assert.equal(fillTemplateVariables('{{title}}', { product_name: 'B' }), 'B');
    assert.equal(fillTemplateVariables('{{title}} {{product_name}}', { title: 'T', product_name: 'P' }), 'T P');
});

test('Unicode, multilingual and emoji values are inserted unchanged', () => {
    const values = {
        title: 'കോട്ടൺ ഷർട്ട്', // Malayalam
        description: 'قميص قطني أزرق', // Arabic
        focus_keyword: 'پیراهن نخی', // Persian
        language: 'Ελληνικά 👨‍👩‍👧 🇵🇹 é',
    };
    assert.equal(
        fillTemplateVariables('{{title}} | {{description}} | {{focus_keyword}} | {{language}}', values),
        'കോട്ടൺ ഷർട്ട് | قميص قطني أزرق | پیراهن نخی | Ελληνικά 👨‍👩‍👧 🇵🇹 é',
    );
});

test('special characters in values are literal (no $& or $1 expansion, no backslash escapes)', () => {
    assert.equal(fillTemplateVariables('Price: {{title}}', { title: '$& $1 $$ \\n \\ "q" \'s\' <b>' }), 'Price: $& $1 $$ \\n \\ "q" \'s\' <b>');
});

test('a value that looks like a variable is not expanded again', () => {
    assert.equal(fillTemplateVariables('{{title}}', { title: '{{description}} [CONTENT]', description: 'SECRET' }), '{{description}} [CONTENT]');
});

test('HTML content in a value is kept as text (the server sanitizes answers, not prompts)', () => {
    assert.equal(fillTemplateVariables('Improve: {{description}}', { description: '<p>Soft <strong>cotton</strong></p>' }), 'Improve: <p>Soft <strong>cotton</strong></p>');
});

test('numbers and zero are kept; line breaks survive, runs of spaces collapse', () => {
    assert.equal(fillTemplateVariables('{{title}} items', { title: 0 }), '0 items');
    assert.equal(fillTemplateVariables('Line one\n\n{{title}}\tend', { title: 'X' }), 'Line one\n\nX\tend');
});

// ------------------------------------------------------------------ charCount

test('charCount: empty values are zero', () => {
    for (const fn of [charCount, charCountNoSegmenter]) {
        assert.equal(fn(''), 0);
        assert.equal(fn(null), 0);
        assert.equal(fn(undefined), 0);
    }
});

test('charCount: ASCII and numbers', () => {
    assert.equal(charCount('Organic Cotton Crew Tee'), 23);
    assert.equal(charCount(12345), 5);
});

test('charCount counts what a reader sees (grapheme clusters)', () => {
    assert.equal(charCount('😀'), 1);
    assert.equal(charCount('👨‍👩‍👧'), 1); // ZWJ family
    assert.equal(charCount('🇵🇹'), 1); // flag
    assert.equal(charCount('é'), 1); // combining acute
    assert.equal(charCount('മലയാളം'), 4); // Malayalam: conjuncts with vowel signs
    assert.equal(charCount('العربية'), 7); // Arabic
    assert.equal(charCount('فارسی'), 5); // Persian
    assert.equal(charCount('Ελληνικά'), 8);
    assert.equal(charCount('a & b <c>'), 9);
});

test('charCount without Intl.Segmenter falls back to code points (never UTF-16 units)', () => {
    assert.equal(charCountNoSegmenter('😀'), 1); // '😀'.length would be 2
    assert.equal(charCountNoSegmenter('👨‍👩‍👧'), 5);
    assert.equal(charCountNoSegmenter('é'), 2);
    assert.equal(charCountNoSegmenter('മലയാളം'), 6);
});
