'use strict';
/**
 * Minimal check recorder: PASS/FAIL lines plus a summary. Exit code 1 when anything failed.
 */
const results = [];

const check = (ok, name, detail = '') => {
    results.push({ ok: !!ok, name, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${String(detail).slice(0, 300)}` : ''}`);
    return !!ok;
};

const info = (msg) => console.log(`INFO  ${msg}`);

/** Runs a block of checks; an exception becomes one FAIL instead of stopping the spec. */
const step = async (name, fn) => {
    try {
        await fn();
    } catch (e) {
        check(false, name, String(e && e.message ? e.message : e).split('\n')[0]);
    }
};

const summary = () => {
    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
    failed.forEach((r) => console.log(`  FAIL ${r.name}`));
    return failed.length;
};

module.exports = { check, info, step, summary, results };
