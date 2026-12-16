import React, { useState, useRef } from 'react';
import { __ } from '@wordpress/i18n';
import { callWpApi, describeApiError } from '../../utils/callWpApi';
import { createGenerationSession, isAbortError } from '../../utils/generationRequest';
import { getImageStylePresets, getImageSizes, getImageQualities } from '../../utils/variables';
import { Notice, ErrorNotice, Loading, Icon, useUid } from '../../ui';

const cfg = () => window.wacdmgAdmin || {};

const ImageGenerator = () => {
    const uid = useUid('wacdmg-img');
    const [prompt, setPrompt] = useState('');
    const [size, setSize] = useState('');
    const [quality, setQuality] = useState('');
    const [stylePreset, setStylePreset] = useState('');
    const [loading, setLoading] = useState(false);
    const [enhancing, setEnhancing] = useState(false);
    const [images, setImages] = useState([]);
    const [saveToLibrary, setSaveToLibrary] = useState(true);
    const [message, setMessage] = useState(null);
    const [error, setError] = useState(null);
    const genSession = useRef(createGenerationSession()).current;

    const cancel = () => {
        genSession.cancel();
        setLoading(false);
        setEnhancing(false);
        setMessage({ tone: 'info', text: __('Generation cancelled.', 'wacdmg-ai-content-assistant') });
    };

    const enhance = async () => {
        if (!prompt.trim() || enhancing || loading) {
            return;
        }
        setEnhancing(true);
        setError(null);
        const signal = genSession.start();
        try {
            const response = await callWpApi('/generate-description', 'POST', {
                prompt: `Enhance this image generation prompt to make it more detailed, vivid, and specific: "${prompt}". Return only the enhanced prompt as plain text.`,
                method: 'image_prompt',
            }, { signal });
            if (response.success) {
                setPrompt(String(response.data.description || '').trim().replace(/^"|"$/g, ''));
            }
        } catch (e) {
            if (!isAbortError(e)) {
                setError(describeApiError(e, __('The prompt could not be improved.', 'wacdmg-ai-content-assistant')));
            }
        } finally {
            if (genSession.settle(signal)) {
                setEnhancing(false);
            }
        }
    };

    const generate = async () => {
        if (!prompt.trim()) {
            setError({ message: __('Describe the image you want first.', 'wacdmg-ai-content-assistant') });
            return;
        }
        if (loading) {
            return;
        }
        setLoading(true);
        setMessage(null);
        setError(null);
        const finalPrompt = stylePreset ? `${prompt}, ${stylePreset}` : prompt;
        const signal = genSession.start();
        try {
            const response = await callWpApi('/generate-image', 'POST', {
                prompt: finalPrompt,
                size,
                quality,
                save_to_library: saveToLibrary,
            }, { signal });
            if (response.success) {
                const d = response.data || {};
                setImages((prev) => [{ url: d.url, attachment_id: d.attachment_id, prompt: finalPrompt, time: new Date().toLocaleTimeString(document.documentElement.lang || undefined) }, ...prev]);
                if (d.save_error) {
                    setMessage({ tone: 'warning', text: d.save_error });
                } else {
                    setMessage({
                        tone: 'success',
                        text: d.attachment_id
                            ? __('Image created and saved to the Media Library.', 'wacdmg-ai-content-assistant')
                            : __('Image created. It is not saved yet: download it to keep it.', 'wacdmg-ai-content-assistant'),
                    });
                }
            } else {
                setError({ message: (response.data && response.data.message) || __('The image was not created.', 'wacdmg-ai-content-assistant') });
            }
        } catch (e) {
            if (!isAbortError(e)) {
                setError(describeApiError(e, __('The image was not created.', 'wacdmg-ai-content-assistant')));
            }
        } finally {
            if (genSession.settle(signal)) {
                setLoading(false);
            }
        }
    };

    const defaultOption = { value: '', label: __('Default from Settings', 'wacdmg-ai-content-assistant') };
    const urls = cfg().urls || {};

    return (
        <>
            <div className="wacdmg-page-title">
                <h2>{__('Create an image', 'wacdmg-ai-content-assistant')}</h2>
                <p>
                    {__('Images are billed per image by your provider.', 'wacdmg-ai-content-assistant')}
                    {' '}<a href={`${urls.settings || ''}#image`}>{__('Image settings', 'wacdmg-ai-content-assistant')}</a>
                </p>
            </div>
            <section className="wacdmg-panel">
                <div className="wacdmg-field">
                    <label htmlFor={`${uid}-prompt`}>{__('Describe the image', 'wacdmg-ai-content-assistant')}</label>
                    <textarea
                        id={`${uid}-prompt`}
                        className="wacdmg-control"
                        rows={3}
                        value={prompt}
                        placeholder={__('For example: a ceramic coffee mug on a light oak table, soft morning light', 'wacdmg-ai-content-assistant')}
                        onChange={(e) => setPrompt(e.target.value)}
                    />
                    <div className="wacdmg-row" style={{ marginBlockStart: '8px' }}>
                        <button type="button" className="button wacdmg-ai-trigger" onClick={enhance} disabled={enhancing || loading || !prompt.trim()}>
                            <Icon name="sparkle" />
                            {enhancing ? __('Improving…', 'wacdmg-ai-content-assistant') : __('Improve prompt', 'wacdmg-ai-content-assistant')}
                        </button>
                    </div>
                </div>
                <div className="wacdmg-grid-2">
                    <div className="wacdmg-field">
                        <label htmlFor={`${uid}-style`}>{__('Style', 'wacdmg-ai-content-assistant')}</label>
                        <select id={`${uid}-style`} className="wacdmg-control" value={stylePreset} onChange={(e) => setStylePreset(e.target.value)}>
                            {getImageStylePresets().map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                        </select>
                    </div>
                    <div className="wacdmg-field">
                        <label htmlFor={`${uid}-size`}>{__('Size', 'wacdmg-ai-content-assistant')}</label>
                        <select id={`${uid}-size`} className="wacdmg-control" value={size} onChange={(e) => setSize(e.target.value)}>
                            {[defaultOption, ...getImageSizes()].map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                        </select>
                    </div>
                    <div className="wacdmg-field">
                        <label htmlFor={`${uid}-quality`}>{__('Quality', 'wacdmg-ai-content-assistant')}</label>
                        <select id={`${uid}-quality`} className="wacdmg-control" value={quality} onChange={(e) => setQuality(e.target.value)}>
                            {[defaultOption, ...getImageQualities()].map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
                        </select>
                        <p className="wacdmg-help">{__('Applies to OpenAI GPT Image.', 'wacdmg-ai-content-assistant')}</p>
                    </div>
                </div>
                <label className="wacdmg-check">
                    <input type="checkbox" checked={saveToLibrary} onChange={(e) => setSaveToLibrary(e.target.checked)} />
                    <span>{__('Save to the Media Library', 'wacdmg-ai-content-assistant')}</span>
                </label>
                <div className="wacdmg-row" style={{ marginBlockStart: '12px' }}>
                    <button type="button" className="button button-primary" onClick={generate} disabled={loading || !prompt.trim()}>
                        {__('Create image', 'wacdmg-ai-content-assistant')}
                    </button>
                </div>
                {loading && <Loading text={__('Creating the image. This can take up to a minute…', 'wacdmg-ai-content-assistant')} onCancel={cancel} />}
                <ErrorNotice error={error} />
                {message && <Notice tone={message.tone}><p>{message.text}</p></Notice>}
            </section>

            {images.length > 0 && (
                <section className="wacdmg-panel" aria-labelledby={`${uid}-results`}>
                    <h2 id={`${uid}-results`}>{__('Created in this session', 'wacdmg-ai-content-assistant')}</h2>
                    <ul className="wacdmg-image-grid">
                        {images.map((img, idx) => (
                            <li key={idx}>
                                <figure className="wacdmg-image-card">
                                    <img src={img.url} alt={img.prompt} loading="lazy" />
                                    <figcaption>
                                        <p>{img.prompt.length > 90 ? `${img.prompt.slice(0, 90)}…` : img.prompt}</p>
                                        <div className="wacdmg-row">
                                            {img.attachment_id ? (
                                                <a href={`${cfg().adminUrl || ''}upload.php?item=${img.attachment_id}`}>{__('Open in Media Library', 'wacdmg-ai-content-assistant')}</a>
                                            ) : (
                                                <a href={img.url} download={`ai-image-${idx + 1}.png`}>{__('Download', 'wacdmg-ai-content-assistant')}</a>
                                            )}
                                            <span className="wacdmg-muted">{img.time}</span>
                                        </div>
                                    </figcaption>
                                </figure>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {!images.length && !loading && (
                <p className="wacdmg-muted" style={{ marginBlockStart: '16px' }}>
                    {__('Images you create appear here.', 'wacdmg-ai-content-assistant')}
                </p>
            )}
        </>
    );
};

export default ImageGenerator;
