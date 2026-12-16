<?php
/**
 * Multisite checks. TEST SITES ONLY: run on a disposable multisite network with the plugin
 * network-activated and tests/php/mock-provider.php installed as a mu-plugin:
 *
 *     wp eval-file tests/php/multisite.php
 *
 * It creates a second site and temporary users, saves synthetic settings on both sites, runs
 * uninstall.php (which deletes the plugin's options on every site), then removes what it created.
 * Exit code 1 when any check fails.
 */

defined( 'ABSPATH' ) || exit;

if ( ! defined( 'WACDMG_TEST_SITE' ) || ! WACDMG_TEST_SITE ) {
	WP_CLI::error( 'Refusing to run: define( \'WACDMG_TEST_SITE\', true ) in wp-config.php of a disposable network first.' );
}
if ( ! is_multisite() ) {
	WP_CLI::error( 'This is not a multisite network.' );
}
if ( ! function_exists( 'wacdmg_mock_text' ) ) {
	WP_CLI::error( 'tests/php/mock-provider.php must be installed as a mu-plugin first.' );
}

require_once ABSPATH . 'wp-admin/includes/user.php';
require_once ABSPATH . 'wp-admin/includes/ms.php';

$ms_results = array();
$ms_check   = function ( $condition, $name, $detail = '' ) use ( &$ms_results ) {
	$ms_results[] = array( (bool) $condition, $name, $detail );
};
$ms_rest    = function ( $blog_id, $user_id, $method, $route, $params = array() ) {
	switch_to_blog( $blog_id );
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
	restore_current_blog();
	return array(
		'status' => $response->get_status(),
		'data'   => $response->get_data(),
	);
};
$ms_opt     = function ( $blog_id, $name ) {
	switch_to_blog( $blog_id );
	$value = get_option( $name, null );
	restore_current_blog();
	return $value;
};

$main     = get_main_site_id();
$super    = get_user_by( 'login', get_super_admins()[0] )->ID;
$site_two = wpmu_create_blog( get_network()->domain, get_network()->path . 'wacdmg-ms-two/', 'WACDMG site two', $super );
if ( is_wp_error( $site_two ) ) {
	WP_CLI::error( 'Could not create the second site: ' . $site_two->get_error_message() );
}

$roles_main_before = $ms_opt( $main, $GLOBALS['wpdb']->get_blog_prefix( $main ) . 'user_roles' );
switch_to_blog( $site_two );
$roles_two_before = get_option( $GLOBALS['wpdb']->get_blog_prefix( $site_two ) . 'user_roles' );
restore_current_blog();

// Users: an administrator of site two only, an editor of site two only.
$site_admin = wpmu_create_user( 'wacdmg_ms_admin', wp_generate_password(), 'wacdmg-ms-admin@example.test' );
$editor     = wpmu_create_user( 'wacdmg_ms_editor', wp_generate_password(), 'wacdmg-ms-editor@example.test' );
add_user_to_blog( $site_two, $site_admin, 'administrator' );
add_user_to_blog( $site_two, $editor, 'editor' );
remove_user_from_blog( $site_admin, $main );
remove_user_from_blog( $editor, $main );

update_site_option( 'wacdmg_mock_scenario', 'ok' );
foreach ( array( $main, $site_two ) as $blog ) {
	switch_to_blog( $blog );
	update_option( 'wacdmg_mock_scenario', 'ok', false );
	restore_current_blog();
}

// Settings are per site.
$r = $ms_rest( $main, $super, 'POST', '/save-and-test', array( 'formData' => array( 'provider' => 'chatgpt', 'model' => 'gpt-5.4-mini', 'chatgptKey' => 'sk-test-MAINSITE-1234567890abcdef' ) ) );
$ms_check( ! empty( $r['data']['success'] ), 'main site: Save & Test saves a configuration' );
$creds_two = $ms_opt( $site_two, 'wacdmg_ai_creds' );
$ms_check( empty( $creds_two['chatgpt_key'] ), 'site two: the main site\'s key is not visible on site two' );
$r = $ms_rest( $site_two, $editor, 'POST', '/generate-description', array( 'prompt' => 'x' ) );
$ms_check( 200 !== $r['status'] && 403 !== $r['status'], 'site two: editor passes the permission check but gets a setup error while site two has no key', $r['status'] . ' ' . ( $r['data']['data']['error_code'] ?? $r['data']['code'] ?? '' ) );

