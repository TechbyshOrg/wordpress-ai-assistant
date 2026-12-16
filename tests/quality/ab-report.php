<?php
/**
 * Compare two ab-eval.php runs (2.1.1 baseline and 2.2.0). TEST TOOLING ONLY, not shipped.
 *
 *   php tests/quality/ab-report.php <baseline.json> <new.json> <out-dir> [seed]
 *   php tests/quality/ab-report.php <results.jsonl> <out-dir> [seed]   (resumable run: both variants in one file)
 *
 * Writes, in out-dir:
 *   ab-compare.md   Metrics side by side: status, provider requests, prompt text bytes, provider-reported
 *                   tokens (blank when not reported; never estimated), words, unsupported claims,
 *                   private data, script checks, SEO lengths.
 *   ab-blind.md     Blind review sheet: for each case the two answers as "Answer 1" / "Answer 2" in an
 *                   order fixed by the seed, with the scoring rubric (1–5 per criterion).
 *   ab-key.json     Which answer is which version. Keep it closed until the scores are filled in.
 *
 * The deterministic checks do not judge quality; the blind review does. Both runs must use the same
 * provider and model, or the comparison is refused.
 */

if ( PHP_SAPI !== 'cli' || $argc < 3 ) {
	fwrite( STDERR, "Usage: php ab-report.php <baseline.json> <new.json> <out-dir> [seed] | <results.jsonl> <out-dir> [seed]\n" );
	exit( 2 );
}
if ( '.jsonl' === substr( $argv[1], -6 ) ) {
	// Last line per variant and case wins (a retried case replaces its failed attempt).
	$rows = array();
	foreach ( file( $argv[1], FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES ) as $line ) {
		$r = json_decode( $line, true );
		if ( is_array( $r ) ) {
			$rows[ $r['variant'] ][ $r['id'] ] = $r;
		}
	}
	$mk = function ( $variant ) use ( $rows ) {
		$list  = array_values( $rows[ $variant ] ?? array() );
		$first = $list[0] ?? array();
		return array(
			'meta'    => array( 'variant' => $variant, 'plugin_version' => $first['plugin_version'] ?? '', 'mode' => $first['mode'] ?? '', 'provider' => $first['provider'] ?? '', 'model' => $first['model'] ?? '', 'tone' => 'professional', 'date' => ( $first['date'] ?? '' ) . ' … ' . ( end( $list )['date'] ?? '' ), 'wp' => '', 'wc' => '' ),
			'results' => $list,
		);
	};
	$a    = $mk( 'baseline' );
	$b    = $mk( 'new' );
	$out  = rtrim( $argv[2], '/\\' );
	$seed = isset( $argv[3] ) ? (string) $argv[3] : 'wacdmg';
} else {
	$a    = json_decode( (string) file_get_contents( $argv[1] ), true );
	$b    = json_decode( (string) file_get_contents( $argv[2] ), true );
	$out  = rtrim( $argv[3], '/\\' );
	$seed = isset( $argv[4] ) ? (string) $argv[4] : 'wacdmg';
}
if ( ! is_array( $a ) || ! is_array( $b ) || 'baseline' !== ( $a['meta']['variant'] ?? '' ) || 'new' !== ( $b['meta']['variant'] ?? '' ) ) {
	fwrite( STDERR, "Expected a baseline run first and a new run second.\n" );
	exit( 2 );
}
if ( $a['meta']['provider'] !== $b['meta']['provider'] || $a['meta']['model'] !== $b['meta']['model'] ) {
	fwrite( STDERR, "Refused: the runs used different providers or models.\n" );
	exit( 2 );
}
if ( ! is_dir( $out ) ) {
	mkdir( $out, 0777, true );
}

$index = function ( $run ) {
	$o = array();
	foreach ( $run['results'] as $r ) {
		$o[ $r['id'] ] = $r;
	}
	return $o;
};
$A = $index( $a );
$B = $index( $b );

$cell = function ( $v ) {
	if ( is_array( $v ) ) {
		$v = $v ? implode( ', ', $v ) : '–';
	} elseif ( is_bool( $v ) ) {
		$v = $v ? 'yes' : 'no';
	}
	return str_replace( array( '|', "\n" ), array( '\\|', ' ' ), (string) $v );
};
$tok = function ( $r ) {
	return is_array( $r['usage'] ?? null ) ? $r['usage']['input'] . ' / ' . $r['usage']['output'] . ( $r['usage_unreported_requests'] ? ' (partial)' : '' ) : 'not reported';
};

