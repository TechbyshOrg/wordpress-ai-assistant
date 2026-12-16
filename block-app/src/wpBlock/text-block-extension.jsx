/**
 * AI inspector for core text blocks other than paragraph.
 * Paragraph keeps its dedicated extension; this file must not register extra block attributes.
 */
import { addFilter } from '@wordpress/hooks';
import { Fragment, useRef, useState } from '@wordpress/element';
import { select, dispatch } from '@wordpress/data';
import { InspectorControls } from '@wordpress/block-editor';
import { PanelBody, Button, TextareaControl, SelectControl } from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import { callWpApi } from '../utils/callWpApi';
import { getToneOptions, getDefaultTone, getLanguageOptions, getDefaultLanguage } from '../utils/variables';
import { errorNotice, PanelNotice, SuggestionBox, useConfirm } from './blockUi';
import { createGenerationSession, isAbortError } from '../utils/generationRequest';
import PostPromptGenerator from '../utils/PromptGenerator';
import { sanitizeAiHtml, sanitizeTranslation } from '../utils/sanitizeHtml';

// core/list keeps its items as inner blocks (WordPress 6.1+), so it is read and replaced as a whole block.
const BLOCK_ATTR = {
    'core/heading': 'content',
    'core/list': '__inner_list',
    'core/quote': 'value',
    'core/pullquote': 'value',
    'core/button': 'text',
    'core/details': 'summary',
    'core/verse': 'content',
    'core/preformatted': 'content',
};

// Current HTML of a list block, built from its list-item inner blocks.
function readListHtml(clientId) {
    const block = select('core/block-editor').getBlock(clientId);
    if (!block || !window.wp || !window.wp.blocks || typeof window.wp.blocks.getBlockContent !== 'function') {
        return '';
    }
    return window.wp.blocks.getBlockContent(block);
}

