// Run: node --test tests/js/
// Multilingual translation fixtures for the translation guard and sanitizeTranslation().
// Model output is simulated (hand-written translations); no AI requests are made.
//
// For each fixture the "model" returns the translated text with the guard's markers in the
// positions a correct translation would use (inline elements may move with word order). Every
// valid fixture must be accepted (no false rejection) and must survive sanitizeTranslation()
// unchanged; every invalid variant must be rejected or fall back to full sanitizing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const guard = require('../../assets/js/translation-guard.js');
// The ES module build: the same instance sanitizeHtml.js imports, so the stub below is what it calls.
const { default: DOMPurify } = await import('../../app/node_modules/dompurify/dist/purify.es.mjs');
const { sanitizeTranslation } = await import('../../app/src/utils/sanitizeHtml.js');

// Node has no DOM, so DOMPurify cannot run here. Stub it to record that the full sanitizer was
// used: the point of these tests is whether sanitizeTranslation() trusts the value or not.
let fallbackCalls = 0;
DOMPurify.sanitize = (html) => {
    fallbackCalls += 1;
    return '[sanitized]' + html;
};

const O = guard.MARKER_OPEN;
const C = guard.MARKER_CLOSE;

/**
 * Turn a translated HTML string into the output a model would return for protect(source):
 * each markup token is replaced by the marker number of the same token in the source.
 */
function asModelOutput(source, translatedHtml) {
    const src = guard.protect(source).tokens;
    const used = new Array(src.length).fill(false);
    const translated = guard.protect(translatedHtml);
    let k = 0;
    return translated.text.replace(new RegExp(O + '(\\d+)' + C, 'g'), () => {
        const token = translated.tokens[k++];
        const i = src.findIndex((t, idx) => !used[idx] && t === token);
        if (i === -1) {
            throw new Error('Fixture error: token not in source: ' + token);
        }
        used[i] = true;
        return O + (i + 1) + C;
    });
}

function translate(source, translatedHtml) {
    const state = guard.protect(source);
    assert.equal(state.error, undefined);
    return guard.restore(asModelOutput(source, translatedHtml), state);
}

// Source content (English) for each structure, and its translation per language.
const SOURCES = {
    inline: '<p>The <strong>soft</strong> shirt is <em>machine washable</em>.</p>',
    links: '<p>Read the <a href="https://example.test/care">care guide</a> and the <a href="https://example.test/size">size chart</a>.</p>',
    nested: '<p>Order the <a href="https://example.test/p"><strong>linen</strong> shirt</a> today.</p>',
    list: '<ul><li>100% cotton</li><li>Machine washable</li><li>Made in Portugal</li></ul>',
    shortcodes: '<p>See also [products limit="4" columns="2"] and [add_to_cart id="12"].</p>[caption id="a1"]<img src="https://example.test/a.jpg" alt="Shirt" /> Blue shirt[/caption]',
    blocks: '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">Care</h3><!-- /wp:heading --><!-- wp:paragraph {"className":"note"} --><p class="note">Wash cold.</p><!-- /wp:paragraph -->',
    entities: '<p>Tom &amp; Jerry&nbsp;shirt &mdash; 2&nbsp;sizes.</p>',
    placeholders: '<p>%1$s items added to %2$s.</p>',
    rtlmixed: '<p>The <strong>WooCommerce</strong> store ships with <a href="https://example.test/dhl">DHL Express</a>.</p>',
    code: '<p>Use the code <code>SAVE10</code> at checkout.</p><pre>coupon: SAVE10</pre>',
    heading: '<h2>Features</h2><p>Light and <em>breathable</em>.</p>',
};