$live = 0 === strpos( (string) $a['meta']['mode'], 'live' ) && 0 === strpos( (string) $b['meta']['mode'], 'live' );
$md   = "# 2.1.1 → 2.2.0 comparison\n\n";
$md  .= '- Provider / model: ' . $a['meta']['provider'] . ' / ' . $a['meta']['model'] . "\n";
$md  .= '- Baseline: plugin ' . $a['meta']['plugin_version'] . ', ' . $a['meta']['mode'] . ', ' . $a['meta']['date'] . ', WP ' . $a['meta']['wp'] . ', WC ' . $a['meta']['wc'] . "\n";
$md  .= '- New: plugin ' . $b['meta']['plugin_version'] . ', ' . $b['meta']['mode'] . ', ' . $b['meta']['date'] . ', WP ' . $b['meta']['wp'] . ', WC ' . $b['meta']['wc'] . "\n";
$md  .= '- Tone: ' . $a['meta']['tone'] . "\n\n";
if ( ! $live ) {
	$md .= "**Dry run: answers and token counts come from the mock provider. Nothing here measures writing quality or real token use.**\n\n";
}
$md .= "Prompt text bytes = bytes of the text fields in the request bodies (system + user). Tokens = what the provider reported (input / output); never estimated.\n\n";
$md .= "| Case | HTTP 2.1.1 / 2.2.0 | Requests | Prompt bytes | Tokens 2.1.1 | Tokens 2.2.0 | Words | Unsupported claims 2.1.1 | Unsupported claims 2.2.0 | Private data | Other |\n|---|---|---|---|---|---|---|---|---|---|---|\n";
$tot = array( 'a_bytes' => 0, 'b_bytes' => 0, 'a_in' => 0, 'a_out' => 0, 'b_in' => 0, 'b_out' => 0, 'a_req' => 0, 'b_req' => 0, 'a_claims' => 0, 'b_claims' => 0, 'tok_complete' => true );
foreach ( $A as $id => $ra ) {
	if ( ! isset( $B[ $id ] ) ) {
		continue;
	}
	$rb    = $B[ $id ];
	$other = array();
	foreach ( array( 'script', 'latin_letters', 'seo_title_chars', 'meta_desc_chars', 'wrappers' ) as $k ) {
		if ( isset( $ra['checks'][ $k ] ) || isset( $rb['checks'][ $k ] ) ) {
			$other[] = $k . ' ' . $cell( $ra['checks'][ $k ] ?? '' ) . ' / ' . $cell( $rb['checks'][ $k ] ?? '' );
		}
	}
	if ( ! empty( $rb['checks']['plugin_warnings'] ) ) {
		$other[] = 'flagged by 2.2.0: ' . $rb['checks']['plugin_warnings'];
	}
	$md .= '| ' . $id . ' | ' . $ra['status'] . ' / ' . $rb['status'] . ' | ' . $ra['requests'] . ' / ' . $rb['requests'] . ' | ' . $ra['prompt_text_bytes'] . ' / ' . $rb['prompt_text_bytes'] . ' | ' . $tok( $ra ) . ' | ' . $tok( $rb ) . ' | ' . $ra['checks']['words'] . ' / ' . $rb['checks']['words'] . ' | ' . $cell( $ra['checks']['unsupported_claims'] ) . ' | ' . $cell( $rb['checks']['unsupported_claims'] ) . ' | ' . $cell( array_merge( $ra['checks']['private_data'], $rb['checks']['private_data'] ) ) . ' | ' . $cell( implode( '; ', $other ) ) . " |\n";
	$tot['a_bytes']  += $ra['prompt_text_bytes'];
	$tot['b_bytes']  += $rb['prompt_text_bytes'];
	$tot['a_req']    += $ra['requests'];
	$tot['b_req']    += $rb['requests'];
	$tot['a_claims'] += count( $ra['checks']['unsupported_claims'] );
	$tot['b_claims'] += count( $rb['checks']['unsupported_claims'] );
	foreach ( array( 'a' => $ra, 'b' => $rb ) as $s => $r ) {
		if ( is_array( $r['usage'] ?? null ) && ! $r['usage_unreported_requests'] ) {
			$tot[ $s . '_in' ]  += $r['usage']['input'];
			$tot[ $s . '_out' ] += $r['usage']['output'];
		} else {
			$tot['tok_complete'] = false;
		}
	}
}
$md .= "\n## Totals\n\n";
$md .= "| | 2.1.1 | 2.2.0 |\n|---|---|---|\n";
$md .= '| Provider requests | ' . $tot['a_req'] . ' | ' . $tot['b_req'] . " |\n";
$md .= '| Prompt text bytes | ' . $tot['a_bytes'] . ' | ' . $tot['b_bytes'] . " |\n";
$md .= '| Reported input tokens | ' . ( $tot['tok_complete'] ? $tot['a_in'] : 'incomplete' ) . ' | ' . ( $tot['tok_complete'] ? $tot['b_in'] : 'incomplete' ) . " |\n";
$md .= '| Reported output tokens | ' . ( $tot['tok_complete'] ? $tot['a_out'] : 'incomplete' ) . ' | ' . ( $tot['tok_complete'] ? $tot['b_out'] : 'incomplete' ) . " |\n";
$md .= '| Unsupported-claim words | ' . $tot['a_claims'] . ' | ' . $tot['b_claims'] . " |\n";
file_put_contents( $out . '/ab-compare.md', $md );