// Site administrators manage their own site only.
$r = $ms_rest( $site_two, $site_admin, 'POST', '/save-and-test', array( 'formData' => array( 'provider' => 'claude', 'model' => 'claude-haiku-4-5', 'claudeKey' => 'sk-ant-test-SITETWO-1234567890abcdef' ) ) );
$ms_check( ! empty( $r['data']['success'] ), 'site two: its administrator can Save & Test its own settings', $r['status'] );
$ms_check( 403 === $ms_rest( $main, $site_admin, 'GET', '/get-settings' )['status'], 'main site: site two\'s administrator cannot read the main site\'s settings' );
$ms_check( 200 === $ms_rest( $site_two, $super, 'GET', '/get-settings' )['status'], 'site two: the Super Admin can read its settings' );
$main_creds = $ms_opt( $main, 'wacdmg_ai_creds' );
$two_creds  = $ms_opt( $site_two, 'wacdmg_ai_creds' );
$ms_check( 'chatgpt' === ( $main_creds['provider'] ?? '' ) && 'claude' === ( $two_creds['provider'] ?? '' ), 'each site keeps its own provider', ( $main_creds['provider'] ?? '' ) . ' / ' . ( $two_creds['provider'] ?? '' ) );
$r = $ms_rest( $site_two, $site_admin, 'GET', '/get-settings' );
$ms_check( false === strpos( wp_json_encode( $r ), 'SITETWO-1234567890' ), 'site two: get-settings masks the key' );

// Generation is per site membership.
$r = $ms_rest( $site_two, $editor, 'POST', '/generate-description', array( 'prompt' => 'x' ) );
$ms_check( 200 === $r['status'], 'site two: editor can generate on their own site', $r['status'] );
$ms_check( 403 === $ms_rest( $main, $editor, 'POST', '/generate-description', array( 'prompt' => 'x' ) )['status'], 'main site: editor of site two cannot generate on the main site' );
$ms_check( 403 === $ms_rest( $site_two, $editor, 'GET', '/get-settings' )['status'], 'site two: editor cannot read settings' );

// "Allow Contributors to use AI" is a per-site setting.
$contrib = wpmu_create_user( 'wacdmg_ms_contrib', wp_generate_password(), 'wacdmg-ms-contrib@example.test' );
add_user_to_blog( $main, $contrib, 'contributor' );
add_user_to_blog( $site_two, $contrib, 'contributor' );
$ms_check( 403 === $ms_rest( $site_two, $contrib, 'POST', '/generate-description', array( 'prompt' => 'x' ) )['status'], 'site two: contributor denied while the setting is off' );
$r = $ms_rest( $site_two, $site_admin, 'POST', '/save-settings', array( 'formData' => array( 'provider' => 'claude', 'model' => 'claude-haiku-4-5', 'claudeKey' => '', 'allowContributors' => true ) ) );
$ms_check( 200 === $r['status'] && ! empty( $ms_opt( $site_two, 'wacdmg_ai_creds' )['allow_contributors'] ), 'site two: its administrator turns on "Allow Contributors to use AI"', $r['status'] );
$ms_check( empty( $ms_opt( $main, 'wacdmg_ai_creds' )['allow_contributors'] ), 'main site: the setting stays off' );
$ms_check( 'claude' === ( $ms_opt( $site_two, 'wacdmg_ai_creds' )['provider'] ?? '' ) && ! empty( $ms_opt( $site_two, 'wacdmg_ai_creds' )['claude_key'] ), 'site two: provider and key kept when the setting is saved' );
$ms_check( 200 === $ms_rest( $site_two, $contrib, 'POST', '/generate-description', array( 'prompt' => 'x' ) )['status'], 'site two: contributor can generate once allowed there' );
$ms_check( 403 === $ms_rest( $main, $contrib, 'POST', '/generate-description', array( 'prompt' => 'x' ) )['status'], 'main site: the same contributor is still denied' );
$ms_check( 403 === $ms_rest( $main, $site_admin, 'POST', '/save-settings', array( 'formData' => array( 'provider' => 'chatgpt', 'model' => 'gpt-5.4-mini', 'chatgptKey' => '', 'allowContributors' => true ) ) )['status'] && empty( $ms_opt( $main, 'wacdmg_ai_creds' )['allow_contributors'] ), 'main site: site two\'s administrator cannot turn it on there' );
switch_to_blog( $main );
update_option( 'wacdmg_contributor_notice', 'pending' );
restore_current_blog();
switch_to_blog( $site_two );
WACDMG_Admin::wacdmg_close_contributor_notice();
restore_current_blog();
$ms_check( 'pending' === $ms_opt( $main, 'wacdmg_contributor_notice' ) && 'done' === $ms_opt( $site_two, 'wacdmg_contributor_notice' ), 'notice state is per site (dismissing on site two leaves the main site pending)' );

