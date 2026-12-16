import React, { useEffect, useState, useRef } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { callWpApi, apiErrorMessage } from '../../utils/callWpApi';
import {
    getImageProviders, openaiImageModels, togetherImageModels, getImageSizes, getImageQualities,
    getToneOptions, getLanguageOptions,
} from '../../utils/variables';
import { Notice, InlineConfirm, Loading, useUid, formatNumber, ErrorDetails } from '../../ui';
import ProviderConnection, { withSaved, isRetired } from '../ProviderConnection';

const cfg = () => window.wacdmgAdmin || {};

const SECTIONS = () => [
    { id: 'provider', label: __('AI Provider', 'wacdmg-ai-content-assistant') },
    { id: 'image', label: __('Image Generation', 'wacdmg-ai-content-assistant') },
    { id: 'writing', label: __('Writing Preferences', 'wacdmg-ai-content-assistant') },
    { id: 'seo', label: __('SEO Integration', 'wacdmg-ai-content-assistant') },
    { id: 'usage', label: __('Usage & Limits', 'wacdmg-ai-content-assistant') },
    { id: 'advanced', label: __('Advanced', 'wacdmg-ai-content-assistant') },
];

const SEO_NAMES = { yoast: 'Yoast SEO', rankmath: 'Rank Math', aioseo: 'All in One SEO', seopress: 'SEOPress' };

// Writing preferences stored in wacdmg_writing_preferences (see WACDMG_Writing_Preferences).
const WRITING_DEFAULTS = { audience: '', length: '', brand_name: '', brand_voice: '', avoid: '', instructions: '' };
const WRITING_MAX = { audience: 150, brand_name: 80, brand_voice: 500, avoid: 300, instructions: 500 };
const fromWriting = (w) => ({ ...WRITING_DEFAULTS, ...Object.keys(WRITING_DEFAULTS).reduce((acc, k) => ({ ...acc, [k]: w && typeof w[k] === 'string' ? w[k] : '' }), {}) });

const sectionFromHash = () => {
    const hash = (window.location.hash || '').replace('#', '');
    return SECTIONS().some((s) => s.id === hash) ? hash : 'provider';
};

