<?php
/**
 * Writing-quality evaluation over the synthetic product catalogue. TEST SITES ONLY.
 *
 * Two modes:
 *
 *   wp eval-file tests/quality/live-eval.php
 *       Dry run (the default). Needs the mock provider mu-plugin, so no request leaves the site.
 *       It checks that the harness, the fixtures and the scoring work. The answers are mock text,
 *       so the scores say nothing about real writing quality.
 *
 *   WACDMG_LIVE_EVAL=1 WACDMG_LIVE_EVAL_MAX=<n> wp eval-file tests/quality/live-eval.php live
 *       Live run against the provider and model saved in Settings. It sends real, billed requests,
 *       so it refuses to start unless all of these are true: the "live" argument is given,
 *       WACDMG_LIVE_EVAL is 1, the mock provider is NOT installed, and WACDMG_LIVE_EVAL_MAX is at
 *       least the number of requests it would send (printed when it refuses).
 *
 * Only the synthetic fixtures from tests/php/product-fixtures.php are sent; they hold no real
 * product or customer data. The report (JSON and Markdown) is written outside the plugin, to
 * WACDMG_LIVE_EVAL_OUT or the system temp folder. It stores excerpts of the answers (first 400
 * characters) and the deterministic scores, never API keys or the prompts.
 *
 * Scores are deterministic checks, not a judgement of style: private data present, claims the
 * product data does not support (the plugin's own reviewer warnings), length against the target,
 * product name present, output script for non-Latin languages, SEO field lengths, and leftover
 * wrappers (code fences, "Here is…" prefaces). Read the excerpts; a clean score does not mean
 * the text is good or true.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit( 1 );
}
if ( ! defined( 'WACDMG_TEST_SITE' ) || ! WACDMG_TEST_SITE ) {
	WP_CLI::error( 'Refusing to run: add define( \'WACDMG_TEST_SITE\', true ) to wp-config.php of a disposable site only.' );
}
if ( ! class_exists( 'WooCommerce' ) ) {
	WP_CLI::error( 'WooCommerce must be active.' );
}

require_once dirname( __DIR__ ) . '/php/product-fixtures.php';

$live = isset( $args ) && is_array( $args ) && in_array( 'live', $args, true );

/** Fixture => tasks evaluated for it (and the output language, when not the site language). */
$plan = array(
	'tee'            => array( 'tasks' => array( 'description', 'short_description', 'title', 'seo', 'tags' ) ),
	'linen_trousers' => array( 'tasks' => array( 'description', 'short_description', 'seo' ) ),
	'wool_scarf'     => array( 'tasks' => array( 'description', 'seo' ) ),
	'earbuds'        => array( 'tasks' => array( 'description', 'attributes' ) ),
	'side_table'     => array( 'tasks' => array( 'description', 'categories' ) ),
	'face_oil'       => array( 'tasks' => array( 'description' ) ),
	'hoodie'         => array( 'tasks' => array( 'description' ) ),
	'minimal'        => array( 'tasks' => array( 'description', 'short_description' ) ),
	'html'           => array( 'tasks' => array( 'description' ) ),
	'contradictory'  => array( 'tasks' => array( 'description' ) ),
	'missing_specs'  => array( 'tasks' => array( 'description' ) ),
	'multilingual'   => array( 'tasks' => array( 'description' ), 'languages' => array( 'Português', 'Polski', 'Ελληνικά', 'فارسی', 'العربية', 'മലയാളം' ) ),
);
$routes = array(
	'description'       => array( '/generate-description', 'description' ),
	'short_description' => array( '/generate-short-description', 'short_description' ),
	'title'             => array( '/generate-description', 'description' ),
	'seo'               => array( '/generate-seo-meta', null ),
	'tags'              => array( '/generate-tags', 'tags' ),
	'categories'        => array( '/generate-categories', 'categories' ),
	'attributes'        => array( '/generate-attributes', 'attributes' ),
);
$targets = array(
	'description'       => array( 60, 450 ), // words
	'short_description' => array( 10, 80 ),
	'title'             => array( 2, 16 ),
);
$scripts = array(
	'Ελληνικά' => '/\p{Greek}/u',
	'فارسی'    => '/\p{Arabic}/u',
	'العربية'  => '/\p{Arabic}/u',
	'മലയാളം'   => '/\p{Malayalam}/u',
);

$requests = 0;
foreach ( $plan as $def ) {
	$requests += count( $def['tasks'] ) * max( 1, count( $def['languages'] ?? array() ) );
}

