<?php
/**
 * Plugin Name: WACDMG test: mocked AI providers (TEST SITES ONLY)
 * Description: Answers every AI provider request with a canned response and blocks all other
 *              outbound HTTP, so tests never reach a real (paid) API. Install as a mu-plugin on a
 *              throwaway test site only. Not part of the plugin package (tests/ is distignored).
 *
 * Scenario: option wacdmg_mock_scenario, or the cookie wacdmg_mock_scenario for browser tests.
 * A single browser request can override it with the header X-Wacdmg-Mock-Scenario. The timeout each
 * provider request was sent with is kept in wacdmg_mock_timeouts (host + path + seconds only).
 * Text: ok, realistic (readable synthetic copy per prompt type, for screenshots), slow (ok after 5 seconds),
 * slow_realistic (realistic after 5 seconds), html, translate_ok, translate_broken, multi_block (text split into several parts,
 * with thinking/reasoning parts mixed in), think_tags (<think> block before the answer), no_usage (ok text
 * without a token usage block; every other success reports usage in the provider's own shape).
 * Failures, each in the provider's own documented shape (see wacdmg_mock_failure()):
 * invalid_key, no_credit, rate_limit, model_gone, access_denied, server_error, overloaded,
 * timeout, network, empty, malformed, refusal, reasoning_only, embedded_error.
 * Product-aware (Phase 3): product (deterministic answer built only from the <data name="facts"> block of
 * a server-built task prompt, so tests can check identity, variation and attribute context), claims (an
 * answer with unsupported claims, to exercise the reviewer warnings).
 * Requests are logged to the option wacdmg_mock_log as method + host + path only (never
 * headers or bodies, so never keys). The text of the last generation prompt (system + user text
 * parts only, never headers) is kept in wacdmg_mock_last_prompt so tests can inspect what would
 * have been sent; it holds only synthetic test-site content.
 */

defined( 'ABSPATH' ) || exit;

// Only on a site explicitly marked disposable (define( 'WACDMG_TEST_SITE', true ) in wp-config.php).
// Copied anywhere else by mistake, this file does nothing.
if ( ! defined( 'WACDMG_TEST_SITE' ) || ! WACDMG_TEST_SITE ) {
	return;
}

const WACDMG_MOCK_HOSTS = array(
	'api.openai.com',
	'api.groq.com',
	'generativelanguage.googleapis.com',
	'api.anthropic.com',
	'api.mistral.ai',
	'openrouter.ai',
	'api.together.xyz',
	'script.google.com',
);

/**
 * Text the mocked model returns for a prompt.
 *
 * @param string $scenario Scenario.
 * @param string $prompt   Prompt sent by the plugin.
 * @return string
 */
function wacdmg_mock_text( $scenario, $prompt ) {
	if ( 'product' === $scenario ) {
		return wacdmg_mock_product_text( $prompt );
	}
	if ( 'claims' === $scenario ) {
		return '<p>Waterproof and made in Italy, with a 5-year warranty. Customers love it. Free shipping today, 40 cm wide.</p>';
	}
	if ( 'realistic' === $scenario ) {
		return wacdmg_mock_realistic_text( $prompt );
	}
	if ( 'html' === $scenario ) {
		return '<p>Mock <strong>HTML</strong> output.</p><script>alert(1)</script>';
	}
	if ( 'translate_ok' === $scenario || 'translate_broken' === $scenario ) {
		// Echo the protected text between the triple quotes, "translating" words by uppercasing them.
		if ( preg_match( '/"""(.*)"""/s', $prompt, $m ) ) {
			$text = $m[1];
			if ( 'translate_broken' === $scenario ) {
				// Drop the last marker, as a careless model might.
				$text = preg_replace( '/\x{27E6}\d+\x{27E7}(?!.*\x{27E6})/su', '', $text );
			}
			return preg_replace_callback( '/[a-z]+/', function ( $w ) {
				return strtoupper( $w[0] );
			}, $text );
		}
		return 'MOCK';
	}
	if ( false !== strpos( $prompt, '"seo_title"' ) && false !== strpos( $prompt, 'JSON' ) ) {
		// Auto-SEO asks for one JSON object.
		return '{"seo_title":"Mock SEO title","meta_description":"Mock meta description for the page.","focus_keywords":"mock, seo"}';
	}
	// Server-built prompts name their task; the older keyword checks apply only to legacy prompts.
	$task = wacdmg_mock_task( $prompt );
	if ( 'tags' === $task || ( '' === $task && false !== strpos( $prompt, 'tag' ) && false !== strpos( strtolower( $prompt ), 'comma' ) ) ) {
		return 'cotton, Summer Wear, t shirts, cotton';
	}
	if ( 'attributes' === $task || ( '' === $task && false !== stripos( $prompt, 'attribute' ) ) ) {
		return "Material: Cotton\nFit: Regular";
	}
	return 'Mock AI output.';
}

