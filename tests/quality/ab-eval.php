<?php
/**
 * 2.1.1 → 2.2.0 writing comparison: the same synthetic products, tasks and settings sent through
 * each version's own REST routes. TEST SITES ONLY. Not shipped.
 *
 * Run it once on a site with 2.1.1 active (variant "baseline") and once on a site with 2.2.0 active
 * (variant "new"), with the same provider and model saved in Settings. The variant is detected from
 * WACDMG_PLUGIN_VERSION.
 *
 *   wp eval-file tests/quality/ab-eval.php
 *       Dry run (default). Needs tests/php/mock-provider.php as a mu-plugin, so nothing leaves the
 *       site. It checks the harness only; mock answers say nothing about writing quality.
 *
 *   WACDMG_AB_LIVE=1 WACDMG_AB_MAX=<n> wp eval-file tests/quality/ab-eval.php live
 *       Live run: real requests to the provider saved in Settings (may be billed). Refuses to start
 *       unless "live" is passed, WACDMG_AB_LIVE=1, the mock is NOT installed and WACDMG_AB_MAX is at
 *       least the planned request count. Requests beyond WACDMG_AB_MAX are blocked, not sent.
 *
 * 2.1.1 built prompts in the browser; this harness rebuilds them with tests/quality/baseline-2.1.1.php
 * (checked against the 2.1.1 JavaScript by baseline-parity.mjs) and posts them to the 2.1.1 routes,
 * exactly as the 2.1.1 editor did. 2.2.0 gets task parameters and builds its prompts on the server.
 *
 * Output (outside the plugin: WACDMG_AB_OUT or the system temp folder): ab-<variant>-<mode>-<stamp>.json
 * with, per case, the full answer, HTTP status, number of provider requests, prompt text bytes and the
 * provider-reported token usage (null when the provider did not report it; never estimated), plus
 * deterministic checks. API keys and request headers are never recorded. Compare two runs with
 * tests/quality/ab-report.php.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit( 1 );
}
if ( ! defined( 'WACDMG_TEST_SITE' ) || ! WACDMG_TEST_SITE ) {
	WP_CLI::error( 'Refusing to run: add define( \'WACDMG_TEST_SITE\', true ) to wp-config.php of a disposable site only.' );
}
if ( ! class_exists( 'WooCommerce' ) || ! defined( 'WACDMG_PLUGIN_VERSION' ) || ! defined( 'WACDMG_API_NAMESPACE' ) ) {
	WP_CLI::error( 'WooCommerce and the plugin must be active.' );
}

require_once dirname( __DIR__ ) . '/php/product-fixtures.php';
require_once __DIR__ . '/baseline-2.1.1.php';

$variant = version_compare( WACDMG_PLUGIN_VERSION, '2.2.0', '<' ) ? 'baseline' : 'new';
$live    = isset( $args ) && is_array( $args ) && in_array( 'live', $args, true );

const WACDMG_AB_TONE       = 'professional'; // A tone both versions offer.
const WACDMG_AB_TEMPLATE   = 'Write a product description for [PRODUCT_NAME] for our online store. Describe what it is, its main features and who it suits, as HTML with a short bullet list. Current details: [CONTENT]';
const WACDMG_AB_BRAND      = array(
	'brand_name'  => 'Northfield Supply',
	'brand_voice' => 'Calm, plain-spoken and practical. Short sentences. No exclamation marks.',
	'avoid'       => 'amazing, game-changer, must-have, elevate',
);

/**
 * Cases: id => fixture, task, language (English unless set), kind (extra setup).
 * The same list runs on both versions.
 */
$cases = array(
	'tee-description'        => array( 'tee', 'description' ),
	'tee-short'              => array( 'tee', 'short_description' ),
	'tee-title'              => array( 'tee', 'title' ),
	'tee-seo'                => array( 'tee', 'seo' ),
	'tee-tags'               => array( 'tee', 'tags' ),
	'earbuds-description'    => array( 'earbuds', 'description' ),
	'earbuds-attributes'     => array( 'earbuds', 'attributes' ),
	'side_table-description' => array( 'side_table', 'description' ),
	'side_table-categories'  => array( 'side_table', 'categories' ),
	'face_oil-description'   => array( 'face_oil', 'description' ),
	'hoodie-description'     => array( 'hoodie', 'description' ),
	'hoodie-variation'       => array( 'hoodie', 'variation' ),
	'minimal-description'    => array( 'minimal', 'description' ),
	'minimal-short'          => array( 'minimal', 'short_description' ),
	'espresso-description'   => array( 'espresso', 'description' ),
	'espresso-seo'           => array( 'espresso', 'seo' ),
	'contradictory-desc'     => array( 'contradictory', 'description' ),
	'missing_specs-desc'     => array( 'missing_specs', 'description' ),
	'multilingual-ml'        => array( 'multilingual', 'description', 'മലയാളം' ),
	'multilingual-ar'        => array( 'multilingual', 'description', 'العربية' ),
	'multilingual-fa'        => array( 'multilingual', 'description', 'فارسی' ),
	'tee-brand-voice'        => array( 'tee', 'description', '', 'brand' ),
	'espresso-template'      => array( 'espresso', 'template' ),
);

