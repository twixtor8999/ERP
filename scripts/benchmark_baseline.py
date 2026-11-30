import urllib.request, json, time, ssl

# Allow SSL
ctx = ssl.create_default_context()

results = {}

# 1. Cloudflare Pages Frontend TTFB and total download
t0 = time.time()
req = urllib.request.Request("https://erp-9kr.pages.dev/", headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"})
with urllib.request.urlopen(req, timeout=15, context=ctx) as r:
    html = r.read()
    results['frontend_html_time'] = round(time.time() - t0, 3)
    results['frontend_html_size_bytes'] = len(html)

# 2. Railway Health probe latency
t0 = time.time()
req = urllib.request.Request("https://erp-production-aca97c6e.up.railway.app/api/v1/health", headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
with urllib.request.urlopen(req, timeout=15, context=ctx) as r:
    health_body = r.read()
    results['health_api_time'] = round(time.time() - t0, 3)
    results['health_status'] = r.status

# 3. Super Admin Authentication Latency
t0 = time.time()
login_payload = json.dumps({"identifier": "9739396236", "password": "admin123"}).encode()
req = urllib.request.Request(
    "https://erp-production-aca97c6e.up.railway.app/api/v1/auth/login",
    data=login_payload,
    headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
)
with urllib.request.urlopen(req, timeout=30, context=ctx) as r:
    auth_data = json.loads(r.read())
    results['login_api_time'] = round(time.time() - t0, 3)
    token = auth_data['access_token']

headers = {
    "Authorization": f"Bearer {token}",
    "Content-Type": "application/json",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
}

# 4. Measure key endpoints
endpoints_to_test = [
    ("/api/v1/auth/me", "GET", None),
    ("/api/v1/admin/crm/orders?limit=100", "GET", None),
    ("/api/v1/admin/products", "GET", None),
    ("/api/v1/admin/customers", "GET", None),
    ("/api/v1/admin/branches", "GET", None),
    ("/api/v1/inventory/balances", "GET", None),
    ("/api/v1/admin/inventory/movements?limit=100", "GET", None),
    ("/api/v1/admin/analytics/dashboard", "GET", None),
    ("/api/v1/admin/pos/products", "GET", None),
]

results['endpoints'] = {}
for path, method, payload in endpoints_to_test:
    t0 = time.time()
    url = f"https://erp-production-aca97c6e.up.railway.app{path}"
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=30, context=ctx) as r:
            body = r.read()
            dur = round(time.time() - t0, 3)
            results['endpoints'][path] = {
                "status": r.status,
                "duration_s": dur,
                "bytes": len(body),
                "error": None
            }
    except Exception as e:
        dur = round(time.time() - t0, 3)
        results['endpoints'][path] = {
            "status": getattr(e, 'code', 500),
            "duration_s": dur,
            "bytes": 0,
            "error": str(e)
        }

print(json.dumps(results, indent=2))