/**
 * Readable synthetic copy for design screenshots, chosen by the kind of prompt. Fixed text,
 * no real product or customer data.
 *
 * @param string $prompt Prompt sent by the plugin.
 * @return string
 */
function wacdmg_mock_realistic_text( $prompt ) {
	$p    = $prompt;
	$task = wacdmg_mock_task( $p );
	$map  = array(
		'title'                 => 'Organic Cotton Crew-Neck T-Shirt',
		'short_description'     => 'A soft, breathable crew-neck tee in 100% organic cotton. Relaxed fit, pre-shrunk and easy to care for.',
		'summarize'             => 'A soft, breathable crew-neck tee in 100% organic cotton. Relaxed fit, pre-shrunk and easy to care for.',
		'tags'                  => 'organic cotton, crew neck, everyday wear, breathable, relaxed fit, t-shirt',
		'categories'            => 'Clothing, T-Shirts',
		'brands'                => 'Northwind Basics',
		'attributes'            => "Material: 100% organic cotton\nFit: Relaxed\nNeckline: Crew neck",
		'purchase_note'         => 'Thank you for your order. Wash cold and dry flat to keep your tee soft and in shape.',
		'variation_description' => 'This colour is garment-dyed for a soft, lived-in look. Same relaxed fit and organic cotton as the rest of the range.',
	);
	if ( isset( $map[ $task ] ) ) {
		return $map[ $task ];
	}
	if ( false !== strpos( $p, '"seo_title"' ) && false !== strpos( $p, 'JSON' ) ) {
		return '{"seo_title":"Organic Cotton Crew T-Shirt | Soft Everyday Tee","meta_description":"A breathable organic cotton crew-neck tee with a relaxed fit. Pre-shrunk, machine washable and made to last through daily wear.","focus_keywords":"organic cotton t-shirt"}';
	}
	if ( '' !== $task ) {
		// Server-built description-type tasks: the keyword checks below are for legacy prompts only
		// (product facts can mention "tags" or "comma").
		return wacdmg_mock_realistic_description();
	}
	if ( preg_match( '/"""(.*)"""/s', $p, $m ) ) {
		// Translation: a few word swaps keep the protected markers and markup intact.
		$map = array( 'soft' => 'suave', 'organic' => 'orgánico', 'cotton' => 'algodón', 'shirt' => 'camiseta', 'with' => 'con', 'and' => 'y', 'the' => 'el', 'for' => 'para', 'every' => 'cada', 'day' => 'día', 'wash' => 'lavar', 'cold' => 'en frío', 'care' => 'cuidado', 'guide' => 'guía', 'fit' => 'ajuste', 'relaxed' => 'holgado', 'breathable' => 'transpirable', 'is' => 'es', 'made' => 'hecha', 'of' => 'de', 'comfort' => 'comodidad', 'keep' => 'mantener' );
		return preg_replace_callback( '/\b[A-Za-z]+\b/', function ( $w ) use ( $map ) {
			$k = strtolower( $w[0] );
			return isset( $map[ $k ] ) ? $map[ $k ] : $w[0];
		}, $m[1] );
	}
	if ( false !== strpos( $p, 'Write an SEO meta title' ) ) {
		return 'Organic Cotton Crew T-Shirt | Soft Everyday Tee';
	}
	if ( false !== strpos( $p, 'Write an SEO meta description' ) ) {
		return 'A breathable organic cotton crew-neck tee with a relaxed fit. Pre-shrunk, machine washable and made to last through daily wear.';
	}
	if ( false !== strpos( $p, 'Suggest 3-5 focus keywords' ) ) {
		return 'organic cotton t-shirt, crew neck tee, everyday t-shirt';
	}
	if ( false !== stripos( $p, 'tags' ) && false !== stripos( $p, 'comma' ) ) {
		return 'organic cotton, crew neck, everyday wear, breathable, relaxed fit, t-shirt';
	}
	if ( false !== strpos( $p, 'Suggest 2-5 WooCommerce product categories' ) || false !== strpos( $p, 'Suggest 1-3 WordPress categories' ) ) {
		return 'Clothing, T-Shirts';
	}
	if ( false !== strpos( $p, 'Suggest 1-3 product brand' ) ) {
		return 'Northwind Basics';
	}
	if ( false !== stripos( $p, 'attribute' ) ) {
		return "Material: 100% organic cotton\nFit: Relaxed\nNeckline: Crew neck";
	}
	if ( false !== strpos( $p, 'Write a short WooCommerce product summary' ) || false !== strpos( $p, 'Summarize' ) || false !== strpos( $p, 'Write a short excerpt' ) ) {
		return 'A soft, breathable crew-neck tee in 100% organic cotton. Relaxed fit, pre-shrunk and easy to care for.';
	}
	if ( false !== strpos( $p, 'Improve this product title' ) || false !== strpos( $p, 'Improve this WordPress title' ) ) {
		return 'Organic Cotton Crew-Neck T-Shirt';
	}
	if ( false !== strpos( $p, 'Write a short WooCommerce purchase note' ) ) {
		return 'Thank you for your order. Wash cold and dry flat to keep your tee soft and in shape.';
	}
	if ( false !== strpos( $p, 'Write a short WooCommerce variation description' ) ) {
		return 'This colour is garment-dyed for a soft, lived-in look. Same relaxed fit and organic cotton as the rest of the range.';
	}
	if ( false !== strpos( $p, 'Write alt text for the attached image' ) || false !== strpos( $p, 'Write a concise, descriptive alt text' ) ) {
		return 'Folded white organic cotton t-shirt on a light wooden table';
	}
	if ( false !== strpos( $p, 'Write a short caption' ) || false !== strpos( $p, 'Write a concise image caption' ) ) {
		return 'Our everyday crew-neck tee, made from 100% organic cotton.';
	}
	if ( false !== strpos( $p, 'archive description' ) ) {
		return '<p>Everyday t-shirts in organic cotton: relaxed fits, crew and V necks, and colours that last wash after wash.</p>';
	}
	if ( false !== strpos( $p, 'Enhance this image generation prompt' ) ) {
		return 'Studio photo of a folded white organic cotton t-shirt on a light oak table, soft daylight, clean white background, high detail';
	}
	if ( false !== strpos( $p, 'Write content for the' ) || false !== strpos( $p, 'Improve this "' ) ) {
		return 'Made from 100% organic cotton with a relaxed, easy fit that keeps its shape wash after wash.';
	}
	return wacdmg_mock_realistic_description();
}

