=== AI Product Descriptions & SEO Meta for WooCommerce ===
Contributors: techbysh
Tags: ai, product description, meta description, alt text, chatgpt
Requires at least: 6.0
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 2.2.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Write WooCommerce product descriptions, SEO meta, and image alt text with AI. Use your own ChatGPT, Claude, or Gemini API key.

== Description ==

AI Product Descriptions & SEO Meta for WooCommerce is a free AI writing assistant for WordPress. It writes product descriptions, SEO titles and meta descriptions, and image alt text right inside the editors you already use, with your own OpenAI (ChatGPT), Anthropic (Claude), Google (Gemini), Mistral, Groq, or OpenRouter API key.

There is no subscription and no Pro version. You pay your AI provider directly, only for what you generate.

= How it works =

1. Open **AI Assistant → Overview**, choose a provider, paste your API key, and click **Save & test connection**.
2. Open a product, post, page, category, or image and choose **Write with AI** or the AI button on the field you want to fill.
3. Review the suggestion, edit it if you like, then insert it, add it below, or replace the existing text, and save.

Results appear in a preview first. Your content, terms, and SEO meta change only when you click an apply button. The one exception is the optional auto SEO meta setting (off by default): when you turn it on, SEO meta is written automatically for newly published items that have none. The plugin never publishes posts on its own.

= Key features =

**WooCommerce product content**

* Write a full product description, a short description, and a better product title.
* Text is written from the product's own details: name, categories, tags, brand, visible attributes, variation options, weight and dimensions, and the current description, including unsaved changes.
* The AI is told to use only those facts. Suggestions that mention claims the product details do not support, such as a warranty or free shipping, are flagged for review.
* Suggest tags, categories, attributes, and brands, then add the ones you want.
* Write purchase notes, variation descriptions, and product tab text (YIKES Custom Product Tabs).
* Fill in missing alt text for product gallery images.

**Bulk Fill for many products at once**

* Select up to 20 products in **Products → All products** and choose **AI fill empty content**.
* The plugin finds empty fields (description, short description, tags, categories, SEO meta) and writes suggestions.
* Every suggestion has a checkbox and can be edited. Nothing is saved until you click **Apply selected**.
* Descriptions you already wrote are kept. A short existing description is expanded from its own text, and it only replaces the original if you tick it.
* A field that changed while you were reviewing is skipped and reported, not overwritten.

**Content Overview (WooCommerce)**

* See how many products are missing a description, short description, or SEO meta, and how many product images have no alt text.
* Open the matching products, or send them to Bulk Fill.
* Counts are calculated only when you ask, without any AI requests.

**SEO titles and meta descriptions**

* Write an SEO title, meta description, and focus keyword for posts, pages, products, and category pages.
* Saves them straight into Yoast SEO, Rank Math, All in One SEO (AIOSEO), or SEOPress. The plugin detects which one you use.
* With Yoast SEO, Rank Math, or SEOPress, empty Open Graph and Twitter fields are filled too. Social text you already wrote is never changed.
* Optional: generate SEO meta automatically when you publish a post, page, or product that has none. This runs in the background, so publishing stays fast.

**Image alt text and captions**

* Alt text and captions are written from what is actually in the image. The image is sent to a vision-capable AI model, not guessed from the file name.
* Works in the Media Library and on Image blocks in the block editor.
* Text is written in your site language and placed in the field for you to review.

**Block editor and classic editor**

* An AI panel in the block editor for SEO meta and featured images.
* AI writing on Paragraph, Heading, List, Quote, Pullquote, Button, Details, Verse, and Preformatted blocks.
* A writing assistant in the classic editor for posts, pages, products, and custom post types.
* AI help for category, tag, and other taxonomy descriptions.

**Custom fields, page builders, and translation plugins**

* Generate, Improve, and Translate buttons on ACF and Meta Box text, textarea, and WYSIWYG fields.
* Generate, Improve, and Translate buttons in the Elementor editor panel.
* Pick the language for each field, or keep your site language.
* With WPML or Polylang, copy generated text onto an existing translation of the post.

**AI image generator**

* Create product photos, featured images, and banners with OpenAI GPT Image or FLUX.2 (Together.ai).
* Improve your prompt with AI, pick a style preset, size, and quality.
* Save images to the Media Library or set them as the featured image.

**Writing Preferences**

