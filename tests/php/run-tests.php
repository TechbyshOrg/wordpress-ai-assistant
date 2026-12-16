<?php
/**
 * WACDMG regression tests. TEST SITES ONLY: they change options, create users, posts and terms.
 *
 * Run on a throwaway site that has WooCommerce, this plugin, and tests/php/mock-provider.php
 * installed as a mu-plugin (every provider request is mocked; no real AI calls):
 *
 *     wp eval-file tests/php/run-tests.php
 *
 * Exit code 1 when any check fails.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit( 1 );
}
if ( ! defined( 'WACDMG_TEST_SITE' ) || ! WACDMG_TEST_SITE ) {
	WP_CLI::error( 'Refusing to run: these tests change options, users, posts and terms. Add define( \'WACDMG_TEST_SITE\', true ) to wp-config.php of a disposable site only (see tests/README.md).' );
}
if ( ! function_exists( 'wacdmg_mock_text' ) ) {
	WP_CLI::error( 'tests/php/mock-provider.php must be installed as a mu-plugin first (it blocks real AI calls).' );
}
if ( ! class_exists( 'WooCommerce' ) ) {
	WP_CLI::error( 'WooCommerce must be active: the suite covers product routes. Without WooCommerce, run tests/php/smoke.php instead.' );
}

$GLOBALS['wacdmg_t'] = array( 'pass' => 0, 'fail' => 0, 'failures' => array() );

function t_ok( $cond, $name, $detail = '' ) {
	if ( $cond ) {
		$GLOBALS['wacdmg_t']['pass']++;
		WP_CLI::log( "  PASS  $name" );
	} else {
		$GLOBALS['wacdmg_t']['fail']++;
		$GLOBALS['wacdmg_t']['failures'][] = $name;
		WP_CLI::log( "  FAIL  $name" . ( '' !== $detail ? "  -> $detail" : '' ) );
	}
}

function t_section( $name ) {
	WP_CLI::log( '' );
	WP_CLI::log( "== $name" );
}

/**
 * Dispatch a REST request as a user.
 *
 * @return array{status:int,data:mixed}
 */
function t_rest( $user_id, $method, $route, $params = array() ) {
	wp_set_current_user( $user_id );
	$req = new WP_REST_Request( $method, '/wacdmg/v1' . $route );
	if ( 'GET' === $method ) {
		foreach ( $params as $k => $v ) {
			$req->set_param( $k, $v );
		}
	} else {
		$req->set_header( 'content-type', 'application/json' );
		$req->set_body( wp_json_encode( $params ) );
	}
	$res = rest_do_request( $req );
	$out = array(
		'status' => $res->get_status(),
		'data'   => $res->get_data(),
	);
	wp_set_current_user( 0 );
	return $out;
}

function t_scenario( $s ) {
	update_option( 'wacdmg_mock_scenario', $s, false );
}

function t_user( $login, $role ) {
	$u = get_user_by( 'login', $login );
	if ( $u ) {
		$u->set_role( $role );
		return $u->ID;
	}
	return (int) wp_insert_user( array( 'user_login' => $login, 'user_pass' => wp_generate_password(), 'user_email' => $login . '@example.test', 'role' => $role ) );
}

function t_json( $x ) {
	return wp_json_encode( $x );
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

$admin = (int) ( get_user_by( 'login', 'admin' )->ID ?? 1 );

if ( ! get_role( 'wacdmg_ai_writer' ) ) {
	add_role( 'wacdmg_ai_writer', 'AI Writer', array( 'read' => true, 'edit_posts' => true, 'wacdmg_generate_ai' => true ) );
}
if ( ! get_role( 'wacdmg_no_ai_editor' ) ) {
	$editor_caps = get_role( 'editor' )->capabilities;
	$editor_caps['wacdmg_generate_ai'] = false;
	add_role( 'wacdmg_no_ai_editor', 'Editor without AI', $editor_caps );
}

$users = array(
	'administrator'       => $admin,
	'editor'              => t_user( 't_editor', 'editor' ),
	'author'              => t_user( 't_author', 'author' ),
	'contributor'         => t_user( 't_contributor', 'contributor' ),
	'subscriber'          => t_user( 't_subscriber', 'subscriber' ),
	'shop_manager'        => t_user( 't_shop_manager', 'shop_manager' ),
	'wacdmg_ai_writer'    => t_user( 't_ai_writer', 'wacdmg_ai_writer' ),
	'wacdmg_no_ai_editor' => t_user( 't_no_ai_editor', 'wacdmg_no_ai_editor' ),
);

$admin_post  = wp_insert_post( array( 'post_title' => 'Admin post', 'post_content' => '<p>Admin content</p>', 'post_status' => 'publish', 'post_author' => $admin ) );
$author_post = wp_insert_post( array( 'post_title' => 'Author post', 'post_content' => '<p>Author content</p>', 'post_status' => 'draft', 'post_author' => $users['author'] ) );
$product_id  = wp_insert_post( wp_slash( array( 'post_type' => 'product', 'post_title' => 'Test Cotton Shirt', 'post_content' => 'Existing description \\ with backslash', 'post_status' => 'publish', 'post_author' => $admin ) ) );
$term        = term_exists( 'T-Shirts', 'product_cat' ) ?: wp_insert_term( 'T-Shirts', 'product_cat' );
$term_id     = (int) $term['term_id'];

$good_key = 'sk-test-VALIDKEY-1234567890abcdef';
$gen      = array( 'prompt' => 'Write something about a shirt.' );

delete_option( 'wacdmg_ai_creds' );
delete_option( 'wacdmg_connection_status' );
delete_option( 'wacdmg_mock_log' );
delete_option( 'wacdmg_usage' ); // Repeated runs would otherwise hit the daily site limit.
t_scenario( 'ok' );

// ---------------------------------------------------------------------------
t_section( 'Missing configuration' );
// ---------------------------------------------------------------------------

$r = t_rest( $admin, 'POST', '/generate-description', $gen );
t_ok( 400 === $r['status'] && 'missing_config' === ( $r['data']['data']['error_code'] ?? '' ), 'generation without a provider returns 400 missing_config', t_json( $r ) );
t_ok( ! empty( $r['data']['data']['settings_url'] ), 'admin gets a Settings link' );
$r = t_rest( $users['editor'], 'POST', '/generate-description', $gen );
t_ok( 'missing_config' === ( $r['data']['data']['error_code'] ?? '' ) && empty( $r['data']['data']['settings_url'] ), 'editor gets the message but no Settings link', t_json( $r ) );
t_ok( array() === get_option( 'wacdmg_mock_log', array() ), 'no HTTP request was made without configuration' );

// ---------------------------------------------------------------------------
t_section( 'Save & Test Connection' );
// ---------------------------------------------------------------------------

$form = array( 'provider' => 'chatgpt', 'model' => 'gpt-5.4-mini', 'chatgptKey' => '', 'rateLimitDay' => 0 );
$r    = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => $form ) );
t_ok( false === $r['data']['success'] && 'missing_key' === $r['data']['data']['error_code'], 'empty key is rejected before any request', t_json( $r ) );
t_ok( false === get_option( 'wacdmg_ai_creds', false ), 'nothing saved on missing key' );

t_scenario( 'invalid_key' );
$form['chatgptKey'] = 'sk-test-invalid-SECRET1234567890';
$r                  = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => $form ) );
t_ok( false === $r['data']['success'] && 'invalid_key' === $r['data']['data']['error_code'], 'invalid key is classified as invalid_key', t_json( $r ) );
t_ok( false === strpos( wp_json_encode( $r['data'] ), 'SECRET1234567890' ), 'rejected key is not echoed back in the response' );
t_ok( false === get_option( 'wacdmg_ai_creds', false ), 'invalid key is not saved' );

t_scenario( 'ok' );
$form['chatgptKey'] = $good_key;
$r                  = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => $form ) );
$saved              = get_option( 'wacdmg_ai_creds' );
t_ok( true === $r['data']['success'] && true === $r['data']['data']['saved'], 'valid key: saved', t_json( $r ) );
t_ok( 'connected' === ( $r['data']['data']['connection']['status'] ?? '' ), 'valid key: connection status is connected' );
t_ok( $good_key === ( $saved['chatgpt_key'] ?? '' ) && 'chatgpt' === $saved['provider'], 'key and provider stored' );
t_ok( false === strpos( wp_json_encode( get_option( 'wacdmg_connection_status' ) ), $good_key ), 'connection status stores a hash, not the key' );

$r = t_rest( $admin, 'GET', '/get-settings' );
t_ok( false === strpos( wp_json_encode( $r['data'] ), $good_key ), 'get-settings does not return the full key' );
t_ok( 'connected' === ( $r['data']['connection']['status'] ?? '' ), 'get-settings reports connected' );
$masked = $r['data']['data']['chatgpt_key'];

// Masked key sent back unchanged keeps the stored key.
$form['chatgptKey'] = $masked;
$r                  = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => $form ) );
t_ok( true === $r['data']['success'] && get_option( 'wacdmg_ai_creds' )['chatgpt_key'] === $good_key, 'masked key keeps the stored key', t_json( $r ) );

