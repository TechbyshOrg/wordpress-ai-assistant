// Token counts for the prompts written by tests/quality/prompt-sizes.php.
//
//   node tests/quality/count-tokens.mjs <prompt-sizes.json> [<second prompt-sizes.json>]
//
// If the package gpt-tokenizer can be loaded (NODE_PATH or a local install), prompts are counted
// with the o200k_base encoding (OpenAI GPT-4o / GPT-5 family): an exact count for those models
// and an approximation for others. Otherwise it prints an ESTIMATE: Latin-script text at
// 1 token per 4 characters, other scripts at 1 token per character. Neither is what a provider
// bills; only provider-reported usage (the live evaluation records it) is real.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let encode = null;
let method = 'estimate (Latin chars / 4, other scripts 1 per char)';
try {
    encode = require('gpt-tokenizer/encoding/o200k_base').encode;
    method = 'o200k_base tokenizer (gpt-tokenizer)';
} catch (e) {
    // Fall back to the estimate.
}
const estimate = (s) => {
    let latin = 0;
    let other = 0;
    for (const ch of s) {
        if (/[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(ch)) latin++;
        else other++;
    }
    return Math.ceil(latin / 4) + other;
};
const count = (s) => (encode ? encode(s).length : estimate(s));

const summarize = (file) => {
    const rows = JSON.parse(readFileSync(file, 'utf8'));
    const by = {};
    for (const r of rows) {
        for (const v of ['old', 'new']) {
            const t = r[v].reduce((n, m) => n + count(m.system) + count(m.user), 0);
            const b = r[v].reduce((n, m) => n + Buffer.byteLength(m.system) + Buffer.byteLength(m.user), 0);
            ((by[r.task] ??= { old: { t: [], b: [] }, new: { t: [], b: [] } })[v].t).push(t);
            by[r.task][v].b.push(b);
        }
    }
    return by;
};
const avg = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);

const files = process.argv.slice(2);
if (!files.length) {
    console.error('Usage: node count-tokens.mjs <prompt-sizes.json> [<after.json>]');
    process.exit(1);
}
console.log(`Input tokens per request group: ${method}`);
const sets = files.map(summarize);
const head = ['task', '2.1.1 bytes', '2.1.1 tok', ...files.flatMap((f, i) => [`set${i + 1} bytes`, `set${i + 1} tok`])];
console.log(head.join('\t'));
for (const task of Object.keys(sets[0])) {
    const row = [task, avg(sets[0][task].old.b), avg(sets[0][task].old.t)];
    for (const s of sets) row.push(avg(s[task].new.b), avg(s[task].new.t));
    console.log(row.join('\t'));
}