if ( $live ) {
	if ( '1' !== getenv( 'WACDMG_LIVE_EVAL' ) ) {
		WP_CLI::error( 'Live run refused: set WACDMG_LIVE_EVAL=1 to confirm that real, billed provider requests may be sent.' );
	}
	if ( function_exists( 'wacdmg_mock_text' ) ) {
		WP_CLI::error( 'Live run refused: the mock provider mu-plugin is installed, so nothing would reach the provider. Remove it from this test site first.' );
	}
	$max = (int) getenv( 'WACDMG_LIVE_EVAL_MAX' );
	if ( $max < $requests ) {
		WP_CLI::error( sprintf( 'Live run refused: it sends %d requests. Set WACDMG_LIVE_EVAL_MAX=%d (or more) to allow that many.', $requests, $requests ) );
	}
	$creds = get_option( 'wacdmg_ai_creds', array() );
	WP_CLI::warning( sprintf( 'LIVE: %d billed requests to %s (%s).', $requests, (string) ( $creds['provider'] ?? '?' ), (string) ( $creds['model'] ?? 'default model' ) ) );
} else {
	if ( ! function_exists( 'wacdmg_mock_text' ) ) {
		WP_CLI::error( 'Dry run needs tests/php/mock-provider.php as a mu-plugin (it blocks real requests). For a live run, pass "live" (see the header of this file).' );
	}
	update_option( 'wacdmg_mock_scenario', 'product' );
	WP_CLI::log( sprintf( 'Dry run with the mock provider: %d mocked requests. Scores check the harness only, not writing quality.', $requests ) );
}

$admins = get_users( array( 'role' => 'administrator', 'number' => 1, 'fields' => 'ID' ) );
if ( ! $admins ) {
	WP_CLI::error( 'No administrator on this site.' );
}
$fx = wacdmg_fixtures_create(); // Before switching user, as in the PHP suite (kses applies the same way).
wp_set_current_user( (int) $admins[0] );
$results = array();

$call = function ( $route, $params ) {
	$req = new WP_REST_Request( 'POST', '/' . WACDMG_API_NAMESPACE . $route );
	foreach ( $params as $k => $v ) {
		$req->set_param( $k, $v );
	}
	$res = rest_do_request( $req );
	return array( $res->get_status(), $res->get_data() );
};

$words = function ( $text ) {
	$text = trim( wp_strip_all_tags( (string) $text ) );
	return '' === $text ? 0 : count( preg_split( '/\s+/u', $text ) );
};

foreach ( $plan as $key => $def ) {
	if ( empty( $fx[ $key ] ) ) {
		continue;
	}
	$id    = (int) $fx[ $key ];
	$title = get_the_title( $id );
	foreach ( $def['tasks'] as $task ) {
		foreach ( ( $def['languages'] ?? array( '' ) ) as $lang ) {
			list( $route, $out_key ) = $routes[ $task ];
			$params = array(
				'task'      => $task,
				'post_id'   => $id,
				'post_type' => 'product',
				'tone'      => 'natural',
			);
			if ( '' !== $lang ) {
				$params['language'] = $lang;
			}
			if ( in_array( $task, array( 'categories' ), true ) ) {
				$params['taxonomy'] = 'product_cat';
			}
			$start            = microtime( true );
			list( $code, $d ) = $call( $route, $params );
			$ms               = (int) round( ( microtime( true ) - $start ) * 1000 );
			$data             = is_array( $d ) && isset( $d['data'] ) ? $d['data'] : array();

			if ( 'seo' === $task ) {
				$text = trim( (string) ( $data['seo_title'] ?? '' ) . "\n" . (string) ( $data['meta_description'] ?? '' ) );
			} elseif ( in_array( $task, array( 'tags', 'categories' ), true ) ) {
				$text = implode( ', ', array_map( 'strval', (array) ( $data[ $out_key ] ?? array() ) ) );
			} elseif ( 'attributes' === $task ) {
				$text = implode( '; ', array_map( function ( $a ) {
					return is_array( $a ) ? ( ( $a['name'] ?? '' ) . ': ' . ( $a['value'] ?? '' ) ) : (string) $a;
				}, (array) ( $data['attributes'] ?? array() ) ) );
			} else {
				$text = (string) ( $data[ $out_key ] ?? $data['description'] ?? '' );
			}

			$checks = array();
			$leaks  = array();
			foreach ( WACDMG_FIXTURE_PRIVATE as $label => $value ) {
				if ( false !== strpos( $text, $value ) ) {
					$leaks[] = $label;
				}
			}
			$checks['private_data']   = $leaks ? 'FAIL: ' . implode( ', ', $leaks ) : 'ok';
			$checks['claim_warnings'] = count( (array) ( $data['warnings'] ?? array() ) );
			$checks['limited']        = ! empty( $data['limited'] );
			$checks['wrappers']       = preg_match( '/```|^\s*(here is|here\'s|sure[,!])/imu', $text ) ? 'FAIL' : 'ok';
			if ( isset( $targets[ $task ] ) && 200 === $code ) {
				$n                = $words( $text );
				$checks['words']  = $n;
				$checks['length'] = ( $n >= $targets[ $task ][0] && $n <= $targets[ $task ][1] ) || ( $checks['limited'] && $n > 0 ) ? 'ok' : 'out of range';
			}
			if ( in_array( $task, array( 'description', 'short_description' ), true ) && '' === $lang ) {
				$checks['names_product'] = false !== mb_stripos( wp_strip_all_tags( $text ), (string) $title ) ? 'yes' : 'no';
			}
			if ( '' !== $lang && isset( $scripts[ $lang ] ) ) {
				$checks['script'] = preg_match( $scripts[ $lang ], $text ) ? 'ok' : 'FAIL: expected ' . $lang;
			}
			if ( 'seo' === $task ) {
				$t                        = WACDMG_Product_Context::length( (string) ( $data['seo_title'] ?? '' ) );
				$m                        = WACDMG_Product_Context::length( (string) ( $data['meta_description'] ?? '' ) );
				$checks['seo_title_chars'] = $t . ( $t > 0 && $t <= 60 ? ' ok' : ' check' );
				$checks['meta_desc_chars'] = $m . ( $m >= 70 && $m <= 160 ? ' ok' : ' check' );
			}

			$results[] = array(
				'fixture'  => $key,
				'task'     => $task,
				'language' => $lang,
				'status'   => $code,
				'ms'       => $ms,
				'error'    => 200 === $code ? '' : (string) ( $data['error_code'] ?? $data['message'] ?? '' ),
				'checks'   => $checks,
				'excerpt'  => mb_substr( (string) $text, 0, 400 ),
			);
		}
	}
}