const TRANSLATIONS = {
    de: {
        inline: '<p>Das <em>maschinenwaschbare</em> Hemd ist <strong>weich</strong>.</p>',
        links: '<p>Lesen Sie die <a href="https://example.test/size">Größentabelle</a> und den <a href="https://example.test/care">Pflegehinweis</a>.</p>',
        nested: '<p>Bestellen Sie das <a href="https://example.test/p"><strong>Leinen</strong>hemd</a> noch heute.</p>',
        list: '<ul><li>100 % Baumwolle</li><li>Maschinenwaschbar</li><li>Hergestellt in Portugal</li></ul>',
        shortcodes: '<p>Siehe auch [products limit="4" columns="2"] und [add_to_cart id="12"].</p>[caption id="a1"]<img src="https://example.test/a.jpg" alt="Shirt" /> Blaues Hemd[/caption]',
        blocks: '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">Pflege</h3><!-- /wp:heading --><!-- wp:paragraph {"className":"note"} --><p class="note">Kalt waschen.</p><!-- /wp:paragraph -->',
        entities: '<p>Tom &amp; Jerry&nbsp;Hemd &mdash; 2&nbsp;Größen.</p>',
        placeholders: '<p>Zu %2$s wurden %1$s Artikel hinzugefügt.</p>',
        rtlmixed: '<p>Der <strong>WooCommerce</strong>-Shop versendet mit <a href="https://example.test/dhl">DHL Express</a>.</p>',
        code: '<p>Verwenden Sie den Code <code>SAVE10</code> an der Kasse.</p><pre>coupon: SAVE10</pre>',
        heading: '<h2>Merkmale</h2><p>Leicht und <em>atmungsaktiv</em>.</p>',
    },
    pt: {
        inline: '<p>A camisa <strong>macia</strong> é <em>lavável na máquina</em>.</p>',
        links: '<p>Leia o <a href="https://example.test/care">guia de cuidados</a> e a <a href="https://example.test/size">tabela de tamanhos</a>.</p>',
        nested: '<p>Encomende hoje a camisa de <a href="https://example.test/p"><strong>linho</strong></a></p>',
        list: '<ul><li>100% algodão</li><li>Lavável na máquina</li><li>Feito em Portugal</li></ul>',
        shortcodes: '<p>Veja também [products limit="4" columns="2"] e [add_to_cart id="12"].</p>[caption id="a1"]<img src="https://example.test/a.jpg" alt="Shirt" /> Camisa azul[/caption]',
        blocks: '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">Cuidados</h3><!-- /wp:heading --><!-- wp:paragraph {"className":"note"} --><p class="note">Lavar a frio.</p><!-- /wp:paragraph -->',
        entities: '<p>Camisa Tom &amp; Jerry&nbsp;&mdash; 2&nbsp;tamanhos.</p>',
        placeholders: '<p>%1$s itens adicionados a %2$s.</p>',
        rtlmixed: '<p>A loja <strong>WooCommerce</strong> envia com <a href="https://example.test/dhl">DHL Express</a>.</p>',
        code: '<p>Use o código <code>SAVE10</code> no checkout.</p><pre>coupon: SAVE10</pre>',
        heading: '<h2>Características</h2><p>Leve e <em>respirável</em>.</p>',
    },
    pl: {
        inline: '<p><strong>Miękka</strong> koszula nadaje się do <em>prania w pralce</em>.</p>',
        links: '<p>Przeczytaj <a href="https://example.test/care">instrukcję pielęgnacji</a> i <a href="https://example.test/size">tabelę rozmiarów</a>.</p>',
        nested: '<p>Zamów dziś <a href="https://example.test/p">koszulę z <strong>lnu</strong></a>.</p>',
        list: '<ul><li>100% bawełny</li><li>Można prać w pralce</li><li>Wyprodukowano w Portugalii</li></ul>',
        shortcodes: '<p>Zobacz też [products limit="4" columns="2"] i [add_to_cart id="12"].</p>[caption id="a1"]<img src="https://example.test/a.jpg" alt="Shirt" /> Niebieska koszula[/caption]',
        blocks: '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">Pielęgnacja</h3><!-- /wp:heading --><!-- wp:paragraph {"className":"note"} --><p class="note">Prać w zimnej wodzie.</p><!-- /wp:paragraph -->',
        entities: '<p>Koszula Tom &amp; Jerry&nbsp;&mdash; 2&nbsp;rozmiary.</p>',
        placeholders: '<p>Dodano %1$s produktów do %2$s.</p>',
        rtlmixed: '<p>Sklep <strong>WooCommerce</strong> wysyła przez <a href="https://example.test/dhl">DHL Express</a>.</p>',
        code: '<p>Użyj kodu <code>SAVE10</code> przy kasie.</p><pre>coupon: SAVE10</pre>',
        heading: '<h2>Cechy</h2><p>Lekka i <em>przewiewna</em>.</p>',
    },
    el: {
        inline: '<p>Το <strong>απαλό</strong> πουκάμισο <em>πλένεται στο πλυντήριο</em>.</p>',
        links: '<p>Διαβάστε τον <a href="https://example.test/care">οδηγό φροντίδας</a> και τον <a href="https://example.test/size">πίνακα μεγεθών</a>.</p>',
        nested: '<p>Παραγγείλτε σήμερα το <a href="https://example.test/p"><strong>λινό</strong> πουκάμισο</a>.</p>',
        list: '<ul><li>100% βαμβάκι</li><li>Πλένεται στο πλυντήριο</li><li>Κατασκευασμένο στην Πορτογαλία</li></ul>',
        shortcodes: '<p>Δείτε επίσης [products limit="4" columns="2"] και [add_to_cart id="12"].</p>[caption id="a1"]<img src="https://example.test/a.jpg" alt="Shirt" /> Μπλε πουκάμισο[/caption]',
        blocks: '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">Φροντίδα</h3><!-- /wp:heading --><!-- wp:paragraph {"className":"note"} --><p class="note">Πλύσιμο σε κρύο νερό.</p><!-- /wp:paragraph -->',
        entities: '<p>Πουκάμισο Tom &amp; Jerry&nbsp;&mdash; 2&nbsp;μεγέθη.</p>',
        placeholders: '<p>Προστέθηκαν %1$s προϊόντα στο %2$s.</p>',
        rtlmixed: '<p>Το κατάστημα <strong>WooCommerce</strong> αποστέλλει με <a href="https://example.test/dhl">DHL Express</a>.</p>',
        code: '<p>Χρησιμοποιήστε τον κωδικό <code>SAVE10</code> στο ταμείο.</p><pre>coupon: SAVE10</pre>',
        heading: '<h2>Χαρακτηριστικά</h2><p>Ελαφρύ και <em>διαπνέον</em>.</p>',
    },
    fa: {
        inline: '<p>پیراهن <strong>نرم</strong> <em>قابل شستشو در ماشین لباسشویی</em> است.</p>',
        links: '<p><a href="https://example.test/size">جدول سایز</a> و <a href="https://example.test/care">راهنمای نگهداری</a> را بخوانید.</p>',
        nested: '<p>امروز <a href="https://example.test/p">پیراهن <strong>کتان</strong></a> را سفارش دهید.</p>',
        list: '<ul><li>۱۰۰٪ پنبه</li><li>قابل شستشو در ماشین</li><li>ساخت پرتغال</li></ul>',
        shortcodes: '<p>همچنین [products limit="4" columns="2"] و [add_to_cart id="12"] را ببینید.</p>[caption id="a1"]<img src="https://example.test/a.jpg" alt="Shirt" /> پیراهن آبی[/caption]',
        blocks: '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">نگهداری</h3><!-- /wp:heading --><!-- wp:paragraph {"className":"note"} --><p class="note">با آب سرد بشویید.</p><!-- /wp:paragraph -->',
        entities: '<p>پیراهن Tom &amp; Jerry&nbsp;&mdash; ۲&nbsp;سایز.</p>',
        placeholders: '<p>%1$s کالا به %2$s اضافه شد.</p>',
        rtlmixed: '<p>فروشگاه <strong>WooCommerce</strong> با <a href="https://example.test/dhl">DHL Express</a> ارسال می‌کند.</p>',
        code: '<p>کد <code>SAVE10</code> را هنگام پرداخت وارد کنید.</p><pre>coupon: SAVE10</pre>',
        heading: '<h2>ویژگی‌ها</h2><p>سبک و <em>قابل تنفس</em>.</p>',
    },
    ar: {
        inline: '<p>القميص <strong>الناعم</strong> <em>قابل للغسل في الغسالة</em>.</p>',
        links: '<p>اقرأ <a href="https://example.test/care">دليل العناية</a> و<a href="https://example.test/size">جدول المقاسات</a>.</p>',
        nested: '<p>اطلب <a href="https://example.test/p">قميص <strong>الكتان</strong></a> اليوم.</p>',
        list: '<ul><li>قطن ١٠٠٪</li><li>قابل للغسل في الغسالة</li><li>صنع في البرتغال</li></ul>',
        shortcodes: '<p>انظر أيضًا [products limit="4" columns="2"] و[add_to_cart id="12"].</p>[caption id="a1"]<img src="https://example.test/a.jpg" alt="Shirt" /> قميص أزرق[/caption]',
        blocks: '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">العناية</h3><!-- /wp:heading --><!-- wp:paragraph {"className":"note"} --><p class="note">يغسل بالماء البارد.</p><!-- /wp:paragraph -->',
        entities: '<p>قميص Tom &amp; Jerry&nbsp;&mdash; ٢&nbsp;مقاس.</p>',
        placeholders: '<p>تمت إضافة %1$s منتجات إلى %2$s.</p>',
        rtlmixed: '<p>‏متجر <strong>WooCommerce</strong> يشحن عبر <a href="https://example.test/dhl">DHL Express</a>.</p>',
        code: '<p>استخدم الرمز <code>SAVE10</code> عند الدفع.</p><pre>coupon: SAVE10</pre>',
        heading: '<h2>المميزات</h2><p>خفيف و<em>جيد التهوية</em>.</p>',
    },
    ml: {
        inline: '<p><strong>മൃദുവായ</strong> ഷർട്ട് <em>മെഷീനിൽ കഴുകാവുന്നതാണ്</em>.</p>',
        links: '<p><a href="https://example.test/care">പരിചരണ ഗൈഡ്</a>, <a href="https://example.test/size">സൈസ് ചാർട്ട്</a> എന്നിവ വായിക്കുക.</p>',
        nested: '<p>ഇന്നുതന്നെ <a href="https://example.test/p"><strong>ലിനൻ</strong> ഷർട്ട്</a> ഓർഡർ ചെയ്യൂ.</p>',
        list: '<ul><li>100% പരുത്തി</li><li>മെഷീനിൽ കഴുകാം</li><li>പോർച്ചുഗലിൽ നിർമ്മിച്ചത്</li></ul>',
        shortcodes: '<p>[products limit="4" columns="2"], [add_to_cart id="12"] എന്നിവയും കാണുക.</p>[caption id="a1"]<img src="https://example.test/a.jpg" alt="Shirt" /> നീല ഷർട്ട്[/caption]',
        blocks: '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">പരിചരണം</h3><!-- /wp:heading --><!-- wp:paragraph {"className":"note"} --><p class="note">തണുത്ത വെള്ളത്തിൽ കഴുകുക.</p><!-- /wp:paragraph -->',
        entities: '<p>Tom &amp; Jerry&nbsp;ഷർട്ട് &mdash; 2&nbsp;വലുപ്പങ്ങൾ.</p>',
        placeholders: '<p>%2$s-ലേക്ക് %1$s ഇനങ്ങൾ ചേർത്തു.</p>',
        rtlmixed: '<p><strong>WooCommerce</strong> സ്റ്റോർ <a href="https://example.test/dhl">DHL Express</a> വഴി അയയ്ക്കുന്നു.</p>',
        code: '<p>ചെക്ക്ഔട്ടിൽ <code>SAVE10</code> എന്ന കോഡ് ഉപയോഗിക്കുക.</p><pre>coupon: SAVE10</pre>',
        heading: '<h2>സവിശേഷതകൾ</h2><p>ഭാരം കുറഞ്ഞതും <em>വായു കടക്കുന്നതും</em>.</p>',
    },
};