// Switching provider with a bad key leaves the working config untouched.
t_scenario( 'invalid_key' );
$before = get_option( 'wacdmg_ai_creds' );
$r      = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => array_merge( $form, array( 'provider' => 'gemini', 'model' => 'gemini-3.8-flash', 'geminiKey' => 'AIzaFAKEFAKEFAKEFAKE12345' ) ) ) );
t_ok( false === $r['data']['success'] && get_option( 'wacdmg_ai_creds' ) === $before, 'failed provider switch keeps the previous configuration', t_json( $r['data']['data'] ) );

$cases = array(
	'no_credit'    => 'insufficient_credits',
	'rate_limit'   => 'rate_limited',
	'timeout'      => 'timeout',
	'model_gone'   => 'model_unavailable',
	'server_error' => 'provider_unavailable',
	'empty'        => 'empty_response',
);
foreach ( $cases as $scenario => $code ) {
	t_scenario( $scenario );
	$r = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => $form ) );
	t_ok( false === $r['data']['success'] && $code === $r['data']['data']['error_code'] && get_option( 'wacdmg_ai_creds' ) === $before, "save-and-test: $scenario -> $code, settings unchanged", t_json( $r['data']['data'] ) );
}
t_scenario( 'ok' );

set_transient( 'wacdmg_save_test_' . $admin, 1, 60 );
$r = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => $form ) );
t_ok( 'busy' === ( $r['data']['data']['error_code'] ?? '' ), 'concurrent Save & Test is refused (busy)' );
delete_transient( 'wacdmg_save_test_' . $admin );

$r = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => array_merge( $form, array( 'model' => 'bad model <script>' ) ) ) );
t_ok( 'invalid_config' === ( $r['data']['data']['error_code'] ?? '' ), 'invalid model name rejected' );

// Plain Save Settings never changes the provider, model or keys (Save & Test does).
$before_creds = get_option( 'wacdmg_ai_creds' );
$r = t_rest( $admin, 'POST', '/save-settings', array( 'formData' => array_merge( $form, array( 'chatgptKey' => 'sk-test-other-0000000000000', 'model' => 'gpt-other', 'rateLimitDay' => 40, 'allowUntested' => true ) ) ) );
$after_creds = get_option( 'wacdmg_ai_creds' );
t_ok( 200 === $r['status'] && true === $r['data']['data']['provider_kept'], 'plain save reports that provider changes were not saved', t_json( $r['data']['data'] ) );
t_ok( $good_key === $after_creds['chatgpt_key'] && $before_creds['model'] === $after_creds['model'] && 40 === $after_creds['rate_limit_day'], 'plain save keeps key and model, saves unrelated settings (allowUntested ignored)', t_json( array( $after_creds['model'], $after_creds['rate_limit_day'] ) ) );
t_ok( 'connected' === $r['data']['data']['connection']['status'], 'plain save keeps the connected state' );
$r = t_rest( $admin, 'POST', '/save-settings', array( 'formData' => array_merge( $form, array( 'provider' => 'gemini', 'geminiKey' => 'AIzaUntested0000000000', 'rateLimitDay' => 0 ) ) ) );
t_ok( 'chatgpt' === get_option( 'wacdmg_ai_creds' )['provider'] && '' === (string) ( get_option( 'wacdmg_ai_creds' )['gemini_key'] ?? '' ), 'plain save cannot switch provider or add an untested key' );
$r = t_rest( $admin, 'POST', '/save-settings', array( 'formData' => $form ) );
t_ok( 200 === $r['status'] && false === $r['data']['data']['provider_kept'], 'plain save with unchanged provider fields reports nothing kept back' );

// Lock is released after a failure, so the next attempt is not "busy".
t_scenario( 'invalid_key' );
t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => array_merge( $form, array( 'chatgptKey' => 'sk-test-invalid-SECRET1234567890' ) ) ) );
t_ok( false === get_transient( 'wacdmg_save_test_' . $admin ), 'Save & Test lock released after a failed test' );
t_scenario( 'ok' );

// Provider switch and back: each provider keeps its own key and model.
$r = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => array_merge( $form, array( 'provider' => 'gemini', 'model' => 'gemini-3.8-flash', 'geminiKey' => 'AIzaTESTGEMINIKEY000000000' ) ) ) );
$c = get_option( 'wacdmg_ai_creds' );
t_ok( true === $r['data']['success'] && 'gemini' === $c['provider'] && $good_key === $c['chatgpt_key'] && 'gemini-3.8-flash' === $c['provider_models']['gemini'], 'switch to Gemini: OpenAI key and model remembered', t_json( $c['provider_models'] ?? null ) );
$r = t_rest( $admin, 'GET', '/get-settings' );
t_ok( 'gpt-5.4-mini' === ( $r['data']['data']['provider_models']['chatgpt'] ?? '' ) && false === strpos( wp_json_encode( $r['data'] ), 'AIzaTESTGEMINIKEY' ), 'get-settings returns per-provider models and masks the new key' );
$masked_chatgpt = $r['data']['data']['chatgpt_key'];
$r = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => array_merge( $form, array( 'provider' => 'chatgpt', 'chatgptKey' => $masked_chatgpt, 'model' => 'gpt-5.4-mini' ) ) ) );
$c = get_option( 'wacdmg_ai_creds' );
t_ok( true === $r['data']['success'] && 'chatgpt' === $c['provider'] && $good_key === $c['chatgpt_key'] && 'AIzaTESTGEMINIKEY000000000' === $c['gemini_key'], 'switch back to OpenAI with the masked key: both keys kept', t_json( array( $c['provider'], $c['model'] ) ) );

// Explicit key removal.
$r = t_rest( $users['editor'], 'POST', '/remove-provider-key', array( 'provider' => 'gemini' ) );
t_ok( 403 === $r['status'], 'editor cannot remove provider keys' );
$r = t_rest( $admin, 'POST', '/remove-provider-key', array( 'provider' => 'gemini' ) );
$c = get_option( 'wacdmg_ai_creds' );
t_ok( 200 === $r['status'] && '' === $c['gemini_key'] && $good_key === $c['chatgpt_key'] && 'connected' === $r['data']['data']['connection']['status'], 'removing an inactive provider key keeps the active connection' );
$r = t_rest( $admin, 'POST', '/remove-provider-key', array( 'provider' => 'chatgpt' ) );
$c = get_option( 'wacdmg_ai_creds' );
t_ok( '' === $c['chatgpt_key'] && '' === $c['apiKey'] && 'not_configured' === $r['data']['data']['connection']['status'] && false === get_option( 'wacdmg_connection_status', false ), 'removing the active key disconnects and clears the tested state' );
$r = t_rest( $admin, 'POST', '/generate-description', $gen );
t_ok( 'missing_config' === ( $r['data']['data']['error_code'] ?? '' ), 'after removal, generation reports missing configuration' );
$r = t_rest( $admin, 'POST', '/remove-provider-key', array( 'provider' => 'nope' ) );
t_ok( 400 === $r['status'], 'unknown provider rejected by remove-provider-key' );

// Together.ai image key: Save & Test for that key only.
t_scenario( 'invalid_key' );
$r = t_rest( $admin, 'POST', '/save-and-test', array( 'target' => 'together', 'formData' => array( 'togetherKey' => 'tg-test-invalid-SECRET1234567890' ) ) );
t_ok( false === $r['data']['success'] && '' === (string) ( get_option( 'wacdmg_ai_creds' )['together_key'] ?? '' ) && false === strpos( wp_json_encode( $r['data'] ), 'SECRET1234567890' ), 'Together key: failed test saves nothing and does not echo the key', t_json( $r['data']['data']['error_code'] ?? null ) );
t_scenario( 'ok' );
$r = t_rest( $admin, 'POST', '/save-and-test', array( 'target' => 'together', 'formData' => array( 'togetherKey' => 'tg-test-VALID-000000000000' ) ) );
t_ok( true === $r['data']['success'] && 'tg-test-VALID-000000000000' === get_option( 'wacdmg_ai_creds' )['together_key'] && 'chatgpt' === get_option( 'wacdmg_ai_creds' )['provider'], 'Together key: passing test saves only that key' );

// Restore the tested OpenAI configuration for the rest of the suite.
$r = t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => array_merge( $form, array( 'chatgptKey' => $good_key ) ) ) );
t_ok( true === $r['data']['success'], 'OpenAI configuration restored with Save & Test' );

// ---------------------------------------------------------------------------
t_section( 'Generation errors are classified and redacted' );
// ---------------------------------------------------------------------------

t_scenario( 'invalid_key' );
$r = t_rest( $admin, 'POST', '/generate-description', $gen );
t_ok( 502 === $r['status'] && 'invalid_key' === $r['data']['data']['error_code'], 'provider 401 -> HTTP 502 invalid_key', t_json( $r ) );
t_ok( false === strpos( wp_json_encode( $r['data'] ), 'SECRET1234567890' ) && false === strpos( wp_json_encode( $r['data'] ), $good_key ), 'provider error message is redacted' );
t_scenario( 'rate_limit' );
$r = t_rest( $users['editor'], 'POST', '/generate-description', $gen );
t_ok( 'rate_limited' === $r['data']['data']['error_code'] && empty( $r['data']['data']['settings_url'] ), 'rate limit classified; no Settings link for editor' );
t_scenario( 'ok' );
$r = t_rest( $admin, 'POST', '/generate-description', $gen );
t_ok( 200 === $r['status'] && 'Mock AI output.' === $r['data']['data']['description'], 'successful mocked generation', t_json( $r ) );