function addTextBlockInspector(BlockEdit) {
    return function TextBlockInspector(props) {
        const { attributes, setAttributes, name, clientId } = props;
        const attrKey = BLOCK_ATTR[name];
        const [generating, setGenerating] = useState(false);
        const [notice, setNotice] = useState({ text: '', status: '' });
        const [generationType, setGenerationType] = useState('');
        const [customPrompt, setCustomPrompt] = useState('');
        const [tone, setTone] = useState(getDefaultTone());
        const [language, setLanguage] = useState(getDefaultLanguage());
        // Block text when the suggestion was requested, to detect edits made while reviewing.
        const [previewBase, setPreviewBase] = useState(null);
        const [confirmNode, ask] = useConfirm();
        // Generated text waiting for review; the block is unchanged until Apply.
        const [preview, setPreview] = useState('');
        // For a guard-checked translation: the text it was made from, so its own markup is kept.
        const [previewSource, setPreviewSource] = useState(null);
        const prepare = (html) => (previewSource !== null ? sanitizeTranslation(html, previewSource) : sanitizeAiHtml(html));
        const genSession = useRef(createGenerationSession()).current;

        if (!attrKey) {
            return <BlockEdit {...props} />;
        }
        if (name === 'core/quote' && typeof attributes.value === 'undefined') {
            return <BlockEdit {...props} />;
        }

        const isList = attrKey === '__inner_list';
        const current = isList ? readListHtml(clientId) : (attributes[attrKey] || '');
        let translationState = null;

        const handleGenerate = async () => {
            if (!generationType) {
                return;
            }
            const postTitle = select('core/editor')?.getEditedPostAttribute?.('title') || '';
            const generator = new PostPromptGenerator({ tone, language });
            let prompt = '';
            if (generationType === 'generate') {
                prompt = generator.fieldGenerate(name.replace('core/', ''), postTitle);
            } else if (generationType === 'improve') {
                if (!String(current).trim()) {
                    setNotice({ text: __('Add content first.', 'wacdmg-ai-content-assistant'), status: 'error' });
                    return;
                }
                prompt = generator.fieldImprove(name.replace('core/', ''), current, postTitle);
            } else if (generationType === 'translate') {
                if (!String(current).trim()) {
                    setNotice({ text: __('Add content first.', 'wacdmg-ai-content-assistant'), status: 'error' });
                    return;
                }
                const guard = window.wacdmgTranslationGuard;
                if (!guard) {
                    setNotice({ text: __('The translation helper did not load. Reload the editor.', 'wacdmg-ai-content-assistant'), status: 'error' });
                    return;
                }
                translationState = guard.protect(String(current));
                if (translationState.error) {
                    setNotice({ text: translationState.error, status: 'error' });
                    return;
                }
                prompt = guard.buildPrompt(translationState, language, name.replace('core/', ''));
            } else if (generationType === 'custom') {
                if (!customPrompt.trim()) {
                    return;
                }
                prompt = customPrompt;
            } else {
                return;
            }

            setGenerating(true);
            setPreview('');
            setNotice({ text: '', status: '' });
            const signal = genSession.start();
            try {
                const response = await callWpApi('/generate-paragraph-content', 'POST', {
                    prompt,
                    tone,
                    language,
                }, { signal });
                if (response.success) {
                    let value = response.data.description || response.data.content || '';
                    if (translationState) {
                        const restored = window.wacdmgTranslationGuard.restore(value, translationState);
                        if (!restored.ok) {
                            setNotice({ text: restored.error, status: 'error' });
                            return;
                        }
                        value = restored.html;
                    }
                    const source = translationState ? String(current) : null;
                    setPreviewSource(source);
                    setPreviewBase(String(current));
                    setPreview(source !== null ? sanitizeTranslation(value, source) : sanitizeAiHtml(value));
                    setNotice({ text: '', status: '' });
                } else {
                    setNotice({
                        text: response.data?.message || __('Error generating content.', 'wacdmg-ai-content-assistant'),
                        status: 'error',
                    });
                }
            } catch (error) {
                if (!isAbortError(error)) {
                    setNotice(errorNotice(error, __('Generation failed.', 'wacdmg-ai-content-assistant')));
                }
            } finally {
                if (genSession.settle(signal)) {
                    setGenerating(false);
                }
            }
        };

        // Apply the reviewed text to this block only. Undoable with Ctrl+Z.
        const requestApply = () => {
            if (previewBase !== null && String(current) !== previewBase) {
                ask(__('This block was edited after the suggestion was requested. Replace it anyway?', 'wacdmg-ai-content-assistant'), handleApply, { confirmLabel: __('Replace', 'wacdmg-ai-content-assistant') });
                return;
            }
            handleApply();
        };

        const handleApply = () => {
            const value = prepare(preview);
            if (isList) {
                // The list is rebuilt from its HTML. A translation keeps the inner list-item block
                // delimiters, which would make rawHandler return loose items instead of one list.
                const plain = value.replace(/<!--\s*\/?wp:[\s\S]*?-->/g, '');
                // Bare <li> items are wrapped in a list; anything else (plain text) is not a list.
                const html = /^\s*<(ul|ol)\b/i.test(plain) ? plain : (/<li\b/i.test(plain) ? `<ul>${plain}</ul>` : '');
                const blocks = (html && window.wp && window.wp.blocks) ? window.wp.blocks.rawHandler({ HTML: html }) : [];
                const list = blocks.filter(b => b.name === 'core/list');
                if (list.length !== 1) {
                    setNotice({ text: __('The text is not a single list. Nothing was changed.', 'wacdmg-ai-content-assistant'), status: 'error' });
                    return;
                }
                dispatch('core/block-editor').replaceBlocks(clientId, list);
            } else {
                setAttributes({ [attrKey]: value });
            }
            setPreview('');
            setNotice({ text: __('Block updated. Undo with Ctrl+Z.', 'wacdmg-ai-content-assistant'), status: 'success' });
        };

        return (
            <Fragment>
                <InspectorControls>
                    <PanelBody title={__('AI Content Assistant', 'wacdmg-ai-content-assistant')} initialOpen={false}>
                        <SelectControl
                            label={__('Action', 'wacdmg-ai-content-assistant')}
                            value={generationType}
                            options={[
                                { label: __('Select action...', 'wacdmg-ai-content-assistant'), value: '' },
                                { label: __('Generate', 'wacdmg-ai-content-assistant'), value: 'generate' },
                                { label: __('Improve', 'wacdmg-ai-content-assistant'), value: 'improve' },
                                { label: __('Translate', 'wacdmg-ai-content-assistant'), value: 'translate' },
                                { label: __('Custom prompt', 'wacdmg-ai-content-assistant'), value: 'custom' },
                            ]}
                            onChange={setGenerationType}
                        />
                        {generationType === 'custom' && (
                            <TextareaControl
                                label={__('Custom Prompt', 'wacdmg-ai-content-assistant')}
                                value={customPrompt}
                                onChange={setCustomPrompt}
                                rows={3}
                            />
                        )}
                        <SelectControl
                            label={__('Tone', 'wacdmg-ai-content-assistant')}
                            value={tone}
                            options={getToneOptions()}
                            onChange={setTone}
                        />
                        <SelectControl
                            label={__('Language', 'wacdmg-ai-content-assistant')}
                            value={language}
                            options={getLanguageOptions().some(o => o.value === language) ? getLanguageOptions() : [{ label: language, value: language }, ...getLanguageOptions()]}
                            onChange={setLanguage}
                        />
                        <Button
                            variant="primary"
                            onClick={handleGenerate}
                            isBusy={generating}
                            disabled={generating || !generationType || (generationType === 'custom' && !customPrompt)}
                        >
                            {generating
                                ? __('Generating...', 'wacdmg-ai-content-assistant')
                                : __('Generate Content', 'wacdmg-ai-content-assistant')}
                        </Button>
                        {generating && (
                            <Button
                                variant="secondary"
                                isSmall
                                onClick={() => {
                                    genSession.cancel();
                                    setGenerating(false);
                                }}
                            >
                                {__('Cancel', 'wacdmg-ai-content-assistant')}
                            </Button>
                        )}
                        {preview && !generating && (
                            <SuggestionBox
                                value={preview}
                                onChange={setPreview}
                                actions={[{
                                    label: String(current).replace(/<[^>]*>/g, '').trim()
                                        ? __('Replace block text', 'wacdmg-ai-content-assistant')
                                        : __('Insert', 'wacdmg-ai-content-assistant'),
                                    primary: true,
                                    onClick: requestApply,
                                }, {
                                    label: __('Retry', 'wacdmg-ai-content-assistant'),
                                    onClick: handleGenerate,
                                }]}
                                onDiscard={() => { setPreview(''); setNotice({ text: '', status: '' }); }}
                            />
                        )}
                        {confirmNode}
                        <PanelNotice notice={notice} />
                    </PanelBody>
                </InspectorControls>
                <BlockEdit {...props} />
            </Fragment>
        );
    };
}

addFilter(
    'editor.BlockEdit',
    'wacdmg-ai-content-assistant/text-block-inspector',
    addTextBlockInspector
);

export { addTextBlockInspector };
