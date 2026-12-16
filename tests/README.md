# Tests

Regression checks for the plugin. Nothing in `tests/` ships: the folder is in `.distignore`.

**Run these only against a disposable WordPress site.** The suites create and delete users, posts, products, terms and images, change plugin options, and activate or deactivate plugins. They refuse to run unless the site's `wp-config.php` contains:

```php
define( 'WACDMG_TEST_SITE', true );
```

No test contacts an AI provider. `tests/php/mock-provider.php` answers every provider request with a canned response and blocks all other outbound HTTP, so no paid request can leak out. All keys, products and text in the tests are synthetic.

## What is here

| Path | What it does |
|---|---|
| `php/mock-provider.php` | mu-plugin: mocked OpenAI, Anthropic, Gemini, Groq, Mistral, OpenRouter and Together answers, in each provider's own response and error shapes. The scenario comes from the `wacdmg_mock_scenario` cookie (browser) or option (PHP). The scenarios are listed at the top of the file |
| `php/test-fixtures.php` | mu-plugin: test-only switches. A Meta Box field group (option `wacdmg_test_metabox`) and the block editor for products (option `wacdmg_test_product_blocks`) |
| `php/run-tests.php` | Main PHP suite (REST routes, permissions, the "Allow Contributors to use AI" setting and its upgrade notice, provider error mapping for every provider, SEO plugin storage, translation guard, Bulk Fill, upgrade from 2.1.1, Auto-SEO, the text request timeout and its `wacdmg_request_timeout` filter, checked through the timeout the mock records, without waiting). Needs WooCommerce |
| `php/smoke.php` | Short PHP smoke test that does not need WooCommerce. Meant for the oldest supported WordPress |
| `php/multisite.php` | Multisite checks: per-site settings, roles and Contributor access, and uninstall across sites |
| `js/*.test.*` | Node unit tests for the translation guard and translation fixtures (8 languages), template variables and character counts (`template-text`), how `callWpApi` reports a web server or proxy cut-off and that the browser sets no request timer of its own (`call-wp-api`), and for the feedback receiver (`docs/feedback-apps-script.gs`, run in a vm against the payload the plugin sends; nothing is sent) |
| `e2e/` | Browser specs (Playwright, using an installed Edge or Chrome) |
| `php/product-fixtures.php`, `php/context-tests.php` | 14 synthetic products (no real data; private values such as price and SKU are planted to prove they are never sent) and the product-context, prompt, template, preferences, token and Content Overview checks, run by `run-tests.php` |
| `quality/live-eval.php` | Writing-quality harness over the fixtures. Dry run with the mock by default; a live run sends billed requests and needs `live`, `WACDMG_LIVE_EVAL=1`, `WACDMG_LIVE_EVAL_MAX` and the mock removed (see its header). Scores are deterministic checks, not a quality verdict |
| `quality/baseline-2.1.1.php`, `quality/baseline-parity.mjs` | The 2.1.1 prompts ported to PHP, and a check that runs the original 2.1.1 JavaScript from the `2.1.1` git tag against the port (660 cases; any difference fails). Run with `WACDMG_PHP=<php.exe> node --test tests/quality/baseline-parity.mjs` |
| `quality/ab-eval.php`, `quality/ab-report.php` | 2.1.1 → 2.2.0 comparison. Run `ab-eval.php` once on a 2.1.1 site and once on a 2.2.0 site (same provider and model); it records each answer, provider requests, prompt bytes and provider-reported tokens. `php ab-report.php <baseline.json> <new.json> <out>` (or `<results.jsonl> <out>` for a resumable run holding both variants) writes a metrics table and a blind review sheet with a separate answer key. Dry run with the mock by default; a live run needs `live`, `WACDMG_AB_LIVE=1` and `WACDMG_AB_MAX` (see its header) |
| `quality/prompt-sizes.php`, `quality/count-tokens.mjs` | Prompt size per task (system and user text, 2.1.1 vs current) through the real routes on a mock site, and a token estimate (labelled as such; real counts come only from the provider) |
| `bin/setup-test-site.mjs` | Copies the two mu-plugins into the test site (`--remove` takes them out) |
| `bin/build-package.mjs` | Builds the distributable folder and zip from `.distignore`, for inspection and Plugin Check |

