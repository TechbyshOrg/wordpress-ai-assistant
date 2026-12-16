<?php
/**
 * The 2.1.1 prompts, for the 2.1.1 → 2.2.0 quality comparison. TEST TOOLING ONLY, not shipped.
 *
 * In 2.1.1 the browser built every product prompt (app/src/utils/PromptGenerator.jsx, the
 * template filler in DescriptionGenerator/index.jsx and variationPrompt() in
 * assets/js/field-assistant.js) and the server sent it as is, after its own system prompt.
 * This file reproduces those strings in PHP so a harness can send exactly what 2.1.1 sent.
 * tests/quality/baseline-parity.mjs runs the original 2.1.1 JavaScript from the git tag
 * against the same inputs and fails on any difference.
 *
 * Pure functions: no WordPress needed, so the parity check can run it with the PHP CLI.
 */

if ( ! defined( 'WACDMG_V211_SYSTEM' ) ) {
	/** System prompt of 2.1.1 (all text providers). */
	define( 'WACDMG_V211_SYSTEM', 'You are a professional WordPress content writer and SEO expert. Always follow user instructions precisely.' );
}

/**
 * JavaScript String.prototype.substring(0, n): counts UTF-16 code units, like 2.1.1 did.
 *
 * @param string $s UTF-8 text.
 * @param int    $n Code units.
 * @return string
 */
function wacdmg_v211_substr( $s, $n ) {
	$u16 = mb_convert_encoding( (string) $s, 'UTF-16LE', 'UTF-8' );
	if ( strlen( $u16 ) <= $n * 2 ) {
		return (string) $s;
	}
	$cut = substr( $u16, 0, $n * 2 );
	// A cut between the halves of a surrogate pair leaves a lone high surrogate; JavaScript keeps it,
	// UTF-8 cannot, so drop it (only possible with emoji and other astral characters).
	$last = unpack( 'v', substr( $cut, -2 ) )[1];
	if ( $last >= 0xD800 && $last <= 0xDBFF ) {
		$cut = substr( $cut, 0, -2 );
	}
	return mb_convert_encoding( $cut, 'UTF-8', 'UTF-16LE' );
}

/**
 * 2.1.1 ProductPromptGenerator methods used by the product editor.
 *
 * @param string $method Method name, as in PromptGenerator.jsx.
 * @param array  $a      Arguments, in the JavaScript order.
 * @param string $tone   Tone key (2.1.1 sent the key itself, e.g. "persuasive").
 * @param string $lang   Language name.
 * @return string
 */
function wacdmg_v211_prompt( $method, $a, $tone = 'persuasive', $lang = 'English' ) {
	$format = 'HTML';
	$a      = array_values( $a );
	$arg    = function ( $i ) use ( $a ) {
		return isset( $a[ $i ] ) ? (string) $a[ $i ] : '';
	};
	switch ( $method ) {
		case 'productNameDescription':
			return "Generate a WooCommerce-ready product description for: \"{$arg(0)}\".\nWrite in {$lang}. Tone: {$tone}.\nInclude key benefits, features, and a compelling call to action.\nUse {$format} formatting with bullet points.\nReturn only the description — no introductions, explanations, or additional commentary.";
		case 'productShortDescription':
			$kw = '' !== $arg( 1 ) ? " Keywords to include: {$arg(1)}." : '';
			return "Write a short WooCommerce product summary (2-3 sentences, max 100 words) for: \"{$arg(0)}\".\nWrite in {$lang}. Tone: {$tone}.{$kw}\nReturn only the short description as plain text. No HTML needed.";
		case 'improveTitle':
			return "Improve this product title for an online store: \"{$arg(0)}\"\nWrite in {$lang}. Tone: {$tone}.\nMake it SEO-friendly, scannable, and under 70 characters.\nReturn only the improved title as plain text — no quotes, no explanation.";
		case 'productTags':
			$d = '' !== $arg( 1 ) ? "\nProduct description: \"" . wacdmg_v211_substr( $arg( 1 ), 500 ) . '"' : '';
			return "Generate 8-12 relevant product tags for \"{$arg(0)}\".{$d}\nWrite in {$lang}.\nReturn only a comma-separated list of tags. No numbers, no explanation, no extra text.\nExample format: tag one, tag two, tag three";
		case 'productCategories':
			$d = '' !== $arg( 1 ) ? "\nDescription: \"" . wacdmg_v211_substr( $arg( 1 ), 500 ) . '"' : '';
			return "Suggest 2-5 WooCommerce product categories for \"{$arg(0)}\".{$d}\nWrite in {$lang}.\nUse short retail category names. Return only a comma-separated list. No explanation.";
		case 'productAttributes':
			$d = '' !== $arg( 1 ) ? "\nDescription: \"" . wacdmg_v211_substr( $arg( 1 ), 500 ) . '"' : '';
			return "Extract 3-8 visible WooCommerce product attributes for \"{$arg(0)}\".{$d}\nWrite in {$lang}.\nReturn only one attribute per line as Name: Value. Example:\nMaterial: Cotton\nColor: Navy\nDo not invent technical specs that are not implied by the name or description.";
		case 'seoMetaTitle':
			$kw = '' !== $arg( 1 ) ? " Primary keyword: \"{$arg(1)}\"." : '';
			return "Write an SEO meta title for: \"{$arg(0)}\".{$kw}\nWrite in {$lang}.\nRequirements: Under 60 characters. Include primary keyword naturally. Compelling for click-throughs.\nReturn only the meta title as plain text — no quotes, no explanation.";
		case 'seoMetaDescription':
			$kw = '' !== $arg( 2 ) ? " Primary keyword: \"{$arg(2)}\"." : '';
			$c  = '' !== $arg( 1 ) ? "\nContent preview: \"" . wacdmg_v211_substr( $arg( 1 ), 300 ) . '"' : '';
			return "Write an SEO meta description for a page titled: \"{$arg(0)}\".{$kw}{$c}\nWrite in {$lang}. Tone: {$tone}.\nRequirements: 140-160 characters. Include primary keyword. End with a call to action.\nReturn only the meta description as plain text — no quotes, no explanation.";
		case 'seoFocusKeywords':
			$c = '' !== $arg( 1 ) ? "\nContent: \"" . wacdmg_v211_substr( $arg( 1 ), 500 ) . '"' : '';
			return "Suggest 3-5 focus keywords for a page titled: \"{$arg(0)}\".{$c}\nWrite in {$lang}.\nReturn only a comma-separated list of keywords. No explanation.";
	}
	throw new InvalidArgumentException( 'Unknown 2.1.1 prompt method: ' . $method );
}