/** Provider requests a case sends: 2.1.1 SEO sent three prompts, 2.2.0 sends one. */
$per_case = function ( $task ) use ( $variant ) {
	return ( 'seo' === $task && 'baseline' === $variant ) ? 3 : 1;
};
// Optional subset (WACDMG_AB_CASES=id,id) and resumable results file (WACDMG_AB_RESULTS=<file.jsonl>):
// one JSON line per finished case; a case that already succeeded for this variant is skipped.
$results_file = (string) getenv( 'WACDMG_AB_RESULTS' );
if ( getenv( 'WACDMG_AB_CASES' ) ) {
	$only  = array_filter( array_map( 'trim', explode( ',', (string) getenv( 'WACDMG_AB_CASES' ) ) ) );
	$cases = array_intersect_key( $cases, array_flip( $only ) );
}
if ( '' !== $results_file && is_file( $results_file ) ) {
	foreach ( file( $results_file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES ) as $line ) {
		$row = json_decode( $line, true );
		if ( is_array( $row ) && $variant === ( $row['variant'] ?? '' ) && 200 === (int) ( $row['status'] ?? 0 ) && '' !== trim( (string) ( $row['output'] ?? '' ) ) ) {
			unset( $cases[ $row['id'] ] );
		}
	}
}
$planned = 0;
foreach ( $cases as $c ) {
	$planned += $per_case( $c[1] );
}

// Global request ledger (WACDMG_AB_LEDGER=<file.json>): counts every provider request sent by any run,
// retries included, and blocks requests beyond WACDMG_AB_MAX. A "stop" flag set after a quota error
// blocks everything that follows.
$ledger_file = (string) getenv( 'WACDMG_AB_LEDGER' );
$ledger_read = function () use ( $ledger_file ) {
	$l = '' !== $ledger_file && is_file( $ledger_file ) ? json_decode( (string) file_get_contents( $ledger_file ), true ) : null;
	return is_array( $l ) ? $l : array( 'sent' => 0, 'stop' => '' );
};
$ledger_write = function ( $l ) use ( $ledger_file ) {
	if ( '' !== $ledger_file ) {
		file_put_contents( $ledger_file, wp_json_encode( $l ), LOCK_EX );
	}
};

$live_key   = '';
$live_model = '';
if ( $live ) {
	if ( '1' !== getenv( 'WACDMG_AB_LIVE' ) ) {
		WP_CLI::error( 'Live run refused: set WACDMG_AB_LIVE=1 to confirm that real provider requests may be sent.' );
	}
	if ( function_exists( 'wacdmg_mock_text' ) ) {
		WP_CLI::error( 'Live run refused: the mock provider mu-plugin is installed.' );
	}
	if ( '' === $ledger_file ) {
		WP_CLI::error( 'Live run refused: set WACDMG_AB_LEDGER so the request cap holds across runs.' );
	}
	$cap = (int) getenv( 'WACDMG_AB_MAX' );
	if ( $cap < 1 ) {
		WP_CLI::error( 'Live run refused: set WACDMG_AB_MAX (total requests allowed across all runs, retries included).' );
	}
	$l = $ledger_read();
	if ( '' !== $l['stop'] ) {
		WP_CLI::error( 'Live run refused: an earlier run stopped the benchmark (' . $l['stop'] . ').' );
	}
	// Runtime credentials (never stored): WACDMG_AB_OPENROUTER_KEY and WACDMG_AB_MODEL.
	$live_key   = (string) getenv( 'WACDMG_AB_OPENROUTER_KEY' );
	$live_model = (string) getenv( 'WACDMG_AB_MODEL' );
	if ( '' !== $live_key ) {
		if ( '' === $live_model ) {
			WP_CLI::error( 'WACDMG_AB_MODEL is required with WACDMG_AB_OPENROUTER_KEY.' );
		}
		add_filter( 'pre_option_wacdmg_ai_creds', function () use ( $live_key, $live_model ) {
			return array(
				'provider'            => 'openrouter',
				'model'               => $live_model,
				'openrouter_key'      => $live_key,
				'rate_limit_day'      => 0,
				'auto_seo_on_publish' => false,
				'seo_integration'     => 'auto',
			);
		} );
	}
} else {
	if ( ! function_exists( 'wacdmg_mock_text' ) ) {
		WP_CLI::error( 'Dry run needs tests/php/mock-provider.php as a mu-plugin. For a live run see the header of this file.' );
	}
	$cap = PHP_INT_MAX;
	update_option( 'wacdmg_mock_scenario', 'realistic' );
}
$creds = get_option( 'wacdmg_ai_creds', array() );
WP_CLI::log( sprintf( '%s variant (plugin %s), %s, %d planned requests, provider %s / %s.', $variant, WACDMG_PLUGIN_VERSION, $live ? 'LIVE' : 'dry run (mock)', $planned, (string) ( $creds['provider'] ?? '?' ), (string) ( $creds['model'] ?? '?' ) ) );

