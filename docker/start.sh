#!/bin/sh
# Starts Finlora on the port the host gives us (Render sets PORT, default 10000).
# In front stands the live line (docker/live.mjs, made from src/server/live.mts), which passes everything but /live
# on to Apache; Apache listens inside only. Without a working Node Apache stands in front itself: everything goes on
# as before, only the pages ask every few seconds instead of being told.
PORT="${PORT:-10000}"
INSIDE=8080
[ "$PORT" = "$INSIDE" ] && INSIDE=8081

# A new database gets its tables, or the log says what it still needs (database/first-start.php). Without root's
# rights and without root's home, where PostgreSQL's library would look for a certificate and give up.
env -u HOME setpriv --reuid=www-data --regid=www-data --clear-groups php /var/www/html/database/first-start.php &

apache_on() {
    sed -i "s/^Listen .*/Listen $1/" /etc/apache2/ports.conf
    sed -i "s/<VirtualHost \*:[0-9]*>/<VirtualHost *:$2>/" /etc/apache2/sites-available/000-default.conf
}

if ! node --check /var/www/html/docker/live.mjs; then
    echo "Finlora: no live line, Apache answers by itself" >&2
    apache_on "$PORT" "$PORT"
    exec apache2-foreground
fi

apache_on "127.0.0.1:$INSIDE" "$INSIDE"
FINLORA_LIVE=1 apache2-foreground &
apache=$!

# The live line, started again should it ever stop.
(
    trap 'kill "$line" 2>/dev/null; exit' TERM
    while :; do
        FINLORA_SITE="http://127.0.0.1:$INSIDE" node /var/www/html/docker/live.mjs &
        line=$!
        wait "$line"
        sleep 1
    done
) &
front=$!

# The host stops us (a new version, or nobody came for a while): both end what they are doing.
trap 'kill -TERM "$front" 2>/dev/null; kill -WINCH "$apache" 2>/dev/null' TERM INT WINCH
wait "$apache"
wait "$apache" 2>/dev/null
kill -TERM "$front" 2>/dev/null