/**
 * Fixed synthetic product description used by the realistic scenarios.
 *
 * @return string
 */
function wacdmg_mock_realistic_description() {
	return '<p>This crew-neck tee is cut from soft, breathable organic cotton for all-day comfort. The relaxed fit layers easily under a jacket or works on its own.</p>'
		. '<ul><li>100% GOTS-certified organic cotton</li><li>Pre-shrunk, machine washable</li><li>Reinforced shoulder seams</li></ul>'
		. '<p>Wash cold and dry flat to keep it soft for years.</p>';
}

/**
 * Which server-built task a prompt is (WACDMG_Prompt_Builder task sentences), or '' for a legacy prompt.
 *
 * @param string $p Prompt.
 * @return string
 */
function wacdmg_mock_task( $p ) {
	$patterns = array(
		'seo'                   => '/"seo_title":"…"/u',
		'variation_description' => '/^Write a short description \(1–3 sentences\) of this specific variation/mu',
		'purchase_note'         => '/^Write a short purchase note/m',
		'brands'                => '/^Name the brand of the product/m',
		'attributes'            => '/^List the product attributes of/m',
		'categories'            => '/^Choose 1–3 (shop )?categories/mu',
		'tags'                  => '/^Suggest 5–10 tags/mu',
		'title'                 => '/^Suggest a clearer (product )?title/m',
		'summarize'             => '/^Summarize the current/m',
		'short_description'     => '/^Write (a short description of the product|an excerpt)/m',
		'improve'               => '/^Improve the current/m',
		'rewrite'               => '/^Rewrite the current/m',
		'description'           => '/^(Write a product description for|Expand the short current description|Write an introduction for the article)/m',
		'template'              => '/^Write the text the template instructions below ask for/m',
		'custom'                => '/^Write what the editor asks below/m',
	);
	foreach ( $patterns as $task => $re ) {
		if ( preg_match( $re, $p ) ) {
			return $task;
		}
	}
	return '';
}

