import { __ } from '@wordpress/i18n';

// Keep this file identical in app/src/utils and block-app/src/utils.

// =========================================================================
// AI Provider Models
// =========================================================================

// These are fallbacks only. Settings loads each provider's live model list, and
// providers retire models often — keep defaults in sync with DEFAULT_TEXT_MODELS in
// includes/class-wacdmg-admin-api.php. Last reviewed: November 2026.
// Model names are product names and are not translated.

export const chatgptModels = [
    { value: 'gpt-5.4-mini', label: 'GPT-5.4 mini', recommended: true },
    { value: 'gpt-5.5', label: 'GPT-5.5' },
    { value: 'gpt-5.4', label: 'GPT-5.4' },
    { value: 'gpt-5.4-nano', label: 'GPT-5.4 nano' },
];

export const groqModels = [
    { value: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', recommended: true },
    { value: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B' },
];

export const geminiModels = [
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', recommended: true },
    { value: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash' },
    { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' },
];

export const claudeModels = [
    { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', recommended: true },
    { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
    { value: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
    { value: 'claude-fable-5-2', label: 'Claude Fable 5.2' },
];

// "-latest" aliases always point to the current version.
export const mistralModels = [
    { value: 'mistral-large-latest', label: 'Mistral Large', recommended: true },
    { value: 'mistral-medium-latest', label: 'Mistral Medium' },
    { value: 'mistral-small-latest', label: 'Mistral Small' },
];

// The full live list loads even without a key.
export const openrouterModels = [
    { value: 'openrouter/auto', label: 'Auto (OpenRouter picks a model)', recommended: true },
];

export const togetherImageModels = [
    { value: 'black-forest-labs/FLUX.2-pro', label: 'FLUX.2 [pro]', recommended: true },
    { value: 'black-forest-labs/FLUX.2-flex', label: 'FLUX.2 [flex]' },
    { value: 'black-forest-labs/FLUX.2-max', label: 'FLUX.2 [max]' },
];

export const openaiImageModels = [
    { value: 'gpt-image-2', label: 'GPT Image 2', recommended: true },
    { value: 'gpt-image-1.5', label: 'GPT Image 1.5' },
    { value: 'gpt-image-1-mini', label: 'GPT Image 1 mini' },
];

// =========================================================================
// Image options
// =========================================================================

export const getImageProviders = () => [
    { value: 'openai', label: __('OpenAI GPT Image (uses your OpenAI key)', 'wacdmg-ai-content-assistant') },
    { value: 'together', label: __('FLUX by Together.ai (separate key)', 'wacdmg-ai-content-assistant') },
];

export const getImageSizes = () => [
    { value: '1024x1024', label: __('1024 × 1024 (square)', 'wacdmg-ai-content-assistant') },
    { value: '1536x1024', label: __('1536 × 1024 (landscape)', 'wacdmg-ai-content-assistant') },
    { value: '1024x1536', label: __('1024 × 1536 (portrait)', 'wacdmg-ai-content-assistant') },
];

export const getImageQualities = () => [
    { value: 'low', label: __('Low (fastest, lowest cost)', 'wacdmg-ai-content-assistant') },
    { value: 'medium', label: __('Medium', 'wacdmg-ai-content-assistant') },
    { value: 'high', label: __('High (most detail, highest cost)', 'wacdmg-ai-content-assistant') },
];

// The value is appended to the prompt in English; only the label is translated.
export const getImageStylePresets = () => [
    { value: '', label: __('No specific style', 'wacdmg-ai-content-assistant') },
    { value: 'photorealistic, high resolution, professional photography', label: __('Photorealistic', 'wacdmg-ai-content-assistant') },
    { value: 'clean e-commerce product photo on a plain white background, soft studio lighting', label: __('Product photo (white background)', 'wacdmg-ai-content-assistant') },
    { value: 'digital art, concept art, highly detailed illustration', label: __('Digital art', 'wacdmg-ai-content-assistant') },
    { value: 'minimalist, flat design, clean lines, vector art', label: __('Minimalist / flat', 'wacdmg-ai-content-assistant') },
    { value: 'watercolor, soft colors, artistic illustration', label: __('Watercolor', 'wacdmg-ai-content-assistant') },
    { value: 'pencil sketch, charcoal drawing, artistic', label: __('Sketch', 'wacdmg-ai-content-assistant') },
    { value: 'oil painting, impressionist, canvas texture', label: __('Oil painting', 'wacdmg-ai-content-assistant') },
    { value: 'cinematic, dramatic lighting, movie still', label: __('Cinematic', 'wacdmg-ai-content-assistant') },
    { value: '3D render, octane render, studio lighting', label: __('3D render', 'wacdmg-ai-content-assistant') },
];

// =========================================================================
// Writing tone and output language (shared by every editor surface)
// =========================================================================

export const getToneOptions = () => [
    { value: 'natural', label: __('Natural', 'wacdmg-ai-content-assistant') },
    { value: 'professional', label: __('Professional', 'wacdmg-ai-content-assistant') },
    { value: 'friendly', label: __('Friendly', 'wacdmg-ai-content-assistant') },
    { value: 'persuasive', label: __('Persuasive', 'wacdmg-ai-content-assistant') },
    { value: 'luxury', label: __('Premium', 'wacdmg-ai-content-assistant') },
    { value: 'technical', label: __('Technical', 'wacdmg-ai-content-assistant') },
    { value: 'casual', label: __('Casual', 'wacdmg-ai-content-assistant') },
    { value: 'informative', label: __('Informative', 'wacdmg-ai-content-assistant') },
    // Kept so settings saved by 2.1 still show their tone.
    { value: 'minimal', label: __('Minimal and direct', 'wacdmg-ai-content-assistant') },
    { value: 'humorous', label: __('Playful', 'wacdmg-ai-content-assistant') },
    { value: 'urgent', label: __('Action-oriented', 'wacdmg-ai-content-assistant') },
];

const adminConfig = () => (typeof window !== 'undefined' && window.wacdmgAdmin) || {};

/** Default tone from Settings → Writing Preferences. */
export const getDefaultTone = () => adminConfig().defaultTone || 'persuasive';

/**
 * Default AI output language for the item being edited: the Settings preference, else the
 * content's language (Polylang/WPML), else the site language. Resolved on the server.
 */
export const getDefaultLanguage = () => adminConfig().defaultLanguage || 'English';

/**
 * Output languages as { value, label }. The value is the English name used in prompts;
 * the label is translated. The list comes from the server so every surface matches.
 */
export const getLanguageOptions = () => {
    const fromServer = adminConfig().languages;
    const list = Array.isArray(fromServer) && fromServer.length
        ? fromServer.filter((l) => l && l.value).map((l) => ({ value: String(l.value), label: String(l.label || l.value) }))
        : ['English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Portuguese (Brazil)', 'Dutch', 'Polish', 'Greek', 'Turkish', 'Arabic', 'Persian', 'Hindi', 'Malayalam', 'Chinese (Simplified)', 'Japanese', 'Korean']
            .map((name) => ({ value: name, label: name }));
    const current = getDefaultLanguage();
    if (current && !list.some((l) => l.value === current)) {
        list.unshift({ value: current, label: current });
    }
    return list;
};

/** Translated label for a language value (falls back to the value). */
export const languageLabel = (value) => {
    const match = getLanguageOptions().find((l) => l.value === value);
    return match ? match.label : value;
};

/** Translated label for a tone value. */
export const toneLabel = (value) => {
    const match = getToneOptions().find((t) => t.value === value);
    return match ? match.label : value;
};

// =========================================================================
// Providers (names are product names and are not translated)
// =========================================================================

export const PROVIDERS = ['chatgpt', 'gemini', 'claude', 'mistral', 'groq', 'openrouter'];

export const providerMeta = {
    chatgpt: {
        label: 'OpenAI',
        keyPlaceholder: 'sk-…',
        docsUrl: 'https://platform.openai.com/api-keys',
        models: chatgptModels,
        images: true,
    },
    gemini: {
        label: 'Google Gemini',
        keyPlaceholder: 'AIza…',
        docsUrl: 'https://aistudio.google.com/app/apikey',
        models: geminiModels,
        // Google AI Studio documents a free tier for some Gemini models (limits apply and change).
    },
    claude: {
        label: 'Anthropic Claude',
        keyPlaceholder: 'sk-ant-…',
        docsUrl: 'https://console.anthropic.com/settings/keys',
        models: claudeModels,
    },
    mistral: {
        label: 'Mistral AI',
        keyPlaceholder: '',
        docsUrl: 'https://console.mistral.ai/api-keys/',
        models: mistralModels,
        // Mistral documents a free experiment plan (limits apply and change).
    },
    groq: {
        label: 'Groq',
        keyPlaceholder: 'gsk_…',
        docsUrl: 'https://console.groq.com/keys',
        models: groqModels,
        // Groq documents a free plan with rate limits.
    },
    openrouter: {
        label: 'OpenRouter',
        keyPlaceholder: 'sk-or-…',
        docsUrl: 'https://openrouter.ai/settings/keys',
        models: openrouterModels,
        // OpenRouter lists some models as free (":free", rate limited).
    },
};

// =========================================================================
// Template types
// =========================================================================

export const getTemplateTypes = () => [
    { value: 'product', label: __('Products', 'wacdmg-ai-content-assistant') },
    { value: 'post', label: __('Posts and articles', 'wacdmg-ai-content-assistant') },
    { value: 'page', label: __('Pages', 'wacdmg-ai-content-assistant') },
    { value: 'seo', label: __('SEO', 'wacdmg-ai-content-assistant') },
    { value: 'image', label: __('Image prompts', 'wacdmg-ai-content-assistant') },
    { value: 'general', label: __('General', 'wacdmg-ai-content-assistant') },
];

// =========================================================================
// Template variables
// =========================================================================

// 2.1 bracket names and the {{variable}} they stand for.
const LEGACY_TEMPLATE_NAMES = { PRODUCT_NAME: 'product_name', TITLE: 'title', CONTENT: 'description', KEYWORDS: 'focus_keyword' };

/**
 * Fill a template on the client (posts, blocks and fields; product templates are filled on the
 * server). Understands {{variable}} and the 2.1 [BRACKET] names. A variable without a value is
 * removed, so no placeholder is ever sent to the AI or shown to readers.
 *
 * @param {string} template Template text.
 * @param {Object} values   e.g. { title, product_name, description, focus_keyword }.
 * @return {string}
 */
export const fillTemplateVariables = (template, values = {}) => {
    const v = { ...values };
    if (v.title && !v.product_name) v.product_name = v.title;
    if (v.product_name && !v.title) v.title = v.product_name;
    return String(template || '')
        .replace(/\[(PRODUCT_NAME|TITLE|CONTENT|KEYWORDS)\]/gi, (m, name) => `{{${LEGACY_TEMPLATE_NAMES[name.toUpperCase()]}}}`)
        .replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (m, name) => {
            const value = v[name.toLowerCase()];
            return value === undefined || value === null ? '' : String(value);
        })
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
};
