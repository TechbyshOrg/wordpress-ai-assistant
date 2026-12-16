'use strict';
/**
 * WP-CLI helpers bound to the configured test site.
 */
const { execFileSync } = require('child_process');
const env = require('./env');

function wp(args, { allowFail = false } = {}) {
    const cli = env.wpCli();
    const php = env.php();
    const cmd = php ? php : cli;
    const argv = php ? ['-d', 'xdebug.mode=off', '-d', 'memory_limit=1G', cli, ...args] : args;
    try {
        return execFileSync(cmd, argv, {
            cwd: env.wpPath(),
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            maxBuffer: 32 * 1024 * 1024,
        }).trim();
    } catch (e) {
        if (allowFail) {
            // Whatever was printed before the failure (e.g. a test script's FAIL lines).
            return String(e.stdout || '').trim();
        }
        const err = String(e.stderr || e.message).split('\n').filter((l) => /Error|Fatal/.test(l)).slice(0, 3).join(' | ');
        throw new Error(`wp ${args[0]} ${args[1] || ''} failed: ${err || e.message}`);
    }
}

/** Runs PHP inside WordPress and returns what it echoes. */
const evalPhp = (code) => wp(['eval', code]);

/** Runs PHP that echoes JSON and returns the decoded value. */
const evalJson = (code) => {
    const out = evalPhp(code);
    const start = out.search(/[[{"]/);
    return JSON.parse(start > 0 ? out.slice(start) : out);
};

/**
 * Stops unless the site is marked disposable and the mock provider is loaded.
 * Every spec calls this first.
 */
function assertDisposableSite() {
    const state = evalJson(`echo wp_json_encode( array(
        'flag' => defined( 'WACDMG_TEST_SITE' ) && WACDMG_TEST_SITE,
        'mock' => function_exists( 'wacdmg_mock_text' ),
    ) );`);
    if (!state.flag || !state.mock) {
        throw new Error('Refusing to run: the site needs define( \'WACDMG_TEST_SITE\', true ) in wp-config.php and the mock provider mu-plugin (node tests/bin/setup-test-site.mjs; see tests/README.md).');
    }
}

const activateOnly = (wanted, family) => {
    const deactivate = family.filter((p) => !wanted.includes(p));
    if (deactivate.length) {
        wp(['plugin', 'deactivate', ...deactivate], { allowFail: true });
    }
    if (wanted.length) {
        wp(['plugin', 'activate', ...wanted]);
    }
};

module.exports = { wp, evalPhp, evalJson, assertDisposableSite, activateOnly };