// English as a target: German source content translated into English.
const EN_FROM_DE = Object.fromEntries(Object.keys(SOURCES).map((k) => [k, { source: TRANSLATIONS.de[k], target: SOURCES[k] }]));

const rejections = [];

function checkValid(lang, name, source, target) {
    const before = fallbackCalls;
    const result = translate(source, target);
    if (!result.ok) {
        rejections.push(`${lang}/${name}: ${result.code}`);
        return;
    }
    assert.equal(result.html, target, `${lang}/${name}: restored HTML differs`);
    const written = sanitizeTranslation(result.html, source);
    assert.equal(written, target, `${lang}/${name}: sanitizeTranslation changed a valid translation`);
    assert.equal(fallbackCalls, before, `${lang}/${name}: valid translation went through the full sanitizer`);
}

test('valid translations in 8 languages are accepted and kept exactly (no false rejections)', () => {
    let count = 0;
    for (const [lang, set] of Object.entries(TRANSLATIONS)) {
        for (const [name, target] of Object.entries(set)) {
            checkValid(lang, name, SOURCES[name], target);
            count++;
        }
    }
    for (const [name, pair] of Object.entries(EN_FROM_DE)) {
        checkValid('en', name, pair.source, pair.target);
        count++;
    }
    console.log(`# translation fixtures: ${count} valid translations, ${rejections.length} false rejections`);
    assert.deepEqual(rejections, [], 'false rejections: ' + rejections.join('; '));
});