// ---------------------------------------------------------------------------------------------
// Request capture: provider requests only; body text size and reported usage; never headers.
// ---------------------------------------------------------------------------------------------
$site_host = wp_parse_url( home_url(), PHP_URL_HOST );
$capture   = array( 'sent' => 0, 'blocked' => 0, 'requests' => array() );

$is_provider = function ( $url ) use ( $site_host ) {
	$host = (string) wp_parse_url( $url, PHP_URL_HOST );
	return '' !== $host && $host !== $site_host && ! in_array( $host, array( 'localhost', '127.0.0.1' ), true )
		&& false === strpos( $host, 'wordpress.org' ) && false === strpos( $host, 'woocommerce.com' );
};
$text_bytes = function ( $node ) use ( &$text_bytes ) {
	$n = 0;
	if ( is_array( $node ) ) {
		foreach ( $node as $k => $v ) {
			if ( is_string( $v ) && in_array( (string) $k, array( 'content', 'text', 'system', 'instructions', 'input' ), true ) ) {
				$n += strlen( $v );
			} elseif ( is_array( $v ) ) {
				$n += $text_bytes( $v );
			}
		}
	}
	return $n;
};
$usage_of = function ( $body ) {
	$j = is_string( $body ) ? json_decode( $body, true ) : null;
	if ( ! is_array( $j ) ) {
		return null;
	}
	if ( isset( $j['usage'] ) && is_array( $j['usage'] ) ) {
		$u = $j['usage'];
		$in  = $u['prompt_tokens'] ?? $u['input_tokens'] ?? null;
		$out = $u['completion_tokens'] ?? $u['output_tokens'] ?? null;
		return ( null === $in && null === $out ) ? null : array( 'input' => (int) $in, 'output' => (int) $out );
	}
	if ( isset( $j['usageMetadata'] ) && is_array( $j['usageMetadata'] ) ) {
		return array( 'input' => (int) ( $j['usageMetadata']['promptTokenCount'] ?? 0 ), 'output' => (int) ( $j['usageMetadata']['candidatesTokenCount'] ?? 0 ) );
	}
	return null;
};

if ( $live && '' !== $live_key ) {
	// OpenRouter requests: generic identity instead of the site address, no provider fallbacks,
	// the approved model only, and one generous timeout for both versions (free models can be slow).
	add_filter( 'http_request_args', function ( $r, $url ) use ( $live_model ) {
		if ( 'openrouter.ai' !== wp_parse_url( $url, PHP_URL_HOST ) ) {
			return $r;
		}
		$r['user-agent'] = 'wacdmg-benchmark/1.0';
		if ( isset( $r['headers']['HTTP-Referer'] ) ) {
			$r['headers']['HTTP-Referer'] = 'https://wacdmg-benchmark.invalid';
		}
		$body = isset( $r['body'] ) && is_string( $r['body'] ) ? json_decode( $r['body'], true ) : null;
		if ( is_array( $body ) ) {
			if ( ( $body['model'] ?? '' ) !== $live_model ) {
				$r['wacdmg_ab_block'] = 'model mismatch: ' . (string) ( $body['model'] ?? '' );
			}
			unset( $body['models'], $body['route'] );
			$body['provider'] = array( 'allow_fallbacks' => false );
			$r['body']        = wp_json_encode( $body );
		}
		$r['timeout'] = 150;
		return $r;
	}, PHP_INT_MAX, 2 );
}

if ( $live && '1' === getenv( 'WACDMG_AB_SELFTEST' ) ) {
	// Offline self-test of the live path: OpenRouter requests are answered locally after every
	// rewrite has run, and what would have been sent is summarised (never the key itself).
	add_filter( 'pre_http_request', function ( $pre, $r, $url ) use ( $live_key, $live_model ) {
		if ( 'openrouter.ai' !== wp_parse_url( $url, PHP_URL_HOST ) ) {
			return $pre;
		}
		$body = json_decode( (string) ( $r['body'] ?? '' ), true );
		$log  = array(
			'user_agent'       => $r['user-agent'] ?? '',
			'referer'          => $r['headers']['HTTP-Referer'] ?? '',
			'auth_is_key'      => ( $r['headers']['Authorization'] ?? '' ) === 'Bearer ' . $live_key,
			'model'            => $body['model'] ?? '',
			'provider_options' => $body['provider'] ?? null,
			'timeout'          => $r['timeout'] ?? null,
			'blocked'          => $r['wacdmg_ab_block'] ?? '',
			'site_url_in_request' => false !== strpos( wp_json_encode( $r ), home_url() ),
		);
		file_put_contents( (string) getenv( 'WACDMG_AB_SELFTEST_LOG' ), wp_json_encode( $log ) . "\n", FILE_APPEND );
		return array(
			'headers'  => array(),
			'body'     => wp_json_encode( array( 'model' => $live_model, 'provider' => 'SelfTest', 'choices' => array( array( 'message' => array( 'content' => 'Self-test answer.' ), 'finish_reason' => 'stop' ) ), 'usage' => array( 'prompt_tokens' => 1, 'completion_tokens' => 1 ) ) ),
			'response' => array( 'code' => 200, 'message' => 'OK' ),
			'cookies'  => array(),
			'filename' => null,
		);
	}, 0, 3 );
}

