<?php
/**
 * Quick smoke test, meant for the oldest supported WordPress (6.0) but safe on any disposable
 * test site with tests/php/mock-provider.php installed as a mu-plugin. No real AI calls.
 *
 *     wp eval-file tests/php/smoke.php
 *
 * It saves a synthetic provider configuration, creates two temporary users and one post, and
 * removes the users and post again. Exit code 1 when any check fails.
 */

defined( 'ABSPATH' ) || exit;

if ( ! defined( 'WACDMG_TEST_SITE' ) || ! WACDMG_TEST_SITE ) {
	WP_CLI::error( 'Refusing to run: define( \'WACDMG_TEST_SITE\', true ) in wp-config.php of a disposable site first.' );
}

require_once ABSPATH . 'wp-admin/includes/user.php';

$wacdmg_smoke_results = array();
$wacdmg_smoke_check   = function ( $condition, $name ) use ( &$wacdmg_smoke_results ) {
	$wacdmg_smoke_results[] = array( (bool) $condition, $name );
};
$wacdmg_smoke_rest    = function ( $user_id, $method, $route, $params = array() ) {
	wp_set_current_user( $user_id );
	$request = new WP_REST_Request( $method, '/wacdmg/v1' . $route );
	if ( 'GET' === $method ) {
		foreach ( $params as $key => $value ) {
			$request->set_param( $key, $value );
		}
	} else {
		$request->set_header( 'content-type', 'application/json' );
		$request->set_body( wp_json_encode( $params ) );
	}
	$response = rest_do_request( $request );
	wp_set_current_user( 0 );
	return array(
		'status' => $response->get_status(),
		'data'   => $response->get_data(),
	);
};

$wacdmg_smoke_admin = (int) get_users( array( 'role' => 'administrator', 'number' => 1, 'fields' => 'ID' ) )[0];
update_option( 'wacdmg_mock_scenario', 'ok', false );

$wacdmg_smoke_check( isset( rest_get_server()->get_routes()['/wacdmg/v1/save-and-test'] ), 'REST routes registered' );
$r = $wacdmg_smoke_rest( $wacdmg_smoke_admin, 'POST', '/save-and-test', array( 'formData' => array( 'provider' => 'chatgpt', 'model' => 'gpt-5.4-mini', 'chatgptKey' => 'sk-test-SYNTHETIC-1234567890abcdef' ) ) );
$wacdmg_smoke_check( ! empty( $r['data']['success'] ), 'Save & Test saves a working configuration' );
$r = $wacdmg_smoke_rest( $wacdmg_smoke_admin, 'POST', '/generate-description', array( 'prompt' => 'x' ) );
$wacdmg_smoke_check( 200 === $r['status'] && 'Mock AI output.' === ( $r['data']['data']['description'] ?? '' ), 'generation works' );

$editor      = wp_insert_user( array( 'user_login' => 'wacdmg_smoke_editor', 'user_pass' => wp_generate_password(), 'user_email' => 'wacdmg-smoke-editor@example.test', 'role' => 'editor' ) );
$contributor = wp_insert_user( array( 'user_login' => 'wacdmg_smoke_contrib', 'user_pass' => wp_generate_password(), 'user_email' => 'wacdmg-smoke-contrib@example.test', 'role' => 'contributor' ) );
$wacdmg_smoke_check( 200 === $wacdmg_smoke_rest( $editor, 'POST', '/generate-description', array( 'prompt' => 'x' ) )['status'], 'editor can generate (capability granted at runtime)' );
$wacdmg_smoke_check( 403 === $wacdmg_smoke_rest( $contributor, 'POST', '/generate-description', array( 'prompt' => 'x' ) )['status'], 'contributor denied' );
$wacdmg_smoke_check( 403 === $wacdmg_smoke_rest( $editor, 'GET', '/get-settings' )['status'], 'editor cannot read settings' );

$post_id = wp_insert_post( array( 'post_title' => 'WACDMG smoke post', 'post_status' => 'publish', 'post_content' => '<p>x</p>' ) );
$r       = $wacdmg_smoke_rest( $wacdmg_smoke_admin, 'POST', '/apply-seo-meta', array( 'post_id' => $post_id, 'seo_title' => 'Smoke title', 'meta_description' => 'Smoke description' ) );
$wacdmg_smoke_check( 200 === $r['status'], 'apply-seo-meta works' );

update_option( 'wacdmg_mock_scenario', 'invalid_key', false );
$r = $wacdmg_smoke_rest( $wacdmg_smoke_admin, 'POST', '/generate-description', array( 'prompt' => 'x' ) );
$wacdmg_smoke_check( 'invalid_key' === ( $r['data']['data']['error_code'] ?? '' ) && false === strpos( wp_json_encode( $r ), 'SYNTHETIC-1234567890' ), 'errors classified and the key is not echoed' );
update_option( 'wacdmg_mock_scenario', 'ok', false );

wp_delete_post( $post_id, true );
wp_delete_user( $editor );
wp_delete_user( $contributor );

$wacdmg_smoke_failed = 0;
foreach ( $wacdmg_smoke_results as $result ) {
	WP_CLI::log( ( $result[0] ? 'PASS ' : 'FAIL ' ) . $result[1] );
	$wacdmg_smoke_failed += $result[0] ? 0 : 1;
}
WP_CLI::log( sprintf( 'Result: %d passed, %d failed. (WordPress %s, PHP %s)', count( $wacdmg_smoke_results ) - $wacdmg_smoke_failed, $wacdmg_smoke_failed, get_bloginfo( 'version' ), PHP_VERSION ) );
if ( $wacdmg_smoke_failed ) {
	exit( 1 );
}