// Realistic model quirks that keep the structure intact.
test('markers written with Persian, Arabic-Indic or other script digits are accepted', () => {
    const source = SOURCES.links;
    const out = asModelOutput(source, TRANSLATIONS.fa.links);
    const persian = out.replace(/\d/g, (d) => String.fromCharCode(0x06F0 + Number(d)));
    const arabic = out.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
    const malayalam = out.replace(/\d/g, (d) => String.fromCharCode(0x0D66 + Number(d)));
    for (const variant of [persian, arabic, malayalam]) {
        const res = guard.restore(variant, guard.protect(source));
        assert.equal(res.ok, true, res.error);
        assert.equal(res.html, TRANSLATIONS.fa.links);
    }
});

test('a dropped entity (written as the character, or translated) is accepted', () => {
    const source = SOURCES.entities;
    const state = guard.protect(source);
    // Model writes a real non-breaking space for &nbsp; and "und" for &amp;.
    const out = asModelOutput(source, '<p>Tom &amp; Jerry&nbsp;Hemd &mdash; 2&nbsp;Größen.</p>')
        .replace(O + '2' + C, 'und').replace(O + '5' + C, ' ');
    const res = guard.restore(out, state);
    assert.equal(res.ok, true, res.error);
    assert.equal(res.html, '<p>Tom und Jerry&nbsp;Hemd &mdash; 2 Größen.</p>');
    assert.equal(sanitizeTranslation(res.html, source), res.html);
});