// ---------------------------------------------------------------------------
t_section( 'Permissions' );
// ---------------------------------------------------------------------------

$expect = array(
	'administrator'       => true,
	'editor'              => true,
	'author'              => true,
	'shop_manager'        => true,
	'wacdmg_ai_writer'    => true,
	'contributor'         => false,
	'subscriber'          => false,
	'wacdmg_no_ai_editor' => false,
);
foreach ( $expect as $role => $allowed ) {
	$r = t_rest( $users[ $role ], 'POST', '/generate-description', $gen );
	t_ok( $allowed ? 200 === $r['status'] : in_array( $r['status'], array( 401, 403 ), true ), "generate as $role: " . ( $allowed ? 'allowed' : 'denied' ), 'status ' . $r['status'] );
}
$r = t_rest( 0, 'POST', '/generate-description', $gen );
t_ok( 401 === $r['status'], 'logged-out request denied with 401' );

$r = t_rest( $users['author'], 'POST', '/generate-tags', array( 'prompt' => 'tags', 'post_id' => $admin_post ) );
t_ok( 403 === $r['status'], 'author cannot generate for another user\'s published post', 'status ' . $r['status'] );
$r = t_rest( $users['author'], 'POST', '/generate-tags', array( 'prompt' => 'tags', 'post_id' => $author_post ) );
t_ok( 200 === $r['status'], 'author can generate for own post', 'status ' . $r['status'] );
$r = t_rest( $users['author'], 'POST', '/generate-seo-meta', array( 'title_prompt' => 'x', 'term_id' => $term_id, 'taxonomy' => 'product_cat' ) );
t_ok( 403 === $r['status'], 'author cannot generate for a product category term', 'status ' . $r['status'] );
$r = t_rest( $users['shop_manager'], 'POST', '/generate-seo-meta', array( 'title_prompt' => 'x', 'term_id' => $term_id, 'taxonomy' => 'product_cat' ) );
t_ok( 200 === $r['status'], 'shop manager can generate for a product category term', 'status ' . $r['status'] );

foreach ( array( 'editor', 'shop_manager', 'author' ) as $role ) {
	$r1 = t_rest( $users[ $role ], 'GET', '/get-settings' );
	$r2 = t_rest( $users[ $role ], 'POST', '/save-and-test', array( 'formData' => $form ) );
	$r3 = t_rest( $users[ $role ], 'POST', '/save-settings', array( 'formData' => $form ) );
	t_ok( 403 === $r1['status'] && 403 === $r2['status'] && 403 === $r3['status'], "$role cannot read or change settings" );
}

$filter = function ( $can, $user ) {
	return $can || in_array( 'contributor', (array) $user->roles, true );
};
add_filter( 'wacdmg_user_can_generate', $filter, 10, 2 );
$r = t_rest( $users['contributor'], 'POST', '/generate-description', $gen );
t_ok( 200 === $r['status'], 'wacdmg_user_can_generate filter restores contributor access', 'status ' . $r['status'] );
remove_filter( 'wacdmg_user_can_generate', $filter, 10 );

wp_set_current_user( $users['contributor'] );
t_ok( ! current_user_can( 'wacdmg_generate_ai' ), 'contributor lacks wacdmg_generate_ai by default' );
wp_set_current_user( $users['shop_manager'] );
t_ok( current_user_can( 'wacdmg_generate_ai' ), 'shop manager has wacdmg_generate_ai' );
wp_set_current_user( 0 );

// ---------------------------------------------------------------------------
t_section( 'Allow Contributors to use AI (setting, overrides, notice)' );
// ---------------------------------------------------------------------------

$creds_before   = get_option( 'wacdmg_ai_creds' );
$notice_before  = get_option( 'wacdmg_contributor_notice', null );
$contrib_draft  = wp_insert_post( array( 'post_title' => 'Contributor draft', 'post_content' => '<p>Draft</p>', 'post_status' => 'draft', 'post_author' => $users['contributor'] ) );
$set_contrib    = function ( $on, $extra = array() ) use ( $admin, $form ) {
	return t_rest( $admin, 'POST', '/save-settings', array( 'formData' => array_merge( $form, array( 'allowContributors' => $on ), $extra ) ) );
};
$gen_status     = function ( $role_or_id, $params = null ) use ( $users, $gen ) {
	$uid = is_int( $role_or_id ) ? $role_or_id : $users[ $role_or_id ];
	return t_rest( $uid, 'POST', is_array( $params ) && isset( $params['post_id'] ) ? '/generate-tags' : '/generate-description', is_array( $params ) ? $params : $gen )['status'];
};
t_scenario( 'ok' );

$r = t_rest( $admin, 'GET', '/get-settings' );
t_ok( false === ( $r['data']['data']['allow_contributors'] ?? null ), 'setting is off by default and reported by get-settings', t_json( $r['data']['data']['allow_contributors'] ?? 'missing' ) );

$r = $set_contrib( true );
t_ok( 200 === $r['status'] && ! empty( get_option( 'wacdmg_ai_creds' )['allow_contributors'] ), 'administrator turns the setting on' );
$kept = get_option( 'wacdmg_ai_creds' );
t_ok( ( $kept['provider'] ?? '' ) === ( $creds_before['provider'] ?? '' ) && ( $kept['chatgpt_key'] ?? '' ) === ( $creds_before['chatgpt_key'] ?? '' ), 'saving the setting leaves provider and keys unchanged' );
t_ok( 200 === $gen_status( 'contributor' ), 'ON: contributor can generate' );
t_ok( 200 === $gen_status( 'contributor', array( 'prompt' => 'tags', 'post_id' => $contrib_draft ) ), 'ON: contributor can generate for own draft' );
t_ok( 403 === $gen_status( 'contributor', array( 'prompt' => 'tags', 'post_id' => $admin_post ) ), 'ON: contributor still cannot generate for a post they cannot edit' );
t_ok( in_array( $gen_status( 'subscriber' ), array( 401, 403 ), true ), 'ON: subscriber still denied' );
t_ok( in_array( $gen_status( 'wacdmg_no_ai_editor' ), array( 401, 403 ), true ), 'ON: role with an explicit denial still denied' );
$others = array();
foreach ( array( 'administrator', 'editor', 'author', 'shop_manager', 'wacdmg_ai_writer' ) as $role ) {
	$others[ $role ] = $gen_status( $role );
}
t_ok( array( 200 ) === array_values( array_unique( $others ) ), 'ON: other roles unchanged (allowed)', t_json( $others ) );

$cu = new WP_User( $users['contributor'] );
$cu->add_cap( 'wacdmg_generate_ai', false );
t_ok( 403 === $gen_status( 'contributor' ), 'ON: an explicit per-user denial wins over the setting' );
$cu->remove_cap( 'wacdmg_generate_ai' );
$deny_contrib = function ( $can, $user ) use ( $users ) {
	return (int) $user->ID === (int) $users['contributor'] ? false : $can;
};
add_filter( 'wacdmg_user_can_generate', $deny_contrib, 10, 2 );
t_ok( 403 === $gen_status( 'contributor' ), 'ON: the wacdmg_user_can_generate filter still has the last word' );
remove_filter( 'wacdmg_user_can_generate', $deny_contrib, 10 );

$form_without = $form;
unset( $form_without['allowContributors'] );
t_rest( $admin, 'POST', '/save-settings', array( 'formData' => $form_without ) );
t_ok( ! empty( get_option( 'wacdmg_ai_creds' )['allow_contributors'] ), 'a form that does not send the field keeps the stored value' );
$r = t_rest( $users['editor'], 'POST', '/save-settings', array( 'formData' => array_merge( $form, array( 'allowContributors' => false ) ) ) );
t_ok( 403 === $r['status'] && ! empty( get_option( 'wacdmg_ai_creds' )['allow_contributors'] ), 'an editor cannot change the setting' );

deactivate_plugins( $plugin_file = 'wacdmg-ai-content-assistant/wacdmg-ai-content-assistant.php', true );
activate_plugin( $plugin_file, '', false, true );
t_ok( ! empty( get_option( 'wacdmg_ai_creds' )['allow_contributors'] ) && 200 === $gen_status( 'contributor' ), 'setting survives deactivation and reactivation' );

$set_contrib( false );
t_ok( in_array( $gen_status( 'contributor' ), array( 401, 403 ), true ), 'OFF again: contributor denied' );
$cu->add_cap( 'wacdmg_generate_ai', true );
t_ok( 200 === $gen_status( 'contributor' ), 'OFF: an explicit per-user grant still works' );
$cu->remove_cap( 'wacdmg_generate_ai' );
$filter_on = function ( $can, $user ) {
	return $can || in_array( 'contributor', (array) $user->roles, true );
};
add_filter( 'wacdmg_user_can_generate', $filter_on, 10, 2 );
t_ok( 200 === $gen_status( 'contributor' ), 'OFF: the documented filter override still grants access' );
remove_filter( 'wacdmg_user_can_generate', $filter_on, 10 );