## One-time setup

1. Create a throwaway WordPress site. The full suites expect WordPress 6.0 or later, WooCommerce, and the plugin (symlinked or copied into `wp-content/plugins/wacdmg-ai-content-assistant`). Add `define( 'WACDMG_TEST_SITE', true );` to its `wp-config.php`.
2. Install [WP-CLI](https://wp-cli.org/).
3. Configure the browser and helper scripts. Set these environment variables, or put them in `tests/e2e/.env.local` (git-ignored, one `NAME=value` per line):

   | Variable | Required | Meaning |
   |---|---|---|
   | `WACDMG_E2E_URL` | yes | Site URL, e.g. `http://localhost/wacdmg-test` |
   | `WACDMG_E2E_WP_PATH` | yes | WordPress root folder of the site |
   | `WACDMG_E2E_USER`, `WACDMG_E2E_PASS` | yes | An administrator of the test site |
   | `WACDMG_E2E_WP_CLI` | no | `wp` (default) or the path to `wp-cli.phar` |
   | `WACDMG_E2E_PHP` | no | PHP binary used to run `wp-cli.phar` (needed when `WACDMG_E2E_WP_CLI` is a `.phar`) |
   | `WACDMG_E2E_BROWSER` | no | Chrome/Chromium/Edge executable. Default: installed Edge (Windows) or Chrome |
   | `WACDMG_E2E_ARTIFACTS` | no | Where screenshots go. Default: the system temp folder |
   | `WACDMG_E2E_HEADED` | no | `1` shows the browser window |
   | `WACDMG_DESIGN_OUT` | no | Output folder of the `design-evidence` spec |

4. Install the mu-plugins and the browser dependency:

   ```sh
   node tests/bin/setup-test-site.mjs
   cd tests/e2e && npm install
   ```

5. The browser specs also need these free plugins from WordPress.org, installed but **inactive**. Each spec activates what it needs and deactivates it afterwards: Yoast SEO, Rank Math, All in One SEO, SEOPress, Advanced Custom Fields, Meta Box, Elementor and Polylang. Plugin Check is needed only for the package check.

## Running

From the plugin root:

```sh
# PHP suite (WooCommerce active). Exit code 1 on any failure.
wp eval-file wp-content/plugins/wacdmg-ai-content-assistant/tests/php/run-tests.php --path=<site>

# JavaScript unit tests (Node 18+; uses app/node_modules for DOMPurify, so run `npm install` in app/ once)
node --test tests/js/*.test.*

# Browser specs: all of them, or by name
cd tests/e2e
node run.js                 # every spec except design-evidence
node run.js core gutenberg
```

| Spec | Covers | Plugins it switches on |
|---|---|---|
| `core` | Settings save rules (Save & Test, plain Save, masked keys, provider switch, Remove key), classic product editor review and apply, translation, SEO review, tags and attributes after Update, variations | none (WooCommerce) |
| `seo` | Yoast SEO, Rank Math, All in One SEO and SEOPress on products, posts and categories: storage, each plugin's own editor fields, front end output, kept after saving | each SEO plugin in turn |
| `integrations` | Media Library alt text, Term Assistant, Bulk Fill from the Products list, ACF, Meta Box, Elementor, Polylang | ACF, Meta Box, Elementor, Polylang |
| `gutenberg` | Paragraph, heading and list blocks, undo/redo, save and reopen without invalid blocks, image alt panel, product AI panel | none |
| `ui` | Overview onboarding (skip, reopen, Save & test success), no provider calls on the Overview, menu and old URLs, Templates search and preview, menu keyboard use, one request per Generate, review Edit/Discard, stale-result warning, Bulk Fill (empty state, 20-product limit, edit, conflict detection, Stop and Retry, 390/360 px), page widths 1024–360 px, deactivation feedback (follow-ups, consent, Skip; admin-ajax and the deactivation request are intercepted in the browser, so nothing is sent and the plugin stays active), Arabic RTL with plugin PHP and JS translations, admin colour scheme | none |
| `contributors` | "Allow Contributors to use AI": Settings checkbox, the one-time upgrade notice (administrators only, link to the setting, dismissal with the X and the no-JavaScript link), Contributor and Editor sessions in the block editor with the setting off and on | none |
| `timeouts` | Slow and timed-out requests (simulated with the mock): controls disabled while a request runs and no second request on a second click, the timeout message, the web server or proxy cut-off message (HTML 504), Bulk Fill carrying on after a timed-out field and Retry asking only for that field | none |
| `smoke` | `php/smoke.php` plus Settings and block editor panels; quick check for any site, including the oldest supported WordPress | none |
| `design-evidence` | Not a test: design review screenshots (1440x900 and 390x844) and an `index.md`. Run by name only | Elementor, ACF |

The `ui` spec needs the official Arabic core language pack on the test site for its RTL step (it is skipped otherwise). Download `https://downloads.wordpress.org/translation/core/<WP version>/ar.zip` and unzip it into `wp-content/languages/`; `wp language core install ar` does not work there because the mock mu-plugin blocks outbound HTTP. The spec writes a two-string test translation for this plugin to `wp-content/languages/plugins/` and removes it afterwards.

For screenshots with readable text, use the `realistic` mock scenario: it returns synthetic shop copy that matches the prompt type (description, short description, SEO, tags, alt text, translation).

Run the specs one at a time if a run is interrupted: each spec restores the settings it changes and removes the content it creates when it finishes, but an interrupted run can leave a plugin active.

The site's daily generation limit counts mocked requests too. The `core` spec raises the limit, and `design-evidence` starts from an empty usage log and restores it afterwards. If other specs fail with "daily limit reached", raise the limit under Settings → Usage & Limits, or delete the `wacdmg_usage` option.

### Oldest supported WordPress

Use a second throwaway site on WordPress 6.0 (download the 6.0 zip from WordPress.org and check its checksum). Turn off background updates in its `wp-config.php`, or WordPress will update itself the first time a page loads:

```php
define( 'AUTOMATIC_UPDATER_DISABLED', true );
define( 'WP_AUTO_UPDATE_CORE', false );
```

Then run the smoke spec against it, overriding the site variables:

```sh
WACDMG_E2E_URL=http://localhost/wacdmg-wp60 WACDMG_E2E_WP_PATH=/path/to/wacdmg-wp60 node run.js smoke
```

The full PHP suite also runs there if WooCommerce is installed: WooCommerce 7.5.1 still supports WordPress 6.0 and PHP 7.4. `php/smoke.php` prints the WordPress and PHP versions it actually ran on.

### Multisite

On a disposable multisite network (the plugin network-activated, the mock mu-plugin installed):

```sh
wp eval-file /path/to/tests/php/multisite.php --path=<network root>
```

It creates a second site and test users, and runs `uninstall.php`, which deletes the plugin's options on every site of that network. It removes the site and users it created when it finishes.

### Other PHP versions

Run the PHP suite with another PHP binary, e.g. `php7.4 wp-cli.phar eval-file ...`. The browser specs use whatever PHP the web server runs.

## Package and Plugin Check

```sh
node tests/bin/build-package.mjs <out-folder>
```

This builds `<out-folder>/wacdmg-ai-content-assistant/` and a zip from `.distignore`. To run Plugin Check on exactly what ships, pass the built folder's path: `wp plugin check <out-folder>/wacdmg-ai-content-assistant` (with Plugin Check active on the test site).