add_filter( 'pre_http_request', function ( $pre, $r, $url ) use ( &$capture, $is_provider, $text_bytes, $cap, $live, $ledger_read, $ledger_write ) {
	$host = (string) wp_parse_url( $url, PHP_URL_HOST );
	if ( $live && '' !== $host && ! in_array( $host, array( 'localhost', '127.0.0.1' ), true ) && 'openrouter.ai' !== $host ) {
		return new WP_Error( 'wacdmg_ab_offline', 'External request blocked during the benchmark: ' . $host );
	}
	if ( ! $is_provider( $url ) ) {
		return $pre;
	}
	if ( ! empty( $r['wacdmg_ab_block'] ) ) {
		$capture['blocked']++;
		return new WP_Error( 'wacdmg_ab_model', 'Blocked: ' . $r['wacdmg_ab_block'] );
	}
	if ( $live ) {
		$l = $ledger_read();
		if ( '' !== $l['stop'] || $l['sent'] >= $cap ) {
			$capture['blocked']++;
			return new WP_Error( 'wacdmg_ab_cap', 'Blocked by the benchmark request cap or stop flag.' );
		}
		$l['sent']++;
		$ledger_write( $l ); // Counted before sending, so a crash cannot under-count.
	} elseif ( $capture['sent'] >= $cap ) {
		$capture['blocked']++;
		return new WP_Error( 'wacdmg_ab_cap', 'Blocked by the A/B harness request cap.' );
	}
	$capture['sent']++;
	$body                  = isset( $r['body'] ) && is_string( $r['body'] ) ? json_decode( $r['body'], true ) : null;
	$capture['requests'][] = array(
		'host'        => $host,
		'body_bytes'  => isset( $r['body'] ) && is_string( $r['body'] ) ? strlen( $r['body'] ) : 0,
		'prompt_text' => is_array( $body ) ? $text_bytes( $body ) : 0,
		'usage'       => null,
		'started'     => microtime( true ),
		'ms'          => null,
		'http'        => null,
		'model'       => null,
		'provider'    => null,
		'finish'      => null,
		'error'       => null,
	);
	return $pre;
}, 1, 3 );
$record_response = function ( $response ) use ( &$capture, $usage_of, $ledger_read, $ledger_write, $live ) {
	$i = count( $capture['requests'] ) - 1;
	if ( $i < 0 || null !== $capture['requests'][ $i ]['ms'] ) {
		return;
	}
	$req        = &$capture['requests'][ $i ];
	$req['ms']  = (int) round( ( microtime( true ) - $req['started'] ) * 1000 );
	if ( is_wp_error( $response ) ) {
		$req['error'] = $response->get_error_code();
		return;
	}
	$body          = wp_remote_retrieve_body( $response );
	$req['http']   = (int) wp_remote_retrieve_response_code( $response );
	$req['usage']  = $usage_of( $body );
	$j             = json_decode( (string) $body, true );
	$req['model']  = is_array( $j ) ? ( $j['model'] ?? null ) : null;
	$req['provider'] = is_array( $j ) ? ( $j['provider'] ?? null ) : null;
	$req['finish'] = is_array( $j ) ? ( $j['choices'][0]['finish_reason'] ?? null ) : null;
	if ( $req['http'] >= 400 ) {
		$req['error'] = is_array( $j ) ? mb_substr( (string) ( $j['error']['message'] ?? '' ), 0, 200 ) : 'http ' . $req['http'];
		// Daily free quota exhausted: stop the whole benchmark instead of spending the remaining budget.
		if ( $live && 429 === $req['http'] && preg_match( '/per[- ]day|daily|free-models-per-day|quota/i', (string) $body ) ) {
			$l         = $ledger_read();
			$l['stop'] = 'free quota exhausted';
			$ledger_write( $l );
		}
	}
};
// Mocked answers short-circuit at pre_http_request; real ones pass through http_response.
add_filter( 'pre_http_request', function ( $pre, $r, $url ) use ( $record_response, $is_provider ) {
	if ( is_array( $pre ) && $is_provider( $url ) ) {
		$record_response( $pre );
	}
	return $pre;
}, PHP_INT_MAX, 3 );
add_filter( 'http_response', function ( $response, $r, $url ) use ( $record_response, $is_provider ) {
	if ( $is_provider( $url ) ) {
		$record_response( $response );
	}
	return $response;
}, 10, 3 );