* Set your tone, output language, description length, audience, store or brand name, brand voice, words to avoid, and extra instructions once.
* They are used for every generation, and the settings page lists what is sent to your provider.

**Prompt templates**

* 14 built-in templates for product descriptions, FAQs, care instructions, promotional copy, blog outlines, About pages, SEO meta, and image prompts.
* Create, search, duplicate, and restore templates. Insert variables such as `{{product_name}}`, `{{categories}}`, `{{attributes}}`, and `{{brand}}`, and preview a template on a sample product without an AI request.
* Older `[TITLE]`, `[PRODUCT_NAME]`, and `[CONTENT]` placeholders keep working.

**Cost control**

* Set a daily generation limit for the whole site (0 means no limit).
* See totals by type and by day on the **Usage Log** page, plus input and output tokens when your provider reports them. Prompts and generated text are not stored.

= Perfect for =

* **WooCommerce stores** with many products and thin or missing descriptions.
* **Store owners who want better SEO** without writing every meta description by hand.
* **Sites that need accessible images** with real alt text.
* **Bloggers and editors** who want help with titles, intros, outlines, and excerpts.
* **Agencies and developers** who build with ACF, Meta Box, or Elementor.
* **Anyone who wants AI in WordPress without a monthly plugin subscription.**

= Supported AI providers =

* **OpenAI** (ChatGPT text models and GPT Image)
* **Anthropic** (Claude)
* **Google** (Gemini)
* **Mistral AI**
* **Groq**
* **OpenRouter** (many models with one key)
* **Together.ai** (FLUX.2 images)

The model list loads live from your provider, so you can pick new models as soon as they are available. Settings warns you if a model you saved has been retired.

= Compatibility =

* WordPress 6.0 or later, PHP 7.4 or later. Tested up to WordPress 7.2, and on PHP 7.4 to 8.6.
* WooCommerce is optional. Compatible with High-Performance Order Storage (HPOS) and the Cart & Checkout blocks.
* SEO plugins: Yoast SEO, Rank Math, All in One SEO, SEOPress.
* Editors and builders: block editor, classic editor, Elementor, ACF, Meta Box.
* Translation plugins: WPML, Polylang.
* On multisite, each site has its own settings and API keys.

= What it does not do =

* It does not publish posts or products on its own.
* It does not print SEO tags in your page head. Use an SEO plugin for that. Without one, SEO meta is saved to custom fields only.
* It does not load any scripts or styles on the public side of your site.
* It is not an AI chatbot for visitors.
* It does not include AI credits. You need an account with an AI provider.

= Privacy and your data =

* Content is sent to the AI provider you choose, and only when you generate something (or, if you turn it on, when auto SEO meta runs after publishing).
* API keys are stored in your WordPress database and sent only to that provider. They are not sent to us.
* Usage statistics stay on your site.
* Deleting the plugin removes saved API keys and the usage log. Settings and custom templates are removed too, unless you choose to keep them.

= Support =