/**
 * Parse the facts block of a task prompt into label => value.
 *
 * @param string $p Prompt.
 * @return array
 */
function wacdmg_mock_facts( $p ) {
	$facts = array();
	if ( preg_match( '/<data name="facts">\n(.*?)\n<\/data>/s', $p, $m ) ) {
		foreach ( explode( "\n", $m[1] ) as $line ) {
			$pos = strpos( $line, ': ' );
			if ( false !== $pos ) {
				$facts[ substr( $line, 0, $pos ) ] = substr( $line, $pos + 2 );
			}
		}
	}
	return $facts;
}

/**
 * Deterministic product-aware answer: uses only the facts in the prompt, never adds claims.
 *
 * @param string $p Prompt.
 * @return string
 */
function wacdmg_mock_product_text( $p ) {
	$task  = wacdmg_mock_task( $p );
	$facts = wacdmg_mock_facts( $p );
	$name  = $facts['Name'] ?? ( $facts['Title'] ?? 'This item' );
	$brand = $facts['Brand'] ?? '';
	$skip  = array( 'Name', 'Title', 'Brand', 'Categories', 'Tags', 'Product type', 'Options shoppers choose from', 'This variation' );
	$attrs = array_diff_key( $facts, array_flip( $skip ) );
	switch ( $task ) {
		case 'seo':
			$desc = $name . ( $attrs ? ' – ' . implode( ', ', array_map( function ( $k, $v ) { return strtolower( $k ) . ' ' . $v; }, array_keys( $attrs ), $attrs ) ) : '' ) . '.';
			return wp_json_encode( array( 'seo_title' => $name . ( $brand ? ' | ' . $brand : '' ), 'meta_description' => $desc, 'focus_keyword' => strtolower( $name ) ) );
		case 'tags':
			return implode( ', ', array_merge( array( strtolower( $name ) ), array_map( 'strtolower', array_values( $attrs ) ) ) );
		case 'categories':
			return $facts['Categories'] ?? 'Uncategorised goods';
		case 'brands':
			return '' !== $brand ? $brand : 'NONE';
		case 'attributes':
			return $attrs ? implode( "\n", array_map( function ( $k, $v ) { return $k . ': ' . $v; }, array_keys( $attrs ), $attrs ) ) : 'NONE';
		case 'title':
			return $name . ( $brand ? ' by ' . $brand : '' );
		case 'variation_description':
			return $name . ': ' . ( $facts['This variation'] ?? 'this option' ) . '.';
		case 'short_description':
		case 'summarize':
		case 'purchase_note':
			return $name . ( $brand ? ' from ' . $brand : '' ) . '.';
		default:
			$html = '<p>' . esc_html( $name ) . ( $brand ? ' from ' . esc_html( $brand ) : '' ) . '.</p>';
			if ( $attrs ) {
				$html .= '<ul>';
				foreach ( $attrs as $k => $v ) {
					$html .= '<li>' . esc_html( $k . ': ' . $v ) . '</li>';
				}
				$html .= '</ul>';
			}
			if ( isset( $facts['Options shoppers choose from'] ) ) {
				$html .= '<p>Options: ' . esc_html( $facts['Options shoppers choose from'] ) . '.</p>';
			}
			return $html;
	}
}

/**
 * Provider-shaped failure for a scenario, as the provider's API documents it.
 *
 * @param string $scenario Scenario.
 * @param string $host     Provider host.
 * @return array|WP_Error|null [ HTTP code, body array or raw string ], a transport error, or null (not a failure scenario).
 */