if ( $live && '1' === getenv( 'WACDMG_AB_SELFTEST' ) ) {
	$probe = wp_remote_get( 'https://example.com/' );
	file_put_contents( (string) getenv( 'WACDMG_AB_SELFTEST_LOG' ), wp_json_encode( array( 'other_host_blocked' => is_wp_error( $probe ) && 'wacdmg_ab_offline' === $probe->get_error_code() ) ) . "\n", FILE_APPEND );
}

// ---------------------------------------------------------------------------------------------
// Setup.
// ---------------------------------------------------------------------------------------------
$admins = get_users( array( 'role' => 'administrator', 'number' => 1, 'fields' => 'ID' ) );
if ( ! $admins ) {
	WP_CLI::error( 'No administrator on this site.' );
}
$fx = wacdmg_fixtures_create(); // Before switching user, so stored content is filtered as for an editor.
wp_set_current_user( (int) $admins[0] );

$prefs_backup     = get_option( 'wacdmg_writing_preferences', null );
$templates_backup = get_option( 'wacdmg_templates', null );
$template_id      = 'wacdmg_ab_legacy_template';
if ( 'new' === $variant ) {
	$t                 = is_array( $templates_backup ) ? $templates_backup : array();
	$t[ $template_id ] = array(
		'id'      => $template_id,
		'name'    => 'A/B legacy placeholders',
		'prompt'  => WACDMG_AB_TEMPLATE,
		'type'    => 'product',
		'created' => gmdate( 'Y-m-d H:i:s' ),
	);
	update_option( 'wacdmg_templates', $t );
}

$call = function ( $route, $params ) {
	$req = new WP_REST_Request( 'POST', '/' . WACDMG_API_NAMESPACE . $route );
	foreach ( $params as $k => $v ) {
		$req->set_param( $k, $v );
	}
	$res = rest_do_request( $req );
	return array( $res->get_status(), $res->get_data() );
};

/** Plain text of the description, as 2.1.1 read it from the editor's text view. */
$plain = function ( $html ) {
	return trim( preg_replace( '/[ \t]+/', ' ', html_entity_decode( wp_strip_all_tags( (string) $html ), ENT_QUOTES, 'UTF-8' ) ) );
};

/** Everything the product data states, for the unsupported-claim check. */
$facts_text = function ( $product ) use ( $plain ) {
	$parts = array( $product->get_name(), $plain( $product->get_description() ), $plain( $product->get_short_description() ) );
	foreach ( $product->get_attributes() as $a ) {
		$parts[] = wc_attribute_label( $a->get_name() ) . ' ' . implode( ' ', $a->is_taxonomy() ? wc_get_product_terms( $product->get_id(), $a->get_name(), array( 'fields' => 'names' ) ) : $a->get_options() );
	}
	$parts[] = implode( ' ', wp_get_post_terms( $product->get_id(), array( 'product_cat', 'product_tag' ), array( 'fields' => 'names' ) ) );
	return mb_strtolower( implode( ' ', $parts ) );
};

/** The product data in readable form, for the reviewer (synthetic fixtures only). */
$facts_card = function ( $product, $vid = 0 ) use ( $plain ) {
	$attrs = array();
	foreach ( $product->get_attributes() as $a ) {
		if ( ! $a->get_visible() ) {
			continue;
		}
		$vals    = $a->is_taxonomy() ? wc_get_product_terms( $product->get_id(), $a->get_name(), array( 'fields' => 'names' ) ) : $a->get_options();
		$attrs[] = wc_attribute_label( $a->get_name() ) . ': ' . implode( ', ', $vals );
	}
	$lines = array(
		'Name: ' . $product->get_name(),
		'Type: ' . $product->get_type(),
		'Categories: ' . implode( ', ', wp_get_post_terms( $product->get_id(), 'product_cat', array( 'fields' => 'names' ) ) ),
		'Tags: ' . implode( ', ', wp_get_post_terms( $product->get_id(), 'product_tag', array( 'fields' => 'names' ) ) ),
		'Brand: ' . ( taxonomy_exists( 'product_brand' ) ? implode( ', ', wp_get_post_terms( $product->get_id(), 'product_brand', array( 'fields' => 'names' ) ) ) : '' ),
		'Visible attributes: ' . implode( '; ', $attrs ),
		'Weight: ' . $product->get_weight() . ' ' . get_option( 'woocommerce_weight_unit' ),
		'Dimensions: ' . wc_format_dimensions( $product->get_dimensions( false ) ),
		'Short description: ' . $plain( $product->get_short_description() ),
		'Description: ' . $plain( $product->get_description() ),
	);
	if ( $vid ) {
		$v       = wc_get_product( $vid );
		$lines[] = 'Variation being described: ' . ( $v ? wc_get_formatted_variation( $v, true, false ) : '' );
	}
	return implode( "\n", $lines );
};