// One-time notice.
require_once ABSPATH . 'wp-admin/includes/screen.php';
require_once ABSPATH . 'wp-admin/includes/class-wp-screen.php';
$adm         = ( new ReflectionClass( 'WACDMG_Admin' ) )->newInstanceWithoutConstructor();
$flag        = function () use ( $adm ) {
	delete_option( 'wacdmg_contributor_notice' );
	$adm->wacdmg_flag_contributor_notice();
	return get_option( 'wacdmg_contributor_notice' );
};
$render_as   = function ( $uid ) use ( $adm ) {
	wp_set_current_user( $uid );
	set_current_screen( 'dashboard' );
	ob_start();
	$adm->wacdmg_render_contributor_notice();
	$html = ob_get_clean();
	wp_set_current_user( 0 );
	return $html;
};
t_ok( 'pending' === $flag(), 'existing install with a Contributor: notice pending' );
$html = $render_as( $admin );
t_ok( false !== strpos( $html, 'AI access for Contributors is now disabled by default' ) && false !== strpos( $html, 'page=wacdmg-settings#usage' ) && false !== strpos( $html, '_wpnonce=' ), 'administrator sees the notice with the settings link and a nonce-protected dismiss link' );
t_ok( '' === $render_as( $users['editor'] ), 'editor does not see the notice' );
$repeat = $adm->wacdmg_flag_contributor_notice();
t_ok( 'pending' === get_option( 'wacdmg_contributor_notice' ), 'flag decision is made only once' );
WACDMG_Admin::wacdmg_close_contributor_notice();
t_ok( '' === $render_as( $admin ), 'after dismissal the notice no longer shows' );
$adm->wacdmg_flag_contributor_notice();
t_ok( 'done' === get_option( 'wacdmg_contributor_notice' ), 'dismissal is permanent (not re-flagged)' );
delete_option( 'wacdmg_contributor_notice' );
$adm->wacdmg_flag_contributor_notice();
$set_contrib( true );
t_ok( 'done' === get_option( 'wacdmg_contributor_notice' ), 'turning the setting on closes a pending notice' );
$set_contrib( false );
$saved_creds = get_option( 'wacdmg_ai_creds' );
delete_option( 'wacdmg_ai_creds' );
t_ok( 'done' === $flag(), 'fresh installation (no saved settings): no notice' );
update_option( 'wacdmg_ai_creds', $saved_creds );
$all_contribs = get_users( array( 'role' => 'contributor', 'fields' => 'ID' ) );
foreach ( $all_contribs as $cid ) {
	( new WP_User( $cid ) )->set_role( 'author' );
}
t_ok( 'done' === $flag(), 'existing install without Contributors: no notice' );
foreach ( $all_contribs as $cid ) {
	( new WP_User( $cid ) )->set_role( 'contributor' );
}

wp_delete_post( $contrib_draft, true );
update_option( 'wacdmg_ai_creds', $creds_before );
null === $notice_before ? delete_option( 'wacdmg_contributor_notice' ) : update_option( 'wacdmg_contributor_notice', $notice_before );

// ---------------------------------------------------------------------------
t_section( 'Permissions: settings access, role storage, upgrade, Auto-SEO' );
// ---------------------------------------------------------------------------

global $wpdb;
$roles_option = $wpdb->prefix . 'user_roles';
$roles_before = get_option( $roles_option );

// An administrator denied AI generation keeps full Settings access.
$deny_admin = function ( $can, $user ) use ( $admin ) {
	return (int) $user->ID === $admin ? false : $can;
};
add_filter( 'wacdmg_user_can_generate', $deny_admin, 10, 2 );
$r  = t_rest( $admin, 'POST', '/generate-description', $gen );
$r1 = t_rest( $admin, 'GET', '/get-settings' );
$r2 = t_rest( $admin, 'POST', '/save-settings', array( 'formData' => $form ) );
$r3 = t_rest( $admin, 'GET', '/get-usage' );
t_ok( 403 === $r['status'] && 200 === $r1['status'] && 200 === $r2['status'] && 200 === $r3['status'], 'admin denied generation: generation 403, Settings and usage still available', implode( ',', array( $r['status'], $r1['status'], $r2['status'], $r3['status'] ) ) );
remove_filter( 'wacdmg_user_can_generate', $deny_admin, 10 );

// The capability is granted at runtime; deactivating and reactivating writes nothing to roles.
$plugin_file = 'wacdmg-ai-content-assistant/wacdmg-ai-content-assistant.php';
deactivate_plugins( $plugin_file, true );
activate_plugin( $plugin_file, '', false, true );
t_ok( is_plugin_active( $plugin_file ), 'plugin reactivated' );
t_ok( get_option( $roles_option ) === $roles_before, 'roles option unchanged by checks, deactivation and reactivation (no role writes)' );
t_ok( ! isset( get_role( 'editor' )->capabilities['wacdmg_generate_ai'] ) && ! isset( get_role( 'administrator' )->capabilities['wacdmg_generate_ai'] ), 'wacdmg_generate_ai is never stored on built-in roles' );

// Upgrade from 2.1.1: its stored settings (chatgpt_key + apiKey, no provider_models, no test record) keep working.
$current = get_option( 'wacdmg_ai_creds' );
$conn    = get_option( 'wacdmg_connection_status' );
update_option( 'wacdmg_ai_creds', array( 'provider' => 'chatgpt', 'model' => 'gpt-5.4-mini', 'chatgpt_key' => $good_key, 'apiKey' => $good_key, 'rate_limit_day' => 100 ) );
delete_option( 'wacdmg_connection_status' );
t_scenario( 'ok' );
$r  = t_rest( $users['editor'], 'POST', '/generate-description', $gen );
$r1 = t_rest( $admin, 'GET', '/get-settings' );
$d  = $r1['data']['data'] ?? $r1['data'];
t_ok( 200 === $r['status'], '2.1.1 settings: editor can still generate after upgrade', 'status ' . $r['status'] );
t_ok( 'untested' === ( $r1['data']['connection']['status'] ?? '' ), '2.1.1 settings: shown as untested, never as Connected', t_json( $r1['data']['connection'] ?? null ) );
t_ok( false === strpos( wp_json_encode( $r1['data'] ), $good_key ), '2.1.1 settings: key is masked in get-settings' );
update_option( 'wacdmg_ai_creds', $current );
update_option( 'wacdmg_connection_status', $conn );

// Auto-SEO on publish.
$seo   = new WACDMG_SEO();
$queued = function ( $post_id, $user_id ) {
	return function_exists( 'as_has_scheduled_action' )
		? as_has_scheduled_action( 'wacdmg_auto_seo_job', array( (int) $post_id, (int) $user_id ), 'wacdmg' )
		: (bool) wp_next_scheduled( 'wacdmg_auto_seo_job', array( (int) $post_id, (int) $user_id ) );
};
$publish_as = function ( $user_id, $title ) {
	wp_set_current_user( $user_id );
	$id = wp_insert_post( array( 'post_title' => $title, 'post_content' => '<p>Linen shirt for summer.</p>', 'post_status' => 'publish', 'post_author' => $user_id ) );
	wp_set_current_user( 0 );
	return (int) $id;
};
$set_auto = function ( $on ) {
	$c                        = get_option( 'wacdmg_ai_creds' );
	$c['auto_seo_on_publish'] = $on;
	update_option( 'wacdmg_ai_creds', $c );
};

$set_auto( false );
$p_off = $publish_as( $users['editor'], 'Auto SEO off' );
t_ok( ! $queued( $p_off, $users['editor'] ), 'Auto-SEO off: nothing queued on publish' );

$set_auto( true );
$p_on = $publish_as( $users['editor'], 'Auto SEO on' );
t_ok( $queued( $p_on, $users['editor'] ), 'Auto-SEO on: job queued for the publishing editor' );
do_action( 'wacdmg_auto_seo_job', $p_on, $users['editor'] );
$meta = $seo->wacdmg_get_existing_seo_meta( $p_on );
t_ok( 'Mock SEO title' === ( $meta['seo_title'] ?? '' ) && '' !== ( $meta['meta_description'] ?? '' ), 'Auto-SEO job writes SEO meta when it runs', t_json( $meta ) );

$p_denied = $publish_as( $users['wacdmg_no_ai_editor'], 'Auto SEO denied' );
t_ok( ! $queued( $p_denied, $users['wacdmg_no_ai_editor'] ), 'Auto-SEO: nothing queued for a user without wacdmg_generate_ai' );

// Generation denied after the job was queued: the job re-checks and writes nothing.
$p_late = $publish_as( $users['editor'], 'Auto SEO revoked' );
$deny_editor = function ( $can, $user ) use ( $users ) {
	return (int) $user->ID === (int) $users['editor'] ? false : $can;
};
add_filter( 'wacdmg_user_can_generate', $deny_editor, 10, 2 );
do_action( 'wacdmg_auto_seo_job', $p_late, $users['editor'] );
remove_filter( 'wacdmg_user_can_generate', $deny_editor, 10 );
$meta = $seo->wacdmg_get_existing_seo_meta( $p_late );
t_ok( empty( $meta['seo_title'] ), 'Auto-SEO job writes nothing if generation was revoked after queueing', t_json( $meta ) );
$set_auto( false );
foreach ( array( $p_off, $p_on, $p_denied, $p_late ) as $pid ) {
	if ( function_exists( 'as_unschedule_all_actions' ) ) {
		as_unschedule_all_actions( 'wacdmg_auto_seo_job', array( $pid, $users['editor'] ), 'wacdmg' );
	}
	wp_delete_post( $pid, true );
}
t_ok( get_option( $roles_option ) === $roles_before, 'roles option still unchanged after the permission section' );

// ---------------------------------------------------------------------------
t_section( 'No database writes before approval' );
// ---------------------------------------------------------------------------

