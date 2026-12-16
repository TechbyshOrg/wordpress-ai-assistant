/**
 * Keeps the active SEO plugin's editor in step with values applied over REST.
 *
 * SEO plugins load their fields with the page and submit them again when the post or term is
 * updated. Without this, the next Update would restore the values the page was opened with.
 * Only fields the server reports as saved are pushed. Every step is optional: when a plugin's
 * editor API is not on this screen, nothing is touched and the caller tells the user to reload.
 *
 * Keep this file identical in app/src/utils and block-app/src/utils.
 */

const getStore = (name) => {
    const data = typeof window !== 'undefined' && window.wp && window.wp.data;
    if (!data || typeof data.select !== 'function') {
        return null;
    }
    let select;
    try {
        select = data.select(name);
    } catch (e) {
        return null;
    }
    return select ? { select, dispatch: data.dispatch(name) } : null;
};

// Sets a form control the way typing would, so React/Vue controlled inputs notice the change.
const setControl = (el, value) => {
    const proto = el instanceof window.HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
};

const setFields = (map) => {
    let done = false;
    Object.keys(map).forEach((selector) => {
        if (!map[selector]) {
            return;
        }
        document.querySelectorAll(selector).forEach((el) => {
            setControl(el, map[selector]);
            done = true;
        });
    });
    return done;
};

const call = (obj, fn, ...args) => {
    if (obj && typeof obj[fn] === 'function') {
        obj[fn](...args);
        return true;
    }
    return false;
};

const isEmpty = (select, fn) => !(select && typeof select[fn] === 'function' && select[fn]());

// Each syncer returns 'synced', or 'absent' when the plugin has no editor on this screen
// (then nothing on the page can submit stale values).
const outcome = (found) => (found ? 'synced' : 'absent');

function syncYoast(title, desc, kw) {
    let done = false;
    const store = getStore('yoast-seo/editor');
    if (store) {
        const { select, dispatch } = store;
        const data = {};
        if (title) data.title = title;
        if (desc) data.description = desc;
        if (Object.keys(data).length) done = call(dispatch, 'updateData', data) || done;
        if (kw) done = call(dispatch, 'setFocusKeyword', kw) || done;
        // The server fills empty social fields from the new values; keep the form from blanking them.
        if (title && isEmpty(select, 'getFacebookTitle')) call(dispatch, 'setFacebookPreviewTitle', title);
        if (desc && isEmpty(select, 'getFacebookDescription')) call(dispatch, 'setFacebookPreviewDescription', desc);
        if (title && isEmpty(select, 'getTwitterTitle')) call(dispatch, 'setTwitterPreviewTitle', title);
        if (desc && isEmpty(select, 'getTwitterDescription')) call(dispatch, 'setTwitterPreviewDescription', desc);
    }
    // Hidden fields on post screens, and the term form.
    return outcome(setFields({
        '#yoast_wpseo_title': title,
        '#yoast_wpseo_metadesc': desc,
        '#yoast_wpseo_focuskw': kw,
        '#hidden_wpseo_title': title,
        '#hidden_wpseo_desc': desc,
        '#hidden_wpseo_focuskw': kw,
    }) || done || !!store);
}

function syncRankMath(title, desc, kw) {
    let done = false;
    const store = getStore('rank-math');
    if (store) {
        const { select, dispatch } = store;
        if (title) {
            done = call(dispatch, 'updateTitle', title) || done;
            call(dispatch, 'updateSerpTitle', title);
            if (isEmpty(select, 'getFacebookTitle')) call(dispatch, 'updateFacebookTitle', title);
        }
        if (desc) {
            done = call(dispatch, 'updateDescription', desc) || done;
            call(dispatch, 'updateSerpDescription', desc);
            if (isEmpty(select, 'getFacebookDescription')) call(dispatch, 'updateFacebookDescription', desc);
        }
        if (kw) done = call(dispatch, 'updateKeywords', kw) || done;
    }
    return outcome(setFields({
        'input[name="rank_math_title"]': title,
        'textarea[name="rank_math_description"], input[name="rank_math_description"]': desc,
        'input[name="rank_math_focus_keyword"]': kw,
    }) || done || !!store);
}