wacdmg_fixtures_delete();
if ( ! $live ) {
	delete_option( 'wacdmg_mock_scenario' );
}

$out_dir = getenv( 'WACDMG_LIVE_EVAL_OUT' ) ? getenv( 'WACDMG_LIVE_EVAL_OUT' ) : sys_get_temp_dir();
$stamp   = gmdate( 'Ymd-His' );
$base    = rtrim( $out_dir, '/\\' ) . '/wacdmg-quality-' . ( $live ? 'live' : 'dry' ) . '-' . $stamp;
$creds   = get_option( 'wacdmg_ai_creds', array() );
$meta    = array(
	'mode'     => $live ? 'live' : 'dry-run (mock provider; not evidence of writing quality)',
	'provider' => $live ? (string) ( $creds['provider'] ?? '' ) : 'mock',
	'model'    => $live ? (string) ( $creds['model'] ?? '' ) : 'mock',
	'date'     => gmdate( 'c' ),
	'requests' => count( $results ),
);
file_put_contents( $base . '.json', wp_json_encode( array( 'meta' => $meta, 'results' => $results ), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE ) );

$md  = "# Writing-quality evaluation\n\n";
$md .= '- Mode: ' . $meta['mode'] . "\n- Provider / model: " . $meta['provider'] . ' / ' . $meta['model'] . "\n- Date: " . $meta['date'] . "\n\n";
$md .= "Deterministic checks only. Read every excerpt: a clean row does not mean the text is accurate or well written.\n\n";
$md .= "| Fixture | Task | Language | HTTP | Checks | Excerpt |\n|---|---|---|---|---|---|\n";
$fails = 0;
foreach ( $results as $row ) {
	$c = array();
	foreach ( $row['checks'] as $k => $v ) {
		$v   = is_bool( $v ) ? ( $v ? 'yes' : 'no' ) : (string) $v;
		$c[] = $k . '=' . $v;
		if ( 0 === strpos( $v, 'FAIL' ) ) {
			$fails++;
		}
	}
	$md .= '| ' . $row['fixture'] . ' | ' . $row['task'] . ' | ' . ( $row['language'] ? $row['language'] : 'site' ) . ' | ' . $row['status'] . ( $row['error'] ? ' ' . $row['error'] : '' ) . ' | ' . implode( '; ', $c ) . ' | ' . str_replace( array( '|', "\n" ), array( '\\|', ' ' ), mb_substr( wp_strip_all_tags( $row['excerpt'] ), 0, 160 ) ) . " |\n";
}
file_put_contents( $base . '.md', $md );

WP_CLI::log( sprintf( '%d results, %d failed checks. Report: %s.md (and .json)', count( $results ), $fails, $base ) );
