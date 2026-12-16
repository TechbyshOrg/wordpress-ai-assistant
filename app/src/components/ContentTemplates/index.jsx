import React, { useState, useEffect, useRef } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { callWpApi, apiErrorMessage } from '../../utils/callWpApi';
import { getTemplateTypes } from '../../utils/variables';
import { Notice, InlineConfirm, Loading, Menu, Spinner, useUid, copyText, formatNumber } from '../../ui';

const EMPTY_FORM = { name: '', description: '', prompt: '', type: 'product' };
const LEGACY = { PRODUCT_NAME: 'product_name', TITLE: 'title', CONTENT: 'description', KEYWORDS: 'focus_keyword' };

/** Variable names used in a template, split into known and unknown (the server checks again on save). */
const scanVariables = (text, variables) => {
    const known = new Set(variables.map((v) => v.name));
    const used = [];
    const unknown = [];
    const re = /\{\{\s*([^{}]*?)\s*\}\}/g;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
        const name = m[1].toLowerCase();
        if (known.has(name)) {
            if (!used.includes(name)) used.push(name);
        } else if (!unknown.includes(m[1])) {
            unknown.push(m[1] || '{{}}');
        }
    }
    Object.keys(LEGACY).forEach((legacy) => {
        if (String(text || '').toUpperCase().includes(`[${legacy}]`) && !used.includes(LEGACY[legacy])) {
            used.push(LEGACY[legacy]);
        }
    });
    return { used, unknown };
};

/** Server-side preview: fills the variables from a sample product (or one you name). No AI request. */
const TemplatePreview = ({ template, templateId, onClose, id }) => {
    const [state, setState] = useState({ loading: true });
    useEffect(() => {
        let alive = true;
        const body = templateId ? { template_id: templateId } : { template };
        callWpApi('/preview-template', 'POST', body)
            .then((res) => { if (alive) setState({ data: (res && res.data) || {} }); })
            .catch((e) => { if (alive) setState({ error: apiErrorMessage(e, __('The preview could not be made.', 'wacdmg-ai-content-assistant')) }); });
        return () => { alive = false; };
    }, [template, templateId]);

    return (
        <div className="wacdmg-template-preview" id={id} role="region" aria-label={__('Template preview', 'wacdmg-ai-content-assistant')}>
            {state.loading && <p><Spinner /> {__('Filling in the variables…', 'wacdmg-ai-content-assistant')}</p>}
            {state.error && <Notice tone="error"><p>{state.error}</p></Notice>}
            {state.data && (
                <>
                    <p className="wacdmg-help">
                        {state.data.sample
                            ? __('Filled in with a made-up sample product. No AI request was sent.', 'wacdmg-ai-content-assistant')
                            : sprintf(/* translators: %s: product or post title. */ __('Filled in from “%s”. No AI request was sent.', 'wacdmg-ai-content-assistant'), state.data.item)}
                    </p>
                    <pre className="wacdmg-prompt-preview" dir="auto">{state.data.text}</pre>
                    {state.data.unknown && state.data.unknown.length > 0 && (
                        <Notice tone="warning">
                            <p>
                                {sprintf(
                                    /* translators: %s: list of variable names. */
                                    __('Unknown variables are removed when the template is used: %s', 'wacdmg-ai-content-assistant'),
                                    state.data.unknown.map((u) => `{{${u}}}`).join(', ')
                                )}
                            </p>
                        </Notice>
                    )}
                    {state.data.empty && state.data.empty.length > 0 && (
                        <p className="wacdmg-help">
                            {sprintf(
                                /* translators: %s: list of variable names. */
                                __('Empty for this item, so left out: %s', 'wacdmg-ai-content-assistant'),
                                state.data.empty.map((u) => `{{${u}}}`).join(', ')
                            )}
                        </p>
                    )}
                    <details className="wacdmg-disclosure">
                        <summary>
                            {sprintf(/* translators: %s: number of characters. */ __('Full request sent to the provider (%s characters)', 'wacdmg-ai-content-assistant'), formatNumber(state.data.chars || 0))}
                        </summary>
                        <pre className="wacdmg-prompt-preview" dir="auto">{state.data.prompt}</pre>
                    </details>
                </>
            )}
            {onClose && (
                <button type="button" className="button button-small" onClick={onClose}>{__('Close preview', 'wacdmg-ai-content-assistant')}</button>
            )}
        </div>
    );
};