* Ask questions in the [support forum](https://wordpress.org/support/plugin/wacdmg-ai-content-assistant/).
* Report bugs or follow development on [GitHub](https://github.com/TechbyshOrg/wordpress-ai-assistant).

= External services =

This plugin sends prompts and the content you work on to the AI provider you configure. Requests happen only when you generate content, test a connection or fetch the model list, and, if you turn on auto SEO meta, once when a post or product is published.

For product text, the request contains the product's name, type, categories, tags, brand, visible attributes, variation options, weight and dimensions, and its current description, plus your writing preferences and instructions. For alt text and captions, the selected image is sent. By default, the product details the plugin adds leave out prices, SKUs, stock, purchase notes, hidden attributes, private custom fields and customer or order data. Text you send yourself, such as the description or your instructions, is sent as written, and developers can change the product details with the `wacdmg_product_context` filter.

1. **OpenAI API** (https://api.openai.com) — ChatGPT text and GPT Image images. Privacy: https://openai.com/policies/privacy-policy
2. **Groq API** (https://api.groq.com) — Fast text generation. Privacy: https://groq.com/privacy-policy
3. **Google Gemini API** (https://generativelanguage.googleapis.com) — Gemini text models. Privacy: https://policies.google.com/privacy
4. **Anthropic Claude API** (https://api.anthropic.com) — Claude text models. Privacy: https://www.anthropic.com/privacy
5. **Mistral AI API** (https://api.mistral.ai) — Mistral text models. Privacy: https://mistral.ai/terms
6. **OpenRouter API** (https://openrouter.ai) — Unified access to many models. Privacy: https://openrouter.ai/privacy
7. **Together.ai API** (https://api.together.xyz) — FLUX.2 image models. Privacy: https://www.together.ai/privacy
8. **Google Apps Script** (https://script.google.com) — Optional deactivation feedback, sent to the plugin author (Techbysh) and stored in a Google Sheet. It is sent **only** when an administrator deactivates the plugin and clicks **Submit & Deactivate** in the feedback popup; **Skip & Deactivate** and closing the popup send nothing. It contains the chosen reason, any text typed, the plugin, WordPress, and PHP versions, the site language, whether the site is multisite, and the active theme name. The site URL and admin email are included only if the administrator ticks the opt-in checkbox. Privacy: https://policies.google.com/privacy Terms: https://policies.google.com/terms

API keys remain in your WordPress database and are not shared with Techbysh.

= Third-party libraries =

* **DOMPurify** 3.4.17 (https://github.com/cure53/DOMPurify), used to sanitize AI-generated HTML. Licensed under MPL-2.0 or Apache-2.0. Bundled as assets/js/lib/purify.min.js (license in assets/js/lib/DOMPurify-LICENSE) and inside the compiled admin scripts.

= Source code =

The admin scripts in assets/js/app.js and assets/js/block-enhancer.js are compiled. Their human-readable source (the app/ and block-app/ folders) is on [GitHub](https://github.com/TechbyshOrg/wordpress-ai-assistant). To build them, run `npm install` and `npm run build` in each folder.

== Installation ==

1. In WordPress, go to **Plugins → Add New Plugin**, search for "AI Product Descriptions & SEO Meta", then click **Install Now** and **Activate**. Or upload the plugin zip under **Plugins → Add New Plugin → Upload Plugin**.
2. Open **AI Assistant → Overview** in the admin menu. Until a provider is connected, the Overview shows a short setup: choose a provider, paste your API key (the link next to the field opens the provider's key page), and choose a model. You can skip the setup and come back to it later.
3. Click **Save & test connection**. The plugin sends one short test request to your provider and saves the provider, model, and key only if the test succeeds. If the test fails, the error says why (for example an invalid key, no credit, or a retired model) and your previous settings stay as they were.
4. Optional: under **AI Assistant → Settings**, set your tone, language, brand voice, and other defaults (**Writing Preferences**), the image provider (**Image Generation**), your SEO plugin and auto SEO meta (**SEO Integration**), and a daily limit (**Usage & Limits**), then click **Save changes**.
5. Open any product, post, page, or image and choose **Write with AI**.

WooCommerce is optional. Product features appear only when WooCommerce is active.

== Frequently Asked Questions ==

= What does this plugin do? =

AI Product Descriptions & SEO Meta for WooCommerce writes product descriptions, SEO titles and meta descriptions, and image alt text inside WordPress. It uses your own API key from OpenAI, Anthropic, Google, Mistral, Groq, or OpenRouter. Most results appear in a preview or in the field first, so you can edit them before saving.

= Is it free? Is there a subscription? =

The plugin is free, with no Pro version and no plugin subscription. You pay your AI provider directly for the text and images you generate.

= Which AI providers and models can I use? =

OpenAI (ChatGPT and GPT Image), Anthropic Claude, Google Gemini, Mistral AI, Groq, and OpenRouter for text. OpenAI GPT Image and Together.ai FLUX.2 for images. The model list loads live from your provider, so you can choose current models.

= How do I get an API key, and what does it cost? =

Create a key in your provider's dashboard: [OpenAI](https://platform.openai.com/), [Anthropic](https://console.anthropic.com/), [Google AI Studio](https://aistudio.google.com/), [Mistral](https://console.mistral.ai/), [Groq](https://console.groq.com/), [OpenRouter](https://openrouter.ai/), or [Together.ai](https://api.together.xyz/). Prices depend on the provider and model you choose, so check their pricing pages. You can set a daily generation limit in the plugin to control usage.

= Do I need WooCommerce? =

No. SEO meta, alt text, blog writing, templates, and the image generator work on any WordPress site. Product descriptions, Bulk Fill, and other store features appear when WooCommerce is active.

= How do I generate product descriptions in bulk? =

Go to **Products → All products**, select up to 20 products, and choose **AI fill empty content** from the Bulk actions menu. If you select more than 20, Bulk Fill tells you how many were not loaded so you can run them as a second batch. Choose which empty fields to fill, then click **Generate for N products**. You can stop the run at any time and retry products that failed. Open each product to review and edit its suggestions, keep the checkboxes you want, and click **Apply selected**. Before writing, each field is checked again: a field that was changed since Bulk Fill loaded it is skipped and reported, not overwritten.

= Will it overwrite my existing descriptions or SEO meta? =

No. Bulk Fill only fills empty fields. A short existing description is expanded from its own text and replaces the original only if you tick it. Existing short descriptions and SEO meta are never overwritten by Bulk Fill, and auto SEO on publish only runs when a post has no SEO meta yet.

= Which SEO plugins does it work with? =

Yoast SEO, Rank Math, All in One SEO (AIOSEO), and SEOPress. The plugin detects the active one, or you can choose it under **AI Assistant → Settings → SEO Integration**. Without an SEO plugin, the meta is saved to custom fields but not printed on your pages.

Category and tag SEO meta is saved for Yoast SEO, Rank Math, and SEOPress. The free version of All in One SEO does not store SEO meta for categories, so the plugin tells you instead of saving it.

= Can it write image alt text? =

Yes. It sends the image to a vision-capable AI model and writes alt text or a caption based on what is in the picture, in your site language. Use it in the Media Library or on an Image block. You see the suggestion first and can edit it; the existing alt text changes only when you click to use it. Your selected model must support images.

= Does it work with the block editor, classic editor, Elementor, ACF, and Meta Box? =

Yes. The block editor gets AI panels and AI writing on nine common text blocks. The classic editor gets a writing assistant. ACF and Meta Box text fields and the Elementor editor panel get Generate, Improve, and Translate buttons.

= Can it write in other languages? Does it work with WPML or Polylang? =

Yes. You can choose the language when you generate. By default the plugin writes in the language of the item you are editing when WPML or Polylang knows it, otherwise in your site language; you can set a fixed default language under **Settings → Writing Preferences**. The language of your admin screens is not used for generated text. When translating, HTML tags, links, shortcodes, and placeholders such as `{name}` or `%s` are kept out of the text sent for translation and put back afterwards. If the translation comes back with broken or missing formatting, it is rejected and your content is left unchanged. Text inside attributes (such as image alt text in the HTML) is not translated. With WPML or Polylang, you can translate the description for a chosen language, review it, and save it to the existing translation of the post. Only the description of the translation is replaced. Create the translation first, and review machine-written text before you publish.

= Will it slow down my website? =

No. The plugin loads nothing on the public side of your site. It only runs in the WordPress admin, and only when you click a generate button or use the background auto SEO option.

= Where are my API keys stored, and what data is sent? =

API keys are stored in your WordPress database and sent only to the provider you selected. When you generate, the plugin sends the text or image you are working on, and for products their public details (name, categories, tags, brand, visible attributes, weight and dimensions, description), to that provider. By default, the plugin does not add prices, SKUs, stock, private fields, or customer or order data; text you write yourself is sent as written. Nothing is sent to us, except the optional deactivation survey answers you choose to submit (see External services).

= How do I control costs and who can use it? =

Set a daily generation limit for the whole site under **Settings → Usage & Limits**, and check the **Usage Log** page. Administrators, Editors, Authors, and Shop Managers can generate content for items they are allowed to edit. Contributors cannot use AI generation unless an administrator turns on **Allow Contributors to use AI** under **Settings → Usage & Limits**; they can then generate only for items they are allowed to edit. Subscribers never can. Only administrators can change API keys, providers, limits, and this setting.

Developers and role editor plugins can still grant or deny the `wacdmg_generate_ai` capability to any role or user (an explicit grant or denial always wins over the setting), or use the `wacdmg_user_can_generate` filter. For example, `add_filter( 'wacdmg_user_can_generate', function ( $can, $user ) { return $can || in_array( 'contributor', (array) $user->roles, true ); }, 10, 2 );` gives Contributors access again.

= What happens when I delete the plugin? =

Saved API keys and the usage log are always removed, and queued background jobs are cancelled. Settings and custom templates are removed too, unless you turned on "Keep settings and custom templates when the plugin is deleted". Content and SEO meta you saved to your posts stay.

= What should I do if generation fails? =

Read the error message. It says whether the key was rejected, the account has no credit, the provider is limiting requests, the model is unavailable, or the provider did not respond. Administrators get a link to Settings. There, click **Save & test connection** to check the setup, make sure your provider account has billing set up, and choose another model if yours was retired.

= Generation is slow or stops with a timeout. What can I do? =

The plugin waits up to 2 minutes for a text answer. Models that reason before answering can take longer than that, especially free models at busy times. Try again, or choose a faster model in Settings. If the error says your web server stopped waiting, your hosting has a shorter time limit for requests than the AI model needs: ask your host to allow at least 2 minutes. A request that timed out may still be counted by your AI provider. Developers can change the wait with the `wacdmg_request_timeout` filter (5 to 600 seconds). Image generation keeps its own limits.

== Screenshots ==

1. Write with AI in the WooCommerce product editor: a description written from the product's own details, shown for review before anything is inserted.
2. Bulk Fill: generate missing descriptions, short descriptions, tags, categories, and SEO meta for several products, then review and apply the ones you choose.
3. SEO suggestions: SEO title, meta description, and focus keyword generated together and saved to your SEO plugin only when you apply them.
4. Overview: provider connection status, Content Overview counts of products with missing content or alt text, and today's usage.
5. Guided setup: choose a provider, paste your API key, and pick a model. Settings are saved only after a successful connection test.
6. Writing Preferences: tone, language, length, audience, brand voice, and words to avoid, used for all generated text.
7. Prompt templates: insert variables such as {{product_name}} and preview a template on a sample product without an AI request.
8. Usage Log: generations by type and by day, with input and output tokens when your provider reports them, stored on your own site.

== Changelog ==

= 2.2.0 =
* New: Overview page. First-time users get a short setup (provider, API key, model, Save & test connection) that can be skipped; once connected it shows the plugin status. Opening it makes no AI requests.
* New: Product-aware writing. Product text is written from the product's own details: name, type, categories, tags, brand, visible attributes, variation options, weight and dimensions, and the current description, including unsaved changes in the editor. By default, prices, SKUs, stock, purchase notes, customer and order data, hidden attributes and private custom fields are left out (developers can change this with the `wacdmg_product_context` filter).
* New: The AI is told to use only the facts it is given. Products with few details get short, general text, and suggestions that mention unsupported claims (for example a warranty, a certification or free shipping) are flagged for review. Always review suggestions before applying them.
* New: Variation descriptions use that variation's own options plus the product's shared details.
* New: Writing Preferences: tone, output language, description length, audience, store or brand name, brand voice, words to avoid and extra instructions, with Reset to defaults and a list of what is sent to your provider.
* New: Template variables such as {{product_name}}, {{categories}}, {{attributes}}, {{brand}}, {{tone}} and {{language}}, with an Insert variable menu, warnings for unknown variables, and a preview from a sample product without an AI request. Old [PRODUCT_NAME], [TITLE], [CONTENT] and [KEYWORDS] placeholders keep working.
* New: Content Overview (WooCommerce): counts of products missing a description, short description or SEO meta, and of product images without alt text, with links to those products and to Bulk Fill. Counts are calculated only when you ask, without AI requests, and an interrupted check can be continued.
* New: The Usage Log shows input and output tokens when your provider reports them. Nothing is estimated, and prompts and generated text are not stored.
* New: "Save & test connection" saves provider settings only when the test succeeds, so a failed test never replaces a working setup. Removing a saved API key is a separate, confirmed action.
* Change: Every AI result is shown for review first. Descriptions, terms, attributes, SEO meta, alt text and captions change only when you click Insert, Add below or Replace. Replacing filled text asks for confirmation and warns when the field changed after the suggestion was requested. The optional auto SEO meta on publish (off by default) still writes SEO meta to newly published items that have none, without a review step.
* Change: One "Write with AI" control in each editor, with tone, language and optional instructions before anything is generated.
* Change: Simpler menu: Overview, Bulk Fill (only with WooCommerce), Templates and Settings. Image Generator and Usage Log are linked from Overview and Settings, and their old addresses still work.
* Change: Bulk Fill shows each product's suggestions to review and edit, with progress, Stop remaining and Retry. Fields that changed while you reviewed are skipped and reported.
* Change: SEO title, meta description and focus keyword are generated in one request instead of three, and are saved only when you click "Apply to SEO plugin".
* Change: Templates are grouped by type, can be searched, previewed and duplicated, and edited built-in templates can be restored.
* Change: Output language order: the language you choose, the item's language (WPML or Polylang), the site language, then English.
* Change: Clear error messages for rejected keys, no credit, rate limits, timeouts, unavailable models and provider outages, with the provider's own message under "Technical details". API keys are removed from error messages.
* Change: The plugin waits up to 2 minutes (was 1 minute) for a text answer from the AI provider, because models that reason before answering can be slow. A timeout says how long it waited and what to try, and a web server or proxy that stops waiting sooner gets its own explanation. Developers can change the wait with the `wacdmg_request_timeout` filter. Image generation timeouts are unchanged.
* Change: AI generation requires the new `wacdmg_generate_ai` capability, given to Administrators, Editors, Authors and Shop Managers. Contributors no longer have access by default; administrators can allow it with the new "Allow Contributors to use AI" setting (Settings → Usage & Limits). Sites that have Contributors see a one-time notice about this after updating.
* Change: New admin design that follows your admin colour scheme and works on small screens, in right-to-left languages, with the keyboard and with screen readers. All interface text can be translated.
* Change: The optional deactivation survey may ask one short follow-up question. "Skip & Deactivate" is always available.
* Removed: Statements about providers' free usage. Pricing is set by each provider.
* Fix: Translation keeps HTML, links, shortcodes and placeholders, and "Save to translation" saves the translated text.
* Fix: AI buttons on variation descriptions and in Elementor work on the field you clicked.
* Fix: New categories and brands are ticked in the classic editor and saved with the product.
* Fix: Alt text and caption generation failed on some sites.
* Fix: "AI fill empty content" in the Products list now opens Bulk Fill with the selected products.
* Fix: Clearer errors when the provider refuses a request, stops at the output limit, or returns only reasoning text.

= 2.1.1 =
* Fix: Image generation works again (GPT Image and FLUX.2).
* Fix: Alt text is written from the actual image.
* Fix: Bulk Fill keeps existing descriptions; updated AI models.
* Security: Sanitized AI output and safer term creation.
* Improvement: WooCommerce HPOS support and faster editor screens.

= 2.1.0 =
* Expanded AI writing across more WordPress and WooCommerce fields, including taxonomies, ACF, Meta Box, and Elementor.
* Added Bulk Fill for empty WooCommerce product fields, with preview before apply.
* Added SEOPress support and safer handling of empty Open Graph / Twitter fields.
* Added more built-in content templates for products, marketing, SEO, pages, and images.
* Added a Settings link on the Plugins screen.
* Improved admin page layout so settings, templates, usage, and related screens use available width.
* Compatibility: tested up to WordPress 7.1. Requires PHP 7.4+.

= 2.0.1 =
* Fixed several general bugs and made improvements.

= 2.0.0 =
* Major release: Added OpenRouter API provider support.
* Implemented dynamic model fetching to prevent "model decommissioned" issues.
* Redesigned settings UI for better alignment.
* Removed non-standard emojis from settings tabs and WP menus to ensure database and clean UI compatibility.
* Added detailed error reporting to display raw API and server errors instead of generic network errors.
* Integrated CI/CD deploy workflows for automated asset and plugin updates.

= 1.1.0 =
* Feature overhaul: Multi-provider support (Gemini, Claude, Mistral, Groq, ChatGPT).
* Added standalone AI Image Generator page with prompt enhancer.
* Added AI featured image generation and Media Library sideloading.
* Added Gutenberg document-level panels for AI SEO Assistant and AI Featured Image.
* Added WooCommerce short description, product tags, and SEO generator.
* Added standalone Content Templates manager.
* Added localized Usage Log dashboard.
* Added tabbed settings and daily rate limit configuration.

= 1.0.1 =
* General Bug Fixes

= 1.0.0 =
* First stable release. Ensured OpenAI API key integration.

== Upgrade Notice ==

= 2.2.0 =
Contributors lose AI access by default; turn on "Allow Contributors to use AI" in Settings → Usage & Limits to restore it. AI results are reviewed before they change content, except optional auto SEO on publish, which fills empty SEO meta. Settings, keys and templates are kept.

= 2.1.1 =
Important fixes: image generation works again after OpenAI retired DALL-E 3, alt text is written from the actual image, AI-generated HTML is sanitized, Bulk Fill no longer replaces existing descriptions, and outdated AI models are updated. Review Settings → Image Generation after updating.

= 2.1.0 =
Adds Bulk Fill, more content templates, broader field support, and a Settings link. Requires PHP 7.4 or later.
