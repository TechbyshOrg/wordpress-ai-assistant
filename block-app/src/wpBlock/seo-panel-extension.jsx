/**
 * AI SEO Assistant — Gutenberg Document Settings Panel
 *
 * Adds a Document-level sidebar panel that suggests SEO meta. The suggestions are editable and
 * are written to Yoast SEO / Rank Math / AIOSEO / SEOPress only when the user clicks Apply.
 */
import { registerPlugin } from '@wordpress/plugins';
import { useState, useRef } from '@wordpress/element';
import { useSelect, select as selectStore } from '@wordpress/data';
import { Button, TextControl, TextareaControl, CheckboxControl, Spinner } from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';
import { callWpApi } from '../utils/callWpApi';
import { getDefaultLanguage } from '../utils/variables';
import { errorNotice, PanelNotice, ReviewHints } from './blockUi';
import { syncSeoEditors, seoSyncNotice } from '../utils/seoEditorSync';
import { createGenerationSession, isAbortError } from '../utils/generationRequest';
import { getPluginDocumentSettingPanel } from '../utils/documentPanel';

const PluginDocumentSettingPanel = getPluginDocumentSettingPanel();

const AISeoPanel = () => {
    const [loading, setLoading]     = useState(false);
    const [notice, setNotice]       = useState({ text: '', status: '' });
    const [seoTitle, setSeoTitle]   = useState('');
    const [seoDesc, setSeoDesc]     = useState('');
    const [keywords, setKeywords]   = useState('');
    const [focusKeywords, setFocusKeywords] = useState('');
    const [hasSuggestion, setHasSuggestion] = useState(false);
    const [applying, setApplying]   = useState(false);
    const [include, setInclude]     = useState({ seo_title: true, meta_description: true, focus_keywords: true });
    const [checks, setChecks]       = useState({ warnings: [], limited: false });
    const genSession = useRef(createGenerationSession()).current;

    const postTitle   = useSelect(select => select('core/editor').getEditedPostAttribute('title') || '');
    const postId      = useSelect(select => select('core/editor').getCurrentPostId());
    const postType    = useSelect(select => select('core/editor').getCurrentPostType());
    // Read the content only when generating, so typing in the editor does not re-parse the whole post.
    const readDraft = () => {
        const editor = selectStore('core/editor');
        return {
            title: postTitle,
            content: editor.getEditedPostAttribute('content') || '',
            excerpt: editor.getEditedPostAttribute('excerpt') || '',
        };
    };

    const seoPlugins = window.wacdmgAdmin?.seoPlugins || [];

    const handleGenerate = async () => {
        if (!postTitle) {
            setNotice({ text: __('Please add a post title first.', 'wacdmg-ai-content-assistant'), status: 'error' });
            return;
        }

        setLoading(true);
        setNotice({ text: '', status: '' });
        const signal = genSession.start();

        try {
            // The server builds one prompt from the saved item and these unsaved values.
            const response = await callWpApi('/generate-seo-meta', 'POST', {
                task: 'seo',
                post_id: postId,
                post_type: postType,
                draft: readDraft(),
                language: getDefaultLanguage(),
                focus_keyword: keywords.trim(),
            }, { signal });

            if (response.success) {
                const data = response.data || {};
                setSeoTitle(data.seo_title || '');
                setSeoDesc(data.meta_description || '');
                setFocusKeywords(data.focus_keywords || '');
                setHasSuggestion(true);
                setChecks({ warnings: Array.isArray(data.warnings) ? data.warnings : [], limited: !!data.limited });
                setInclude({ seo_title: !!data.seo_title, meta_description: !!data.meta_description, focus_keywords: !!data.focus_keywords });
                setNotice(data.failed && data.failed.length
                    ? { text: __('Some fields could not be generated. Review the others, or retry.', 'wacdmg-ai-content-assistant'), status: 'warning' }
                    : { text: '', status: '' });
            } else {
                setNotice({
                    text: response.data?.message || __('Failed to generate SEO meta.', 'wacdmg-ai-content-assistant'),
                    status: 'error',
                });
            }
        } catch (error) {
            if (!isAbortError(error)) {
                setNotice(errorNotice(error, __('Failed to generate SEO meta.', 'wacdmg-ai-content-assistant')));
            }
        } finally {
            if (genSession.settle(signal)) {
                setLoading(false);
            }
        }
    };

    const handleApply = async () => {
        const payload = { post_id: postId };
        if (include.seo_title && seoTitle.trim()) payload.seo_title = seoTitle.trim();
        if (include.meta_description && seoDesc.trim()) payload.meta_description = seoDesc.trim();
        if (include.focus_keywords && focusKeywords.trim()) payload.focus_keywords = focusKeywords.trim();
        setApplying(true);
        try {
            const response = await callWpApi('/apply-seo-meta', 'POST', payload);
            const d = response.data || {};
            const names = {
                seo_title: __('SEO title', 'wacdmg-ai-content-assistant'),
                meta_description: __('meta description', 'wacdmg-ai-content-assistant'),
                focus_keywords: __('focus keyword', 'wacdmg-ai-content-assistant'),
            };
            const list = (keys) => keys.map((k) => names[k] || k).join(', ');
            let text = (d.saved && d.saved.length) ? sprintf(/* translators: %s: comma-separated field names. */ __('Saved: %s.', 'wacdmg-ai-content-assistant'), list(d.saved)) : '';
            if (d.failed && d.failed.length) {
                text += ' ' + sprintf(/* translators: %s: comma-separated field names. */ __('Not saved: %s.', 'wacdmg-ai-content-assistant'), list(d.failed));
            }
            if (d.note) {
                text += ' ' + d.note;
            }
            const syncText = seoSyncNotice(syncSeoEditors(payload, d));
            if (syncText) {
                text += ' ' + syncText;
            }
            setNotice({ text: text.trim(), status: d.failed && d.failed.length ? 'warning' : 'success' });
            if (!(d.failed && d.failed.length)) {
                setHasSuggestion(false);
            }
        } catch (error) {
            setNotice(errorNotice(error, __('Could not apply the SEO meta.', 'wacdmg-ai-content-assistant')));
        } finally {
            setApplying(false);
        }
    };

    const handleDiscard = () => {
        setSeoTitle('');
        setSeoDesc('');
        setFocusKeywords('');
        setHasSuggestion(false);
        setNotice({ text: '', status: '' });
    };

    return (
        <PluginDocumentSettingPanel
            name="wacdmg-seo-panel"
            title={__('AI SEO Assistant', 'wacdmg-ai-content-assistant')}
            className="wacdmg-seo-panel"
        >
            {seoPlugins.length > 0 && (
                <p className="components-base-control__help">
                    {sprintf(
                        /* translators: %s: names of detected SEO plugins. */
                        __('Saves to: %s', 'wacdmg-ai-content-assistant'),
                        seoPlugins.map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(', ')
                    )}
                </p>
            )}

            <TextControl
                label={__('Focus Keywords (optional)', 'wacdmg-ai-content-assistant')}
                help={__('Comma-separated keywords to guide SEO meta generation.', 'wacdmg-ai-content-assistant')}
                value={keywords}
                onChange={setKeywords}
                placeholder={__('e.g. wireless headphones, noise cancelling', 'wacdmg-ai-content-assistant')}
            />

            <Button
                variant="primary"
                onClick={handleGenerate}
                disabled={loading || !postTitle}
                className="wacdmg-block-wide"
            >
                {loading ? <><Spinner /> {__('Generating...', 'wacdmg-ai-content-assistant')}</> : __('Generate SEO Meta', 'wacdmg-ai-content-assistant')}
            </Button>
            {loading && (
                <Button
                    variant="secondary"
                    onClick={() => { genSession.cancel(); setLoading(false); }}
                    className="wacdmg-block-wide"
                >
                    {__('Cancel', 'wacdmg-ai-content-assistant')}
                </Button>
            )}

            <PanelNotice notice={notice} />

            {hasSuggestion && <ReviewHints warnings={checks.warnings} limited={checks.limited} />}
            {hasSuggestion && (
                <div className="wacdmg-scope wacdmg-review wacdmg-block-review" role="group" aria-label={__('SEO suggestions', 'wacdmg-ai-content-assistant')}>
                    <div className="wacdmg-review-head">
                        <span className="wacdmg-review-label">{__('SEO suggestions', 'wacdmg-ai-content-assistant')}</span>
                    </div>
                    <CheckboxControl
                        label={__('Include SEO title', 'wacdmg-ai-content-assistant')}
                        checked={include.seo_title}
                        onChange={(v) => setInclude({ ...include, seo_title: v })}
                    />
                    <TextControl
                        label={__('SEO title', 'wacdmg-ai-content-assistant')}
                        help={sprintf(/* translators: %d: number of characters. */ __('%d characters. About 60 or fewer is best.', 'wacdmg-ai-content-assistant'), seoTitle.length)}
                        value={seoTitle}
                        onChange={setSeoTitle}
                        disabled={!include.seo_title}
                    />
                    <CheckboxControl
                        label={__('Include meta description', 'wacdmg-ai-content-assistant')}
                        checked={include.meta_description}
                        onChange={(v) => setInclude({ ...include, meta_description: v })}
                    />
                    <TextareaControl
                        label={__('Meta description', 'wacdmg-ai-content-assistant')}
                        help={sprintf(/* translators: %d: number of characters. */ __('%d characters. About 120 to 160 is best.', 'wacdmg-ai-content-assistant'), seoDesc.length)}
                        value={seoDesc}
                        onChange={setSeoDesc}
                        rows={3}
                        disabled={!include.meta_description}
                    />
                    <CheckboxControl
                        label={__('Include focus keyword', 'wacdmg-ai-content-assistant')}
                        checked={include.focus_keywords}
                        onChange={(v) => setInclude({ ...include, focus_keywords: v })}
                    />
                    <TextControl
                        label={__('Focus keyword', 'wacdmg-ai-content-assistant')}
                        value={focusKeywords}
                        onChange={setFocusKeywords}
                        disabled={!include.focus_keywords}
                    />
                    <div className="wacdmg-review-actions">
                        <Button
                            variant="primary"
                            onClick={handleApply}
                            disabled={applying
                                || !((include.seo_title && seoTitle.trim()) || (include.meta_description && seoDesc.trim()) || (include.focus_keywords && focusKeywords.trim()))}
                        >
                            {applying ? __('Applying...', 'wacdmg-ai-content-assistant') : __('Apply selected', 'wacdmg-ai-content-assistant')}
                        </Button>
                        <Button variant="secondary" onClick={handleGenerate} disabled={applying || loading}>
                            {__('Retry', 'wacdmg-ai-content-assistant')}
                        </Button>
                        <Button variant="tertiary" onClick={handleDiscard} disabled={applying}>
                            {__('Discard', 'wacdmg-ai-content-assistant')}
                        </Button>
                    </div>
                    <p className="wacdmg-review-note">
                        {__('Apply saves the selected values to your SEO plugin right away and replaces its current values for this post.', 'wacdmg-ai-content-assistant')}
                    </p>
                </div>
            )}
        </PluginDocumentSettingPanel>
    );
};

if (PluginDocumentSettingPanel) {
    registerPlugin('wacdmg-seo-panel', { render: AISeoPanel });
}
