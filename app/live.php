<?php
/**
 * The database side of the live line (src/server/live.mts): a small program that runs beside the website while
 * somebody has a page open. It keeps one connection, so being asked twice a second costs next to nothing.
 * One question per line comes in, one answer per line goes out, after "= " (any other line is only a remark):
 *
 *   see 12-<mark>-<day>    what an open page has seen (its meta "seen")    ->  12-<start of its mark>, "no" when it is old
 *   marks 12,30            the accounts that have a page open              ->  12-<start of its mark>,30-<start of its mark>
 *
 * The start of a mark, 8 of its 32 digits, is enough to compare it and too little to ask anything with. When the
 * database doesn't answer this program ends, and the live line starts it again a little later.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
define('FINOTE_NO_SESSION', true);
require __DIR__ . '/bootstrap.php';

const LIVE_DIGITS = 8;

while (($line = fgets(STDIN)) !== false) {
    [$what, $of] = explode(' ', trim($line), 2) + ['', ''];
    try {
        if ($what === 'see') {
            $answer = still_seen($of) ? substr($of, 0, strpos($of, '-') + 1 + LIVE_DIGITS) : 'no';
        } else {
            $ids = array_map('intval', explode(',', $of));
            $st = q("SELECT user_id, detail FROM form_keys WHERE form_key = 'changed' AND user_id IN (" . implode(',', array_fill(0, count($ids), '?')) . ')', $ids);
            $answer = implode(',', array_map(static fn(array $r): string => $r['user_id'] . '-' . substr((string) $r['detail'], 0, LIVE_DIGITS), $st->fetchAll()));
        }
    } catch (PDOException $e) {
        fwrite(STDERR, 'Finlora live: ' . $e->getMessage() . "\n");
        exit(1);
    }
    fwrite(STDOUT, '= ' . $answer . "\n");
}