const Settings = () => {
    const uid = useUid('wacdmg-settings');
    const [section, setSection] = useState(sectionFromHash);
    const [loaded, setLoaded] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [connection, setConnection] = useState(null);
    const [seoPlugins, setSeoPlugins] = useState(cfg().seoPlugins || []);
    const [usage, setUsage] = useState(null);

    // Non-credential settings (saved by "Save changes").
    const [form, setForm] = useState({
        imageProvider: 'openai',
        imageModel: 'gpt-image-2',
        togetherImageModel: 'black-forest-labs/FLUX.2-pro',
        imageSize: '1024x1024',
        imageQuality: 'medium',
        seoIntegration: 'auto',
        autoSeoOnPublish: false,
        rateLimitDay: 100,
        keepDataOnUninstall: false,
        allowContributors: false,
        defaultTone: 'persuasive',
        defaultLanguage: 'auto',
        writing: { ...WRITING_DEFAULTS },
    });
    const [savedForm, setSavedForm] = useState(null);
    const [confirmWritingReset, setConfirmWritingReset] = useState(false);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState(null);

    // Together.ai key (images): saved only by its own test.
    const [togetherKey, setTogetherKey] = useState('');
    const [savedTogetherKey, setSavedTogetherKey] = useState('');
    const [showTogetherKey, setShowTogetherKey] = useState(false);
    const [togetherTesting, setTogetherTesting] = useState(false);
    const [togetherResult, setTogetherResult] = useState(null);
    const [confirmTogetherRemove, setConfirmTogetherRemove] = useState(false);
    const [imageModels, setImageModels] = useState({});
    const [loadingImageModels, setLoadingImageModels] = useState(false);
    const [confirmReset, setConfirmReset] = useState(false);
    const headingRef = useRef(null);

    useEffect(() => {
        const onHash = () => setSection(sectionFromHash());
        window.addEventListener('hashchange', onHash);
        callWpApi('/get-settings', 'GET')
            .then((res) => {
                const d = (res && res.data) || {};
                const next = {
                    imageProvider: d.image_provider || 'openai',
                    imageModel: d.image_model || 'gpt-image-2',
                    togetherImageModel: d.together_image_model || 'black-forest-labs/FLUX.2-pro',
                    imageSize: d.image_size || '1024x1024',
                    imageQuality: d.image_quality || 'medium',
                    seoIntegration: d.seo_integration || 'auto',
                    autoSeoOnPublish: !!d.auto_seo_on_publish,
                    // 0 is a valid value (no limit).
                    rateLimitDay: (d.rate_limit_day !== undefined && d.rate_limit_day !== null) ? Math.max(0, parseInt(d.rate_limit_day, 10) || 0) : 100,
                    keepDataOnUninstall: !!d.keep_data_on_uninstall,
                    allowContributors: !!d.allow_contributors,
                    defaultTone: d.default_tone || 'persuasive',
                    defaultLanguage: d.default_language || 'auto',
                    writing: fromWriting(res.writing),
                };
                setForm(next);
                setSavedForm(next);
                setTogetherKey(d.together_key || '');
                setSavedTogetherKey(d.together_key || '');
                // Before setLoaded: React 17 (WordPress 6.0/6.1) does not batch updates made in a
                // promise callback, and ProviderConnection mounts as soon as `loaded` is set.
                setConnection(res.connection || null);
                if (res.seo_plugins) {
                    setSeoPlugins(res.seo_plugins);
                }
                setLoaded(d);
            })
            .catch((e) => setLoadError(apiErrorMessage(e, __('Could not load the settings.', 'wacdmg-ai-content-assistant'))));
        callWpApi('/get-usage', 'GET').then((res) => { if (res && res.success) setUsage(res.data); }).catch(() => {});
        return () => window.removeEventListener('hashchange', onHash);
    }, []);

    const go = (id) => {
        setSection(id);
        setMessage(null);
        if (window.history && window.history.replaceState) {
            window.history.replaceState(null, '', `#${id}`);
        }
        if (headingRef.current) {
            headingRef.current.focus();
        }
    };

    const set = (key, value) => {
        setForm((prev) => ({ ...prev, [key]: value }));
        setMessage(null);
    };
    const setWriting = (key, value) => {
        setForm((prev) => ({ ...prev, writing: { ...prev.writing, [key]: value } }));
        setMessage(null);
    };

    const resetWriting = async () => {
        setConfirmWritingReset(false);
        try {
            const res = await callWpApi('/reset-writing-preferences', 'POST');
            const writing = fromWriting(res && res.data ? res.data.writing : null);
            setForm((prev) => ({ ...prev, writing }));
            setSavedForm((prev) => (prev ? { ...prev, writing } : prev));
            setMessage({ tone: 'success', text: __('Writing preferences were reset to their defaults. Tone and language were not changed.', 'wacdmg-ai-content-assistant') });
        } catch (error) {
            setMessage({ tone: 'error', text: apiErrorMessage(error, __('The writing preferences were not reset.', 'wacdmg-ai-content-assistant')) });
        }
    };

    const formDirty = savedForm && JSON.stringify(form) !== JSON.stringify(savedForm);
    // Untested provider/key/model edits are never saved by "Save changes"; say so instead of dropping them silently.
    const [providerDirty, setProviderDirty] = useState(false);

    const saveChanges = async () => {
        if (saving || !loaded) {
            return;
        }
        setSaving(true);
        setMessage(null);
        try {
            // Provider, model and keys are never changed by this save (the server keeps the stored ones).
            const response = await callWpApi('/save-settings', 'POST', {
                formData: { ...form, provider: loaded.provider || '', model: loaded.model || '' },
            });
            if (response.success) {
                setSavedForm(form);
                if (response.data && response.data.connection) {
                    setConnection(response.data.connection);
                }
                setMessage(providerDirty
                    ? { tone: 'warning', text: __('Settings saved. Your AI provider changes were not saved: use “Save & test connection” in AI Provider to save them.', 'wacdmg-ai-content-assistant') }
                    : { tone: 'success', text: __('Settings saved.', 'wacdmg-ai-content-assistant') });
            } else {
                setMessage({ tone: 'error', text: (response.data && response.data.message) || __('The settings were not saved.', 'wacdmg-ai-content-assistant') });
            }
        } catch (error) {
            setMessage({ tone: 'error', text: apiErrorMessage(error, __('The settings were not saved.', 'wacdmg-ai-content-assistant')) });
        }
        setSaving(false);
    };

    const testTogether = async () => {
        if (togetherTesting) {
            return;
        }
        if (!togetherKey.trim()) {
            setTogetherResult({ success: false, message: __('Enter your Together.ai API key first. Nothing was saved.', 'wacdmg-ai-content-assistant') });
            return;
        }
        const tested = togetherKey;
        setTogetherTesting(true);
        setTogetherResult(null);
        try {
            const response = await callWpApi('/save-and-test', 'POST', { target: 'together', formData: { togetherKey: tested } });
            const d = (response && response.data) || {};
            if (response.success) {
                setSavedTogetherKey(tested);
            }
            setTogetherResult({ success: !!response.success, details: d.details || '', message: d.message || (response.success ? __('Saved.', 'wacdmg-ai-content-assistant') : __('Connection failed. Nothing was saved.', 'wacdmg-ai-content-assistant')) });
        } catch (error) {
            setTogetherResult({ success: false, message: apiErrorMessage(error, __('The request failed. Nothing was saved.', 'wacdmg-ai-content-assistant')) });
        }
        setTogetherTesting(false);
    };

    const removeTogetherKey = async () => {
        setConfirmTogetherRemove(false);
        try {
            const response = await callWpApi('/remove-provider-key', 'POST', { provider: 'together' });
            setTogetherKey('');
            setSavedTogetherKey('');
            setTogetherResult({ success: true, message: (response.data && response.data.message) || __('Key removed.', 'wacdmg-ai-content-assistant') });
        } catch (error) {
            setTogetherResult({ success: false, message: apiErrorMessage(error, __('Could not remove the key.', 'wacdmg-ai-content-assistant')) });
        }
    };

    const refreshImageModels = async () => {
        const prov = form.imageProvider === 'together' ? 'together_image' : 'openai_image';
        setLoadingImageModels(true);
        try {
            const res = await callWpApi('/fetch-models', 'POST', { provider: prov, api_key: prov === 'together_image' ? togetherKey : '' });
            if (res && res.success && Array.isArray(res.models) && res.models.length) {
                setImageModels((prev) => ({ ...prev, [prov]: res.models.map((m) => ({ value: m.value, label: m.label || m.value })) }));
            }
        } catch (e) {
            // Built-in list stays.
        }
        setLoadingImageModels(false);
    };

    const resetUsage = async () => {
        setConfirmReset(false);
        try {
            await callWpApi('/reset-usage', 'POST');
            setUsage({});
            setMessage({ tone: 'success', text: __('Usage statistics were reset.', 'wacdmg-ai-content-assistant') });
        } catch (error) {
            setMessage({ tone: 'error', text: apiErrorMessage(error, __('Could not reset the usage statistics.', 'wacdmg-ai-content-assistant')) });
        }
    };

    const sections = SECTIONS();
    const current = sections.find((s) => s.id === section) || sections[0];
    const urls = cfg().urls || {};
    const todayTotal = usage && usage.daily && usage.today_date && usage.daily[usage.today_date]
        ? Object.values(usage.daily[usage.today_date]).reduce((a, b) => a + b, 0) : 0;

    const saveBar = (
        <div className="wacdmg-settings-actions">
            <button type="button" className="button button-primary" onClick={saveChanges} disabled={saving || !formDirty} data-action="save-settings">
                {saving ? __('Saving…', 'wacdmg-ai-content-assistant') : __('Save changes', 'wacdmg-ai-content-assistant')}
            </button>
            {!formDirty && !message && <span className="wacdmg-muted">{__('No unsaved changes.', 'wacdmg-ai-content-assistant')}</span>}
            {formDirty && <span className="wacdmg-muted">{__('You have unsaved changes.', 'wacdmg-ai-content-assistant')}</span>}
        </div>
    );

    const imageModelOptions = form.imageProvider === 'together'
        ? withSaved(imageModels.together_image || togetherImageModels, form.togetherImageModel)
        : withSaved(imageModels.openai_image || openaiImageModels, form.imageModel);

    const renderSection = () => {
        if (!loaded) {
            return loadError ? <Notice tone="error"><p>{loadError}</p></Notice> : <Loading text={__('Loading settings…', 'wacdmg-ai-content-assistant')} />;
        }
        switch (section) {
            case 'provider':
                // Rendered below and kept mounted, so a typed but untested key survives switching sections.
                return null;
            case 'image':
                return (
                    <>
                        <p className="wacdmg-panel-intro">
                            {__('Used by the Image Generator and the image tools in the editors. Images are billed per image by the provider.', 'wacdmg-ai-content-assistant')}
                            {' '}<a href={urls.imageGenerator}>{__('Open the Image Generator', 'wacdmg-ai-content-assistant')}</a>
                        </p>
                        <fieldset className="wacdmg-fieldset">
                            <legend>{__('Image provider', 'wacdmg-ai-content-assistant')}</legend>
                            {getImageProviders().map((ip) => (
                                <label key={ip.value} className="wacdmg-check">
                                    <input type="radio" name={`${uid}-image-provider`} value={ip.value} checked={form.imageProvider === ip.value} onChange={() => set('imageProvider', ip.value)} />
                                    <span>{ip.label}</span>
                                </label>
                            ))}
                        </fieldset>
                        {form.imageProvider === 'together' && (
                            <div className="wacdmg-field">
                                <label htmlFor={`${uid}-together`}>{__('Together.ai API key', 'wacdmg-ai-content-assistant')}</label>
                                <div className="wacdmg-input-group">
                                    <input id={`${uid}-together`} type={showTogetherKey ? 'text' : 'password'} dir="ltr" className="wacdmg-control wacdmg-ltr-input" value={togetherKey} autoComplete="off" spellCheck={false} onChange={(e) => { setTogetherKey(e.target.value); setTogetherResult(null); }} />
                                    <button type="button" className="button" onClick={() => setShowTogetherKey(!showTogetherKey)} aria-pressed={showTogetherKey}>
                                        {showTogetherKey ? __('Hide', 'wacdmg-ai-content-assistant') : __('Show', 'wacdmg-ai-content-assistant')}
                                    </button>
                                    <button type="button" className="button" onClick={testTogether} disabled={togetherTesting}>
                                        {togetherTesting ? __('Testing…', 'wacdmg-ai-content-assistant') : __('Save & test key', 'wacdmg-ai-content-assistant')}
                                    </button>
                                </div>
                                <p className="wacdmg-help">
                                    <a href="https://api.together.ai/settings/api-keys" target="_blank" rel="noopener noreferrer">{__('Get an API key from Together.ai', 'wacdmg-ai-content-assistant')}<span className="wacdmg-sr-only">{__('(opens in a new tab)', 'wacdmg-ai-content-assistant')}</span></a>
                                    {' · '}{__('The key is saved only if its test succeeds.', 'wacdmg-ai-content-assistant')}
                                    {savedTogetherKey && !confirmTogetherRemove && (
                                        <> {' · '}<button type="button" className="wacdmg-link-button is-destructive" onClick={() => setConfirmTogetherRemove(true)}>{__('Remove key', 'wacdmg-ai-content-assistant')}</button></>
                                    )}
                                </p>
                                {confirmTogetherRemove && (
                                    <InlineConfirm
                                        message={__('Remove the saved Together.ai key? Image generation with FLUX stops until you save a working key again.', 'wacdmg-ai-content-assistant')}
                                        confirmLabel={__('Remove key', 'wacdmg-ai-content-assistant')}
                                        destructive
                                        onConfirm={removeTogetherKey}
                                        onCancel={() => setConfirmTogetherRemove(false)}
                                    />
                                )}
                                {togetherResult && <Notice tone={togetherResult.success ? 'success' : 'error'}><p>{togetherResult.message}</p>{!togetherResult.success && <ErrorDetails details={togetherResult.details} />}</Notice>}
                            </div>
                        )}
                        <div className="wacdmg-field">
                            <label htmlFor={`${uid}-image-model`}>{__('Image model', 'wacdmg-ai-content-assistant')}</label>
                            <div className="wacdmg-input-group">
                                <select
                                    id={`${uid}-image-model`}
                                    className="wacdmg-control wacdmg-ltr-input"
                                    value={form.imageProvider === 'together' ? form.togetherImageModel : form.imageModel}
                                    onChange={(e) => set(form.imageProvider === 'together' ? 'togetherImageModel' : 'imageModel', e.target.value)}
                                >
                                    {imageModelOptions.map((m) => (
                                        <option key={m.value} value={m.value}>
                                            {m.recommended ? sprintf(/* translators: %s: model name. */ __('%s (recommended)', 'wacdmg-ai-content-assistant'), m.label) : m.label}
                                        </option>
                                    ))}
                                </select>
                                <button type="button" className="button" onClick={refreshImageModels} disabled={loadingImageModels}>
                                    {loadingImageModels ? __('Loading…', 'wacdmg-ai-content-assistant') : __('Refresh models', 'wacdmg-ai-content-assistant')}
                                </button>
                            </div>
                            {(form.imageProvider === 'together'
                                ? isRetired(imageModels.together_image, form.togetherImageModel)
                                : isRetired(imageModels.openai_image, form.imageModel)) && (
                                <Notice tone="warning"><p>{__('The selected model is not in the provider’s current list and may have been retired. Choose another model and save.', 'wacdmg-ai-content-assistant')}</p></Notice>
                            )}
                        </div>
                        <div className="wacdmg-grid-2">
                            <div className="wacdmg-field">
                                <label htmlFor={`${uid}-size`}>{__('Default size', 'wacdmg-ai-content-assistant')}</label>
                                <select id={`${uid}-size`} className="wacdmg-control" value={form.imageSize} onChange={(e) => set('imageSize', e.target.value)}>
                                    {getImageSizes().map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                </select>
                            </div>
                            {form.imageProvider === 'openai' && (
                                <div className="wacdmg-field">
                                    <label htmlFor={`${uid}-quality`}>{__('Default quality', 'wacdmg-ai-content-assistant')}</label>
                                    <select id={`${uid}-quality`} className="wacdmg-control" value={form.imageQuality} onChange={(e) => set('imageQuality', e.target.value)}>
                                        {getImageQualities().map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
                                    </select>
                                </div>
                            )}
                        </div>
                        {saveBar}
                    </>
                );
            case 'writing': {
                const site = cfg().siteLanguage || 'English';
                const w = form.writing || WRITING_DEFAULTS;
                const counter = (key) => sprintf(/* translators: 1: characters used, 2: maximum characters. */ __('%1$d / %2$d', 'wacdmg-ai-content-assistant'), Array.from(w[key] || '').length, WRITING_MAX[key]);
                const writingChanged = Object.keys(WRITING_DEFAULTS).some((k) => (w[k] || '') !== '');
                return (
                    <>
                        <p className="wacdmg-panel-intro">{__('Defaults for every editor. You can still change the tone and language for a single generation; that does not change these defaults.', 'wacdmg-ai-content-assistant')}</p>
                        <div className="wacdmg-grid-2">
                            <div className="wacdmg-field">
                                <label htmlFor={`${uid}-tone`}>{__('Default tone', 'wacdmg-ai-content-assistant')}</label>
                                <select id={`${uid}-tone`} className="wacdmg-control" value={form.defaultTone} onChange={(e) => set('defaultTone', e.target.value)}>
                                    {getToneOptions().map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                                </select>
                            </div>
                            <div className="wacdmg-field">
                                <label htmlFor={`${uid}-length`}>{__('Description length', 'wacdmg-ai-content-assistant')}</label>
                                <select id={`${uid}-length`} className="wacdmg-control" value={w.length} onChange={(e) => setWriting('length', e.target.value)}>
                                    <option value="">{__('Default (medium)', 'wacdmg-ai-content-assistant')}</option>
                                    <option value="short">{__('Short (about 60–100 words)', 'wacdmg-ai-content-assistant')}</option>
                                    <option value="medium">{__('Medium (about 120–200 words)', 'wacdmg-ai-content-assistant')}</option>
                                    <option value="long">{__('Long (about 250–400 words)', 'wacdmg-ai-content-assistant')}</option>
                                </select>
                            </div>
                        </div>
                        <div className="wacdmg-field">
                            <label htmlFor={`${uid}-language`}>{__('AI output language', 'wacdmg-ai-content-assistant')}</label>
                            <select id={`${uid}-language`} className="wacdmg-control" value={form.defaultLanguage} onChange={(e) => set('defaultLanguage', e.target.value)} aria-describedby={`${uid}-language-help`}>
                                <option value="auto">{__('Automatic (recommended)', 'wacdmg-ai-content-assistant')}</option>
                                {getLanguageOptions().map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                            </select>
                            <p className="wacdmg-help" id={`${uid}-language-help`}>
                                {sprintf(/* translators: %s: site language name. */ __('Automatic writes in the language of the item being edited when Polylang or WPML knows it, otherwise in the site language (%s). The admin interface language is not used. Translations keep the meaning of the original text.', 'wacdmg-ai-content-assistant'), site)}
                            </p>
                        </div>
                        <div className="wacdmg-field">
                            <label htmlFor={`${uid}-audience`}>{__('Audience', 'wacdmg-ai-content-assistant')} <span className="wacdmg-count">{counter('audience')}</span></label>
                            <input id={`${uid}-audience`} type="text" className="wacdmg-control" dir="auto" maxLength={WRITING_MAX.audience} value={w.audience} placeholder={__('For example: home cooks who want durable kitchen tools', 'wacdmg-ai-content-assistant')} onChange={(e) => setWriting('audience', e.target.value)} />
                        </div>
                        <details className="wacdmg-disclosure" id={`${uid}-advanced`} open={!!(w.brand_name || w.brand_voice || w.avoid || w.instructions)}>
                            <summary>{__('Brand voice and advanced options', 'wacdmg-ai-content-assistant')}</summary>
                            <div className="wacdmg-field">
                                <label htmlFor={`${uid}-brand`}>{__('Store or brand name', 'wacdmg-ai-content-assistant')} <span className="wacdmg-count">{counter('brand_name')}</span></label>
                                <input id={`${uid}-brand`} type="text" className="wacdmg-control" dir="auto" maxLength={WRITING_MAX.brand_name} value={w.brand_name} onChange={(e) => setWriting('brand_name', e.target.value)} />
                            </div>
                            <div className="wacdmg-field">
                                <label htmlFor={`${uid}-voice`}>{__('Brand voice', 'wacdmg-ai-content-assistant')} <span className="wacdmg-count">{counter('brand_voice')}</span></label>
                                <textarea id={`${uid}-voice`} className="wacdmg-control" dir="auto" rows={3} maxLength={WRITING_MAX.brand_voice} value={w.brand_voice} placeholder={__('For example: warm and plain-spoken; short sentences; no slang', 'wacdmg-ai-content-assistant')} onChange={(e) => setWriting('brand_voice', e.target.value)} />
                            </div>
                            <div className="wacdmg-field">
                                <label htmlFor={`${uid}-avoid`}>{__('Words and phrases to avoid', 'wacdmg-ai-content-assistant')} <span className="wacdmg-count">{counter('avoid')}</span></label>
                                <input id={`${uid}-avoid`} type="text" className="wacdmg-control" dir="auto" maxLength={WRITING_MAX.avoid} value={w.avoid} placeholder={__('Separate with commas, for example: cheap, best ever', 'wacdmg-ai-content-assistant')} onChange={(e) => setWriting('avoid', e.target.value)} />
                            </div>
                            <div className="wacdmg-field">
                                <label htmlFor={`${uid}-instructions`}>{__('Extra instructions', 'wacdmg-ai-content-assistant')} <span className="wacdmg-count">{counter('instructions')}</span></label>
                                <textarea id={`${uid}-instructions`} className="wacdmg-control" dir="auto" rows={3} maxLength={WRITING_MAX.instructions} value={w.instructions} onChange={(e) => setWriting('instructions', e.target.value)} />
                            </div>
                            <p className="wacdmg-help">{__('These are guidance for style only. They never override accuracy: the AI is told to use only the product details and to leave out anything that is not stated. Titles and SEO use only the store name, the audience and the words to avoid; tags, categories, brands and attributes use none of these.', 'wacdmg-ai-content-assistant')}</p>
                        </details>
                        <details className="wacdmg-disclosure">
                            <summary>{__('What is sent to your AI provider', 'wacdmg-ai-content-assistant')}</summary>
                            <p>{__('For each generation, only what the task needs:', 'wacdmg-ai-content-assistant')}</p>
                            <ul className="wacdmg-list">
                                <li>{__('The product or post name, type, categories, tags and brand.', 'wacdmg-ai-content-assistant')}</li>
                                <li>{__('Visible product attributes, variation options (for a variation, only its own values), weight and dimensions.', 'wacdmg-ai-content-assistant')}</li>
                                <li>{__('The current description or short description, shortened when long, and any unsaved text you are editing.', 'wacdmg-ai-content-assistant')}</li>
                                <li>{__('The tone, the output language and the writing preferences above.', 'wacdmg-ai-content-assistant')}</li>
                            </ul>
                            <p>{__('Never sent by default: prices, SKUs, stock, purchase notes, customer or order data, hidden attributes, private custom fields and API keys of other services. Images are sent only when you generate alt text from an image.', 'wacdmg-ai-content-assistant')}</p>
                        </details>
                        <p className="wacdmg-help">
                            <a href={urls.templates}>{__('Manage prompt templates', 'wacdmg-ai-content-assistant')}</a>
                        </p>
                        {saveBar}
                        {writingChanged && (
                            !confirmWritingReset ? (
                                <button type="button" className="wacdmg-link-button" onClick={() => setConfirmWritingReset(true)} data-action="reset-writing">
                                    {__('Reset writing preferences to defaults', 'wacdmg-ai-content-assistant')}
                                </button>
                            ) : (
                                <InlineConfirm
                                    message={__('Clear the audience, length, brand voice and the other options above? Tone and language are not changed.', 'wacdmg-ai-content-assistant')}
                                    confirmLabel={__('Reset preferences', 'wacdmg-ai-content-assistant')}
                                    onConfirm={resetWriting}
                                    onCancel={() => setConfirmWritingReset(false)}
                                />
                            )
                        )}
                    </>
                );
            }
            case 'seo':
                return (
                    <>
                        <p className="wacdmg-panel-intro">{__('Where reviewed SEO titles, meta descriptions and focus keywords are saved.', 'wacdmg-ai-content-assistant')}</p>
                        <div className="wacdmg-field">
                            <span className="wacdmg-label">{__('Detected SEO plugins', 'wacdmg-ai-content-assistant')}</span>
                            {seoPlugins.length
                                ? <p>{seoPlugins.map((p) => SEO_NAMES[p] || p).join(', ')}</p>
                                : <p className="wacdmg-muted">{__('None. SEO values are saved as standard post meta.', 'wacdmg-ai-content-assistant')}</p>}
                        </div>
                        <div className="wacdmg-field">
                            <label htmlFor={`${uid}-seo`}>{__('Save SEO values to', 'wacdmg-ai-content-assistant')}</label>
                            <select id={`${uid}-seo`} className="wacdmg-control" value={form.seoIntegration} onChange={(e) => set('seoIntegration', e.target.value)}>
                                <option value="auto">{__('Detected SEO plugin (recommended)', 'wacdmg-ai-content-assistant')}</option>
                                <option value="yoast">Yoast SEO</option>
                                <option value="rankmath">Rank Math</option>
                                <option value="aioseo">All in One SEO</option>
                                <option value="seopress">SEOPress</option>
                                <option value="generic">{__('Standard post meta', 'wacdmg-ai-content-assistant')}</option>
                            </select>
                        </div>
                        <label className="wacdmg-check">
                            <input type="checkbox" checked={form.autoSeoOnPublish} onChange={(e) => set('autoSeoOnPublish', e.target.checked)} aria-describedby={`${uid}-autoseo-help`} />
                            <span>{__('Generate missing SEO meta when content is published', 'wacdmg-ai-content-assistant')}</span>
                        </label>
                        <p className="wacdmg-help" id={`${uid}-autoseo-help`}>
                            {__('Runs in the background after publishing, only when the SEO title and description are empty and the publishing user may use AI. One request per item; it counts toward the daily limit.', 'wacdmg-ai-content-assistant')}
                        </p>
                        {saveBar}
                    </>
                );
            case 'usage':
                return (
                    <>
                        <p className="wacdmg-panel-intro">{__('A daily cap on AI requests from this site, to keep provider costs predictable.', 'wacdmg-ai-content-assistant')}</p>
                        <dl className="wacdmg-facts">
                            <div><dt>{__('Today', 'wacdmg-ai-content-assistant')}</dt><dd>{formatNumber(todayTotal)}</dd></div>
                            <div><dt>{__('All time', 'wacdmg-ai-content-assistant')}</dt><dd>{formatNumber((usage && usage.total) || 0)}</dd></div>
                        </dl>
                        <p className="wacdmg-help"><a href={urls.usageLog}>{__('View the usage log', 'wacdmg-ai-content-assistant')}</a></p>
                        <hr className="wacdmg-divider" />
                        <div className="wacdmg-field">
                            <label htmlFor={`${uid}-limit`}>{__('Daily request limit', 'wacdmg-ai-content-assistant')}</label>
                            <input
                                id={`${uid}-limit`}
                                type="number"
                                min="0"
                                max="10000"
                                className="small-text"
                                value={form.rateLimitDay}
                                aria-describedby={`${uid}-limit-help`}
                                onChange={(e) => {
                                    const n = parseInt(e.target.value, 10);
                                    set('rateLimitDay', Number.isNaN(n) ? 0 : Math.min(10000, Math.max(0, n)));
                                }}
                            />
                            <p className="wacdmg-help" id={`${uid}-limit-help`}>{__('Requests per day for the whole site. 0 means no limit.', 'wacdmg-ai-content-assistant')}</p>
                        </div>
                        <label className="wacdmg-check">
                            <input type="checkbox" id="wacdmg-allow-contributors" checked={form.allowContributors} onChange={(e) => set('allowContributors', e.target.checked)} aria-describedby={`${uid}-contrib-help`} />
                            <span>{__('Allow Contributors to use AI', 'wacdmg-ai-content-assistant')}</span>
                        </label>
                        <p className="wacdmg-help" id={`${uid}-contrib-help`}>
                            {__('Allow Contributors to generate AI content using this site’s configured AI provider and usage allowance.', 'wacdmg-ai-content-assistant')}
                        </p>
                        {saveBar}
                        <hr className="wacdmg-divider" />
                        {!confirmReset ? (
                            <button type="button" className="wacdmg-link-button is-destructive" onClick={() => setConfirmReset(true)}>
                                {__('Reset usage statistics', 'wacdmg-ai-content-assistant')}
                            </button>
                        ) : (
                            <InlineConfirm
                                message={__('Reset all usage statistics? This also resets today’s count toward the daily limit. It cannot be undone.', 'wacdmg-ai-content-assistant')}
                                confirmLabel={__('Reset statistics', 'wacdmg-ai-content-assistant')}
                                destructive
                                onConfirm={resetUsage}
                                onCancel={() => setConfirmReset(false)}
                            />
                        )}
                    </>
                );
            case 'advanced':
            default:
                return (
                    <>
                        <label className="wacdmg-check">
                            <input type="checkbox" checked={form.keepDataOnUninstall} onChange={(e) => set('keepDataOnUninstall', e.target.checked)} aria-describedby={`${uid}-keep-help`} />
                            <span>{__('Keep settings and custom templates when the plugin is deleted', 'wacdmg-ai-content-assistant')}</span>
                        </label>
                        <p className="wacdmg-help" id={`${uid}-keep-help`}>
                            {__('API keys and the usage log are always removed when the plugin is deleted. Content and SEO values written to your posts and products are never removed.', 'wacdmg-ai-content-assistant')}
                        </p>
                        {saveBar}
                    </>
                );
        }
    };

    return (
        <div className="wacdmg-settings">
            <nav aria-label={__('Settings sections', 'wacdmg-ai-content-assistant')}>
                <div className="wacdmg-subnav-select">
                    <label htmlFor={`${uid}-section`}>{__('Section', 'wacdmg-ai-content-assistant')}</label>
                    <select id={`${uid}-section`} className="wacdmg-control" value={section} onChange={(e) => go(e.target.value)}>
                        {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                </div>
                <ul className="wacdmg-subnav">
                    {sections.map((s) => (
                        <li key={s.id}>
                            <button type="button" aria-current={section === s.id ? 'true' : undefined} onClick={() => go(s.id)} data-section={s.id}>
                                {s.label}
                            </button>
                        </li>
                    ))}
                </ul>
            </nav>
            <section className="wacdmg-panel" aria-labelledby={`${uid}-heading`}>
                <h2 id={`${uid}-heading`} tabIndex={-1} ref={headingRef}>
                    {current.label}
                </h2>
                {message && <Notice tone={message.tone}><p>{message.text}</p></Notice>}
                {renderSection()}
                {loaded && (
                    <div hidden={section !== 'provider'}>
                        <p className="wacdmg-panel-intro">{__('The provider and model used for all text generation. You pay the provider directly for what you use.', 'wacdmg-ai-content-assistant')}</p>
                        <ProviderConnection settings={loaded} connection={connection} headingId={`${uid}-heading`} onConnected={(c) => setConnection(c)} onDirtyChange={setProviderDirty} />
                    </div>
                )}
            </section>
        </div>
    );
};

export default Settings;
