"""Finlora from outside, the way a browser meets it: the pages open, private files stay private, somebody signs up and saves
something, and another open page hears of it over the live line. It writes test data: never point it at the real website.

    python3 tests/container.py http://127.0.0.1:10000 [seconds a change may take until another page knows it: 3]

.github/workflows/check.yml runs it after every push, against the container and an empty PostgreSQL.
"""
import http.client
import json
import re
import sys
import time
import urllib.parse

SITE = urllib.parse.urlsplit(sys.argv[1])
if SITE.hostname not in ("127.0.0.1", "localhost"):
    sys.exit("Only for a test server on this computer.")
SOON = float(sys.argv[2]) if len(sys.argv) > 2 else 3
bad = 0


def check(what, good, more=""):
    global bad
    bad += not good
    print(("  ok    " if good else "  WRONG ") + what + ("" if good else "   <- " + str(more)[:400]), flush=True)


class Visitor:
    """Somebody with a browser: keeps its cookies."""

    def __init__(self):
        self.cookies = {}

    def open(self, path, form=None, **headers):
        """Sends one request. Gives the answer back with its text; its connection stays open for /live."""
        body = urllib.parse.urlencode(form) if form is not None else None
        headers = {k.replace("_", "-"): v for k, v in headers.items()}
        headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in self.cookies.items())
        if body is not None:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        line = http.client.HTTPConnection(SITE.hostname, SITE.port, timeout=30)
        line.request("POST" if body is not None else "GET", path, body, headers)
        answer = line.getresponse()
        for cookie in answer.headers.get_all("Set-Cookie") or []:
            name, value = cookie.split(";")[0].split("=", 1)
            self.cookies[name] = value
        if not answer.headers.get("Content-Type", "").startswith("text/event-stream"):
            answer.text = answer.read().decode("utf-8", "replace")
        answer.line = line   # (or the connection would be closed with it)
        return answer


def hidden(page, mark):
    """The hidden fields of the form with this mark in it."""
    form = next(f for f in re.findall(r"<form\b.*?</form>", page, re.S) if mark in f)
    fields = (re.findall(r'(name|value)="([^"]*)"', tag) for tag in re.findall(r'<input type="hidden"[^>]*>', form))
    return {dict(f)["name"]: dict(f).get("value", "") for f in fields}


def seen(page):
    return re.search(r'<meta name="seen" content="([^"]+)"', page)[1]


guest = Visitor()
until = time.time() + 90
health = None
while time.time() < until:
    try:
        health = guest.open("/health.php")
        if health.status == 200:
            break
    except OSError:
        pass
    time.sleep(1)
check("it starts, and the database answers", health and (health.status, health.text.strip()) == (200, "ok"), health and (health.status, health.text))

# ---- What everybody may see, and what nobody may ----
for path in ("/", "/auth/login.php", "/auth/signup.php", "/privacy.php", "/terms.php", "/?lang=id"):
    page = guest.open(path)
    check(f"opens: {path}", page.status in (200, 302) and not re.search(r"Fatal error|Warning:|Notice:|Deprecated:", page.text), page.status)
front = guest.open("/")
for path in sorted({p.lstrip("/") for p in re.findall(r'(?:src|href)="([^"]*assets/(?:js|css)/[^"]+)"', front.text)}) + ["sw.js", "manifest.webmanifest"]:
    answer = guest.open("/" + path.replace("&amp;", "&"))
    check(f"a file of the front page: {path.split('?')[0]}", answer.status == 200 and len(answer.text) > 200, answer.status)
for path in ("/app/bootstrap.php", "/app/live.php", "/config/config.php", "/config/supabase-ca.crt", "/database/supabase.sql", "/database/first-start.php", "/docker/live.mjs",
             "/docker/start.sh", "/desktop/Finlora-Setup.exe", "/desktop/latest.json", "/storage/", "/.htaccess", "/.git/config", "/Dockerfile", "/render.yaml",
             "/README.md", "/src/server/live.mts", "/tests/container.py", "/server-status"):
    status = guest.open(path).status
    check(f"private: {path}", status in (403, 404), status)
check("no version is given away", not re.search(r"\d", front.headers.get("Server", "")) and not front.headers.get("X-Powered-By"), dict(front.headers))
check("/live is there, and takes nobody without a mark", guest.open("/live").status == 400)
check("a stranger learns nothing there", guest.open("/live", X_Finote_Seen="1-" + "0" * 32 + "-2026-01-01").read() == b"data: old\n\n")
check("the AI connector asks for a sign-in", guest.open("/mcp", form={}).status == 401)

# ---- Somebody new: signs up, and saves something on one page while another one is open ----
me = Visitor()
name = "test" + str(int(time.time()))[-7:]
form = hidden(me.open("/auth/signup.php").text, 'name="username"')
answer = me.open("/auth/signup.php", form={**form, "fullname": "Test Person", "username": name, "email": name + "@example.com", "password": "only for this test"})
check("signs up", answer.status in (302, 303), (answer.status, re.findall(r'class="error[^>]*>([^<]+)', answer.text)))
page = me.open("/pages/dashboard.php")
check("the Dashboard opens, and knows of the live line", page.status == 200 and '<meta name="live" content="1">' in page.text, page.status)

line = me.open("/live", X_Finote_Seen=seen(page.text))
check("another open page gets its line", line.status == 200 and line.readline() == b":\n", line.status)
form = hidden(page.text, 'id="tx-date"') | {
    "kind": "income", "amount": "250.000", "date": re.search(r'id="tx-date" name="date" value="([^"]+)"', page.text)[1], "description": "Found on the street",
    "account_id": re.search(r'id="tx-account".*?<option value="(\d+)"', page.text, re.S)[1], "category_id": "",
}
start = time.time()
answer = me.open("/pages/transactions.php", form=form)
check("saves an income", answer.status in (302, 303), (answer.status, answer.text[:200]))
heard = b""
while not heard.startswith(b"data:"):
    heard = line.readline()
    if not heard:
        break
took = time.time() - start
after = me.open("/pages/dashboard.php")
check(f"the open page hears of it (after {took:.2f} s, saving included)", heard == f"data: {seen(after.text).split('-')[1][:8]}\n".encode() and took < SOON, heard)
check("the money is there", "250.000" in after.text and "Found on the street" in after.text)
for mark, changed in ((seen(page.text), 1), (seen(after.text), 0)):
    answer = me.open("/changes.php", X_Finote_Seen=mark)
    check(f"asked instead of told, the answer is the same: changed {changed}", json.loads(answer.text) == {"finote": 1, "changed": changed}, answer.text)
check("somebody else doesn't get in", guest.open("/pages/dashboard.php").status == 302)

# ---- The same person on another device: a wrong password first, then the right one ----
phone = Visitor()
for password, right in (("not the password", False), ("only for this test", True)):
    form = hidden(phone.open("/auth/login.php").text, 'name="password"')
    login = re.search(r'name="(email|login|username)"', phone.open("/auth/login.php").text)[1]
    answer = phone.open("/auth/login.php", form={**form, login: name, "password": password})
    got_in = phone.open("/pages/dashboard.php").status == 200
    check("signs in elsewhere" if right else "a wrong password doesn't get in", got_in == right, (answer.status, got_in))
check("and finds the same notes there", "Found on the street" in phone.open("/pages/dashboard.php").text)

print("all right" if not bad else f"{bad} wrong")
sys.exit(bool(bad))
