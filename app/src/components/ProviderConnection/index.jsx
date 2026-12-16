import React, { useEffect, useRef, useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { callWpApi, apiErrorMessage } from '../../utils/callWpApi';
import { providerMeta, PROVIDERS } from '../../utils/variables';
import { Status, Notice, InlineConfirm, Spinner, useUid, formatDateTime, ErrorDetails } from '../../ui';

/**
 * Keep the saved model selectable even when it is missing from the list, so the dropdown
 * never silently shows a different model than the one saved.
 */
export const withSaved = (list, saved) => {
    if (!saved || list.some((m) => m.value === saved)) {
        return list;
    }
    return [{ value: saved, label: sprintf(/* translators: %s: model ID. */ __('%s (saved)', 'wacdmg-ai-content-assistant'), saved) }, ...list];
};

/** True when the provider's live list loaded and does not include the saved model. */
export const isRetired = (liveList, saved) => Array.isArray(liveList) && liveList.length > 0 && !!saved && !liveList.some((m) => m.value === saved);

const DEFAULT_MODELS = {
    chatgpt: 'gpt-5.4-mini',
    groq: 'openai/gpt-oss-120b',
    gemini: 'gemini-3.8-flash',
    claude: 'claude-sonnet-5-5',
    mistral: 'mistral-large-latest',
    openrouter: 'openrouter/auto',
};

const keysFromSettings = (d) => ({
    chatgpt: d.chatgpt_key || d.apiKey || '',
    groq: d.groq_key || '',
    gemini: d.gemini_key || '',
    claude: d.claude_key || '',
    mistral: d.mistral_key || '',
    openrouter: d.openrouter_key || '',
});

/** Recovery hint for a classified connection error code. */
const recoveryHint = (code, providerLabel) => {
    switch (code) {
        case 'invalid_key':
        case 'missing_key':
            return sprintf(/* translators: %s: provider name. */ __('Check that you copied the whole key from your %s account, without spaces.', 'wacdmg-ai-content-assistant'), providerLabel);
        case 'insufficient_credits':
            return sprintf(/* translators: %s: provider name. */ __('Add credit or a payment method in your %s account, then test again.', 'wacdmg-ai-content-assistant'), providerLabel);
        case 'model_unavailable':
            return __('Choose another model, then test again.', 'wacdmg-ai-content-assistant');
        case 'rate_limited':
            return __('The provider is limiting requests. Wait a minute, then test again.', 'wacdmg-ai-content-assistant');
        case 'access_denied':
            return sprintf(/* translators: %s: provider name. */ __('The key works but cannot use this model or feature. Check the key\'s permissions or project in your %s account, or choose another model.', 'wacdmg-ai-content-assistant'), providerLabel);
        case 'provider_unavailable':
            return __('The provider is temporarily unavailable. Try again in a few minutes.', 'wacdmg-ai-content-assistant');
        case 'timeout':
        case 'network':
            return __('Your server could not reach the provider. Try again; if it keeps failing, ask your host whether outgoing connections are blocked.', 'wacdmg-ai-content-assistant');
        default:
            return '';
    }
};

/**
 * Provider, API key and model, saved only by a successful "Save & test connection".
 *
 * Used by the Overview setup and by Settings → AI Provider. It always sends
 * scope=connection, so no other setting is changed. A failed test keeps the stored
 * configuration exactly as it was. Saved keys reach the browser masked only.
 *
 * Props:
 * - settings: get-settings data (masked), or null while loading.
 * - connection: connection state from the server.
 * - onConnected(connection): called after a successful test.
 * - onDirtyChange(bool): called when the provider, key or model differs from the saved values.
 * - compact: onboarding layout (fewer controls, no Remove key).
 */
const ProviderConnection = ({ settings, connection: initialConnection, onConnected, onDirtyChange, compact = false, headingId }) => {
    const uid = useUid('wacdmg-conn');
    const d = settings || {};
    const [provider, setProvider] = useState(d.provider || 'chatgpt');
    const [keys, setKeys] = useState(keysFromSettings(d));
    const [models, setModels] = useState(() => {
        const saved = (d.provider_models && typeof d.provider_models === 'object') ? d.provider_models : {};
        return { ...DEFAULT_MODELS, ...saved, ...(d.model && d.provider ? { [d.provider]: d.model } : {}) };
    });
    const [saved, setSaved] = useState(() => ({ provider: d.provider || '', models: { ...DEFAULT_MODELS, ...(d.provider_models || {}), ...(d.model && d.provider ? { [d.provider]: d.model } : {}) }, keys: keysFromSettings(d) }));
    const [connection, setConnection] = useState(initialConnection || null);
    const [liveModels, setLiveModels] = useState({});
    const [loadingModels, setLoadingModels] = useState(false);
    const [showKey, setShowKey] = useState(false);
    const [testing, setTesting] = useState(false);
    const [result, setResult] = useState(null);
    const [confirmRemove, setConfirmRemove] = useState(false);
    const seq = useRef(0);

    const meta = providerMeta[provider] || providerMeta.chatgpt;
    const key = keys[provider] || '';
    const model = models[provider] || DEFAULT_MODELS[provider];
    const hasSavedKey = !!(saved.keys[provider]);

    const dirty = saved.provider !== provider
        || (saved.models[provider] || '') !== (model || '')
        || (saved.keys[provider] || '') !== key;
    useEffect(() => {
        if (onDirtyChange) {
            onDirtyChange(!!dirty);
        }
    }, [dirty]);

    const loadModels = async (prov = provider) => {
        // Only with a key (a request without one can only fail); OpenRouter lists models without a key.
        if (!keys[prov] && prov !== 'openrouter') {
            return;
        }
        setLoadingModels(true);
        try {
            const res = await callWpApi('/fetch-models', 'POST', { provider: prov, api_key: keys[prov] || '' });
            if (res && res.success && Array.isArray(res.models) && res.models.length) {
                setLiveModels((prev) => ({ ...prev, [prov]: res.models.map((m) => ({ value: m.value, label: m.label || m.value })) }));
            }
        } catch (e) {
            // The built-in list stays available.
        }
        setLoadingModels(false);
    };

    // Follow the parent's connection state when it arrives or changes after mount.
    useEffect(() => {
        if (initialConnection) {
            setConnection(initialConnection);
        }
    }, [initialConnection]);

    // Load live models only for a configuration that already passed a test (no request otherwise), once.
    const modelsRequested = useRef(false);
    useEffect(() => {
        if (!modelsRequested.current && !compact && initialConnection && initialConnection.status === 'connected' && initialConnection.provider) {
            modelsRequested.current = true;
            loadModels(initialConnection.provider);
        }
    }, [initialConnection]);

    const status = () => {
        if (result && !result.success) {
            return { tone: 'error', text: __('Connection failed', 'wacdmg-ai-content-assistant') };
        }
        if (dirty && (key || saved.provider)) {
            return { tone: 'warning', text: __('Changed: not tested yet', 'wacdmg-ai-content-assistant') };
        }
        if (!connection || connection.status === 'not_configured') {
            return { tone: 'neutral', text: __('Not connected', 'wacdmg-ai-content-assistant') };
        }
        if (connection.status === 'connected') {
            return { tone: 'success', text: __('Connected', 'wacdmg-ai-content-assistant') };
        }
        return { tone: 'warning', text: __('Saved, not tested', 'wacdmg-ai-content-assistant') };
    };

    const saveAndTest = async () => {
        if (testing) {
            return;
        }
        if (!key.trim()) {
            setResult({ success: false, code: 'missing_key', message: sprintf(/* translators: %s: provider name. */ __('Enter your %s API key first. Nothing was saved.', 'wacdmg-ai-content-assistant'), meta.label) });
            return;
        }
        const run = ++seq.current;
        const tested = { provider, model, key };
        setTesting(true);
        setResult(null);
        const formData = {
            provider,
            model,
            chatgptKey: keys.chatgpt,
            groqKey: keys.groq,
            geminiKey: keys.gemini,
            claudeKey: keys.claude,
            mistralKey: keys.mistral,
            openrouterKey: keys.openrouter,
        };
        try {
            const response = await callWpApi('/save-and-test', 'POST', { scope: 'connection', formData });
            if (run !== seq.current) {
                return;
            }
            const data = (response && response.data) || {};
            if (data.connection) {
                setConnection(data.connection);
            }
            if (response.success) {
                setSaved((prev) => ({
                    provider: tested.provider,
                    models: { ...prev.models, [tested.provider]: tested.model },
                    keys: { ...prev.keys, [tested.provider]: tested.key },
                }));
                setResult({ success: true, message: data.message || __('Saved and connected.', 'wacdmg-ai-content-assistant') });
                if (Array.isArray(data.models) && data.models.length) {
                    setLiveModels((prev) => ({ ...prev, [tested.provider]: data.models.map((m) => ({ value: m.value, label: m.label || m.value })) }));
                }
                if (onConnected) {
                    onConnected(data.connection || null);
                }
            } else {
                setResult({ success: false, code: data.error_code || '', details: data.details || '', message: data.message || __('Connection failed. Nothing was saved.', 'wacdmg-ai-content-assistant') });
            }
        } catch (error) {
            if (run === seq.current) {
                setResult({ success: false, code: (error && error.code) || '', details: (error && error.details) || '', message: apiErrorMessage(error, __('The request failed. Nothing was saved.', 'wacdmg-ai-content-assistant')) });
            }
        } finally {
            if (run === seq.current) {
                setTesting(false);
            }
        }
    };

    const removeKey = async () => {
        setConfirmRemove(false);
        try {
            const response = await callWpApi('/remove-provider-key', 'POST', { provider });
            const data = (response && response.data) || {};
            if (data.connection) {
                setConnection(data.connection);
            }
            setKeys((prev) => ({ ...prev, [provider]: '' }));
            setSaved((prev) => ({ ...prev, keys: { ...prev.keys, [provider]: '' } }));
            setResult({ success: true, message: data.message || __('Key removed.', 'wacdmg-ai-content-assistant') });
        } catch (error) {
            setResult({ success: false, message: apiErrorMessage(error, __('Could not remove the key.', 'wacdmg-ai-content-assistant')) });
        }
    };

    const modelOptions = withSaved(liveModels[provider] || meta.models, model);
    const st = status();
    const hint = result && !result.success ? recoveryHint(result.code, meta.label) : '';
    const connectedAt = connection && connection.status === 'connected' && !dirty ? connection.checked_at : '';

    return (
        <div className="wacdmg-connection" aria-labelledby={headingId}>
            <div className="wacdmg-field">
                <label htmlFor={`${uid}-provider`}>{__('Provider', 'wacdmg-ai-content-assistant')}</label>
                <select
                    id={`${uid}-provider`}
                    className="wacdmg-control"
                    value={provider}
                    onChange={(e) => { setProvider(e.target.value); setResult(null); setShowKey(false); setConfirmRemove(false); }}
                >
                    {PROVIDERS.map((p) => (
                        <option key={p} value={p}>{providerMeta[p].label}</option>
                    ))}
                </select>
            </div>

            <div className="wacdmg-field">
                <label htmlFor={`${uid}-key`}>{__('API key', 'wacdmg-ai-content-assistant')}</label>
                <div className="wacdmg-input-group">
                    <input
                        id={`${uid}-key`}
                        type={showKey ? 'text' : 'password'}
                        className="wacdmg-control wacdmg-ltr-input"
                        dir="ltr"
                        value={key}
                        placeholder={meta.keyPlaceholder}
                        autoComplete="off"
                        spellCheck={false}
                        aria-describedby={`${uid}-key-help`}
                        onChange={(e) => { const v = e.target.value; setKeys((prev) => ({ ...prev, [provider]: v })); setResult(null); }}
                    />
                    <button type="button" className="button" onClick={() => setShowKey(!showKey)} aria-pressed={showKey} aria-controls={`${uid}-key`}>
                        {showKey ? __('Hide', 'wacdmg-ai-content-assistant') : __('Show', 'wacdmg-ai-content-assistant')}
                    </button>
                </div>
                <p className="wacdmg-help" id={`${uid}-key-help`}>
                    <a href={meta.docsUrl} target="_blank" rel="noopener noreferrer">
                        {sprintf(/* translators: %s: provider name. */ __('Get an API key from %s', 'wacdmg-ai-content-assistant'), meta.label)}
                        <span className="wacdmg-sr-only">{__('(opens in a new tab)', 'wacdmg-ai-content-assistant')}</span>
                    </a>
{' · '}{__('Pricing and any free usage are set by the provider.', 'wacdmg-ai-content-assistant')}
                    {hasSavedKey && <>{' · '}{__('A saved key is shown masked and never sent back to the browser.', 'wacdmg-ai-content-assistant')}</>}
                </p>
            </div>

            <div className="wacdmg-field">
                <label htmlFor={`${uid}-model`}>{__('Model', 'wacdmg-ai-content-assistant')}</label>
                <div className="wacdmg-input-group">
                    <select
                        id={`${uid}-model`}
                        className="wacdmg-control wacdmg-ltr-input"
                        value={model}
                        onChange={(e) => { const v = e.target.value; setModels((prev) => ({ ...prev, [provider]: v })); setResult(null); }}
                    >
                        {modelOptions.map((m) => (
                            <option key={m.value} value={m.value}>
                                {m.recommended
                                    ? sprintf(/* translators: %s: model name. */ __('%s (recommended)', 'wacdmg-ai-content-assistant'), m.label)
                                    : m.label}
                            </option>
                        ))}
                    </select>
                    {!compact && (key || provider === 'openrouter') && (
                        <button type="button" className="button" onClick={() => loadModels()} disabled={loadingModels}>
                            {loadingModels ? __('Loading…', 'wacdmg-ai-content-assistant') : __('Refresh models', 'wacdmg-ai-content-assistant')}
                        </button>
                    )}
                </div>
                {isRetired(liveModels[provider], model) && (
                    <Notice tone="warning">
                        <p>{sprintf(/* translators: 1: model ID, 2: provider name. */ __('"%1$s" is not in the current %2$s model list and may have been retired. Choose another model, then test the connection.', 'wacdmg-ai-content-assistant'), model, meta.label)}</p>
                    </Notice>
                )}
            </div>

            <div className="wacdmg-row">
                <button
                    type="button"
                    className="button button-primary"
                    onClick={saveAndTest}
                    disabled={testing}
                    aria-busy={testing ? 'true' : 'false'}
                    data-action="save-and-test"
                >
                    {testing ? __('Testing connection…', 'wacdmg-ai-content-assistant') : __('Save & test connection', 'wacdmg-ai-content-assistant')}
                </button>
                {testing ? <Spinner /> : <Status tone={st.tone}>{st.text}</Status>}
                {connectedAt && (
                    <span className="wacdmg-muted">
                        {sprintf(/* translators: %s: date and time of the last successful test. */ __('Last tested %s', 'wacdmg-ai-content-assistant'), formatDateTime(connectedAt))}
                    </span>
                )}
                {!compact && hasSavedKey && !confirmRemove && (
                    <button type="button" className="wacdmg-link-button is-destructive" onClick={() => setConfirmRemove(true)} disabled={testing}>
                        {__('Remove key', 'wacdmg-ai-content-assistant')}
                    </button>
                )}
            </div>
            <p className="wacdmg-help">
                {sprintf(/* translators: %s: provider name. */ __('Sends one short test request to %s, which may use a small amount of your provider credit. Settings are saved only if the test succeeds; otherwise your current configuration stays as it is.', 'wacdmg-ai-content-assistant'), meta.label)}
            </p>

            {confirmRemove && (
                <InlineConfirm
                    message={sprintf(/* translators: %s: provider name. */ __('Remove the saved %s API key? AI features that use it stop working until you save a working key again.', 'wacdmg-ai-content-assistant'), meta.label)}
                    confirmLabel={__('Remove key', 'wacdmg-ai-content-assistant')}
                    destructive
                    onConfirm={removeKey}
                    onCancel={() => setConfirmRemove(false)}
                />
            )}

            {result && (
                <Notice tone={result.success ? 'success' : 'error'}>
                    <p>{result.message}</p>
                    {hint && <p>{hint}</p>}
                    {!result.success && <ErrorDetails details={result.details} />}
                </Notice>
            )}
        </div>
    );
};

export default ProviderConnection;
