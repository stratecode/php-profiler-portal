#!/usr/bin/env python3
"""Send synthetic php-profiler datagrams (docs/PROTOCOL.md) to the portal's Vector.

  python3 tools/send-sample.py                       # 200 mixed requests, 3 apps
  python3 tools/send-sample.py --count 5000 --rate 500
  python3 tools/send-sample.py --fixture             # deterministic data used by e2e/
"""
import argparse, json, random, socket, sys, time

MAX = 1400  # same budget as the extension (PHP_PROFILER_UDP_MAX)

def esc(s):
    return json.dumps(s)[1:-1]

def pack(meta, folded, ts_ms):
    """Mirror of src/udp.rs `pack`: self-contained datagrams, at most MAX bytes."""
    head = '{"v":1,"type":"stacks","app":"%s","host":"%s","pid":%d,"req":%d,"ts_ms":%d,"unit":"ns","samples":[' % (
        esc(meta["app"]), esc(meta["host"]), meta["pid"], meta["req"], ts_ms)
    tail = "]}"
    out, cur, first = [], head, True
    for stack, ns in folded:
        item = '["%s",%d]' % (esc(stack), ns)
        if not first and len(cur) + len(item) + 1 + len(tail) > MAX:
            out.append(cur + tail); cur, first = head, True
        if not first:
            cur += ","
        cur += item; first = False
    if not first:
        out.append(cur + tail)
    return out

def request_msg(meta, ts_ms, wall_ns, n_datagrams, http=None, extra=None):
    """`http` is optional (absent for CLI requests), like in the extension."""
    msg = {"v": 1, "type": "request", "app": meta["app"], "host": meta["host"], "pid": meta["pid"],
           "req": meta["req"], "ts_ms": ts_ms, "wall_ns": wall_ns, "datagrams": n_datagrams}
    if http is not None:
        msg["http"] = http
    if extra:
        msg.update(extra)  # "mem" (always sent by the extension) and "error" (fatal requests only)
    return json.dumps(msg, separators=(",", ":"))

def send_request(sock, target, meta, folded, ts_ms=None, drop=0, http=None, extra=None):
    """Sends one request. `drop` withholds that many stack datagrams (simulates UDP loss)."""
    ts_ms = ts_ms or int(time.time() * 1000)
    payloads = pack(meta, folded, ts_ms)
    wall = sum(ns for _, ns in folded)
    msgs = payloads[: len(payloads) - drop] + [request_msg(meta, ts_ms, wall, len(payloads), http, extra)]
    for m in msgs:
        sock.sendto(m.encode(), target)
    return wall, len(payloads)

def synth(rng, kind):
    """A plausible request: controller -> service -> repository/PDO, with jitter."""
    ctrl = ["App\\Http\\OrderController::show", "App\\Http\\CartController::add", "App\\Http\\SearchController::index"][kind % 3]
    j = lambda base: max(1000, int(rng.gauss(base, base * 0.25)))
    root = f"{{main}};Kernel::handle;Router::dispatch;{ctrl}"
    svc = root + ";App\\Service\\OrderService::load"
    repo = svc + ";App\\Repository\\OrderRepository::find"
    view = root + ";App\\View\\Renderer::render"
    stacks = [
        ("{main}", j(150_000)),
        ("{main};Kernel::handle", j(300_000)),
        ("{main};Kernel::handle;Router::dispatch", j(200_000)),
        (root, j(400_000)),
        (svc, j(500_000)),
        (repo, j(200_000)),
        (repo + ";PDO::prepare", j(250_000)),
        (repo + ";PDOStatement::execute", j(4_000_000 if kind % 3 == 2 else 1_500_000)),
        (root + ";App\\Cache\\Store::get;Redis::get", j(150_000)),
        (view, j(700_000)),
        (view + ";json_encode", j(600_000)),
        (view + ";compile: /app/templates/page.php", j(120_000)),
        (view + ";file_get_contents", j(180_000)),
    ]
    if kind % 3 == 0:  # the order page calls a payment gateway
        gw = svc + ";App\\Gateway\\PaymentClient::status"
        stacks += [(gw, j(100_000)), (gw + ";curl_exec", j(2_500_000))]
    if rng.random() < 0.03:
        stacks.append((root + ";usleep", j(500_000)))
    if rng.random() < 0.05:  # occasional N+1
        for i in range(60):
            stacks.append((repo + ";PDOStatement::execute", j(300_000)))
    # a lot of distinct paths now and then, to exercise multi-datagram requests
    if rng.random() < 0.15:
        for i in range(40):
            stacks.append((f"{{main}};Kernel::handle;Router::dispatch;{ctrl};Plugin::hook{i};Plugin::run{i % 7}", j(50_000)))
    merged = {}
    for s, ns in stacks:
        merged[s] = merged.get(s, 0) + ns
    return list(merged.items())

