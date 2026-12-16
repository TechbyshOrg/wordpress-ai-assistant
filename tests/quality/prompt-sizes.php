<?php
/**
 * Prompt sizes per task: 2.1.1 (prompts it built in the browser) and the current version (prompts
 * built on the server), over the synthetic fixtures. TEST SITES ONLY; needs the mock provider.
 *
 *   wp eval-file tests/quality/prompt-sizes.php [out-dir]
 *
 * The current prompts are captured from the real routes (the outgoing request body, read before
 * the mock answers), so they include everything the plugin sends: system prompt, task, rules,
 * facts and existing terms. The 2.1.1 prompts come from tests/quality/baseline-2.1.1.php with the
 * inputs 2.1.1 had in the editor (name, description as plain text). Writes prompt-sizes.json with
 * the prompt texts (synthetic content only) for tests/quality/count-tokens.mjs. Byte counts only:
 * tokens are counted by count-tokens.mjs, and real usage is only what a provider reports.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit( 1 );
}
if ( ! defined( 'WACDMG_TEST_SITE' ) || ! WACDMG_TEST_SITE || ! function_exists( 'wacdmg_mock_text' ) ) {
	WP_CLI::error( 'Test sites with the mock provider only.' );
}
require_once dirname( __DIR__ ) . '/php/product-fixtures.php';
require_once __DIR__ . '/baseline-2.1.1.php';

$out_dir = isset( $args[0] ) ? rtrim( $args[0], '/\\' ) : sys_get_temp_dir();
update_option( 'wacdmg_mock_scenario', 'product' );
// Fixtures are created before switching to an administrator, as in the PHP suite, so content
// filters (kses) apply to them the same way.
$fx     = wacdmg_fixtures_create();
$admins = get_users( array( 'role' => 'administrator', 'number' => 1, 'fields' => 'ID' ) );
wp_set_current_user( (int) $admins[0] );

// Record every outgoing generation request: system and user text separately.
$GLOBALS['wacdmg_sizes_captured'] = array();
add_filter( 'pre_http_request', function ( $pre, $r ) {
	$body = json_decode( (string) ( $r['body'] ?? '' ), true );
	if ( is_array( $body ) && ! empty( $body['messages'] ) ) {
		$sys  = '';
		$user = '';
		foreach ( $body['messages'] as $m ) {
			$text = is_array( $m['content'] ) ? implode( "\n", array_column( $m['content'], 'text' ) ) : (string) $m['content'];
			if ( 'system' === $m['role'] ) {
				$sys .= $text;
			} else {
				$user .= $text;
			}
		}
		$GLOBALS['wacdmg_sizes_captured'][] = array( 'system' => $sys, 'user' => $user );
	}
	return $pre;
}, 1, 2 );

$tasks = array(
	'description'       => array( '/generate-description', array( 'productNameDescription', 'name' ) ),
	'short_description' => array( '/generate-short-description', array( 'productShortDescription', 'name' ) ),
	'title'             => array( '/generate-description', array( 'improveTitle', 'name' ) ),
	'tags'              => array( '/generate-tags', array( 'productTags', 'name+desc' ) ),
	'categories'        => array( '/generate-categories', array( 'productCategories', 'name+desc' ) ),
	'attributes'        => array( '/generate-attributes', array( 'productAttributes', 'name+desc' ) ),
	'seo'               => array( '/generate-seo-meta', array( 'seo3', '' ) ),
);
$rows = array();
foreach ( wacdmg_fixture_definitions() as $key => $def ) {
	$id    = (int) $fx[ $key ];
	$name  = get_the_title( $id );
	// 2.1.1 read the description as plain text (TinyMCE getContent format "text").
	$plain = trim( html_entity_decode( wp_strip_all_tags( str_replace( array( '</p>', '</li>', '<br>' ), "\n", (string) get_post_field( 'post_content', $id ) ) ), ENT_QUOTES, 'UTF-8' ) );
	foreach ( $tasks as $task => $t ) {
		$GLOBALS['wacdmg_sizes_captured'] = array();
		$req = new WP_REST_Request( 'POST', '/' . WACDMG_API_NAMESPACE . $t[0] );
		foreach ( array( 'task' => $task, 'post_id' => $id, 'post_type' => 'product', 'tone' => 'persuasive' ) as $k => $v ) {
			$req->set_param( $k, $v );
		}
		if ( 'categories' === $task ) {
			$req->set_param( 'taxonomy', 'product_cat' );
		}
		$res = rest_do_request( $req );
		$new = $GLOBALS['wacdmg_sizes_captured'];

		if ( 'seo3' === $t[1][0] ) {
			$old = array(
				wacdmg_v211_prompt( 'seoMetaTitle', array( $name ) ),
				wacdmg_v211_prompt( 'seoMetaDescription', array( $name, $plain ) ),
				wacdmg_v211_prompt( 'seoFocusKeywords', array( $name, $plain ) ),
			);
		} else {
			$old = array( wacdmg_v211_prompt( $t[1][0], 'name+desc' === $t[1][1] ? array( $name, $plain ) : array( $name ) ) );
		}
		$rows[] = array(
			'fixture' => $key,
			'task'    => $task,
			'status'  => $res->get_status(),
			'new'     => $new,
			'old'     => array_map( function ( $u ) {
				return array( 'system' => WACDMG_V211_SYSTEM, 'user' => $u );
			}, $old ),
		);
	}
}
delete_option( 'wacdmg_mock_scenario' );

$summary = array();
foreach ( $rows as $r ) {
	foreach ( array( 'old', 'new' ) as $v ) {
		$b = 0;
		foreach ( $r[ $v ] as $m ) {
			$b += strlen( $m['system'] ) + strlen( $m['user'] );
		}
		$summary[ $r['task'] ][ $v ]['bytes'][]    = $b;
		$summary[ $r['task'] ][ $v ]['requests'][] = count( $r[ $v ] );
	}
}
WP_CLI::log( sprintf( '%-18s %8s %8s %6s %6s', 'task (avg bytes)', '2.1.1', 'now', 'req old', 'req now' ) );
foreach ( $summary as $task => $s ) {
	$avg = function ( $a ) {
		return (int) round( array_sum( $a ) / max( 1, count( $a ) ) );
	};
	WP_CLI::log( sprintf( '%-18s %8d %8d %6d %6d', $task, $avg( $s['old']['bytes'] ), $avg( $s['new']['bytes'] ), $avg( $s['old']['requests'] ), $avg( $s['new']['requests'] ) ) );
}
$errors = array_filter( $rows, function ( $r ) {
	return 200 !== $r['status'] || ! $r['new'];
} );
file_put_contents( $out_dir . '/prompt-sizes.json', wp_json_encode( $rows, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
WP_CLI::log( count( $rows ) . ' fixture × task rows, ' . count( $errors ) . ' errors. Prompts: ' . $out_dir . '/prompt-sizes.json' );
