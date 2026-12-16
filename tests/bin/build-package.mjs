#!/usr/bin/env node
// Build a local distribution package the way the release workflows do: every tracked and
// untracked (not git-ignored) file, minus the .distignore rules. Used to inspect the package
// and run Plugin Check against it. Publishes nothing.
//
// Usage: node tests/bin/build-package.mjs <output-dir>
// Result: <output-dir>/wacdmg-ai-content-assistant/ and <output-dir>/wacdmg-ai-content-assistant.zip
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SLUG = 'wacdmg-ai-content-assistant';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outArg = process.argv[2];
if (!outArg) {
    console.error('Usage: node tests/bin/build-package.mjs <output-dir>');
    process.exit(2);
}
const out = resolve(outArg);
if (out === root || out.startsWith(root + '\\') || out.startsWith(root + '/')) {
    console.error('Refusing to build inside the plugin folder.');
    process.exit(2);
}

// .distignore rules: a pattern without "/" matches a file or folder name at any depth;
// "*" matches within a name. This is how rsync --exclude-from treats the release workflow's list.
const rules = readFileSync(join(root, '.distignore'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((p) => {
        const anchored = p.startsWith('/');
        const body = p.replace(/^\//, '').replace(/\/$/, '');
        const re = new RegExp('^' + body.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '$');
        return { pattern: p, anchored, hasSlash: body.includes('/'), re };
    });

function excluded(path) {
    const parts = path.split('/');
    for (const rule of rules) {
        if (rule.hasSlash || rule.anchored) {
            for (let i = 1; i <= parts.length; i++) {
                if (rule.re.test(parts.slice(0, i).join('/'))) {
                    return rule.pattern;
                }
            }
        } else if (parts.some((part) => rule.re.test(part))) {
            return rule.pattern;
        }
    }
    return null;
}

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .filter((f) => existsSync(join(root, f)));

const target = join(out, SLUG);
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });

let kept = 0;
const skipped = {};
for (const f of files) {
    const rule = excluded(f);
    if (rule) {
        skipped[rule] = (skipped[rule] || 0) + 1;
        continue;
    }
    mkdirSync(dirname(join(target, f)), { recursive: true });
    cpSync(join(root, f), join(target, f));
    kept++;
}

const zip = join(out, SLUG + '.zip');
rmSync(zip, { force: true });
// Windows: the bundled bsdtar writes zip files (Git Bash's GNU tar on PATH cannot). Elsewhere: zip.
if (process.platform === 'win32') {
    execFileSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', SLUG + '.zip', SLUG], { cwd: out });
} else {
    execFileSync('zip', ['-qr', SLUG + '.zip', SLUG], { cwd: out });
}

console.log(`Package: ${target}`);
console.log(`Zip:     ${zip}`);
console.log(`Files:   ${kept} included, ${files.length - kept} excluded`);
for (const [rule, n] of Object.entries(skipped).sort()) {
    console.log(`  excluded by ${rule}: ${n}`);
}
