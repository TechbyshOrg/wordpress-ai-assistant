import DOMPurify from 'dompurify';

/**
 * Sanitize AI-generated HTML before it is previewed or written into an editor.
 *
 * Model output can be steered by the content it was given (prompt injection), so it is
 * treated as untrusted: scripts, event handlers, javascript: URLs, embeds, and forms are
 * removed. Formatting tags used in content (headings, lists, links, tables, emphasis) are kept.
 *
 * Use only for HTML destinations. Plain-text values (titles, tags) must not be passed
 * through here, because serializing HTML escapes characters such as "&".
 *
 * Keep this file identical in app/src/utils and block-app/src/utils.
 *
 * @param {string} html Untrusted HTML.
 * @return {string} Safe HTML.
 */
export function sanitizeAiHtml(html) {
    if (html == null || html === '') {
        return '';
    }
    return DOMPurify.sanitize(String(html), {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option', 'iframe', 'frame', 'object', 'embed', 'base', 'link', 'meta'],
        FORBID_ATTR: ['style', 'srcdoc', 'formaction'],
    });
}

// Markup tokens, matched the same way as the translation guard (assets/js/translation-guard.js).
const MARKUP = /<!--[\s\S]*?-->|<(script|style|code|pre|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?[A-Za-z][A-Za-z0-9:-]*(?:\s[^<>]*?)?\/?>/g;

/**
 * Prepare a translation for writing, keeping the original's own markup.
 *
 * A translation that passed the translation guard is the original's markup (tags, block
 * delimiters, shortcodes) with translated plain text between them. Running it through
 * sanitizeAiHtml would strip legitimate parts of the original, such as Gutenberg block
 * comments, embeds or inline styles. This re-checks that claim instead of trusting the caller:
 * every markup token must occur in the original at least as often, and the text between tokens
 * must contain no markup. If either check fails, the output is sanitized as usual.
 *
 * @param {string} html     Restored translation.
 * @param {string} original The content that was translated (the user's own content).
 * @return {string} HTML safe to write.
 */
export function sanitizeTranslation(html, original) {
    if (html == null || html === '') {
        return '';
    }
    const value = String(html);
    const source = original == null ? '' : String(original);
    const available = {};
    (source.match(MARKUP) || []).forEach((token) => {
        available[token] = (available[token] || 0) + 1;
    });
    const tokens = value.match(MARKUP) || [];
    const fromOriginal = tokens.every((token) => {
        if (!available[token]) {
            return false;
        }
        available[token] -= 1;
        return true;
    });
    const text = value.replace(MARKUP, ' ');
    if (fromOriginal && !/<\/?[A-Za-z!?]/.test(text)) {
        return value;
    }
    return sanitizeAiHtml(value);
}

/**
 * Extract plain text from HTML without executing anything.
 *
 * DOMParser documents are inert: scripts do not run and images do not load,
 * unlike assigning to innerHTML on an element.
 *
 * @param {string} html HTML string.
 * @return {string} Text content.
 */
export function htmlToText(html) {
    if (html == null || html === '') {
        return '';
    }
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    return doc.body ? doc.body.textContent || '' : '';
}
