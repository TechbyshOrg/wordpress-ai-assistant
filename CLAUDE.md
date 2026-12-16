# CLAUDE.md

WordPress plugin **AI Product Descriptions & SEO Meta for WooCommerce** (header name; formerly "AI Content & Meta Assistant"; slug `wacdmg-ai-content-assistant`, v2.2.0). It generates product and post content, SEO meta, alt text, taxonomy terms and images through ChatGPT, Gemini, Claude, Groq, Mistral or OpenRouter, plus OpenAI GPT Image or Together (FLUX) for images. Requires WP 6.0+ and PHP 7.4+.

Every PHP symbol, option, hook and handle uses the `wacdmg_` / `WACDMG_` prefix. Keep it on anything new (WordPress.org requirement).

## Layout

| Path | What it is |
|---|---|
| `wacdmg-ai-content-assistant.php` | Bootstrap: constants (`WACDMG_PLUGIN_DIR/URL/VERSION`, `WACDMG_API_NAMESPACE = wacdmg/v1`), requires classes, instantiates on `plugins_loaded`, deactivation hook (unschedules `wacdmg_auto_seo_job`), WooCommerce HPOS and Cart/Checkout compatibility declarations |
| `includes/class-wacdmg-admin-api.php` | **Core (~2.9k lines).** All REST routes, provider HTTP calls, live model lists (`fetch-models`), rate limit and usage log, templates, auto-SEO on publish (queued through Action Scheduler or WP-Cron as `wacdmg_auto_seo_job`) |
| `includes/class-wacdmg-admin.php` | Admin menus, script enqueueing and `wacdmgAdmin` localization, term panels, product bulk action, media alt field, classic product editor mount point |
| `includes/class-wacdmg-seo.php` | Writes and reads SEO meta for Yoast, Rank Math, AIOSEO, SEOPress and others (post and term), and detects SEO plugins |
| `includes/class-wacdmg-image-ai.php` | Saves generated images (URL or base64) to the Media Library. Also prepares a 768px JPEG copy of an attachment for vision prompts (`wacdmg_get_image_for_vision`) |
| `includes/class-wacdmg-product-context.php` | `WACDMG_Product_Context`: the facts sent for a product, variation or post (no price, SKU, stock, notes, private meta). Filter `wacdmg_product_context`. Also length/limit helpers (Unicode-aware) and `sample()` for previews |
| `includes/class-wacdmg-prompt-builder.php` | `WACDMG_Prompt_Builder`: server-built prompts per task (`tasks()`), facts in `<data>` blocks, answer cleaning and unsupported-claim warnings |
| `includes/class-wacdmg-writing-preferences.php` | Option `wacdmg_writing_preferences` (audience, length, brand name, brand voice, words to avoid, instructions) |
| `includes/class-wacdmg-template-variables.php` | `{{variable}}` definitions, legacy `[PRODUCT_NAME]`-style aliases, scan/render for templates |
| `includes/class-wacdmg-content-insights.php` | Content Overview counts (WooCommerce only): manual, batched scan; stale marking on product/meta changes; `?wacdmg_insight=` list filters |
| `includes/class-wacdmg-field-ui.php` | Injects AI buttons into ACF and Meta Box fields (`wacdmg_buttons_html`) |
| `includes/class-wacdmg-deactivation-feedback.php` | Optional deactivation survey modal and AJAX handler on the Plugins screen (loaded only when `is_admin()`). Uses static methods without the prefix, inside a prefixed class. Assets: `assets/js/deactivation-feedback.js`, `css/deactivation-feedback.css`. Receiver: `docs/feedback-apps-script.gs` |
| `uninstall.php` | Always deletes API keys and the usage log. Deletes settings and templates unless the "keep" option is on. Multisite aware |
| Admin pages | No template files (the old `templates/` shells were removed in 2.2.0). `wacdmg_render_app_page()` in `class-wacdmg-admin.php` prints the page header, the `.wacdmg-nav` navigation and the React mount `div` |
| `app/` | React source for the **admin pages and classic editors** → builds `assets/js/app.js`. React, ReactDOM and `wp.i18n` are webpack externals (WordPress's own `react`/`react-dom`/`wp-i18n` handles; classic JSX runtime). `index.jsx` uses `createRoot` when present and `render` on WP 6.0/6.1 (React 17) |
| `block-app/` | React source for the **Gutenberg extensions** → builds `assets/js/block-enhancer.js` (WP packages are externals → `wp.*`) |
| `assets/js/field-assistant.js`, `assets/js/media-alt.js` | **Hand-written** vanilla JS with no build step. Edit these files directly. They are used for ACF, Meta Box, Elementor and the media modal. `field-assistant.js` depends on the vendored `assets/js/lib/purify.min.js` (handle `wacdmg-dompurify`) |
| `css/admin-style.css` | Admin styles |
| `readme.txt` | WordPress.org readme (README.md is GitHub-only) |
| `docs/ROADMAP.md` | Internal roadmap and audit IDs (BUG-, SEC-, …), with a manual test checklist. Not deployed |
| `languages/*.pot` | Translation template, text domain `wacdmg-ai-content-assistant` |

## Request flow

React UI → `callWpApi(path, method, body, {signal})` (sends the `X-WP-Nonce` header to `wacdmgAdmin.apiBaseUrl`) → REST route in `WACDMG_Admin_API` → `wacdmg_run_ai_prompt($prompt, $type, $image)` → `wacdmg_dispatch_ai_prompt()` checks the rate limit, reads `wacdmg_ai_creds` and switches on `provider` to call `wacdmg_handle_ai_prompt_{chatgpt|groq|gemini|claude|mistral|openrouter}` → returns `['success', 'description'|'error']`. `run_ai_prompt` then adds hints to errors about retired models or models without vision support. `$image` is `['mime','data'(base64)]` and is converted per provider by `wacdmg_{openai|claude|gemini}_user_*`.

- Third-party providers hook in through the filters `wacdmg_use_additional_provider` and `wacdmg_handle_ai_prompt_other`.
- Permissions: generation routes use `wacdmg_can_generate` (`edit_posts`/`edit_products`). Settings, usage and template CRUD use `wacdmg_can_manage_settings` (`manage_options`).
- Product routes take `task` (+ `post_id`, `variation_id`, `post_type`, `draft{title,content,excerpt,variation_attributes}`, `tone`, `language`, `instructions`, `mode`, `template_id`, `taxonomy`, `focus_keyword`) and the server builds the prompt; a raw `prompt` is still accepted for translation (client translation guard), custom fields and the block/term tools. Task responses add `warnings` and `limited`. Error responses add `details` (the provider's own text, redacted) next to the short `message`.
- Other filters: `wacdmg_product_context`, `wacdmg_auto_seo_post_types`, `wacdmg_thin_description_chars`, `wacdmg_openai_image_model`, `wacdmg_together_image_model`, `wacdmg_request_timeout` (text provider wait, default 120 s, context provider/model/operation/task; image timeouts are separate), `wacdmg_deactivation_feedback_{url|token|payload}`.
- Routes (`wacdmg/v1`). Generation: `generate-description`, `generate-paragraph-content`, `generate-short-description`, `generate-tags`, `generate-categories`, `generate-attributes`, `product-content-status`, `products-content-scan`, `apply-product-content`, `generate-seo-meta`, `apply-seo-meta`, `resolve-terms`, `generate-alt-text`, `apply-translation`, `chat`, `generate-image`, `get-templates`. Manage: `save-settings`, `save-and-test`, `remove-provider-key`, `get-settings`, `test-connection`, `fetch-models`, `get-usage`, `reset-usage`, `dismiss-setup`, `save-template`, `delete-template`, `preview-template`, `reset-writing-preferences`. Content Overview (`edit_others_products` or `manage_options`): `content-insights` (GET, stored result only), `content-insights-scan` (`action` = start | continue).
- `product-content-status` returns a per-field `fingerprint` (md5 of content, excerpt, tag ids, category ids, SEO title+description, purchase note). Bulk Fill sends it back as `expected` to `apply-product-content`, which skips a changed field and lists it in `conflicts` (response: `applied`, `kept`, `conflicts`, `failed`).
- New terms are created only when the user has the taxonomy's `edit_terms` capability. Otherwise only existing terms are applied.
- To add an endpoint, add a `wacdmg_register_route(...)` line in `wacdmg_register_routes()`.

### React mounting (app/src/index.jsx)
Each component mounts only when its container id exists on the page:
`wacdmg-description-container` (DescriptionGenerator, classic product and post editor), `wacdmg-overview-container` (Overview: setup until a provider is connected, then a status page), `wacdmg-settings-container`, `wacdmg-image-generator-container`, `wacdmg-templates-container`, `wacdmg-usage-log-container`, `wacdmg-term-container` (TermAssistant), `wacdmg-bulk-fill-container` (BulkFill).
`wacdmgAdmin.currentPage` tells the UI where it is running (`settings`, `product-editor`, `post-editor`, `term-editor`, …).

### Block editor (block-app/src/wpBlock/)
paragraph and text block extensions, the SEO document panel, the AI image panel, the image alt extension, and the product AI panel. Each one registers itself when imported from `block-app/src/index.jsx`.

## Storage (wp_options, no custom tables)
- `wacdmg_ai_creds`: provider, model, per-provider keys (`chatgpt_key`, `gemini_key`, `claude_key`, …), daily limit, SEO target, auto-SEO flags and `allow_contributors` ("Allow Contributors to use AI", off by default; read in `wacdmg_filter_generate_cap`). Keys are masked in `get-settings`. `wacdmg_resolve_saved_key` keeps the stored key when the UI sends back a masked value.
- `wacdmg_templates`: user templates, merged with the built-in defaults from `wacdmg_get_default_templates()`.
- `wacdmg_usage`: per-day usage counts, written by `wacdmg_log_usage()`, plus `tokens[day] = {input, output, total, reported, unreported}` from provider-reported usage (never estimated; images excluded; 62 days kept).
- `wacdmg_writing_preferences`: writing preferences (deleted when all defaults).
- `wacdmg_contributor_notice`: `pending` / `done` state of the one-time Contributor-access notice shown to administrators after an upgrade (`WACDMG_Admin`).
- `wacdmg_content_insights`, `wacdmg_content_insights_stale`, transient `wacdmg_content_insights_lock`: Content Overview state (removed on uninstall).

## Duplicated code — keep in sync
`utils/callWpApi.js`, `utils/generationRequest.js`, `utils/variables.js`, `utils/config.js` and `utils/sanitizeHtml.js` (DOMPurify; run all AI HTML through `sanitizeAiHtml` before writing it to an editor) are **identical copies** in `app/src` and `block-app/src`. `PromptGenerator.jsx` exists in both copies but they differ. The abort/settle logic in `generationRequest.js` (`createGenerationSession`) is also re-implemented by hand in `assets/js/field-assistant.js`. It prevents aborting already-settled fetches, which used to break the next generation.

`utils/seoEditorSync.js` (pushes applied SEO values into the SEO plugin's own fields on the screen) is also an identical copy in both.

Shared UI (2.2.0): `app/src/ui/index.jsx` (Icon, Spinner, Notice, ErrorNotice, Status, InlineConfirm, Menu, Review, …) and `app/src/components/Assist/` (ComposePanel, SuggestionReview, SeoReview, ChoiceReview) are the one review flow for the admin app; `block-app/src/wpBlock/blockUi.jsx` (PanelNotice, ConfirmBox/useConfirm, SuggestionBox) is the block-editor equivalent; `field-assistant.js` and `media-alt.js` build the same states by hand. Never use `window.alert`/`confirm`: use the inline confirmations. All styles live in `css/admin-style.css`, scoped under `.wacdmg-ui` / `.wacdmg-scope`; the accent is `--wp-admin-theme-color` with a fallback.

App-only utils: `wpEditor.js` (reads and writes TinyMCE or the textarea) and `fieldAdapters.js` (per-field read/write adapters). Block-only util: `documentPanel.js` (resolves `PluginDocumentSettingPanel` from `wp.editor` or `wp.editPost`).

## Build
```
cd app && npm run build          # → assets/js/app.js
cd block-app && npm run build    # → assets/js/block-enhancer.js
```
`npm run watch` runs a development build in watch mode. The compiled bundles **are committed**, so rebuild after any JSX change. There are no linters (no PHPCS config, no Jest setup). Tests live in `tests/` (PHP suite, JS unit tests, Playwright browser specs against a local test site with a mocked provider): see `tests/README.md`. Keep `translators:` comments directly before the `__()`/`_n()` call inside `sprintf(` (not before a ternary or a JSX `{}`): both webpack configs keep them through minification so `wp i18n make-pot` finds them in the bundles.

## Release
- Bump the version in **three places**: the plugin header `Version:`, `WACDMG_PLUGIN_VERSION`, and `readme.txt` Stable tag and changelog.
- Pushing a tag `X.Y.Z` (no `v` prefix) runs both workflows. One deploys to WordPress.org SVN through 10up (`.wordpress-org/` goes to SVN assets). The other attaches a release zip on GitHub.
- `.distignore` controls what ships: `app/`, `block-app/`, configs, `docs/`, `CLAUDE.md` and `*.map` are excluded. `*.LICENSE.txt` files **are shipped**, because they hold the third-party license notices.