ROUTES = [  # (method, template, concrete path pattern)
    ("GET", "/orders/{id}", "/orders/%d"),
    ("POST", "/cart/items", "/cart/items"),
    ("GET", "/search", "/search"),
]

def synth_http(rng, kind, with_template):
    method, tpl, pat = ROUTES[kind % 3]
    r = rng.random()
    status = 200 if r < 0.90 else 404 if r < 0.95 else 500 if r < 0.99 else 302
    http = {"method": method, "path": pat % rng.randint(1, 5000) if "%d" in pat else pat, "status": status,
            "route": tpl if with_template else None, "host": "shop.test"}
    if rng.random() < 0.8:
        http["content_length"] = rng.randint(200, 90_000)
    if "/search" in pat:
        http["query_keys"] = ["q", "page"]
    if rng.random() < 0.3:
        http["headers"] = {"x-request-id": "r-%d" % rng.randint(1, 10**6)}
    return http

MB = 1 << 20
LIMIT = 128 * MB

def synth_mem(rng, kind, http):
    """memory_get_peak_usage-like numbers; /search is the hungry one and now and then runs out of memory.
    Returns (extra fields for the request message, forced 5xx or None)."""
    base = {0: 8, 1: 5, 2: 22}[kind % 3] * MB
    peak = max(2 * MB, int(rng.gauss(base, base * 0.3)))
    peak_real = ((peak + 2 * MB - 1) // (2 * MB)) * 2 * MB
    extra = {"mem": {"peak_bytes": int(peak * 0.93), "peak_real_bytes": peak_real,
                     "usage_bytes": int(peak * 0.9), "limit_bytes": LIMIT, "rss_bytes": peak_real + 28 * MB}}
    if kind % 3 == 2 and rng.random() < 0.04:  # out of memory -> 500
        extra["mem"].update(peak_bytes=LIMIT - 2 * MB, peak_real_bytes=LIMIT, usage_bytes=LIMIT - 2 * MB)
        extra["error"] = {"type": "E_ERROR", "file": "/app/src/Search/ResultSet.php", "line": 88,
                          "message": "Allowed memory size of %d bytes exhausted (tried to allocate %d bytes)" % (LIMIT, 2 * MB)}
        if http is not None:
            http["status"] = 500
    return extra

# Deterministic data for e2e/: totals are asserted exactly.
FIXTURE_APP = "e2e-app"
def fixture():
    base = [("{main}", 40), ("{main};a", 30), ("{main};a;b", 20), ("{main};b", 10)]
    reqs = [{"req": i, "scale": 1000 * (i + 1)} for i in range(3)]
    https = [  # same call three times: template once, then normalised; one server error
        {"method": "GET", "path": "/orders/10", "status": 200, "route": "/orders/{id}", "content_length": 120,
         "host": "e2e.test", "query_keys": ["page"], "headers": {"x-request-id": "a-1"}},
        {"method": "GET", "path": "/orders/11", "status": 200, "route": None},
        {"method": "GET", "path": "/orders/12", "status": 500, "route": None},
    ]
    return [(r["req"], [(s, ns * r["scale"]) for s, ns in base], https[i]) for i, r in enumerate(reqs)]

# Deterministic stacks covering every time category (1 request, route /cat/{id}); totals in µs:
# db 600, http 300, io 150, compile 100, wait 50, php 450 = 1650.
CAT_APP = "e2e-cat"
def cat_fixture():
    base = [
        ("{main}", 100), ("{main};Ctl::show", 200), ("{main};Ctl::show;Repo::find", 100),
        ("{main};Ctl::show;Repo::find;PDOStatement::execute", 600),
        ("{main};Ctl::show;Gw::call", 50), ("{main};Ctl::show;Gw::call;curl_exec", 300),
        ("{main};Ctl::show;View::render;file_get_contents", 150),
        ("{main};Ctl::show;View::render;compile: /app/t.php", 100),
        ("{main};Ctl::show;usleep", 50),
    ]
    http = {"method": "GET", "path": "/cat/7", "status": 200, "route": "/cat/{id}"}
    return [(s, ns * 1000) for s, ns in base], http

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--target", default="127.0.0.1:9000")
    ap.add_argument("--count", type=int, default=200)
    ap.add_argument("--rate", type=float, default=50, help="requests/s, 0 = as fast as possible")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--fixture", action="store_true")
    ap.add_argument("--cat-fixture", action="store_true", help="one request whose time spans every category (e2e)")
    ap.add_argument("--suffix", default="", help="with --fixture: appended to the app name (isolates runs)")
    ap.add_argument("--drop-fixture", action="store_true", help="with --fixture: also send a request that loses 1 of its datagrams")
    a = ap.parse_args()
    host, port = a.target.rsplit(":", 1)
    target = (host, int(port))
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)

    if a.cat_fixture:
        folded, http = cat_fixture()
        meta = {"app": CAT_APP + a.suffix, "host": "e2e-host", "pid": 4244, "req": 0}
        print(json.dumps({"cat_wall_ns": send_request(sock, target, meta, folded, http=http)[0]}))
        return

    if a.fixture:
        total = 0
        for req, folded, http in fixture():
            meta = {"app": FIXTURE_APP + a.suffix, "host": "e2e-host", "pid": 4242, "req": req}
            total += send_request(sock, target, meta, folded, http=http)[0]
        if a.drop_fixture:
            folded = [("{main};f%d;%s" % (i, "x" * 40), 1000 + i) for i in range(60)]  # needs >1 datagram
            meta = {"app": FIXTURE_APP + a.suffix + "-lossy", "host": "e2e-host", "pid": 4243, "req": 0}
            wall, n = send_request(sock, target, meta, folded, drop=1)
            assert n >= 2, n
            print(json.dumps({"lossy_wall_ns": wall, "lossy_datagrams": n}))
        print(json.dumps({"fixture_wall_ns_total": total, "requests": 3}))
        return

    rng = random.Random(a.seed)
    apps = [("shop-web", 6), ("shop-api", 4), ("billing-cli", 2)]
    t0 = time.perf_counter()
    for i in range(a.count):
        app = rng.choices([x for x, _ in apps], [w for _, w in apps])[0]
        meta = {"app": app, "host": "dev-%d" % rng.randint(1, 2), "pid": 1000 + i % 8, "req": i}
        http = None if app == "billing-cli" else synth_http(rng, i, with_template=(app == "shop-web"))
        extra = synth_mem(rng, i, http)
        if http is None:
            extra.pop("error", None)
        send_request(sock, target, meta, synth(rng, i), http=http, extra=extra)
        if a.rate:
            due = t0 + (i + 1) / a.rate
            time.sleep(max(0, due - time.perf_counter()))
    print(f"sent {a.count} requests to {a.target}", file=sys.stderr)

if __name__ == "__main__":
    main()