test('RTL marks and bidi controls around markers do not break restoring', () => {
    const source = SOURCES.rtlmixed;
    const out = asModelOutput(source, TRANSLATIONS.ar.rtlmixed).replace(new RegExp(O, 'g'), '‏' + O);
    const res = guard.restore(out, guard.protect(source));
    assert.equal(res.ok, true, res.error);
});

// Unsafe or structurally wrong output must still be refused (relaxations must not weaken this).
test('invalid translations are rejected', () => {
    const cases = [
        ['dropped block comment', SOURCES.blocks, (o) => o.replace(O + '1' + C, ''), 'missing_marker'],
        ['dropped closing link tag', SOURCES.links, (o) => o.replace(O + '3' + C, ''), 'missing_marker'],
        ['added script', SOURCES.inline, (o) => o + '<script>alert(1)</script>', 'added_markup'],
        ['added link', SOURCES.inline, (o) => o.replace('Hemd', '<a href="https://evil.test">Hemd</a>'), 'added_markup'],
        ['added shortcode', SOURCES.inline, (o) => o.replace('Hemd', '[evil_code]'), 'added_markup'],
        // Blocks moved: the heading block's delimiters swapped with the paragraph block's.
        ['swapped blocks', SOURCES.blocks, (o) => o.replace(O + '1' + C, 'X').replace(O + '4' + C, O + '1' + C).replace('X', O + '4' + C), 'reordered'],
        ['tag closed before open', SOURCES.inline, (o) => o.replace(O + '2' + C, 'X').replace(O + '3' + C, O + '2' + C).replace('X', O + '3' + C), 'unbalanced'],
        ['duplicated marker', SOURCES.inline, (o) => o + O + '2' + C, 'duplicate_marker'],
        ['unknown marker', SOURCES.inline, (o) => o + O + '99' + C, 'unknown_marker'],
        ['empty', SOURCES.inline, () => '   ', 'empty'],
        ['dropped placeholder', SOURCES.placeholders, (o) => o.replace(O + '2' + C, ''), 'missing_marker'],
        ['dropped shortcode', SOURCES.shortcodes, (o) => o.replace(O + '2' + C, ''), 'missing_marker'],
    ];
    for (const [label, source, mutate, code] of cases) {
        const state = guard.protect(source);
        const lang = 'de';
        const target = Object.keys(SOURCES).find((k) => SOURCES[k] === source);
        const out = mutate(asModelOutput(source, TRANSLATIONS[lang][target]));
        const res = guard.restore(out, state);
        assert.equal(res.ok, false, label + ' was accepted');
        assert.equal(res.code, code, label);
    }
});

test('sanitizeTranslation falls back to the full sanitizer for markup not in the original', () => {
    const source = SOURCES.blocks;
    const injected = [
        TRANSLATIONS.de.blocks.replace('Kalt waschen.', 'Kalt <img src=x onerror=alert(1)> waschen.'),
        TRANSLATIONS.de.blocks + '<!-- wp:html --><script>alert(1)</script><!-- /wp:html -->',
        TRANSLATIONS.de.blocks.replace('<p class="note">', '<p class="note" onclick="alert(1)">'),
        TRANSLATIONS.de.blocks + TRANSLATIONS.de.blocks.slice(0, 40), // a token used more often than in the original
        TRANSLATIONS.de.blocks.replace('Pflege', 'Pflege <b'), // stray tag start in text
    ];
    for (const html of injected) {
        const before = fallbackCalls;
        const out = sanitizeTranslation(html, source);
        assert.equal(fallbackCalls, before + 1, 'not sanitized: ' + html);
        assert.ok(out.startsWith('[sanitized]'));
    }
    assert.equal(sanitizeTranslation('', source), '');
});