$meta_before = get_post_meta( $product_id );
$terms_before = wp_get_object_terms( $product_id, array( 'product_tag', 'product_cat' ), array( 'fields' => 'ids' ) );
$r = t_rest( $admin, 'POST', '/generate-seo-meta', array( 'title_prompt' => 't', 'desc_prompt' => 'd', 'kw_prompt' => 'k', 'post_id' => $product_id ) );
t_ok( 200 === $r['status'] && false === $r['data']['data']['saved'], 'generate-seo-meta returns suggestions with saved=false', t_json( $r ) );
$r = t_rest( $admin, 'POST', '/generate-tags', array( 'prompt' => 'tags, comma separated', 'post_id' => $product_id, 'apply' => true ) );
t_ok( 200 === $r['status'] && false === $r['data']['data']['applied'], 'generate-tags with apply but no reviewed list does not apply' );
$r = t_rest( $admin, 'POST', '/generate-categories', array( 'prompt' => 'categories', 'post_id' => $product_id, 'apply' => true, 'taxonomy' => 'product_cat' ) );
t_ok( 200 === $r['status'] && false === $r['data']['data']['applied'], 'generate-categories with apply but no reviewed list does not apply' );
$r = t_rest( $admin, 'POST', '/generate-attributes', array( 'prompt' => 'attributes', 'post_id' => $product_id, 'apply' => true ) );
t_ok( 200 === $r['status'] && false === $r['data']['data']['applied'], 'generate-attributes with apply but no reviewed list does not apply' );
clean_post_cache( $product_id );
wp_cache_delete( $product_id, 'post_meta' );
t_ok( get_post_meta( $product_id ) == $meta_before, 'product meta unchanged after generation calls' );
t_ok( wp_get_object_terms( $product_id, array( 'product_tag', 'product_cat' ), array( 'fields' => 'ids' ) ) == $terms_before, 'product terms unchanged after generation calls' );

// ---------------------------------------------------------------------------
t_section( 'Apply SEO meta (explicit)' );
// ---------------------------------------------------------------------------

update_post_meta( $product_id, '_unrelated_meta', 'keep me' );
$r = t_rest( $admin, 'POST', '/apply-seo-meta', array( 'post_id' => $product_id, 'seo_title' => 'Reviewed title', 'meta_description' => 'Reviewed description', 'focus_keywords' => 'cotton shirt' ) );
t_ok( 200 === $r['status'] && array( 'seo_title', 'meta_description', 'focus_keywords' ) === $r['data']['data']['saved'] && array() === $r['data']['data']['failed'], 'all three SEO fields saved and verified', t_json( $r ) );
t_ok( 'Reviewed title' === get_post_meta( $product_id, '_wacdmg_seo_title', true ), 'value reached the generic integration (no SEO plugin active)' );
t_ok( ! empty( $r['data']['data']['note'] ), 'generic target reports that values are not output without an SEO plugin' );
t_ok( 'keep me' === get_post_meta( $product_id, '_unrelated_meta', true ), 'unrelated meta preserved' );

$block = function ( $check, $object_id, $meta_key ) {
	return '_wacdmg_meta_description' === $meta_key ? false : $check;
};
add_filter( 'update_post_metadata', $block, 10, 3 );
$r = t_rest( $admin, 'POST', '/apply-seo-meta', array( 'post_id' => $product_id, 'seo_title' => 'Second title', 'meta_description' => 'Blocked description' ) );
remove_filter( 'update_post_metadata', $block, 10 );
t_ok( 200 === $r['status'] && in_array( 'meta_description', $r['data']['data']['failed'], true ) && in_array( 'seo_title', $r['data']['data']['saved'], true ), 'partial failure reported per field', t_json( $r ) );

$r = t_rest( $admin, 'POST', '/apply-seo-meta', array( 'post_id' => $product_id ) );
t_ok( 400 === $r['status'], 'apply with no values is rejected' );
$r = t_rest( $users['author'], 'POST', '/apply-seo-meta', array( 'post_id' => $admin_post, 'seo_title' => 'x' ) );
t_ok( 403 === $r['status'], 'author cannot apply SEO to another user\'s post' );
$r = t_rest( $users['shop_manager'], 'POST', '/apply-seo-meta', array( 'term_id' => $term_id, 'taxonomy' => 'product_cat', 'seo_title' => 'Shirts SEO' ) );
t_ok( 200 === $r['status'] && 'Shirts SEO' === get_term_meta( $term_id, '_wacdmg_seo_title', true ), 'term SEO applied and verified', t_json( $r ) );

// ---------------------------------------------------------------------------
t_section( 'Resolve terms (no assignment, no duplicates)' );
// ---------------------------------------------------------------------------

$new_cat   = 'Brand New Cat ' . wp_generate_password( 6, false );
$cat_count = (int) wp_count_terms( array( 'taxonomy' => 'product_cat', 'hide_empty' => false ) );
$r         = t_rest( $admin, 'POST', '/resolve-terms', array( 'taxonomy' => 'product_cat', 'names' => array( 't-shirts', 'T Shirts', 'T-SHIRTS', $new_cat ), 'post_id' => $product_id ) );
$ids       = $r['data']['data']['term_ids'] ?? array();
t_ok( 200 === $r['status'] && in_array( $term_id, $ids, true ), 'existing term matched by name/slug variants', t_json( $r ) );
t_ok( 2 === count( $ids ), 'variants deduplicated to one term plus one new term' );
t_ok( $cat_count + 1 === (int) wp_count_terms( array( 'taxonomy' => 'product_cat', 'hide_empty' => false ) ), 'exactly one new term created' );
t_ok( array( $new_cat ) === $r['data']['data']['created'], 'created list reported' );
$assigned = wp_get_object_terms( $product_id, 'product_cat', array( 'fields' => 'ids' ) );
t_ok( ! in_array( $ids[1] ?? -1, array_map( 'intval', $assigned ), true ), 'new term not assigned to the product' );

if ( ! empty( $ids[1] ) ) {
	wp_delete_term( (int) $ids[1], 'product_cat' ); // Do not leave synthetic terms on the test site.
}

$author_tag = 'Unseen Author Tag ' . wp_generate_password( 6, false );
$r          = t_rest( $users['author'], 'POST', '/resolve-terms', array( 'taxonomy' => 'post_tag', 'names' => array( $author_tag ), 'post_id' => $author_post ) );
t_ok( 200 === $r['status'] && 1 === count( (array) $r['data']['data']['created'] ) + count( (array) $r['data']['data']['skipped'] ), 'author tag creation follows WordPress capabilities', t_json( $r ) );
$author_term = get_term_by( 'name', $author_tag, 'post_tag' );
if ( $author_term ) {
	wp_delete_term( $author_term->term_id, 'post_tag' );
}
$r = t_rest( $users['author'], 'POST', '/resolve-terms', array( 'taxonomy' => 'product_cat', 'names' => array( 'X' ) ) );
t_ok( 403 === $r['status'], 'author cannot assign product categories', 'status ' . $r['status'] );
$r = t_rest( $admin, 'POST', '/resolve-terms', array( 'taxonomy' => 'nope', 'names' => array( 'X' ) ) );
t_ok( 400 === $r['status'], 'unknown taxonomy rejected' );

// ---------------------------------------------------------------------------
t_section( 'Bulk Fill / apply-product-content overwrite protection' );
// ---------------------------------------------------------------------------

update_post_meta( $product_id, '_purchase_note', 'Existing note' );
$r = t_rest( $admin, 'POST', '/apply-product-content', array( 'post_id' => $product_id, 'content' => '<p>New</p>', 'purchase_note' => 'New note' ) );
clean_post_cache( $product_id );
t_ok( in_array( 'content', $r['data']['data']['kept'], true ) && in_array( 'purchase_note', $r['data']['data']['kept'], true ), 'existing description and purchase note are kept', t_json( $r['data']['data']['kept'] ?? null ) );
t_ok( false !== strpos( get_post_field( 'post_content', $product_id ), 'Existing description \\ with backslash' ), 'existing description unchanged (backslash intact)' );
t_ok( 'Existing note' === get_post_meta( $product_id, '_purchase_note', true ), 'existing purchase note unchanged' );
$r = t_rest( $admin, 'POST', '/apply-product-content', array( 'post_id' => $product_id, 'content' => '<p>Replaced \\ backslash</p>', 'replace' => array( 'content' ) ) );
clean_post_cache( $product_id );
t_ok( false !== strpos( get_post_field( 'post_content', $product_id ), 'Replaced \\ backslash' ), 'explicit replace works and keeps backslashes' );

// Bulk Fill passes the generate-seo-meta response straight back as `seo`.
$bulk_id = wp_insert_post( array( 'post_type' => 'product', 'post_title' => 'Bulk SEO product', 'post_status' => 'publish' ) );
$gen_seo = t_rest( $admin, 'POST', '/generate-seo-meta', array( 'title_prompt' => 't', 'desc_prompt' => 'd', 'kw_prompt' => 'k', 'post_id' => 0 ) );
$r       = t_rest( $admin, 'POST', '/apply-product-content', array( 'post_id' => $bulk_id, 'seo' => $gen_seo['data']['data'] ) );
t_ok( 200 === $r['status'] && 'Mock AI output.' === get_post_meta( $bulk_id, '_wacdmg_seo_title', true ), 'Bulk Fill: generated SEO response applies through apply-product-content', t_json( $r['data']['data']['kept'] ?? null ) );
$r = t_rest( $admin, 'POST', '/apply-product-content', array( 'post_id' => $bulk_id, 'seo' => array( 'seo_title' => 'Overwrite?' ) ) );
t_ok( in_array( 'seo', $r['data']['data']['kept'], true ) && 'Mock AI output.' === get_post_meta( $bulk_id, '_wacdmg_seo_title', true ), 'Bulk Fill: existing SEO kept without explicit replace' );