const TemplateForm = ({ initial, editing, variables, onSave, onCancel, saving }) => {
    const uid = useUid('wacdmg-tpl');
    const [form, setForm] = useState(initial);
    const [preview, setPreview] = useState(null);
    const nameRef = useRef(null);
    const promptRef = useRef(null);
    useEffect(() => {
        if (nameRef.current) {
            nameRef.current.focus();
        }
    }, []);
    const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

    const insert = (name) => {
        const token = `{{${name}}}`;
        const el = promptRef.current;
        const value = form.prompt || '';
        const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : value.length;
        const end = el && typeof el.selectionEnd === 'number' ? el.selectionEnd : value.length;
        const next = value.slice(0, start) + token + value.slice(end);
        set('prompt', next);
        window.requestAnimationFrame(() => {
            if (el) {
                el.focus();
                el.setSelectionRange(start + token.length, start + token.length);
            }
        });
    };

    const scan = scanVariables(form.prompt, variables);
    const productOnly = form.type !== 'product';
    const groups = [
        {
            heading: __('Product', 'wacdmg-ai-content-assistant'),
            items: variables.filter((v) => v.scope === 'product').map((v) => ({ id: `var-${v.name}`, label: v.label, hint: `{{${v.name}}} · ${v.description}`, onSelect: () => insert(v.name) })),
        },
        {
            heading: __('Any content', 'wacdmg-ai-content-assistant'),
            items: variables.filter((v) => v.scope !== 'product').map((v) => ({ id: `var-${v.name}`, label: v.label, hint: `{{${v.name}}} · ${v.description}`, onSelect: () => insert(v.name) })),
        },
    ];
    const productVarsUsed = productOnly ? scan.used.filter((n) => (variables.find((v) => v.name === n) || {}).scope === 'product') : [];

    return (
        <section className="wacdmg-panel" aria-labelledby={`${uid}-title`}>
            <h2 id={`${uid}-title`}>{editing ? __('Edit template', 'wacdmg-ai-content-assistant') : __('New template', 'wacdmg-ai-content-assistant')}</h2>
            <div className="wacdmg-grid-2">
                <div className="wacdmg-field">
                    <label htmlFor={`${uid}-name`}>{__('Name', 'wacdmg-ai-content-assistant')}</label>
                    <input id={`${uid}-name`} ref={nameRef} type="text" className="wacdmg-control" value={form.name} onChange={(e) => set('name', e.target.value)} />
                </div>
                <div className="wacdmg-field">
                    <label htmlFor={`${uid}-type`}>{__('Used for', 'wacdmg-ai-content-assistant')}</label>
                    <select id={`${uid}-type`} className="wacdmg-control" value={form.type} onChange={(e) => set('type', e.target.value)}>
                        {getTemplateTypes().map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                </div>
            </div>
            <div className="wacdmg-field">
                <label htmlFor={`${uid}-desc`}>{__('Short description (optional)', 'wacdmg-ai-content-assistant')}</label>
                <input id={`${uid}-desc`} type="text" className="wacdmg-control wacdmg-control-wide" maxLength={200} value={form.description} onChange={(e) => set('description', e.target.value)} />
            </div>
            <div className="wacdmg-field">
                <div className="wacdmg-field-head">
                    <label htmlFor={`${uid}-prompt`}>{__('Prompt', 'wacdmg-ai-content-assistant')}</label>
                    {variables.length > 0 && (
                        <Menu label={__('Insert variable', 'wacdmg-ai-content-assistant')} icon={null} className="button button-small" align="end" groups={groups} id={`${uid}-insert`} />
                    )}
                </div>
                <textarea id={`${uid}-prompt`} ref={promptRef} className="wacdmg-control" rows={7} dir="auto" value={form.prompt} aria-describedby={`${uid}-prompt-help${scan.unknown.length ? ` ${uid}-unknown` : ''}`} onChange={(e) => { set('prompt', e.target.value); setPreview(null); }} />
                <p className="wacdmg-help" id={`${uid}-prompt-help`}>
                    {__('Write the instruction in plain words. Variables such as {{product_name}} are filled in from the item being edited; empty ones are left out. Product facts and your writing preferences are always attached, so you do not need to repeat them.', 'wacdmg-ai-content-assistant')}
                </p>
                {scan.unknown.length > 0 && (
                    <Notice tone="warning" className="wacdmg-unknown-vars">
                        <p id={`${uid}-unknown`}>
                            {sprintf(
                                /* translators: %s: list of variable names. */
                                __('Not a known variable, so it will be removed when used: %s', 'wacdmg-ai-content-assistant'),
                                scan.unknown.map((u) => `{{${u}}}`).join(', ')
                            )}
                        </p>
                    </Notice>
                )}
                {productVarsUsed.length > 0 && (
                    <p className="wacdmg-help">
                        {sprintf(
                            /* translators: %s: list of variable names. */
                            __('Only filled in for products: %s', 'wacdmg-ai-content-assistant'),
                            productVarsUsed.map((u) => `{{${u}}}`).join(', ')
                        )}
                    </p>
                )}
            </div>
            {preview && <TemplatePreview template={preview} onClose={() => setPreview(null)} id={`${uid}-preview`} />}
            <div className="wacdmg-row">
                <button type="button" className="button button-primary" onClick={() => onSave(form)} disabled={saving}>
                    {saving ? __('Saving…', 'wacdmg-ai-content-assistant') : __('Save template', 'wacdmg-ai-content-assistant')}
                </button>
                <button type="button" className="button" onClick={() => setPreview(form.prompt)} disabled={!form.prompt.trim()} data-action="preview-template">
                    {__('Preview', 'wacdmg-ai-content-assistant')}
                </button>
                <button type="button" className="button" onClick={onCancel}>{__('Cancel', 'wacdmg-ai-content-assistant')}</button>
            </div>
        </section>
    );
};

const ContentTemplates = () => {
    const uid = useUid('wacdmg-tpls');
    const [templates, setTemplates] = useState([]);
    const [variables, setVariables] = useState([]);
    const [loading, setLoading] = useState(true);
    const [editing, setEditing] = useState(null); // null | 'new' | template | { duplicate }
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState(null);
    const [filter, setFilter] = useState('all');
    const [query, setQuery] = useState('');
    const [previewing, setPreviewing] = useState('');
    const [confirming, setConfirming] = useState('');

    const fetchTemplates = async () => {
        setLoading(true);
        try {
            const res = await callWpApi('/get-templates', 'GET');
            if (res.success) {
                setTemplates(Array.isArray(res.data) ? res.data : []);
                setVariables(Array.isArray(res.variables) ? res.variables : []);
            }
        } catch (error) {
            setMessage({ tone: 'error', text: apiErrorMessage(error, __('Could not load the templates.', 'wacdmg-ai-content-assistant')) });
        }
        setLoading(false);
    };

    useEffect(() => { fetchTemplates(); }, []);

    const savedNotice = (res, text) => {
        const unknown = res && res.data && Array.isArray(res.data.unknown) ? res.data.unknown : [];
        return unknown.length
            ? {
                tone: 'warning',
                text: sprintf(
                    /* translators: 1: confirmation, 2: list of variable names. */
                    __('%1$s These variables are not known and will be removed when it is used: %2$s', 'wacdmg-ai-content-assistant'),
                    text,
                    unknown.map((u) => `{{${u}}}`).join(', ')
                ),
            }
            : { tone: 'success', text };
    };

    const save = async (form) => {
        if (!form.name.trim() || !form.prompt.trim()) {
            setMessage({ tone: 'error', text: __('Enter a name and a prompt.', 'wacdmg-ai-content-assistant') });
            return;
        }
        setSaving(true);
        try {
            const payload = { ...form };
            if (editing && editing !== 'new' && editing.id) {
                payload.id = editing.id;
            }
            const res = await callWpApi('/save-template', 'POST', { template: payload });
            if (res.success) {
                setMessage(savedNotice(res, __('Template saved.', 'wacdmg-ai-content-assistant')));
                setEditing(null);
                fetchTemplates();
            }
        } catch (error) {
            setMessage({ tone: 'error', text: apiErrorMessage(error, __('The template was not saved.', 'wacdmg-ai-content-assistant')) });
        }
        setSaving(false);
    };

    const duplicate = async (tpl) => {
        try {
            const res = await callWpApi('/save-template', 'POST', {
                template: {
                    name: sprintf(/* translators: %s: template name. */ __('Copy of %s', 'wacdmg-ai-content-assistant'), tpl.name),
                    description: tpl.description || '',
                    prompt: tpl.prompt,
                    type: tpl.type || 'general',
                },
            });
            if (res.success) {
                setMessage({ tone: 'success', text: sprintf(/* translators: %s: template name. */ __('Duplicated “%s”. The copy is listed as a custom template.', 'wacdmg-ai-content-assistant'), tpl.name) });
                fetchTemplates();
            }
        } catch (error) {
            setMessage({ tone: 'error', text: apiErrorMessage(error, __('The template was not duplicated.', 'wacdmg-ai-content-assistant')) });
        }
    };

    const remove = async (tpl) => {
        setConfirming('');
        try {
            const res = await callWpApi('/delete-template', 'POST', { id: tpl.id });
            setMessage({
                tone: 'success',
                text: res.data && res.data.restored
                    ? __('The original template was restored.', 'wacdmg-ai-content-assistant')
                    : __('Template deleted.', 'wacdmg-ai-content-assistant'),
            });
            fetchTemplates();
        } catch (error) {
            setMessage({ tone: 'error', text: apiErrorMessage(error, __('The template was not deleted.', 'wacdmg-ai-content-assistant')) });
        }
    };

    const copy = (tpl) => copyText(tpl.prompt).then((ok) => setMessage(ok
        ? { tone: 'success', text: __('Prompt copied.', 'wacdmg-ai-content-assistant') }
        : { tone: 'warning', text: __('Copying is not available in this browser.', 'wacdmg-ai-content-assistant') }));

    const types = getTemplateTypes();
    const typeLabel = (value) => (types.find((t) => t.value === value) || { label: value }).label;
    const q = query.trim().toLowerCase();
    const visible = templates.filter((t) => (filter === 'all' || t.type === filter)
        && (!q || `${t.name} ${t.description || ''} ${t.prompt}`.toLowerCase().includes(q)));
    const groups = types
        .map((type) => ({ type, items: visible.filter((t) => (t.type || 'general') === type.value) }))
        .filter((g) => g.items.length);

    if (editing) {
        return (
            <>
                {message && message.tone === 'error' && <Notice tone="error"><p>{message.text}</p></Notice>}
                <TemplateForm
                    initial={editing === 'new' ? EMPTY_FORM : { name: editing.name || '', description: editing.description || '', prompt: editing.prompt || '', type: editing.type || 'general' }}
                    editing={editing !== 'new'}
                    variables={variables}
                    saving={saving}
                    onSave={save}
                    onCancel={() => { setEditing(null); setMessage(null); }}
                />
            </>
        );
    }

    return (
        <>
            <div className="wacdmg-page-title">
                <h2>{__('Prompt templates', 'wacdmg-ai-content-assistant')}</h2>
                <button type="button" className="button button-primary" onClick={() => { setEditing('new'); setMessage(null); }}>
                    {__('New template', 'wacdmg-ai-content-assistant')}
                </button>
                <p>{__('Reusable prompts. In the editors, choose “Write with AI”, then “Use template”. Select a name to preview it.', 'wacdmg-ai-content-assistant')}</p>
            </div>

            {message && <Notice tone={message.tone}><p>{message.text}</p></Notice>}

            <div className="wacdmg-toolbar" role="search">
                <label className="wacdmg-sr-only" htmlFor={`${uid}-search`}>{__('Search templates', 'wacdmg-ai-content-assistant')}</label>
                <input id={`${uid}-search`} type="search" className="wacdmg-search" placeholder={__('Search templates', 'wacdmg-ai-content-assistant')} value={query} onChange={(e) => setQuery(e.target.value)} />
                <label className="wacdmg-sr-only" htmlFor={`${uid}-filter`}>{__('Filter by use', 'wacdmg-ai-content-assistant')}</label>
                <select id={`${uid}-filter`} value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="all">{__('All uses', 'wacdmg-ai-content-assistant')}</option>
                    {types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
                <span className="wacdmg-muted" role="status">
                    {sprintf(/* translators: %d: number of templates shown. */ _n('%d template', '%d templates', visible.length, 'wacdmg-ai-content-assistant'), visible.length)}
                </span>
            </div>

            {loading ? (
                <Loading text={__('Loading templates…', 'wacdmg-ai-content-assistant')} />
            ) : !visible.length ? (
                <div className="wacdmg-empty">
                    <h3>{templates.length ? __('No templates match', 'wacdmg-ai-content-assistant') : __('No templates yet', 'wacdmg-ai-content-assistant')}</h3>
                    <p>{templates.length ? __('Try another search or use.', 'wacdmg-ai-content-assistant') : __('Create a template to reuse a prompt in the editors.', 'wacdmg-ai-content-assistant')}</p>
                </div>
            ) : (
                groups.map((group) => (
                    <section key={group.type.value} className="wacdmg-stack wacdmg-template-group" aria-labelledby={`${uid}-g-${group.type.value}`}>
                        <h3 id={`${uid}-g-${group.type.value}`} className="wacdmg-panel-title">{typeLabel(group.type.value)}</h3>
                        <ul className="wacdmg-list">
                            {group.items.map((tpl) => {
                                const custom = !tpl.builtin;
                                const open = previewing === tpl.id;
                                const unknown = scanVariables(tpl.prompt, variables).unknown;
                                const items = [
                                    { id: 'edit', label: __('Edit', 'wacdmg-ai-content-assistant'), onSelect: () => { setEditing(tpl); setMessage(null); } },
                                    { id: 'duplicate', label: __('Duplicate', 'wacdmg-ai-content-assistant'), onSelect: () => duplicate(tpl) },
                                    { id: 'copy', label: __('Copy prompt', 'wacdmg-ai-content-assistant'), onSelect: () => copy(tpl) },
                                ];
                                const risky = [];
                                if (custom) {
                                    risky.push({ id: 'delete', label: __('Delete', 'wacdmg-ai-content-assistant'), onSelect: () => setConfirming(tpl.id) });
                                } else if (tpl.modified) {
                                    risky.push({ id: 'restore', label: __('Restore original', 'wacdmg-ai-content-assistant'), onSelect: () => setConfirming(tpl.id) });
                                }
                                return (
                                    <li key={tpl.id} className={`wacdmg-list-item${open ? ' is-open' : ''}`} data-template={tpl.id}>
                                        <div>
                                            <h3>
                                                <button
                                                    type="button"
                                                    className="wacdmg-template-name"
                                                    aria-expanded={open ? 'true' : 'false'}
                                                    aria-controls={`${uid}-p-${tpl.id}`}
                                                    onClick={() => setPreviewing(open ? '' : tpl.id)}
                                                >
                                                    {tpl.name}
                                                </button>
                                                <span className="wacdmg-tag">
                                                    {custom ? __('Custom', 'wacdmg-ai-content-assistant') : (tpl.modified ? __('Edited', 'wacdmg-ai-content-assistant') : __('Built-in', 'wacdmg-ai-content-assistant'))}
                                                </span>
                                                {unknown.length > 0 && <span className="wacdmg-tag is-warning">{__('Unknown variable', 'wacdmg-ai-content-assistant')}</span>}
                                            </h3>
                                            {tpl.description && <p>{tpl.description}</p>}
                                        </div>
                                        <div className="wacdmg-list-actions">
                                            <Menu
                                                label={__('Actions', 'wacdmg-ai-content-assistant')}
                                                icon={null}
                                                align="end"
                                                className="button button-small"
                                                id={`${uid}-m-${tpl.id}`}
                                                groups={[{ items }, { items: risky }]}
                                            />
                                        </div>
                                        {open && (
                                            <div className="wacdmg-template-detail">
                                                <h4>{__('Template', 'wacdmg-ai-content-assistant')}</h4>
                                                <pre className="wacdmg-prompt-preview" dir="auto">{tpl.prompt}</pre>
                                                <h4>{__('With a sample product', 'wacdmg-ai-content-assistant')}</h4>
                                                <TemplatePreview templateId={tpl.id} id={`${uid}-p-${tpl.id}`} onClose={() => setPreviewing('')} />
                                            </div>
                                        )}
                                        {confirming === tpl.id && (
                                            <div className="wacdmg-list-confirm">
                                                <InlineConfirm
                                                    message={custom
                                                        ? sprintf(/* translators: %s: template name. */ __('Delete the template “%s”?', 'wacdmg-ai-content-assistant'), tpl.name)
                                                        : sprintf(/* translators: %s: template name. */ __('Discard your changes to “%s” and restore the original?', 'wacdmg-ai-content-assistant'), tpl.name)}
                                                    confirmLabel={custom ? __('Delete', 'wacdmg-ai-content-assistant') : __('Restore original', 'wacdmg-ai-content-assistant')}
                                                    destructive
                                                    onConfirm={() => remove(tpl)}
                                                    onCancel={() => setConfirming('')}
                                                />
                                            </div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                ))
            )}
        </>
    );
};

export default ContentTemplates;
