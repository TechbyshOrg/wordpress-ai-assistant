/**
 * AI Alt Text — Gutenberg image block inspector.
 *
 * The server sends the image itself to a vision model. The result is shown for review and is
 * written to the block only when the user applies it; nothing is saved until the post is saved.
 */
import { addFilter } from '@wordpress/hooks';
import { Fragment, useRef, useState } from '@wordpress/element';
import { select } from '@wordpress/data';
import { InspectorControls } from '@wordpress/block-editor';
import { PanelBody, Button } from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import { callWpApi } from '../utils/callWpApi';
import { createGenerationSession, isAbortError } from '../utils/generationRequest';
import { errorNotice, PanelNotice, SuggestionBox, useConfirm } from './blockUi';

function currentPostTitle() {
    try {
        return select('core/editor')?.getEditedPostAttribute('title') || '';
    } catch (e) {
        return '';
    }
}

const plain = (value) => String(value || '').replace(/<[^>]*>/g, '').trim();

function addImageAltControls(BlockEdit) {
    return function ImageAltControls(props) {
        const { attributes, setAttributes, name } = props;
        const [loadingTarget, setLoadingTarget] = useState('');
        const [notice, setNotice] = useState({ text: '', status: '' });
        // { target: 'alt'|'caption', text, base } waiting for review.
        const [suggestion, setSuggestion] = useState(null);
        const [confirmNode, ask] = useConfirm();
        const genSession = useRef(createGenerationSession()).current;

        if (name !== 'core/image') {
            return <BlockEdit {...props} />;
        }

        const { id } = attributes;
        const busy = loadingTarget !== '';
        const valueOf = (target) => (target === 'caption' ? String(attributes.caption || '') : String(attributes.alt || ''));

        const generate = async (target) => {
            const signal = genSession.start();
            setLoadingTarget(target);
            setSuggestion(null);
            setNotice({ text: '', status: '' });
            try {
                const response = await callWpApi('/generate-alt-text', 'POST', {
                    attachment_id: id,
                    target,
                    context: currentPostTitle(),
                }, { signal });
                const text = target === 'caption' ? response.data?.caption : response.data?.alt_text;
                if (response.success && text) {
                    setSuggestion({ target, text, base: valueOf(target) });
                } else {
                    setNotice({ text: response.data?.message || __('Generation failed.', 'wacdmg-ai-content-assistant'), status: 'error' });
                }
            } catch (error) {
                if (!isAbortError(error)) {
                    setNotice(errorNotice(error, __('Generation failed.', 'wacdmg-ai-content-assistant')));
                }
            } finally {
                if (genSession.settle(signal)) {
                    setLoadingTarget('');
                }
            }
        };

        const apply = () => {
            const { target, text } = suggestion;
            setAttributes(target === 'caption' ? { caption: text } : { alt: text });
            setSuggestion(null);
            setNotice({
                text: target === 'caption'
                    ? __('Caption updated. It is saved with the post. Undo with Ctrl+Z.', 'wacdmg-ai-content-assistant')
                    : __('Alt text updated. It is saved with the post. Undo with Ctrl+Z.', 'wacdmg-ai-content-assistant'),
                status: 'success',
            });
        };

        const requestApply = () => {
            const now = valueOf(suggestion.target);
            if (now !== suggestion.base) {
                ask(__('This field was edited after the suggestion was requested. Replace it anyway?', 'wacdmg-ai-content-assistant'), apply, { confirmLabel: __('Replace', 'wacdmg-ai-content-assistant') });
                return;
            }
            apply();
        };

        const hasCurrent = suggestion && plain(valueOf(suggestion.target)) !== '';

        return (
            <Fragment>
                <InspectorControls>
                    <PanelBody title={__('AI Alt Text', 'wacdmg-ai-content-assistant')} initialOpen={false}>
                        {!id && (
                            <p className="components-base-control__help">
                                {__('AI alt text needs an image from the Media Library. Images inserted from a URL cannot be read.', 'wacdmg-ai-content-assistant')}
                            </p>
                        )}
                        <div className="wacdmg-block-actions">
                            <Button
                                variant="secondary"
                                onClick={() => generate('alt')}
                                isBusy={loadingTarget === 'alt'}
                                disabled={!id || busy}
                            >
                                {loadingTarget === 'alt'
                                    ? __('Looking at the image...', 'wacdmg-ai-content-assistant')
                                    : __('Write alt text', 'wacdmg-ai-content-assistant')}
                            </Button>
                            <Button
                                variant="secondary"
                                onClick={() => generate('caption')}
                                isBusy={loadingTarget === 'caption'}
                                disabled={!id || busy}
                            >
                                {loadingTarget === 'caption'
                                    ? __('Looking at the image...', 'wacdmg-ai-content-assistant')
                                    : __('Write caption', 'wacdmg-ai-content-assistant')}
                            </Button>
                            {busy && (
                                <Button
                                    variant="tertiary"
                                    onClick={() => {
                                        genSession.cancel();
                                        setLoadingTarget('');
                                    }}
                                >
                                    {__('Cancel', 'wacdmg-ai-content-assistant')}
                                </Button>
                            )}
                        </div>
                        {suggestion && !busy && (
                            <SuggestionBox
                                label={suggestion.target === 'caption'
                                    ? __('Suggested caption', 'wacdmg-ai-content-assistant')
                                    : __('Suggested alt text', 'wacdmg-ai-content-assistant')}
                                value={suggestion.text}
                                html={false}
                                onChange={(text) => setSuggestion({ ...suggestion, text })}
                                actions={[
                                    { label: hasCurrent ? __('Replace', 'wacdmg-ai-content-assistant') : __('Insert', 'wacdmg-ai-content-assistant'), primary: true, onClick: requestApply, disabled: !suggestion.text.trim() },
                                    { label: __('Retry', 'wacdmg-ai-content-assistant'), onClick: () => generate(suggestion.target) },
                                ]}
                                onDiscard={() => setSuggestion(null)}
                            >
                                {hasCurrent && (
                                    <p className="wacdmg-review-meta">
                                        {__('Current:', 'wacdmg-ai-content-assistant')} {plain(valueOf(suggestion.target))}
                                    </p>
                                )}
                            </SuggestionBox>
                        )}
                        {confirmNode}
                        <div aria-live="polite">
                            <PanelNotice notice={notice} />
                        </div>
                    </PanelBody>
                </InspectorControls>
                <BlockEdit {...props} />
            </Fragment>
        );
    };
}

addFilter(
    'editor.BlockEdit',
    'wacdmg-ai-content-assistant/image-alt-inspector',
    addImageAltControls
);