// Bulk Fill rechecks each field before writing: a field changed after the scan is reported, not overwritten.
$conf_id = wp_insert_post( array( 'post_type' => 'product', 'post_title' => 'Bulk conflict product', 'post_status' => 'draft', 'post_content' => '', 'post_excerpt' => '' ) );
$st      = t_rest( $admin, 'GET', '/product-content-status', array( 'post_id' => $conf_id ) );
$fp      = $st['data']['data']['fingerprint'] ?? array();
t_ok( 200 === $st['status'] && isset( $fp['content'], $fp['excerpt'], $fp['tags'], $fp['categories'], $fp['seo'] ), 'Bulk Fill: product status returns a fingerprint per field', t_json( array_keys( (array) $fp ) ) );
wp_update_post( array( 'ID' => $conf_id, 'post_content' => 'Written by someone else meanwhile' ) );
$r = t_rest( $admin, 'POST', '/apply-product-content', array( 'post_id' => $conf_id, 'content' => '<p>AI text</p>', 'excerpt' => 'AI excerpt', 'expected' => $fp ) );
clean_post_cache( $conf_id );
$d = $r['data']['data'] ?? array();
t_ok( in_array( 'content', (array) ( $d['conflicts'] ?? array() ), true ) && 'Written by someone else meanwhile' === get_post_field( 'post_content', $conf_id ), 'Bulk Fill: a description changed after the scan is reported as a conflict and kept', t_json( $d ) );
t_ok( in_array( 'excerpt', (array) ( $d['applied'] ?? array() ), true ) && 'AI excerpt' === get_post_field( 'post_excerpt', $conf_id ), 'Bulk Fill: unchanged fields in the same request are still applied', t_json( $d['applied'] ?? null ) );
$r = t_rest( $admin, 'POST', '/apply-product-content', array( 'post_id' => $conf_id, 'excerpt' => 'Second', 'expected' => array( 'excerpt' => 'not-a-real-hash' ) ) );
t_ok( in_array( 'excerpt', (array) ( $r['data']['data']['conflicts'] ?? array() ), true ) && 'AI excerpt' === get_post_field( 'post_excerpt', $conf_id ), 'Bulk Fill: a stale fingerprint never overwrites', t_json( $r['data']['data'] ?? null ) );
wp_delete_post( $conf_id, true );

// ---------------------------------------------------------------------------
t_section( 'Deactivation feedback payload (built locally, never sent here)' );
// ---------------------------------------------------------------------------

if ( ! class_exists( 'WACDMG_Deactivation_Feedback' ) ) {
	require_once WACDMG_PLUGIN_DIR . 'includes/class-wacdmg-deactivation-feedback.php';
}
$fb = WACDMG_Deactivation_Feedback::build_payload( array( 'reason' => 'better_plugin', 'follow_up' => 'no_api_key', 'competitor' => 'Other AI Plugin', 'details' => 'Wanted <b>hosted</b> AI.' ), false );
t_ok( 'better_plugin' === $fb['reason'] && 'Follow-up: no_api_key | Plugin: Other AI Plugin | Note: Wanted hosted AI.' === $fb['details'], 'feedback: follow-up code, plugin name and note combined into details', $fb['details'] );
t_ok( '' === $fb['site_url'] && '' === $fb['admin_email'], 'feedback: no site URL or email without consent' );
$keys = array_keys( $fb );
sort( $keys );
t_ok( array( 'active_theme', 'admin_email', 'details', 'locale', 'multisite', 'php_version', 'plugin', 'plugin_version', 'reason', 'site_url', 'token', 'wp_version' ) === $keys, 'feedback: payload keys unchanged (no new identifying data)', implode( ',', $keys ) );
$fb = WACDMG_Deactivation_Feedback::build_payload( array( 'reason' => 'better_plugin' ), true );
t_ok( home_url() === $fb['site_url'] && get_option( 'admin_email' ) === $fb['admin_email'], 'feedback: site URL and email only with consent' );
$fb = WACDMG_Deactivation_Feedback::build_payload( array( 'reason' => 'not_working', 'follow_up' => 'no_api_key', 'competitor' => 'X', 'details' => '' ), false );
t_ok( 'not_working' === $fb['reason'] && '' === $fb['details'], 'feedback: a follow-up from another reason and a plugin name outside "better plugin" are dropped', $fb['details'] );
$fb = WACDMG_Deactivation_Feedback::build_payload( array( 'reason' => 'made_up', 'follow_up' => 'x' ), false );
t_ok( 'other' === $fb['reason'], 'feedback: unknown reason falls back to "other"' );
$fb = WACDMG_Deactivation_Feedback::build_payload( array( 'reason' => 'missing_feature', 'follow_up' => 'bulk', 'details' => str_repeat( 'é', 3000 ) ), false );
t_ok( mb_strlen( $fb['details'] ) <= 1000 && 0 === strpos( $fb['details'], 'Follow-up: bulk | Note: ' ), 'feedback: details capped at 1000 characters (multibyte safe)', (string) mb_strlen( $fb['details'] ) );
$fb = WACDMG_Deactivation_Feedback::build_payload( array( 'reason' => 'temporary' ), false );
t_ok( 'temporary' === $fb['reason'] && '' === $fb['details'], 'feedback: a reason alone is enough (nothing else required)' );

// ---------------------------------------------------------------------------
t_section( 'Apply translation (only the fields sent)' );
// ---------------------------------------------------------------------------

$source = wp_insert_post( array( 'post_title' => 'Source', 'post_content' => '<p>Source</p>', 'post_excerpt' => 'Source excerpt', 'post_status' => 'publish' ) );
$target = wp_insert_post( array( 'post_title' => 'Titulo', 'post_content' => '<p>Old</p>', 'post_excerpt' => 'Extracto', 'post_status' => 'publish' ) );
$r      = t_rest( $admin, 'POST', '/apply-translation', array( 'post_id' => $source, 'lang' => 'es', 'content' => '<p>Hola</p>' ) );
t_ok( 404 === $r['status'], 'without WPML/Polylang there is no translation to write' );
$map = function ( $id, $type = '', $ret = false, $lang = null ) use ( $source, $target ) {
	return ( (int) $id === $source && 'es' === $lang ) ? $target : $id;
};
add_filter( 'wpml_object_id', $map, 10, 4 );
$r = t_rest( $admin, 'POST', '/apply-translation', array( 'post_id' => $source, 'lang' => 'es', 'content' => '<!-- wp:paragraph --><p>Hola \\ <a href="https://example.test">enlace</a> [gallery ids="1,2"]</p><!-- /wp:paragraph -->' ) );
remove_filter( 'wpml_object_id', $map, 10 );
clean_post_cache( $target );
$t = get_post( $target );
t_ok( 200 === $r['status'] && array( 'post_content' ) === $r['data']['data']['updated'], 'only post_content updated', t_json( $r ) );
t_ok( 'Titulo' === $t->post_title && 'Extracto' === $t->post_excerpt, 'translation title and excerpt untouched' );
t_ok( false !== strpos( $t->post_content, '<!-- wp:paragraph -->' ) && false !== strpos( $t->post_content, '[gallery ids="1,2"]' ) && false !== strpos( $t->post_content, 'href="https://example.test"' ) && false !== strpos( $t->post_content, 'Hola \\ ' ), 'block comments, shortcode, link and backslash preserved on save', $t->post_content );
$r = t_rest( $users['author'], 'POST', '/apply-translation', array( 'post_id' => $source, 'lang' => 'es', 'content' => 'x' ) );
t_ok( 403 === $r['status'], 'author cannot write translations of posts they cannot edit' );

// ---------------------------------------------------------------------------
t_section( 'Provider mock matrix (each provider\'s own response shapes)' );
// ---------------------------------------------------------------------------

