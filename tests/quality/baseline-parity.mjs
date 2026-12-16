// Checks that tests/quality/baseline-2.1.1.php sends exactly what 2.1.1 sent.
// It loads the original 2.1.1 JavaScript from the git tag (PromptGenerator.jsx, the template
// filler in DescriptionGenerator/index.jsx, variationPrompt() in field-assistant.js), runs it and
// the PHP port on the same inputs, and fails on any difference.
//
//   node --test tests/quality/baseline-parity.mjs        (needs git and php on PATH, or WACDMG_PHP)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const TAG = '2.1.1';
const php = process.env.WACDMG_PHP || 'php';
const show = (path) => execFileSync('git', ['-C', repo, 'show', `${TAG}:${path}`], { encoding: 'utf8' });

// 2.1.1 ProductPromptGenerator class.
const genSrc = show('app/src/utils/PromptGenerator.jsx').replace(/export default ProductPromptGenerator;?/, 'return ProductPromptGenerator;');
const Gen = new Function(genSrc)();

// 2.1.1 fillTemplatePlaceholders.
const descSrc = show('app/src/components/DescriptionGenerator/index.jsx');
const fillSrc = descSrc.match(/const fillTemplatePlaceholders = [\s\S]*?\n};/)[0];
const fillTemplatePlaceholders = new Function(`${fillSrc}; return fillTemplatePlaceholders;`)();

// 2.1.1 variationPrompt(current, language), with the DOM it read stubbed.
const faSrc = show('assets/js/field-assistant.js');
const varSrc = faSrc.match(/function variationPrompt\(current, language\) \{[\s\S]*?\n    \}/)[0];
const variationPrompt = (title, attrs, current, language) => new Function('postTitle', 'document', `${varSrc}; return variationPrompt;`)(
    () => title,
    { querySelector: (sel) => (sel.includes('woocommerce_variation') ? { querySelector: () => ({ textContent: attrs }) } : null) },
)(current, language);

const long = 'Ünïcödé ' + 'ൻ'.repeat(120) + ' 😀 '.repeat(200);
const names = ['Organic Cotton Crew Tee', 'Camisola de Algodão "Azul"', 'قميص قطني', 'കോട്ടൺ ഷർട്ട്', 'Price $& and $$5 and $` $\''];
const langs = ['English', 'Português', 'فارسی', 'മലയാളം'];
const descs = ['', 'A crew-neck T-shirt made from 100% organic cotton jersey.\n180 g/m² jersey', long];
const methods = {
    productNameDescription: (n) => [n],
    productShortDescription: (n) => [n],
    improveTitle: (n) => [n],
    productTags: (n, d) => [n, d],
    productCategories: (n, d) => [n, d],
    productAttributes: (n, d) => [n, d],
    seoMetaTitle: (n) => [n],
    seoMetaDescription: (n, d) => [n, d],
    seoFocusKeywords: (n, d) => [n, d],
};

const cases = {};
const expected = {};
let i = 0;
for (const n of names) {
    for (const lang of langs) {
        for (const d of descs) {
            for (const [method, args] of Object.entries(methods)) {
                const id = `c${i++}`;
                const a = args(n, d);
                cases[id] = { method, args: a, tone: 'natural', lang };
                expected[id] = new Gen({ tone: 'natural', language: lang })[method](...a);
            }
            const t = `t${i++}`;
            const tpl = 'Write about [PRODUCT_NAME] ([title]). Source: [CONTENT]. Keywords: [KEYWORDS].';
            cases[t] = { method: 'template', args: [tpl, { title: n, content: d, keywords: '' }] };
            expected[t] = fillTemplatePlaceholders(tpl, { title: n, content: d });
            const v = `v${i++}`;
            cases[v] = { method: 'variation', args: [n, d ? 'Size: M, Colour: Sand' : '', d], lang };
            expected[v] = variationPrompt(n, d ? 'Size: M, Colour: Sand' : '', d, lang);
        }
    }
}

test(`PHP port matches the ${TAG} JavaScript prompts (${Object.keys(cases).length} cases)`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'wacdmg-parity-'));
    try {
        const file = join(dir, 'cases.json');
        writeFileSync(file, JSON.stringify(cases));
        const out = JSON.parse(execFileSync(php, [join(here, 'baseline-2.1.1.php'), file], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
        const diffs = Object.keys(expected).filter((id) => out[id] !== expected[id]);
        assert.deepEqual(diffs.slice(0, 5).map((id) => ({ id, case: cases[id].method, js: expected[id].slice(0, 160), php: String(out[id]).slice(0, 160) })), []);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