// Blind review sheet.
$criteria = array( 'Factual accuracy', 'Relevance', 'Natural writing', 'Commercial usefulness', 'Grammar and readability', 'SEO usefulness', 'Brand voice consistency', 'Instruction adherence', 'Multilingual quality', 'Appropriate length', 'Avoidance of unsupported claims', 'Repetition and unnecessary filler (10 = none)' );
$blind    = "# Blind review\n\nScore each answer 1 (poor) to 10 (excellent) per criterion; n/a where a criterion does not apply. Factual accuracy matters more than style. Do not reward length. Judge facts only against the product data shown. List fabricated specifications, misleading claims, invented certifications and unsupported benefits separately. Open ab-key.json only after scoring every case.\n\n";
$key      = array();
foreach ( $A as $id => $ra ) {
	if ( ! isset( $B[ $id ] ) ) {
		continue;
	}
	$flip       = hexdec( substr( hash( 'sha256', $seed . '|' . $id ), 0, 2 ) ) % 2 === 1;
	$first      = $flip ? $B[ $id ] : $ra;
	$second     = $flip ? $ra : $B[ $id ];
	$key[ $id ] = array( 'Answer 1' => $flip ? '2.2.0' : '2.1.1', 'Answer 2' => $flip ? '2.1.1' : '2.2.0' );
	$blind     .= '## ' . $id . ' (' . $ra['fixture'] . ', ' . $ra['task'] . ', ' . $ra['language'] . ( $ra['kind'] ? ', ' . $ra['kind'] : '' ) . ")\n\n";
	if ( ! empty( $ra['facts'] ) ) {
		$blind .= "Product data available to the plugin:\n\n```\n" . $ra['facts'] . "\n```\n\n";
	}
	foreach ( array( 'Answer 1' => $first, 'Answer 2' => $second ) as $label => $r ) {
		$blind .= '### ' . $label . "\n\n```\n" . ( 200 === (int) $r['status'] ? trim( (string) $r['output'] ) : 'ERROR ' . $r['status'] . ' ' . $r['error'] ) . "\n```\n\n";
	}
	$blind .= "| Criterion | Answer 1 | Answer 2 |\n|---|---|---|\n";
	foreach ( $criteria as $c ) {
		$blind .= '| ' . $c . " | | |\n";
	}
	$blind .= "| Preferred overall (1 / 2 / equal) | | |\n\n";
	$blind .= "Fabricated specifications / misleading claims / invented certifications / unsupported benefits — Answer 1: … ; Answer 2: …\n\n";
}
file_put_contents( $out . '/ab-blind.md', $blind );
file_put_contents( $out . '/ab-key.json', json_encode( $key, JSON_PRETTY_PRINT ) );
echo 'Wrote ab-compare.md, ab-blind.md and ab-key.json to ' . $out . "\n";