$saved_creds = get_option( 'wacdmg_ai_creds' );
$matrix      = array(
	'chatgpt'    => array( 'key' => 'chatgpt_key', 'model' => 'gpt-5.4-mini' ),
	'claude'     => array( 'key' => 'claude_key', 'model' => 'claude-mock' ),
	'gemini'     => array( 'key' => 'gemini_key', 'model' => 'gemini-mock' ),
	'mistral'    => array( 'key' => 'mistral_key', 'model' => 'mistral-mock' ),
	'groq'       => array( 'key' => 'groq_key', 'model' => 'groq-mock' ),
	'openrouter' => array( 'key' => 'openrouter_key', 'model' => 'vendor/mock' ),
);
// Scenario => expected error_code (null = success with the mocked text).
$expect = array(
	'ok'             => null,
	'multi_block'    => null,
	'think_tags'     => null,
	'invalid_key'    => 'invalid_key',
	'no_credit'      => 'insufficient_credits',
	'rate_limit'     => 'rate_limited',
	'model_gone'     => 'model_unavailable',
	'access_denied'  => 'access_denied',
	'server_error'   => 'provider_unavailable',
	'overloaded'     => 'provider_unavailable',
	'timeout'        => 'timeout',
	'network'        => 'network',
	'empty'          => 'empty_response',
	'malformed'      => 'invalid_response',
	'refusal'        => 'refused',
	'reasoning_only' => 'output_limit',
);
$per_provider = array(
	// Gemini has no prepaid credit error; its quota errors are 429 RESOURCE_EXHAUSTED (rate_limited).
	'gemini'     => array( 'no_credit' => 'rate_limited' ),
	// OpenRouter's 403 is its moderation refusal; it also reports upstream failures inside HTTP 200.
	'openrouter' => array( 'access_denied' => 'refused', 'embedded_error' => 'provider_unavailable' ),
);
$matrix_fail = array();
foreach ( $matrix as $provider => $cfg ) {
	$creds                  = is_array( $saved_creds ) ? $saved_creds : array();
	$creds['provider']      = $provider;
	$creds['model']         = $cfg['model'];
	$creds[ $cfg['key'] ]   = $good_key;
	update_option( 'wacdmg_ai_creds', $creds );
	$cases = array_merge( $expect, $per_provider[ $provider ] ?? array() );
	foreach ( $cases as $scenario => $code ) {
		t_scenario( $scenario );
		$r    = t_rest( $admin, 'POST', '/generate-description', $gen );
		$json = wp_json_encode( $r['data'] );
		$ok   = null === $code
			? ( 200 === $r['status'] && 'Mock AI output.' === ( $r['data']['data']['description'] ?? '' ) )
			: ( $r['status'] >= 400 && $code === ( $r['data']['data']['error_code'] ?? '' ) && '' !== trim( (string) ( $r['data']['data']['message'] ?? '' ) ) );
		$leak = false !== strpos( $json, 'SECRET1234567890' ) || false !== strpos( $json, $good_key );
		if ( ! $ok || $leak ) {
			$matrix_fail[] = "$provider/$scenario => " . $r['status'] . ' ' . ( $r['data']['data']['error_code'] ?? '' ) . ( $leak ? ' (KEY LEAKED)' : '' ) . ' ' . substr( (string) ( $r['data']['data']['message'] ?? '' ), 0, 120 );
		}
	}
	t_ok( empty( array_filter( $matrix_fail, function ( $f ) use ( $provider ) { return 0 === strpos( $f, $provider . '/' ); } ) ), "$provider: " . count( $cases ) . ' scenarios classified correctly, no false success, no key in the response' );
}
if ( $matrix_fail ) {
	WP_CLI::log( '        ' . implode( "\n        ", $matrix_fail ) );
}

// The SEO generator stops after the first field when the error would repeat (one provider call, not three).
update_option( 'wacdmg_ai_creds', $saved_creds );
t_scenario( 'timeout' );
delete_option( 'wacdmg_mock_log' );
$r = t_rest( $admin, 'POST', '/generate-seo-meta', array( 'post_id' => $admin_post, 'title_prompt' => 'Title for a shirt', 'desc_prompt' => 'Description for a shirt', 'kw_prompt' => 'Keywords for a shirt' ) );
$calls = count( (array) get_option( 'wacdmg_mock_log', array() ) );
t_ok( 'timeout' === ( $r['data']['data']['error_code'] ?? '' ) && 1 === $calls, 'SEO generation stops after one timed-out provider call', $calls . ' calls; ' . t_json( $r ) );

// Together.ai image provider.
$creds                   = get_option( 'wacdmg_ai_creds' );
$creds['image_provider'] = 'together';
$creds['together_key']   = $good_key;
update_option( 'wacdmg_ai_creds', $creds );
$image_cases = array(
	'ok'          => null,
	'invalid_key' => 'invalid_key',
	'no_credit'   => 'insufficient_credits',
	'refusal'     => 'refused',
	'empty'       => 'empty_response',
	'malformed'   => 'invalid_response',
	'server_error'=> 'provider_unavailable',
	'timeout'     => 'timeout',
);
$image_fail = array();
foreach ( $image_cases as $scenario => $code ) {
	t_scenario( $scenario );
	$r    = t_rest( $admin, 'POST', '/generate-image', array( 'prompt' => 'A blue shirt on a table' ) );
	$json = wp_json_encode( $r['data'] );
	$ok   = null === $code
		? ( 200 === $r['status'] && 0 === strpos( (string) ( $r['data']['data']['url'] ?? '' ), 'data:image/png;base64,' ) )
		: ( $r['status'] >= 400 && $code === ( $r['data']['data']['error_code'] ?? '' ) && false === strpos( $json, 'b64_json' ) );
	if ( ! $ok || false !== strpos( $json, $good_key ) || false !== strpos( $json, 'SECRET1234567890' ) ) {
		$image_fail[] = "together/$scenario => " . $r['status'] . ' ' . ( $r['data']['data']['error_code'] ?? '' ) . ' ' . substr( (string) ( $r['data']['data']['message'] ?? '' ), 0, 120 );
	}
}
t_ok( empty( $image_fail ), 'Together.ai images: ' . count( $image_cases ) . ' scenarios classified correctly, no false success, no key or raw body in the response', implode( ' | ', $image_fail ) );
update_option( 'wacdmg_ai_creds', $saved_creds );
t_scenario( 'ok' );

// ---------------------------------------------------------------------------
t_section( 'Request timeout (wacdmg_request_timeout)' );
// ---------------------------------------------------------------------------
// The mock records the timeout each provider request was sent with, so nothing here waits for a real timeout.

$sent_timeout = function () {
	$t = (array) get_option( 'wacdmg_mock_timeouts', array() );
	$e = end( $t );
	return is_array( $e ) ? $e : array();
};
$use_provider = function ( $provider ) use ( $saved_creds, $matrix, $good_key ) {
	$creds                               = is_array( $saved_creds ) ? $saved_creds : array();
	$creds['provider']                   = $provider;
	$creds['model']                      = $matrix[ $provider ]['model'];
	$creds[ $matrix[ $provider ]['key'] ] = $good_key;
	update_option( 'wacdmg_ai_creds', $creds );
};
$api = WACDMG_Admin_API::wacdmg_instance();

// Default: 120 seconds for all six chat providers.
t_scenario( 'ok' );
$fail = array();
foreach ( $matrix as $provider => $cfg ) {
	$use_provider( $provider );
	delete_option( 'wacdmg_mock_timeouts' );
	$r = t_rest( $admin, 'POST', '/generate-description', $gen );
	$e = $sent_timeout();
	if ( 200 !== $r['status'] || 120 !== ( $e['timeout'] ?? null ) ) {
		$fail[] = "$provider: " . $r['status'] . ' ' . t_json( $e );
	}
}
t_ok( empty( $fail ), 'default: all six chat providers wait 120 seconds', implode( ' | ', $fail ) );

// Filter with provider-specific values and full context.
$seen   = array();
$filter = function ( $seconds, $context ) use ( &$seen ) {
	$seen[] = array( 'default' => $seconds ) + $context;
	return 'groq' === $context['provider'] ? 45 : 200;
};
add_filter( 'wacdmg_request_timeout', $filter, 10, 2 );
$fail = array();
foreach ( $matrix as $provider => $cfg ) {
	$use_provider( $provider );
	delete_option( 'wacdmg_mock_timeouts' );
	$seen = array();
	$r    = t_rest( $admin, 'POST', '/generate-description', $gen );
	$e    = $sent_timeout();
	$ctx  = end( $seen );
	$want = 'groq' === $provider ? 45 : 200;
	if ( 200 !== $r['status'] || $want !== ( $e['timeout'] ?? null ) || ! $ctx || 120 !== $ctx['default'] || $provider !== $ctx['provider'] || $cfg['model'] !== $ctx['model'] || 'text' !== $ctx['operation'] || '' !== $ctx['task'] ) {
		$fail[] = "$provider: " . $r['status'] . ' ' . t_json( $e ) . ' ' . t_json( $ctx );
	}
}
t_ok( empty( $fail ), 'filter: per-provider values are used; context has default, provider, model, operation and task', implode( ' | ', $fail ) );

// Operation and task context for server-built tasks, chat, vision-free legacy SEO and connection tests.
$use_provider( 'chatgpt' );
$seen = array();
t_rest( $admin, 'POST', '/generate-description', array( 'task' => 'description', 'post_id' => $product_id, 'post_type' => 'product' ) );
$ctx = end( $seen );
t_ok( $ctx && 'text' === $ctx['operation'] && 'description' === $ctx['task'], 'task request: operation text, task description', t_json( $ctx ) );
$seen = array();
t_rest( $admin, 'POST', '/chat', array( 'message' => 'Hello', 'messages' => array( array( 'role' => 'user', 'content' => 'Hello' ) ) ) );
$ctx = end( $seen );
t_ok( $ctx && 'chat' === $ctx['operation'], 'chat request: operation chat', t_json( $ctx ) );
$seen = array();
t_rest( $admin, 'POST', '/generate-seo-meta', array( 'post_id' => $admin_post, 'title_prompt' => 'Title for a shirt' ) );
$ctx = end( $seen );
t_ok( $ctx && 'seo_seo_title' === $ctx['task'], 'legacy SEO request: task names the field', t_json( $ctx ) );
$conn_before = get_option( WACDMG_Admin_API::CONNECTION_OPTION );
$seen        = array();
t_rest( $admin, 'POST', '/save-and-test', array( 'formData' => array_merge( $form, array( 'provider' => 'chatgpt', 'chatgptKey' => $good_key ) ) ) );
$ctx = end( $seen );
t_ok( $ctx && 'connection_test' === $ctx['operation'] && 'chatgpt' === $ctx['provider'], 'Save & Test: operation connection_test', t_json( $ctx ) );
update_option( WACDMG_Admin_API::CONNECTION_OPTION, $conn_before );