// No role is written on activation or use.
switch_to_blog( $site_two );
$roles_two_after = get_option( $GLOBALS['wpdb']->get_blog_prefix( $site_two ) . 'user_roles' );
restore_current_blog();
$ms_check( $roles_main_before === $ms_opt( $main, $GLOBALS['wpdb']->get_blog_prefix( $main ) . 'user_roles' ), 'main site: stored roles unchanged' );
$ms_check( $roles_two_before === $roles_two_after, 'site two: stored roles unchanged' );

// Uninstall: every site is cleaned; "keep data" on site two keeps preferences but never keys.
switch_to_blog( $site_two );
$keep                           = get_option( 'wacdmg_ai_creds' );
$keep['keep_data_on_uninstall'] = true;
update_option( 'wacdmg_ai_creds', $keep );
update_option( 'wacdmg_usage', array( gmdate( 'Y-m-d' ) => 3 ) );
restore_current_blog();
switch_to_blog( $main );
update_option( 'wacdmg_usage', array( gmdate( 'Y-m-d' ) => 2 ) );
restore_current_blog();

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	define( 'WP_UNINSTALL_PLUGIN', 'wacdmg-ai-content-assistant/wacdmg-ai-content-assistant.php' );
}
include WP_PLUGIN_DIR . '/wacdmg-ai-content-assistant/uninstall.php';

$ms_check( null === $ms_opt( $main, 'wacdmg_ai_creds' ), 'uninstall: main site settings deleted' );
$ms_check( null === $ms_opt( $main, 'wacdmg_usage' ) && null === $ms_opt( $site_two, 'wacdmg_usage' ), 'uninstall: usage log deleted on both sites' );
$kept = $ms_opt( $site_two, 'wacdmg_ai_creds' );
$ms_check( is_array( $kept ) && 'claude' === ( $kept['provider'] ?? '' ), 'uninstall: site two keeps its preferences ("keep data" on)' );
$ms_check( is_array( $kept ) && empty( $kept['claude_key'] ) && empty( $kept['chatgpt_key'] ), 'uninstall: site two\'s API keys are removed even with "keep data" on' );
$ms_check( null === $ms_opt( $main, 'wacdmg_contributor_notice' ), 'uninstall: main site notice state deleted' );
$ms_check( ! empty( $kept['allow_contributors'] ), 'uninstall: site two keeps its Contributor setting ("keep data" on)' );

// Clean up.
wpmu_delete_blog( $site_two, true );
wpmu_delete_user( $site_admin );
wpmu_delete_user( $editor );
wpmu_delete_user( $contrib );
delete_site_option( 'wacdmg_mock_scenario' );

$failed = 0;
foreach ( $ms_results as $result ) {
	WP_CLI::log( ( $result[0] ? 'PASS ' : 'FAIL ' ) . $result[1] . ( '' !== (string) $result[2] ? '  -> ' . $result[2] : '' ) );
	$failed += $result[0] ? 0 : 1;
}
WP_CLI::log( sprintf( 'Result: %d passed, %d failed. (WordPress %s, PHP %s, multisite)', count( $ms_results ) - $failed, $failed, get_bloginfo( 'version' ), PHP_VERSION ) );
if ( $failed ) {
	exit( 1 );
}
