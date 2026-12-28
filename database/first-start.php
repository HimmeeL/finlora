<?php
/**
 * Makes a new database ready for Finlora. The container runs it at every start (docker/start.sh), where as a rule nothing is
 * left to do. On a laptop: php -d extension=pdo_pgsql database/first-start.php
 *
 *  1. The database has to know Finlora's password. Render makes it up (render.yaml: generateValue), so nobody ever sees it
 *     or copies it. While the database doesn't know it, the log shows what its administrator has to run there. That holds
 *     only what a database keeps to check a password (SCRAM), not the password, and it can't be worked out from that.
 *  2. An empty database gets its tables: database/supabase.sql.
 */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') {
    exit("Run this from the command line.\n");
}
$_SERVER['DOCUMENT_ROOT'] = dirname(__DIR__);
require __DIR__ . '/../app/bootstrap.php';
if (db_driver() !== 'pgsql') {
    exit("Only for PostgreSQL (DB_DRIVER=pgsql).\n");
}

function say(string $text): void
{
    fwrite(STDERR, "Finlora: $text\n");
}

/** What PostgreSQL keeps of a password (RFC 5802): enough to check it, not enough to sign in with. */
function password_check_value(string $password): string
{
    $salt = random_bytes(16);
    $rounds = 4096;
    $salted = hash_pbkdf2('sha256', $password, $salt, $rounds, 32, true);
    $stored = hash('sha256', hash_hmac('sha256', 'Client Key', $salted, true), true);
    $server = hash_hmac('sha256', 'Server Key', $salted, true);
    return "SCRAM-SHA-256\$$rounds:" . base64_encode($salt) . '$' . base64_encode($stored) . ':' . base64_encode($server);
}

$user = (string) config('postgres.user');
$password = (string) config('postgres.pass');
if ((string) config('postgres.host') === '' || $user === '' || $password === '') {
    say('no database is set up: DB_HOST, DB_USER and DB_PASSWORD are missing.');
    exit(1);
}

// Supabase shuts out an address for two minutes after 10 wrong passwords within 150 seconds: ask only now and then.
for ($try = 1, $told = false; ; $try++) {
    try {
        db();
        break;
    } catch (FinoteDbUnavailable $e) {
        $why = trim((string) preg_replace('/\s+/', ' ', $e->getMessage()));
        if (!$told && preg_match('/password|user not found|role .* does not exist/i', $why)) {
            $role = preg_replace('/\W/', '', explode('.', $user)[0]);   // the pooler wants finlora.<project>, the database only finlora
            say("the database doesn't know Finlora yet. Whoever looks after it runs this there (it holds no password):\n"
                . "CREATE ROLE $role LOGIN PASSWORD '" . password_check_value($password) . "'; GRANT USAGE, CREATE ON SCHEMA public TO $role;\n"
                . "(If $role is there already, only the first line, with ALTER instead of CREATE.)");
            $told = true;
        } elseif (!$told) {
            say("the database doesn't answer: $why");
        }
        if ($try >= 60) {
            say('the database still lets nobody in. Restart Finlora to try again.');
            exit(1);
        }
        sleep(30);
    }
}

if (q("SELECT to_regclass('users') IS NULL")->fetchColumn()) {
    db()->beginTransaction();
    q('SELECT pg_advisory_xact_lock(20261228)');   // two of these at the same moment: the second one waits, and finds the tables
    if (q("SELECT to_regclass('users') IS NULL")->fetchColumn()) {
        db()->exec((string) file_get_contents(__DIR__ . '/supabase.sql'));
        say('the database was empty, its tables are ready now.');
    }
    db()->commit();
}