/**
 * 2.1.1 fillTemplatePlaceholders() (DescriptionGenerator/index.jsx).
 *
 * @param string $prompt Template prompt.
 * @param array  $v      title, content, keywords.
 * @return string
 */
function wacdmg_v211_fill_template( $prompt, $v ) {
	$out = (string) $prompt;
	foreach ( array( 'PRODUCT_NAME' => 'title', 'TITLE' => 'title', 'CONTENT' => 'content', 'KEYWORDS' => 'keywords' ) as $tag => $key ) {
		$out = wacdmg_v211_js_replace( '/\[' . $tag . '\]/i', (string) ( $v[ $key ] ?? '' ), $out );
	}
	return $out;
}

/**
 * JavaScript str.replace(/re/g, replacement) with its replacement patterns ($$, $&, $`, $').
 *
 * @param string $re          PCRE pattern without capture groups.
 * @param string $replacement Replacement string.
 * @param string $subject     Subject.
 * @return string
 */
function wacdmg_v211_js_replace( $re, $replacement, $subject ) {
	return preg_replace_callback( $re, function ( $m ) use ( $replacement, $subject ) {
		$match  = $m[0][0];
		$offset = $m[0][1];
		return preg_replace_callback( '/\$([$&`\'])/', function ( $p ) use ( $match, $offset, $subject ) {
			switch ( $p[1] ) {
				case '$':
					return '$';
				case '&':
					return $match;
				case '`':
					return substr( $subject, 0, $offset );
				default:
					return substr( $subject, $offset + strlen( $match ) );
			}
		}, $replacement );
	}, $subject, -1, $count, PREG_OFFSET_CAPTURE );
}

/**
 * 2.1.1 variationPrompt() (assets/js/field-assistant.js). The tone was fixed to "informative".
 *
 * @param string $title   Parent product title.
 * @param string $attrs   Variation heading text (2.1.1 read it from the variation panel).
 * @param string $current Current variation description.
 * @param string $lang    Language name.
 * @return string
 */
function wacdmg_v211_variation_prompt( $title, $attrs, $current, $lang ) {
	return 'Write a short WooCommerce variation description for "' . $title . '".'
		. ( '' !== (string) $attrs ? ' Variation attributes: ' . $attrs . '.' : '' )
		. ( '' !== (string) $current ? "\nCurrent description: \"" . wacdmg_v211_substr( $current, 300 ) . '"' : '' )
		. "\nWrite in " . $lang . ". Tone: informative.\n2-4 sentences. Return only the description as plain text.";
}

// CLI parity mode: php baseline-2.1.1.php <cases.json>  → prints {id: prompt} JSON.
if ( PHP_SAPI === 'cli' && isset( $argv[0] ) && realpath( $argv[0] ) === realpath( __FILE__ ) && isset( $argv[1] ) ) {
	$cases = json_decode( (string) file_get_contents( $argv[1] ), true );
	$out   = array();
	foreach ( (array) $cases as $id => $c ) {
		if ( 'template' === $c['method'] ) {
			$out[ $id ] = wacdmg_v211_fill_template( $c['args'][0], $c['args'][1] );
		} elseif ( 'variation' === $c['method'] ) {
			$out[ $id ] = wacdmg_v211_variation_prompt( $c['args'][0], $c['args'][1], $c['args'][2], $c['lang'] );
		} else {
			$out[ $id ] = wacdmg_v211_prompt( $c['method'], $c['args'], $c['tone'], $c['lang'] );
		}
	}
	echo json_encode( $out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
}