// Auto-SEO (background job): operation auto_seo, task seo.
$use_provider( 'chatgpt' );
$c                        = get_option( 'wacdmg_ai_creds' );
$c['auto_seo_on_publish'] = true;
update_option( 'wacdmg_ai_creds', $c );
$auto_post = wp_insert_post( array( 'post_title' => 'Timeout context post', 'post_content' => '<p>Text</p>', 'post_status' => 'publish', 'post_author' => $admin ) );
$seen      = array();
do_action( 'wacdmg_auto_seo_job', $auto_post, $admin );
$ctx = end( $seen );
t_ok( $ctx && 'auto_seo' === $ctx['operation'] && 'seo' === $ctx['task'], 'Auto-SEO job: operation auto_seo, task seo', t_json( $ctx ) );
if ( function_exists( 'as_unschedule_all_actions' ) ) {
	as_unschedule_all_actions( 'wacdmg_auto_seo_job', array( (int) $auto_post, (int) $admin ), 'wacdmg' );
}
wp_clear_scheduled_hook( 'wacdmg_auto_seo_job', array( (int) $auto_post, (int) $admin ) );
wp_delete_post( $auto_post, true );
remove_filter( 'wacdmg_request_timeout', $filter, 10 );

// Invalid and out-of-range filter values.
$use_provider( 'openrouter' );
$cases = array(
	array( 'abc', 120 ), array( '', 120 ), array( 0, 120 ), array( -5, 120 ), array( null, 120 ), array( array( 30 ), 120 ),
	array( true, 120 ), array( false, 120 ), array( NAN, 120 ), array( INF, 120 ), array( new stdClass(), 120 ),
	array( 1, 5 ), array( 100000, 600 ), array( '90', 90 ), array( 45.2, 46 ), array( ' 75 ', 75 ), array( '1e9', 600 ),
);
$fail = array();
foreach ( $cases as $case ) {
	$value = $case[0];
	$cb    = function () use ( $value ) {
		return $value;
	};
	add_filter( 'wacdmg_request_timeout', $cb );
	$got = $api->wacdmg_request_timeout( 'openrouter', 'vendor/mock' );
	delete_option( 'wacdmg_mock_timeouts' );
	$r    = t_rest( $admin, 'POST', '/generate-description', $gen );
	$sent = $sent_timeout()['timeout'] ?? null;
	remove_filter( 'wacdmg_request_timeout', $cb );
	if ( $case[1] !== $got || $case[1] !== $sent || 200 !== $r['status'] ) {
		$fail[] = var_export( $value, true ) . " => $got / sent " . var_export( $sent, true ) . ' / ' . $r['status'];
	}
}
t_ok( empty( $fail ), count( $cases ) . ' invalid or out-of-range filter values fall back to 120 or are kept within 5-600 seconds', implode( ' | ', $fail ) );

// A slow but successful answer (the mock waits 5 seconds) is returned normally.
t_scenario( 'slow' );
delete_option( 'wacdmg_mock_timeouts' );
$start   = microtime( true );
$r       = t_rest( $admin, 'POST', '/generate-description', $gen );
$elapsed = microtime( true ) - $start;
t_ok( 200 === $r['status'] && 'Mock AI output.' === ( $r['data']['data']['description'] ?? '' ) && $elapsed >= 5 && 120 === ( $sent_timeout()['timeout'] ?? null ), sprintf( 'delayed answer (%.1f s, simulated) succeeds', $elapsed ), t_json( $r['status'] ) );

// Timeout error: classified, actionable, names the wait, nothing logged as usage, next request works.
t_scenario( 'timeout' );
$usage_before = get_option( 'wacdmg_usage' );
$r            = t_rest( $admin, 'POST', '/generate-description', $gen );
$msg          = (string) ( $r['data']['data']['message'] ?? '' );
t_ok( $r['status'] >= 400 && 'timeout' === ( $r['data']['data']['error_code'] ?? '' ) && false !== strpos( $msg, '120 seconds' ) && false !== strpos( $msg, 'faster model' ), 'timeout: error_code timeout and a message that names 120 seconds and a fix', $r['status'] . ' ' . $msg );
t_ok( get_option( 'wacdmg_usage' ) === $usage_before, 'timeout: no usage counted for the failed request' );
$cb = function () {
	return 30;
};
add_filter( 'wacdmg_request_timeout', $cb );
$r = t_rest( $admin, 'POST', '/generate-description', $gen );
remove_filter( 'wacdmg_request_timeout', $cb );
t_ok( false !== strpos( (string) ( $r['data']['data']['message'] ?? '' ), '30 seconds' ), 'timeout message uses the filtered value', (string) ( $r['data']['data']['message'] ?? '' ) );
t_scenario( 'ok' );
$r = t_rest( $admin, 'POST', '/generate-description', $gen );
t_ok( 200 === $r['status'], 'after a timeout the next request succeeds (no lock or retry left behind)' );

// PHP's own limit is raised only when it is set and too low; never lowered.
$api_reflect = new ReflectionMethod( 'WACDMG_Admin_API', 'wacdmg_text_request_timeout' );
if ( PHP_VERSION_ID < 80100 ) { // Needed before PHP 8.1; deprecated in 8.5.
	$api_reflect->setAccessible( true );
}
set_time_limit( 0 );
$api_reflect->invoke( $api, 'chatgpt', 'gpt-5.4-mini' );
$unlimited = ini_get( 'max_execution_time' );
set_time_limit( 30 );
$api_reflect->invoke( $api, 'chatgpt', 'gpt-5.4-mini' );
$raised = ini_get( 'max_execution_time' );
set_time_limit( 900 );
$api_reflect->invoke( $api, 'chatgpt', 'gpt-5.4-mini' );
$kept = ini_get( 'max_execution_time' );
set_time_limit( 0 );
t_ok( '0' === (string) $unlimited && '150' === (string) $raised && '900' === (string) $kept, 'PHP time limit: unlimited kept, 30 raised to 150, 900 kept', t_json( array( $unlimited, $raised, $kept ) ) );

// Image generation keeps its own timeouts, whatever the text filter says.
$cb = function () {
	return 7;
};
add_filter( 'wacdmg_request_timeout', $cb );
$img_fail = array();
foreach ( array( 'openai' => array( 'api.openai.com/v1/images/generations', 180 ), 'together' => array( 'api.together.xyz/v1/images/generations', 120 ) ) as $img_provider => $want ) {
	$c                   = is_array( $saved_creds ) ? $saved_creds : array();
	$c['image_provider'] = $img_provider;
	$c['chatgpt_key']    = $good_key;
	$c['together_key']   = $good_key;
	update_option( 'wacdmg_ai_creds', $c );
	delete_option( 'wacdmg_mock_timeouts' );
	$r    = t_rest( $admin, 'POST', '/generate-image', array( 'prompt' => 'A blue shirt on a table' ) );
	$hits = array_values( array_filter( (array) get_option( 'wacdmg_mock_timeouts', array() ), function ( $e ) use ( $want ) {
		return $want[0] === $e['url'];
	} ) );
	if ( 200 !== $r['status'] || ! $hits || $want[1] !== $hits[0]['timeout'] ) {
		$img_fail[] = "$img_provider: " . $r['status'] . ' ' . t_json( $hits );
	}
}
remove_filter( 'wacdmg_request_timeout', $cb );
t_ok( empty( $img_fail ), 'image generation timeouts unchanged (OpenAI 180 s, Together 120 s)', implode( ' | ', $img_fail ) );
update_option( 'wacdmg_ai_creds', $saved_creds );
t_scenario( 'ok' );

// Phase 3: product context, server-built prompts, preferences, templates, cleaning, tokens.
require __DIR__ . '/context-tests.php';

// ---------------------------------------------------------------------------
t_section( 'Mock safety' );
// ---------------------------------------------------------------------------

$log    = (array) get_option( 'wacdmg_mock_log', array() );
$joined = implode( "\n", $log );
t_ok( false === strpos( $joined, $good_key ), 'request log holds no key material' );
$external = array_filter( $log, function ( $line ) {
	return ! preg_match( '#^(GET|POST) (api\.openai\.com|api\.groq\.com|generativelanguage\.googleapis\.com|api\.anthropic\.com|api\.mistral\.ai|openrouter\.ai|api\.together\.xyz|script\.google\.com)/#', $line );
} );
WP_CLI::log( '  INFO  non-provider requests seen (answered with WP_Error by the mock): ' . count( $external ) );

// ---------------------------------------------------------------------------

WP_CLI::log( '' );
WP_CLI::log( sprintf( 'Result: %d passed, %d failed.', $GLOBALS['wacdmg_t']['pass'], $GLOBALS['wacdmg_t']['fail'] ) );
if ( $GLOBALS['wacdmg_t']['fail'] ) {
	WP_CLI::log( 'Failures: ' . implode( '; ', $GLOBALS['wacdmg_t']['failures'] ) );
	WP_CLI::halt( 1 );
}
