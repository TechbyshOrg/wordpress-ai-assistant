import { addFilter } from '@wordpress/hooks';
import { Fragment, useRef, useState, useEffect } from '@wordpress/element';
import { select, dispatch } from '@wordpress/data';
import { InspectorControls } from '@wordpress/block-editor';
import {
    PanelBody,
    Button,
    TextareaControl,
    SelectControl,
    ToggleControl,
    TextControl,
} from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import { callWpApi } from '../utils/callWpApi';
import { getToneOptions, getLanguageOptions, getDefaultLanguage, fillTemplateVariables } from '../utils/variables';
import { errorNotice, PanelNotice, SuggestionBox, useConfirm } from './blockUi';
import { createGenerationSession, isAbortError } from '../utils/generationRequest';
import PostPromptGenerator from '../utils/PromptGenerator';
import { sanitizeAiHtml, htmlToText } from '../utils/sanitizeHtml';

// Block-level markup (lists, headings, several paragraphs) cannot live inside one paragraph.
const BLOCK_LEVEL_RE = /<(p|ul|ol|li|h[1-6]|blockquote|table|div|figure|pre|hr)\b/i;

function toBlocks(html) {
    const blocksApi = window.wp && window.wp.blocks;
    if (!blocksApi || typeof blocksApi.rawHandler !== 'function') {
        return [];
    }
    return blocksApi.rawHandler({ HTML: html });
}

let cachedTemplates = null;
let templatesPromise = null;

function loadTemplates() {
    if (cachedTemplates) {
        return Promise.resolve(cachedTemplates);
    }
    if (!templatesPromise) {
        templatesPromise = callWpApi('/get-templates', 'GET')
            .then(res => {
                cachedTemplates = (res.success && Array.isArray(res.data)) ? res.data : [];
                return cachedTemplates;
            })
            .catch(() => {
                templatesPromise = null;
                return [];
            });
    }
    return templatesPromise;
}

// Add custom attributes to paragraph block
function addCustomAttributes(settings, name) {
    if (name !== 'core/paragraph') {
        return settings;
    }

    return {
        ...settings,
        attributes: {
            ...settings.attributes,
            generatedContent: { type: 'string', default: '' },
            customPrompt:     { type: 'string', default: '' },
            generationType:   { type: 'string', default: '' },
            enableWordCount:  { type: 'boolean', default: false },
            wordCount:        { type: 'number', default: 150 },
            tone:             { type: 'string', default: 'persuasive' },
            language:         { type: 'string', default: getDefaultLanguage() },
        },
    };
}