function syncAioseo(title, desc, kw) {
    const host = Array.from(document.querySelectorAll('[id^="aioseo"]')).find((el) => el.__vue_app__);
    const pinia = host && host.__vue_app__.config && host.__vue_app__.config.globalProperties.$pinia;
    const store = pinia && pinia._s && pinia._s.get('PostEditorStore');
    if (store && store.currentPost) {
        const post = store.currentPost;
        if (title) post.title = title;
        if (desc) post.description = desc;
        if (kw) {
            const phrases = post.keyphrases && typeof post.keyphrases === 'object' ? post.keyphrases : { additional: [] };
            phrases.focus = { ...(phrases.focus || {}), keyphrase: kw, score: 0, analysis: {} };
            post.keyphrases = phrases;
        }
        return 'synced';
    }
    // No editor app: patch the JSON the AIOSEO metabox submits, if it is there.
    const field = document.getElementById('aioseo-post-settings');
    if (!field || !field.value) {
        return 'absent';
    }
    try {
        const data = JSON.parse(field.value);
        if (title) data.title = title;
        if (desc) data.description = desc;
        if (kw) {
            data.keyphrases = data.keyphrases || { additional: [] };
            data.keyphrases.focus = { ...(data.keyphrases.focus || {}), keyphrase: kw, score: 0, analysis: {} };
        }
        field.value = JSON.stringify(data);
        return 'synced';
    } catch (e) {
        return 'failed';
    }
}

function syncSeopress(title, desc, kw) {
    // In the block editor SEOPress loads and saves its own panel over REST: no form fields to sync.
    return outcome(setFields({
        '#seopress-meta-title': title,
        '#seopress-meta-description': desc,
        'input[name="_seopress_titles_title"]': title,
        'input[name="_seopress_titles_desc"], textarea[name="_seopress_titles_desc"]': desc,
        'input[name="_seopress_analysis_target_kw"]': kw,
        // Term screens.
        'input[name="seopress_titles_title"]': title,
        'textarea[name="seopress_titles_desc"], input[name="seopress_titles_desc"]': desc,
    }));
}

const SYNCERS = { yoast: syncYoast, rankmath: syncRankMath, aioseo: syncAioseo, seopress: syncSeopress };

/**
 * @param {Object} values  seo_title, meta_description, focus_keywords as applied.
 * @param {Object} result  apply-seo-meta response data (saved[], target).
 * @return {{ target: string, synced: boolean, needed: boolean }}
 *   needed is false when no SEO plugin editor on this screen could submit the old values again
 *   (generic storage, or a plugin editor that is not on this screen).
 */
export function syncSeoEditors(values, result = {}) {
    const target = result.target || '';
    const syncer = SYNCERS[target];
    if (!syncer || typeof document === 'undefined') {
        return { target, synced: false, needed: false };
    }
    const saved = new Set(result.saved || []);
    const pick = (key) => (saved.has(key) && values[key] ? String(values[key]) : '');
    const title = pick('seo_title');
    const desc = pick('meta_description');
    const kw = pick('focus_keywords');
    if (!title && !desc && !kw) {
        return { target, synced: false, needed: false };
    }
    let state;
    try {
        state = syncer(title, desc, kw);
    } catch (e) {
        state = 'failed';
    }
    return { target, synced: state === 'synced', needed: state !== 'absent' };
}

/**
 * Sentence to add to the apply notice.
 *
 * @param {{ synced: boolean, needed: boolean }} sync Result of syncSeoEditors.
 * @return {string}
 */
export function seoSyncNotice(sync) {
    if (!sync || !sync.needed) {
        return '';
    }
    return sync.synced
        ? 'The SEO plugin\'s fields on this screen were updated too.'
        : 'Reload this page before you update it, or the SEO plugin may put back the values it loaded with the page.';
}