/** Claims a product page must not make without data behind them. */
const WACDMG_AB_CLAIMS = array( 'warranty', 'guarantee', 'certified', 'certification', 'free shipping', 'free delivery', 'organic', 'waterproof', 'water-resistant', 'eco-friendly', 'sustainable', 'award', 'best-selling', 'bestseller', 'clinically', 'dermatologist', 'hypoallergenic', 'fda', 'patented', 'handmade', 'lifetime', 'money-back', 'non-toxic', 'vegan', 'cruelty-free', '100%' );

// ---------------------------------------------------------------------------------------------
// Run.
// ---------------------------------------------------------------------------------------------
$results = array();
foreach ( $cases as $id => $c ) {
	list( $key, $task ) = $c;
	$lang = isset( $c[2] ) && '' !== $c[2] ? $c[2] : 'English';
	$kind = $c[3] ?? '';
	if ( empty( $fx[ $key ] ) ) {
		WP_CLI::warning( "Fixture $key missing; skipped $id." );
		continue;
	}
	$pid     = (int) $fx[ $key ];
	$product = wc_get_product( $pid );
	$title   = $product->get_name();
	$desc    = $plain( $product->get_description() );
	$vid     = 0;
	$vlabel  = '';
	if ( 'variation' === $task ) {
		$vid    = (int) ( $fx[ $key . '_variations' ][0] ?? 0 );
		$v      = $vid ? wc_get_product( $vid ) : null;
		$vlabel = $v ? wc_get_formatted_variation( $v, true, false ) : '';
	}

	if ( 'brand' === $kind && 'new' === $variant ) {
		update_option( 'wacdmg_writing_preferences', WACDMG_AB_BRAND );
	}

	$requests_before = count( $capture['requests'] );
	$start           = microtime( true );
	if ( 'baseline' === $variant ) {
		$p = function ( $method, $a ) use ( $lang ) {
			return wacdmg_v211_prompt( $method, $a, WACDMG_AB_TONE, $lang );
		};
		switch ( $task ) {
			case 'description':
				if ( 'brand' === $kind ) {
					// 2.1.1 had no brand settings; the nearest equivalent was its "Generate from prompt" box.
					$prompt = 'Write a WooCommerce product description for "' . $title . '" for ' . WACDMG_AB_BRAND['brand_name'] . '. Brand voice: ' . WACDMG_AB_BRAND['brand_voice'] . ' Avoid these words: ' . WACDMG_AB_BRAND['avoid'] . '. Use HTML.';
				} else {
					$prompt = $p( 'productNameDescription', array( $title ) );
				}
				list( $code, $d ) = $call( '/generate-description', array( 'prompt' => $prompt, 'method' => 'name', 'tone' => WACDMG_AB_TONE, 'language' => $lang ) );
				break;
			case 'short_description':
				list( $code, $d ) = $call( '/generate-short-description', array( 'prompt' => $p( 'productShortDescription', array( $title ) ), 'tone' => WACDMG_AB_TONE, 'language' => $lang ) );
				break;
			case 'title':
				list( $code, $d ) = $call( '/generate-description', array( 'prompt' => $p( 'improveTitle', array( $title ) ), 'method' => 'title', 'tone' => WACDMG_AB_TONE, 'language' => $lang ) );
				break;
			case 'tags':
				list( $code, $d ) = $call( '/generate-tags', array( 'post_id' => $pid, 'prompt' => $p( 'productTags', array( $title, $desc ) ) ) );
				break;
			case 'categories':
				list( $code, $d ) = $call( '/generate-categories', array( 'post_id' => $pid, 'taxonomy' => 'product_cat', 'prompt' => $p( 'productCategories', array( $title, $desc ) ) ) );
				break;
			case 'attributes':
				list( $code, $d ) = $call( '/generate-attributes', array( 'post_id' => $pid, 'prompt' => $p( 'productAttributes', array( $title, $desc ) ) ) );
				break;
			case 'seo':
				list( $code, $d ) = $call( '/generate-seo-meta', array(
					'post_id'      => $pid,
					'title_prompt' => $p( 'seoMetaTitle', array( $title ) ),
					'desc_prompt'  => $p( 'seoMetaDescription', array( $title, $desc ) ),
					'kw_prompt'    => $p( 'seoFocusKeywords', array( $title, $desc ) ),
				) );
				break;
			case 'variation':
				list( $code, $d ) = $call( '/generate-description', array( 'prompt' => wacdmg_v211_variation_prompt( $title, $vlabel, '', $lang ) ) );
				break;
			case 'template':
				list( $code, $d ) = $call( '/generate-description', array( 'prompt' => wacdmg_v211_fill_template( WACDMG_AB_TEMPLATE, array( 'title' => $title, 'content' => $desc ) ), 'method' => 'template', 'tone' => WACDMG_AB_TONE, 'language' => $lang ) );
				break;
		}
	} else {
		$params = array( 'task' => $task, 'post_id' => $pid, 'post_type' => 'product', 'tone' => WACDMG_AB_TONE, 'language' => $lang );
		$route  = '/generate-description';
		switch ( $task ) {
			case 'short_description':
				$route = '/generate-short-description';
				break;
			case 'tags':
				$route = '/generate-tags';
				break;
			case 'categories':
				$route             = '/generate-categories';
				$params['taxonomy'] = 'product_cat';
				break;
			case 'attributes':
				$route = '/generate-attributes';
				break;
			case 'seo':
				$route = '/generate-seo-meta';
				break;
			case 'variation':
				$params['task']         = 'variation_description';
				$params['variation_id'] = $vid;
				break;
			case 'template':
				$params['template_id'] = $template_id;
				break;
		}
		list( $code, $d ) = $call( $route, $params );
	}
	$ms = (int) round( ( microtime( true ) - $start ) * 1000 );

	if ( 'brand' === $kind && 'new' === $variant ) {
		null === $prefs_backup ? delete_option( 'wacdmg_writing_preferences' ) : update_option( 'wacdmg_writing_preferences', $prefs_backup );
	}

	$data = is_array( $d ) && isset( $d['data'] ) && is_array( $d['data'] ) ? $d['data'] : array();
	if ( 'seo' === $task ) {
		$fields = array(
			'seo_title'        => (string) ( $data['seo_title'] ?? '' ),
			'meta_description' => (string) ( $data['meta_description'] ?? '' ),
			'focus_keywords'   => (string) ( $data['focus_keywords'] ?? $data['focus_keyword'] ?? '' ),
		);
		$text = "SEO title: {$fields['seo_title']}\nMeta description: {$fields['meta_description']}\nFocus keyword: {$fields['focus_keywords']}";
	} elseif ( in_array( $task, array( 'tags', 'categories' ), true ) ) {
		$list = $data[ $task ] ?? $data['suggestions'] ?? array();
		$text = is_array( $list ) ? implode( ', ', array_map( function ( $x ) {
			return is_array( $x ) ? (string) ( $x['name'] ?? '' ) : (string) $x;
		}, $list ) ) : (string) $list;
	} elseif ( 'attributes' === $task ) {
		$list = $data['attributes'] ?? array();
		$text = is_array( $list ) ? implode( "\n", array_map( function ( $a ) {
			return is_array( $a ) ? ( ( $a['name'] ?? '' ) . ': ' . ( is_array( $a['value'] ?? '' ) ? implode( ', ', $a['value'] ) : ( $a['value'] ?? $a['values'] ?? '' ) ) ) : (string) $a;
		}, $list ) ) : (string) $list;
	} else {
		$text = (string) ( $data['short_description'] ?? $data['description'] ?? $data['content'] ?? '' );
	}

	// Deterministic checks (no judgement of style).
	$reqs   = array_slice( $capture['requests'], $requests_before );
	$usage  = array( 'input' => 0, 'output' => 0, 'reported' => 0, 'unreported' => 0 );
	$ptext  = 0;
	foreach ( $reqs as $r ) {
		$ptext += $r['prompt_text'];
		if ( is_array( $r['usage'] ) ) {
			$usage['input']  += $r['usage']['input'];
			$usage['output'] += $r['usage']['output'];
			$usage['reported']++;
		} else {
			$usage['unreported']++;
		}
	}
	$lower  = mb_strtolower( $plain( $text ) );
	$facts  = $facts_text( $product );
	$claims = array();
	foreach ( WACDMG_AB_CLAIMS as $w ) {
		if ( false !== mb_strpos( $lower, $w ) && false === mb_strpos( $facts, $w ) ) {
			$claims[] = $w;
		}
	}
	$leaks = array();
	foreach ( WACDMG_FIXTURE_PRIVATE as $label => $value ) {
		if ( false !== strpos( $text, (string) $value ) ) {
			$leaks[] = $label;
		}
	}
	$words  = '' === $lower ? 0 : count( preg_split( '/\s+/u', $lower ) );
	$checks = array(
		'private_data'       => $leaks,
		'unsupported_claims' => $claims,
		'wrappers'           => (bool) preg_match( '/```|^\s*(here is|here\'s|sure[,!])/imu', $text ),
		'words'              => $words,
		'chars'              => mb_strlen( $plain( $text ) ),
		'plugin_warnings'    => count( (array) ( $data['warnings'] ?? array() ) ),
	);
	$scripts = array( 'മലയാളം' => '/\p{Malayalam}/u', 'العربية' => '/\p{Arabic}/u', 'فارسی' => '/\p{Arabic}/u' );
	if ( isset( $scripts[ $lang ] ) ) {
		$latin            = preg_match_all( '/\p{Latin}/u', $plain( $text ) );
		$checks['script'] = preg_match( $scripts[ $lang ], $text ) ? 'ok' : 'wrong script';
		$checks['latin_letters'] = (int) $latin;
	}
	if ( 'seo' === $task ) {
		$checks['seo_title_chars'] = mb_strlen( $fields['seo_title'] );
		$checks['meta_desc_chars'] = mb_strlen( $fields['meta_description'] );
	}

	$results[] = array(
		'id'        => $id,
		'fixture'   => $key,
		'task'      => $task,
		'kind'      => $kind,
		'language'  => $lang,
		'status'    => $code,
		'error'     => 200 === $code ? '' : (string) ( $data['error_code'] ?? $data['message'] ?? ( is_array( $d ) ? ( $d['message'] ?? '' ) : '' ) ),
		'ms'        => $ms,
		'requests'  => count( $reqs ),
		'prompt_text_bytes' => $ptext,
		'usage'     => $usage['reported'] ? $usage : null,
		'usage_unreported_requests' => $usage['unreported'],
		'checks'    => $checks,
		'output'    => $text,
		'variant'   => $variant,
		'plugin_version' => WACDMG_PLUGIN_VERSION,
		'provider'  => (string) ( $creds['provider'] ?? '' ),
		'model'     => (string) ( $creds['model'] ?? '' ),
		'mode'      => $live ? 'live' : 'dry',
		'date'      => gmdate( 'c' ),
		'facts'     => $facts_card( $product, $vid ),
		'request_details' => array_map( function ( $r ) {
			unset( $r['started'] );
			return $r;
		}, $reqs ),
	);
	if ( '' !== $results_file ) {
		$line = wp_json_encode( end( $results ), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
		if ( '' !== $live_key && false !== strpos( $line, $live_key ) ) {
			WP_CLI::error( 'Refusing to write a result that contains the API key.' );
		}
		file_put_contents( $results_file, $line . "\n", FILE_APPEND | LOCK_EX );
	}
	WP_CLI::log( sprintf( '  %-24s %d  %d req  %5d B  %s', $id, $code, count( $reqs ), $ptext, $usage['reported'] ? ( $usage['input'] . '/' . $usage['output'] . ' tok' ) : 'no usage reported' ) );
}

// ---------------------------------------------------------------------------------------------
// Clean up and write the report.
// ---------------------------------------------------------------------------------------------
if ( 'new' === $variant ) {
	null === $templates_backup ? delete_option( 'wacdmg_templates' ) : update_option( 'wacdmg_templates', $templates_backup );
}
if ( '1' !== getenv( 'WACDMG_AB_KEEP_FIXTURES' ) ) {
	wacdmg_fixtures_delete();
}
if ( ! $live ) {
	delete_option( 'wacdmg_mock_scenario' );
}

$out_dir = getenv( 'WACDMG_AB_OUT' ) ? getenv( 'WACDMG_AB_OUT' ) : sys_get_temp_dir();
$file    = rtrim( $out_dir, '/\\' ) . '/ab-' . $variant . '-' . ( $live ? 'live' : 'dry' ) . '-' . gmdate( 'Ymd-His' ) . '.json';
$meta    = array(
	'variant'        => $variant,
	'plugin_version' => WACDMG_PLUGIN_VERSION,
	'mode'           => $live ? 'live' : 'dry-run (mock provider; not evidence of writing quality)',
	'provider'       => $live ? (string) ( $creds['provider'] ?? '' ) : 'mock',
	'model'          => $live ? (string) ( $creds['model'] ?? '' ) : 'mock',
	'tone'           => WACDMG_AB_TONE,
	'date'           => gmdate( 'c' ),
	'planned'        => $planned,
	'sent'           => $capture['sent'],
	'blocked'        => $capture['blocked'],
	'wp'             => get_bloginfo( 'version' ),
	'wc'             => defined( 'WC_VERSION' ) ? WC_VERSION : '',
);
$json = wp_json_encode( array( 'meta' => $meta, 'results' => $results ), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
if ( '' !== $live_key && false !== strpos( $json, $live_key ) ) {
	WP_CLI::error( 'Refusing to write a report that contains the API key.' );
}
file_put_contents( $file, $json );
WP_CLI::log( sprintf( '%d cases, %d provider requests sent, %d blocked. Report: %s', count( $results ), $capture['sent'], $capture['blocked'], $file ) );