// Add custom controls to paragraph block inspector
function addCustomInspectorControls(BlockEdit) {
    return function(props) {
        const { attributes, setAttributes, name, clientId } = props;
        const previousContentRef = useRef(attributes.content || '');
        const [generating, setGenerating] = useState(false);
        // Generated text waiting for review; the block is unchanged until Replace or Insert below.
        const [preview, setPreview] = useState('');
        const [notice, setNotice] = useState({ text: '', status: '' });
        const [templates, setTemplates] = useState([]);
        const [selectedTemplate, setSelectedTemplate] = useState('');
        const genSession = useRef(createGenerationSession()).current;
        // Paragraph text when the suggestion was requested, to detect edits made while reviewing.
        const previewBaseRef = useRef(null);
        const [confirmNode, ask] = useConfirm();

        useEffect(() => {
            if (name !== 'core/paragraph') {
                return;
            }
            loadTemplates().then(setTemplates);
        }, [name]);

        if (name !== 'core/paragraph') {
            return <BlockEdit {...props} />;
        }

        const {
            customPrompt,
            generationType,
            enableWordCount,
            wordCount,
            content,
            tone,
            language,
        } = attributes;

        const handleGenerateContent = async () => {
            if (!generationType) return;

            setGenerating(true);
            setPreview('');
            setNotice({ text: '', status: '' });

            let prompt = '';
            const promptGenerator = new PostPromptGenerator({ tone, language });
            const postTitle = select('core/editor').getEditedPostAttribute('title') || '';

            switch (generationType) {
                case 'from_name':
                    prompt = promptGenerator.descriptionPostTitle(postTitle);
                    break;
                case 'custom_prompt':
                    if (!customPrompt) { setGenerating(false); return; }
                    prompt = customPrompt;
                    break;
                case 'improve_data':
                    prompt = promptGenerator.improveDescription(content || '', postTitle);
                    break;
                case 'improve_with_prompt':
                    if (!customPrompt) { setGenerating(false); return; }
                    prompt = promptGenerator.improveDescriptionCustom(content || '', postTitle, customPrompt);
                    break;
                case 'blog_outline':
                    prompt = promptGenerator.blogOutline(postTitle);
                    break;
                default:
                    setGenerating(false);
                    return;
            }

            const finalPrompt = enableWordCount
                ? `${prompt} Please ensure the response is no more than ${wordCount} words.`
                : prompt;

            const signal = genSession.start();

            try {
                const response = await callWpApi('/generate-paragraph-content', 'POST', {
                    prompt: finalPrompt,
                    method: generationType,
                    tone,
                    language,
                }, { signal });

                if (response.success) {
                    previewBaseRef.current = content || '';
                    setPreview(sanitizeAiHtml(response.data.description || response.data.content || ''));
                } else {
                    setNotice({ text: response.data?.message || __('Error generating content.', 'wacdmg-ai-content-assistant'), status: 'error' });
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

        // Replace this paragraph. Text with block-level markup becomes proper blocks instead of
        // being nested inside a <p>. Both paths are undoable with Ctrl+Z.
        const handleReplace = () => {
            const html = sanitizeAiHtml(preview);
            previousContentRef.current = content || '';
            if (BLOCK_LEVEL_RE.test(html)) {
                const blocks = toBlocks(html);
                if (!blocks.length) {
                    setNotice({ text: __('The text could not be converted to blocks. Nothing was changed.', 'wacdmg-ai-content-assistant'), status: 'error' });
                    return;
                }
                dispatch('core/block-editor').replaceBlocks(clientId, blocks);
            } else {
                setAttributes({ content: html });
            }
            setPreview('');
            setNotice({ text: __('Paragraph replaced. Undo with Ctrl+Z.', 'wacdmg-ai-content-assistant'), status: 'success' });
        };

        const handleInsertBelow = () => {
            const html = sanitizeAiHtml(preview);
            const blocks = toBlocks(BLOCK_LEVEL_RE.test(html) ? html : `<p>${html}</p>`);
            if (!blocks.length) {
                setNotice({ text: __('The text could not be converted to blocks. Nothing was changed.', 'wacdmg-ai-content-assistant'), status: 'error' });
                return;
            }
            const be = select('core/block-editor');
            dispatch('core/block-editor').insertBlocks(blocks, be.getBlockIndex(clientId) + 1, be.getBlockRootClientId(clientId) || undefined);
            setPreview('');
            setNotice({ text: __('Inserted below this paragraph. Undo with Ctrl+Z.', 'wacdmg-ai-content-assistant'), status: 'success' });
        };

        const handleReusePrevious = () => {
            ask(__('Replace the current paragraph with the text it had before the last AI change?', 'wacdmg-ai-content-assistant'), () => {
                setAttributes({ content: previousContentRef.current });
            }, { confirmLabel: __('Restore', 'wacdmg-ai-content-assistant') });
        };

        const hasText = !!String(content || '').replace(/<[^>]*>/g, '').trim();
        const requestReplace = () => {
            if (previewBaseRef.current !== null && (content || '') !== previewBaseRef.current) {
                ask(__('This paragraph was edited after the suggestion was requested. Replace it anyway?', 'wacdmg-ai-content-assistant'), handleReplace, { confirmLabel: __('Replace', 'wacdmg-ai-content-assistant') });
                return;
            }
            if (hasText) {
                ask(__('Replace the text of this paragraph? You can undo it with Ctrl+Z.', 'wacdmg-ai-content-assistant'), handleReplace, { confirmLabel: __('Replace', 'wacdmg-ai-content-assistant') });
                return;
            }
            handleReplace();
        };

        return (
            <Fragment>
                <InspectorControls>
                    {/* AI Content Generator Panel */}
                    <PanelBody
                        title={__('AI Content Generator', 'wacdmg-ai-content-assistant')}
                        initialOpen={true}
                    >
                        <SelectControl
                            label={__('Generation Type', 'wacdmg-ai-content-assistant')}
                            value={generationType}
                            options={[
                                { label: __('Select type...', 'wacdmg-ai-content-assistant'), value: '' },
                                { label: __('Generate from post title', 'wacdmg-ai-content-assistant'), value: 'from_name' },
                                { label: __('Custom prompt', 'wacdmg-ai-content-assistant'), value: 'custom_prompt' },
                                { label: __('Blog post outline', 'wacdmg-ai-content-assistant'), value: 'blog_outline' },
                                { label: __('Improve existing content', 'wacdmg-ai-content-assistant'), value: 'improve_data' },
                                { label: __('Improve with custom prompt', 'wacdmg-ai-content-assistant'), value: 'improve_with_prompt' },
                            ]}
                            onChange={value => setAttributes({ generationType: value })}
                        />

                        {(generationType === 'custom_prompt' || generationType === 'improve_with_prompt') && (
                            <TextareaControl
                                label={__('Custom Prompt', 'wacdmg-ai-content-assistant')}
                                placeholder={__('Enter your instructions...', 'wacdmg-ai-content-assistant')}
                                value={customPrompt}
                                rows={3}
                                onChange={value => setAttributes({ customPrompt: value })}
                            />
                        )}

                        <SelectControl
                            label={__('Tone', 'wacdmg-ai-content-assistant')}
                            value={tone}
                            options={getToneOptions()}
                            onChange={value => setAttributes({ tone: value })}
                        />

                        <SelectControl
                            label={__('Language', 'wacdmg-ai-content-assistant')}
                            value={language}
                            options={getLanguageOptions().some(o => o.value === language) ? getLanguageOptions() : [{ label: language, value: language }, ...getLanguageOptions()]}
                            onChange={value => setAttributes({ language: value })}
                        />

                        {templates.length > 0 && (
                            <SelectControl
                                label={__('Use template', 'wacdmg-ai-content-assistant')}
                                value={selectedTemplate}
                                options={[
                                    { label: __('Select template...', 'wacdmg-ai-content-assistant'), value: '' },
                                    ...templates.map(tpl => ({ label: tpl.name, value: tpl.id })),
                                ]}
                                onChange={value => {
                                    setSelectedTemplate(value);
                                    const tpl = templates.find(t => t.id === value);
                                    if (!tpl) return;
                                    const postTitle = select('core/editor').getEditedPostAttribute('title') || '';
                                    // Only what this block knows is filled in; other variables are removed.
                                    const filled = fillTemplateVariables(tpl.prompt, {
                                        title: postTitle,
                                        description: htmlToText(content || ''),
                                        language: attributes.language || '',
                                    });
                                    setAttributes({ generationType: 'custom_prompt', customPrompt: filled });
                                }}
                            />
                        )}

                        <ToggleControl
                            label={__('Limit Word Count', 'wacdmg-ai-content-assistant')}
                            checked={enableWordCount}
                            onChange={value => setAttributes({ enableWordCount: value })}
                        />

                        {enableWordCount && (
                            <TextControl
                                label={__('Max Words', 'wacdmg-ai-content-assistant')}
                                type="number"
                                value={wordCount}
                                min={50}
                                max={2000}
                                onChange={value => setAttributes({ wordCount: parseInt(value) || 150 })}
                            />
                        )}

                        <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <Button
                                variant="primary"
                                onClick={handleGenerateContent}
                                isBusy={generating}
                                disabled={generating || !generationType ||
                                    ((generationType === 'custom_prompt' || generationType === 'improve_with_prompt') && !customPrompt)}
                            >
                                {generating
                                    ? __('Generating...', 'wacdmg-ai-content-assistant')
                                    : __('Generate Content', 'wacdmg-ai-content-assistant')}
                            </Button>

                            {preview && !generating && (
                                <SuggestionBox
                                    value={preview}
                                    onChange={setPreview}
                                    actions={hasText ? [
                                        { label: __('Add below', 'wacdmg-ai-content-assistant'), primary: true, onClick: handleInsertBelow },
                                        { label: __('Replace', 'wacdmg-ai-content-assistant'), onClick: requestReplace },
                                        { label: __('Retry', 'wacdmg-ai-content-assistant'), onClick: handleGenerateContent },
                                    ] : [
                                        { label: __('Insert', 'wacdmg-ai-content-assistant'), primary: true, onClick: requestReplace },
                                        { label: __('Retry', 'wacdmg-ai-content-assistant'), onClick: handleGenerateContent },
                                    ]}
                                    onDiscard={() => { setPreview(''); setNotice({ text: '', status: '' }); }}
                                />
                            )}
                            {confirmNode}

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

                            <Button variant="secondary" isSmall onClick={handleReusePrevious}>
                                {__('Reuse Previous Content', 'wacdmg-ai-content-assistant')}
                            </Button>

                            <Button
                                variant="tertiary"
                                isSmall
                                isDestructive
                                onClick={() => ask(__('Clear this paragraph and its AI settings? You can undo it with Ctrl+Z.', 'wacdmg-ai-content-assistant'), () => {
                                    setPreview('');
                                    setAttributes({
                                        content: '',
                                        generatedContent: '',
                                        customPrompt: '',
                                        generationType: '',
                                        enableWordCount: false,
                                        wordCount: 150,
                                    });
                                    previousContentRef.current = '';
                                    setNotice({ text: '', status: '' });
                                }, { confirmLabel: __('Clear', 'wacdmg-ai-content-assistant'), destructive: true })}
                            >
                                {__('Reset All', 'wacdmg-ai-content-assistant')}
                            </Button>
                        </div>

                        <PanelNotice notice={notice} />
                    </PanelBody>
                </InspectorControls>

                <BlockEdit {...props} />
            </Fragment>
        );
    };
}

// Register the filters
addFilter(
    'blocks.registerBlockType',
    'wacdmg-ai-content-assistant/paragraph-add-attributes',
    addCustomAttributes
);

addFilter(
    'editor.BlockEdit',
    'wacdmg-ai-content-assistant/paragraph-add-inspector-controls',
    addCustomInspectorControls
);

export { addCustomAttributes, addCustomInspectorControls };