function wacdmg_mock_failure( $scenario, $host ) {
	$anthropic  = 'api.anthropic.com' === $host;
	$gemini     = 'generativelanguage.googleapis.com' === $host;
	$mistral    = 'api.mistral.ai' === $host;
	$openrouter = 'openrouter.ai' === $host;
	$together   = 'api.together.xyz' === $host;
	// A key-shaped string inside provider messages, to prove it is redacted before display.
	$leak = 'sk-test-invalid-SECRET1234567890';

	switch ( $scenario ) {
		case 'timeout':
			return new WP_Error( 'http_request_failed', 'cURL error 28: Operation timed out after 60001 milliseconds with 0 bytes received' );
		case 'network':
			return new WP_Error( 'http_request_failed', 'cURL error 6: Could not resolve host: ' . $host );
		case 'malformed':
			return array( 200, '{"choices":[{"message":{"content":"trunc' );
		case 'invalid_key':
			if ( $anthropic ) {
				return array( 401, array( 'type' => 'error', 'error' => array( 'type' => 'authentication_error', 'message' => 'invalid x-api-key' ) ) );
			}
			if ( $gemini ) {
				return array( 400, array( 'error' => array( 'code' => 400, 'message' => 'API key not valid. Please pass a valid API key.', 'status' => 'INVALID_ARGUMENT', 'details' => array( array( '@type' => 'type.googleapis.com/google.rpc.ErrorInfo', 'reason' => 'API_KEY_INVALID' ) ) ) ) );
			}
			if ( $mistral ) {
				return array( 401, array( 'message' => 'Unauthorized', 'request_id' => 'mock' ) );
			}
			if ( $openrouter ) {
				return array( 401, array( 'error' => array( 'message' => 'No auth credentials found', 'code' => 401 ) ) );
			}
			return array( 401, array( 'error' => array( 'message' => 'Incorrect API key provided: ' . $leak . '. You can find your API key at https://platform.openai.com/account/api-keys.', 'type' => 'invalid_request_error', 'code' => 'invalid_api_key' ) ) );
		case 'no_credit':
			if ( $anthropic ) {
				return array( 400, array( 'type' => 'error', 'error' => array( 'type' => 'invalid_request_error', 'message' => 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.' ) ) );
			}
			if ( $openrouter ) {
				return array( 402, array( 'error' => array( 'message' => 'Insufficient credits. Add more using https://openrouter.ai/settings/credits', 'code' => 402 ) ) );
			}
			if ( $together ) {
				return array( 402, array( 'error' => array( 'message' => 'Credit limit exceeded. Please add a payment method.', 'type' => 'credit_limit' ) ) );
			}
			if ( $mistral ) {
				return array( 402, array( 'object' => 'error', 'message' => 'Payment required: no active subscription or credits.', 'type' => 'payment_required', 'code' => '3000' ) );
			}
			return array( 429, array( 'error' => array( 'message' => 'You exceeded your current quota, please check your plan and billing details.', 'type' => 'insufficient_quota', 'code' => 'insufficient_quota' ) ) );
		case 'rate_limit':
			if ( $anthropic ) {
				return array( 429, array( 'type' => 'error', 'error' => array( 'type' => 'rate_limit_error', 'message' => 'Number of request tokens has exceeded your per-minute rate limit.' ) ) );
			}
			if ( $gemini ) {
				return array( 429, array( 'error' => array( 'code' => 429, 'message' => 'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.', 'status' => 'RESOURCE_EXHAUSTED' ) ) );
			}
			if ( $mistral ) {
				return array( 429, array( 'message' => 'Requests rate limit exceeded' ) );
			}
			return array( 429, array( 'error' => array( 'message' => 'Rate limit reached for requests. Please try again in 20s.', 'type' => 'requests', 'code' => 'rate_limit_exceeded' ) ) );
		case 'model_gone':
			if ( $anthropic ) {
				return array( 404, array( 'type' => 'error', 'error' => array( 'type' => 'not_found_error', 'message' => 'model: claude-old' ) ) );
			}
			if ( $gemini ) {
				return array( 404, array( 'error' => array( 'code' => 404, 'message' => 'models/gemini-old is not found for API version v1beta, or is not supported for generateContent.', 'status' => 'NOT_FOUND' ) ) );
			}
			if ( $mistral ) {
				return array( 400, array( 'object' => 'error', 'message' => 'Invalid model: mistral-old', 'type' => 'invalid_model', 'param' => null, 'code' => '1500' ) );
			}
			if ( $openrouter ) {
				return array( 400, array( 'error' => array( 'message' => 'vendor/old-model is not a valid model ID', 'code' => 400 ) ) );
			}
			if ( 'api.groq.com' === $host ) {
				return array( 400, array( 'error' => array( 'message' => 'The model `mixtral-8x7b-32768` has been decommissioned and is no longer supported.', 'type' => 'invalid_request_error', 'code' => 'model_decommissioned' ) ) );
			}
			return array( 404, array( 'error' => array( 'message' => 'The model `gpt-old` does not exist or you do not have access to it.', 'type' => 'invalid_request_error', 'code' => 'model_not_found' ) ) );
		case 'access_denied':
			if ( $gemini ) {
				return array( 403, array( 'error' => array( 'code' => 403, 'message' => 'Generative Language API has not been used in project 123 before or it is disabled.', 'status' => 'PERMISSION_DENIED' ) ) );
			}
			if ( $openrouter ) {
				return array( 403, array( 'error' => array( 'message' => 'vendor/model requires moderation on OpenRouter. Your input was flagged for "violence".', 'code' => 403, 'metadata' => array( 'reasons' => array( 'violence' ) ) ) ) );
			}
			return array( 403, array( 'error' => array( 'message' => 'Country, region, or territory not supported', 'type' => 'request_forbidden', 'code' => 'unsupported_country_region_territory' ) ) );
		case 'server_error':
			if ( $gemini ) {
				return array( 500, array( 'error' => array( 'code' => 500, 'message' => 'An internal error has occurred.', 'status' => 'INTERNAL' ) ) );
			}
			return array( 503, '<!DOCTYPE html><html><head><title>503 Service Unavailable</title></head><body>down</body></html>' );
		case 'overloaded':
			if ( $anthropic ) {
				return array( 529, array( 'type' => 'error', 'error' => array( 'type' => 'overloaded_error', 'message' => 'Overloaded' ) ) );
			}
			return array( 503, array( 'error' => array( 'message' => 'The server is overloaded. Please try again later.' ) ) );
		case 'empty':
			if ( $anthropic ) {
				return array( 200, array( 'type' => 'message', 'content' => array(), 'stop_reason' => 'end_turn' ) );
			}
			if ( $gemini ) {
				return array( 200, array( 'candidates' => array( array( 'content' => array( 'parts' => array( array( 'text' => '' ) ) ), 'finishReason' => 'STOP' ) ) ) );
			}
			if ( $together ) {
				return array( 200, array( 'data' => array() ) );
			}
			return array( 200, array( 'choices' => array( array( 'message' => array( 'content' => '' ), 'finish_reason' => 'stop' ) ) ) );
		case 'refusal':
			if ( $anthropic ) {
				return array( 200, array( 'type' => 'message', 'content' => array(), 'stop_reason' => 'refusal' ) );
			}
			if ( $gemini ) {
				return array( 200, array( 'candidates' => array( array( 'finishReason' => 'SAFETY', 'safetyRatings' => array() ) ) ) );
			}
			if ( $together ) {
				return array( 400, array( 'error' => array( 'message' => 'NSFW content detected in the prompt. Try a different prompt.', 'type' => 'invalid_request_error' ) ) );
			}
			if ( $openrouter || $mistral || 'api.groq.com' === $host ) {
				return array( 200, array( 'choices' => array( array( 'message' => array( 'content' => '' ), 'finish_reason' => 'content_filter' ) ) ) );
			}
			return array( 200, array( 'choices' => array( array( 'message' => array( 'content' => null, 'refusal' => 'I can\'t help with that request.' ), 'finish_reason' => 'stop' ) ) ) );
		case 'reasoning_only':
			if ( $anthropic ) {
				return array( 200, array( 'content' => array( array( 'type' => 'thinking', 'thinking' => 'Considering the product...' ) ), 'stop_reason' => 'max_tokens' ) );
			}
			if ( $gemini ) {
				return array( 200, array( 'candidates' => array( array( 'content' => array( 'parts' => array( array( 'text' => 'Thinking about it', 'thought' => true ) ) ), 'finishReason' => 'MAX_TOKENS' ) ) ) );
			}
			if ( $mistral ) {
				return array( 200, array( 'choices' => array( array( 'message' => array( 'content' => array( array( 'type' => 'thinking', 'thinking' => array( array( 'type' => 'text', 'text' => 'Let me think' ) ) ) ) ), 'finish_reason' => 'length' ) ) ) );
			}
			if ( 'api.groq.com' === $host || $openrouter ) {
				return array( 200, array( 'choices' => array( array( 'message' => array( 'content' => '<think>Let me consider the product and' ), 'finish_reason' => 'length' ) ) ) );
			}
			return array( 200, array( 'choices' => array( array( 'message' => array( 'content' => '', 'reasoning_content' => 'Thinking...' ), 'finish_reason' => 'length' ) ) ) );
		case 'embedded_error':
			// OpenRouter: the upstream provider failed after the response started (HTTP 200).
			return array( 200, array( 'error' => array( 'message' => 'Upstream provider returned an error: overloaded', 'code' => 502 ) ) );
	}
	return null;
}

/**
 * Provider-shaped success body.
 *
 * @param string $host Host.
 * @param string $path Path.
 * @param string $text Text.
 * @return array
 */
function wacdmg_mock_success_body( $host, $path, $text, $scenario = 'ok', $prompt = '' ) {
	// Together and OpenAI image APIs both answer with data[0].b64_json.
	if ( in_array( $host, array( 'api.together.xyz', 'api.openai.com' ), true ) && false !== strpos( $path, '/images/' ) ) {
		// 1x1 PNG.
		return array( 'data' => array( array( 'b64_json' => 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' ) ) );
	}
	if ( 'multi_block' === $scenario ) {
		$half = (int) floor( strlen( $text ) / 2 );
		$a    = substr( $text, 0, $half );
		$b    = substr( $text, $half );
		if ( 'generativelanguage.googleapis.com' === $host ) {
			return array( 'candidates' => array( array( 'content' => array( 'parts' => array( array( 'text' => 'Plan: be brief.', 'thought' => true ), array( 'text' => $a ), array( 'text' => $b ) ) ), 'finishReason' => 'STOP' ) ) );
		}
		if ( 'api.anthropic.com' === $host ) {
			return array( 'content' => array( array( 'type' => 'thinking', 'thinking' => 'Plan: be brief.', 'signature' => 'x' ), array( 'type' => 'text', 'text' => $a ), array( 'type' => 'text', 'text' => $b ) ), 'stop_reason' => 'end_turn' );
		}
		return array( 'choices' => array( array( 'message' => array( 'content' => array( array( 'type' => 'thinking', 'thinking' => array( array( 'type' => 'text', 'text' => 'Plan: be brief.' ) ) ), array( 'type' => 'text', 'text' => $a ), array( 'type' => 'text', 'text' => $b ) ) ), 'finish_reason' => 'stop' ) ) );
	}
	if ( 'think_tags' === $scenario ) {
		$text = "<think>\nThe user wants a description.\n</think>\n\n" . $text;
	}
	if ( false !== strpos( $path, '/models' ) && false === strpos( $path, ':generateContent' ) ) {
		if ( 'generativelanguage.googleapis.com' === $host ) {
			return array( 'models' => array( array( 'name' => 'models/gemini-mock', 'displayName' => 'Gemini Mock', 'supportedGenerationMethods' => array( 'generateContent' ) ) ) );
		}
		return array( 'data' => array( array( 'id' => 'mock-model-1' ), array( 'id' => 'gpt-5.4-mini' ) ) );
	}
	// Token usage in each provider's own shape (fixed estimate: 1 token per 4 bytes), unless "no_usage".
	$in  = (int) ceil( strlen( $prompt ) / 4 );
	$out = (int) ceil( strlen( $text ) / 4 );
	$use = 'no_usage' !== $scenario;
	if ( 'generativelanguage.googleapis.com' === $host ) {
		$body = array( 'candidates' => array( array( 'content' => array( 'parts' => array( array( 'text' => $text ) ) ) ) ) );
		if ( $use ) {
			$body['usageMetadata'] = array( 'promptTokenCount' => $in, 'candidatesTokenCount' => $out, 'totalTokenCount' => $in + $out );
		}
		return $body;
	}
	if ( 'api.anthropic.com' === $host ) {
		$body = array( 'content' => array( array( 'type' => 'text', 'text' => $text ) ) );
		if ( $use ) {
			$body['usage'] = array( 'input_tokens' => $in, 'output_tokens' => $out );
		}
		return $body;
	}
	$body = array( 'choices' => array( array( 'message' => array( 'content' => $text ) ) ) );
	if ( $use ) {
		$body['usage'] = array( 'prompt_tokens' => $in, 'completion_tokens' => $out, 'total_tokens' => $in + $out );
	}
	return $body;
}

add_filter(
	'pre_http_request',
	function ( $pre, $args, $url ) {
		$host = (string) wp_parse_url( $url, PHP_URL_HOST );
		$path = (string) wp_parse_url( $url, PHP_URL_PATH );

		$local = in_array( $host, array( 'localhost', '127.0.0.1', '' ), true );
		if ( $local ) {
			return $pre;
		}

		$log   = get_option( 'wacdmg_mock_log', array() );
		$log[] = strtoupper( $args['method'] ?? 'GET' ) . ' ' . $host . $path;
		update_option( 'wacdmg_mock_log', array_slice( $log, -200 ), false );

		if ( ! in_array( $host, WACDMG_MOCK_HOSTS, true ) ) {
			return new WP_Error( 'wacdmg_mock_blocked', 'Outbound HTTP blocked on the test site: ' . $host );
		}

		// The timeout each provider request was sent with (host + path + seconds), so tests can check it without waiting.
		$timeouts   = (array) get_option( 'wacdmg_mock_timeouts', array() );
		$timeouts[] = array( 'url' => $host . $path, 'timeout' => $args['timeout'] ?? null );
		update_option( 'wacdmg_mock_timeouts', array_slice( $timeouts, -50 ), false );

		$scenario = (string) get_option( 'wacdmg_mock_scenario', 'ok' );
		// Browser tests pick a scenario per request with a cookie (test site only).
		if ( isset( $_COOKIE['wacdmg_mock_scenario'] ) && preg_match( '/^[a-z_]+$/', (string) $_COOKIE['wacdmg_mock_scenario'] ) ) {
			$scenario = (string) $_COOKIE['wacdmg_mock_scenario'];
		}
		// One request can override it with a header (a browser cannot replace a cookie on a single request).
		if ( isset( $_SERVER['HTTP_X_WACDMG_MOCK_SCENARIO'] ) && preg_match( '/^[a-z_]+$/', (string) $_SERVER['HTTP_X_WACDMG_MOCK_SCENARIO'] ) ) {
			$scenario = (string) $_SERVER['HTTP_X_WACDMG_MOCK_SCENARIO'];
		}
		$body     = isset( $args['body'] ) ? (string) $args['body'] : '';
		$decoded  = json_decode( $body, true );
		$prompt   = '';
		if ( is_array( $decoded ) ) {
			array_walk_recursive( $decoded, function ( $v, $k ) use ( &$prompt ) {
				if ( is_string( $v ) && in_array( $k, array( 'content', 'text' ), true ) ) {
					$prompt .= $v . "\n";
				}
			} );
		}

		$is_listing = false !== strpos( $path, '/models' ) && false === strpos( $path, ':generateContent' );
		if ( '' !== $prompt && ! $is_listing ) {
			update_option( 'wacdmg_mock_last_prompt', $prompt, false );
		}

		$respond = function ( $code, $data ) {
			return array(
				'headers'  => array( 'content-type' => 'application/json' ),
				'body'     => is_string( $data ) ? $data : wp_json_encode( $data ),
				'response' => array( 'code' => $code, 'message' => get_status_header_desc( $code ) ),
				'cookies'  => array(),
				'filename' => null,
			);
		};

		// "slow": a normal answer after a delay, so screenshots can show loading states.
		// "slow_realistic": the same, with the readable "realistic" copy.
		if ( 'slow' === $scenario || 'slow_realistic' === $scenario ) {
			sleep( 5 );
			$scenario = 'slow' === $scenario ? 'ok' : 'realistic';
		}

		// Model lists and key checks always succeed unless the scenario is a key or transport failure.
		$listing = false !== strpos( $path, '/models' ) && false === strpos( $path, ':generateContent' );
		if ( ! $listing || in_array( $scenario, array( 'invalid_key', 'timeout', 'network' ), true ) ) {
			$failure = wacdmg_mock_failure( $scenario, $host );
			if ( is_wp_error( $failure ) ) {
				return $failure;
			}
			if ( is_array( $failure ) ) {
				return $respond( $failure[0], $failure[1] );
			}
		}

		return $respond( 200, wacdmg_mock_success_body( $host, $path, wacdmg_mock_text( 'no_usage' === $scenario ? 'ok' : $scenario, $prompt ), $scenario, $prompt ) );
	},
	1,
	3
);
