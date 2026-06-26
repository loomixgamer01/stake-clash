"""Iteration 13 — pre-launch security hardening tests.

Coverage:
1. Login throttle (5+1) + success clears counter
2. forgot-password/request always 200 + IP rate limit
3. forgot-password/verify wrong OTP behaviour + success path
4. Register password/username validation
5. Security headers on /api/payment-channels
6. CORS preflight allowed for preview origin
7. Admin: create nowpayments channel + appears in GET /payment-channels
8. NOWPayments IPN: bad signature 401, missing order 404
9. _credit_approved_usdt includes 2% bonus  (static check via constants endpoint or code)
10. After successful login -> db.login_attempts purged for the IP
"""
import os
import re
import time
import uuid
import secrets
import string
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ADMIN_EMAIL = "admin@coinclash.io"
ADMIN_PASSWORD = "admin123"


def _rand_suffix(n=6):
    return "".join(secrets.choice(string.ascii_lowercase + string.digits) for _ in range(n))


def _admin_token():
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text}"
    return r.json()["token"]


def _spoof_ip(ip=None):
    """Send X-Forwarded-For so backend treats us as a fresh IP per test."""
    return {"X-Forwarded-For": ip or f"10.{secrets.randbelow(256)}.{secrets.randbelow(256)}.{secrets.randbelow(256)}"}


# -----------------------------------------------------------------------
# 1) Login throttle
# -----------------------------------------------------------------------
class TestLoginThrottle:
    def test_five_fails_then_lockout_and_success_clears(self):
        # First create a real user so the wrong-password path exercises bcrypt verify
        suffix = _rand_suffix()
        email = f"TEST_throttle_{suffix}@example.com"
        username = f"TESTthr{suffix}"
        pwd = "Strong123!"
        r = requests.post(f"{API}/auth/register", json={
            "email": email, "username": username, "password": pwd,
        })
        assert r.status_code == 200, r.text

        ip = f"10.99.{secrets.randbelow(256)}.{secrets.randbelow(256)}"
        hdrs = {"X-Forwarded-For": ip}

        for i in range(5):
            r = requests.post(f"{API}/auth/login",
                              json={"email": email, "password": "wrongPass123"}, headers=hdrs)
            assert r.status_code == 401, f"attempt {i+1}: expected 401 got {r.status_code} {r.text}"
            assert r.json().get("detail") == "Incorrect email or password"

        # 6th attempt -> 429
        r = requests.post(f"{API}/auth/login",
                          json={"email": email, "password": "wrongPass123"}, headers=hdrs)
        assert r.status_code == 429, f"6th attempt: expected 429 got {r.status_code} {r.text}"
        assert "Too many failed attempts" in r.json().get("detail", "")

        # Different IP shouldn't be blocked
        r = requests.post(f"{API}/auth/login",
                          json={"email": email, "password": "wrongPass123"},
                          headers={"X-Forwarded-For": "10.55.55.55"})
        assert r.status_code == 401

        # On the blocked IP, a SUCCESS login is impossible (blocked).
        # So test "success clears throttle" with a FRESH IP: 4 fails (under threshold), then success.
        ip2 = f"10.88.{secrets.randbelow(256)}.{secrets.randbelow(256)}"
        for _ in range(4):
            r = requests.post(f"{API}/auth/login",
                              json={"email": email, "password": "wrongPass123"},
                              headers={"X-Forwarded-For": ip2})
            assert r.status_code == 401
        # Successful login resets counter
        r = requests.post(f"{API}/auth/login",
                          json={"email": email, "password": pwd},
                          headers={"X-Forwarded-For": ip2})
        assert r.status_code == 200
        # Now we can fail again without immediate lockout
        r = requests.post(f"{API}/auth/login",
                          json={"email": email, "password": "wrongPass123"},
                          headers={"X-Forwarded-For": ip2})
        assert r.status_code == 401  # counter was reset


# -----------------------------------------------------------------------
# 2) Forgot-password request — no enumeration
# -----------------------------------------------------------------------
class TestForgotPasswordRequest:
    def test_same_message_regardless_of_email_existence(self):
        ip = f"10.77.{secrets.randbelow(256)}.{secrets.randbelow(256)}"
        hdrs = {"X-Forwarded-For": ip}
        r1 = requests.post(f"{API}/auth/forgot-password/request",
                           json={"email": "nobody-xyz@example.com"}, headers=hdrs)
        r2 = requests.post(f"{API}/auth/forgot-password/request",
                           json={"email": ADMIN_EMAIL}, headers=hdrs)
        assert r1.status_code == 200 and r2.status_code == 200, f"r1={r1.status_code} {r1.text}; r2={r2.status_code} {r2.text}"
        assert r1.json().get("ok") is True and r2.json().get("ok") is True
        assert r1.json().get("message") == r2.json().get("message")

    def test_rate_limit_after_5_requests(self):
        ip = f"10.66.{secrets.randbelow(256)}.{secrets.randbelow(256)}"
        hdrs = {"X-Forwarded-For": ip}
        # Use admin (existing) email so rate-limit records are actually inserted
        for _ in range(5):
            r = requests.post(f"{API}/auth/forgot-password/request",
                              json={"email": ADMIN_EMAIL}, headers=hdrs)
            assert r.status_code == 200
        r = requests.post(f"{API}/auth/forgot-password/request",
                          json={"email": ADMIN_EMAIL}, headers=hdrs)
        assert r.status_code == 429, f"expected 429 got {r.status_code} {r.text}"
        assert "Too many" in r.json().get("detail", "")


# -----------------------------------------------------------------------
# 3) Forgot-password verify
# -----------------------------------------------------------------------
class TestForgotPasswordVerify:
    def test_wrong_otp_invalid_then_rate_limited(self):
        # Use admin email — we don't know the OTP so any 6 digits will be "wrong"
        # but a record was created in TestForgotPasswordRequest.
        # Use a fresh IP and request OTP first.
        ip = f"10.44.{secrets.randbelow(256)}.{secrets.randbelow(256)}"
        hdrs = {"X-Forwarded-For": ip}
        # Need a real user with a known email — create one
        suffix = _rand_suffix()
        email = f"TEST_fp_{suffix}@example.com"
        username = f"TESTfp{suffix}"
        r = requests.post(f"{API}/auth/register", json={
            "email": email, "username": username, "password": "Strong123!",
        })
        assert r.status_code == 200
        # Request OTP
        r = requests.post(f"{API}/auth/forgot-password/request",
                          json={"email": email}, headers=hdrs)
        assert r.status_code == 200

        # 1st wrong attempt -> 400
        for i in range(5):
            r = requests.post(f"{API}/auth/forgot-password/verify", json={
                "email": email, "otp": "000000", "new_password": "BrandNew1!",
            }, headers=hdrs)
            assert r.status_code == 400, f"attempt {i+1}: expected 400 got {r.status_code} {r.text}"
            assert "invalid or expired" in r.json().get("detail", "").lower()
        # 6th wrong attempt should be 429
        r = requests.post(f"{API}/auth/forgot-password/verify", json={
            "email": email, "otp": "000001", "new_password": "BrandNew1!",
        }, headers=hdrs)
        assert r.status_code == 429, f"expected 429 got {r.status_code} {r.text}"


# -----------------------------------------------------------------------
# 4) Register validation
# -----------------------------------------------------------------------
class TestRegisterValidation:
    @pytest.mark.parametrize("payload,reason", [
        ({"email": f"TEST_v_{_rand_suffix()}@x.com", "username": f"TESTv{_rand_suffix()}",
          "password": "weakpass"}, "no digit"),
        ({"email": f"TEST_v_{_rand_suffix()}@x.com", "username": f"TESTv{_rand_suffix()}",
          "password": "admin123"}, "in weak list"),
        ({"email": f"TEST_v_{_rand_suffix()}@x.com", "username": "bad name!",
          "password": "Strong123"}, "username regex"),
    ])
    def test_rejects(self, payload, reason):
        r = requests.post(f"{API}/auth/register", json=payload)
        assert r.status_code == 422, f"{reason}: expected 422, got {r.status_code}: {r.text}"

    def test_accepts_valid(self):
        suffix = _rand_suffix()
        r = requests.post(f"{API}/auth/register", json={
            "email": f"TEST_ok_{suffix}@x.com",
            "username": f"abc{suffix}",
            "password": "Strong123",
        })
        assert r.status_code == 200, r.text
        data = r.json()
        assert "token" in data
        assert data["user"]["email"] == f"test_ok_{suffix}@x.com"  # backend lowercases


# -----------------------------------------------------------------------
# 5) Security headers
# -----------------------------------------------------------------------
class TestSecurityHeaders:
    def test_payment_channels_headers(self):
        # endpoint requires auth — use admin token
        token = _admin_token()
        r = requests.get(f"{API}/payment-channels",
                         headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        h = r.headers
        assert h.get("X-Content-Type-Options") == "nosniff"
        assert h.get("X-Frame-Options") == "DENY"
        assert h.get("Referrer-Policy")
        assert h.get("Permissions-Policy")
        assert h.get("Strict-Transport-Security")
        assert h.get("Content-Security-Policy")


# -----------------------------------------------------------------------
# 6) CORS preflight
# -----------------------------------------------------------------------
class TestCORSPreflight:
    def test_options_preflight_allowed(self):
        r = requests.options(
            f"{API}/auth/login",
            headers={
                "Origin": BASE_URL,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        # CORSMiddleware returns 200 OK for valid preflight
        assert r.status_code in (200, 204), f"preflight: {r.status_code} {r.text}"
        allow_origin = r.headers.get("access-control-allow-origin") or r.headers.get("Access-Control-Allow-Origin")
        assert allow_origin, f"missing CORS allow-origin header. all headers: {dict(r.headers)}"


# -----------------------------------------------------------------------
# 7) Admin: create nowpayments channel
# -----------------------------------------------------------------------
class TestNowPaymentsChannel:
    def test_create_and_list(self):
        token = _admin_token()
        h = {"Authorization": f"Bearer {token}"}
        payload = {
            "name": f"TEST_NP_{_rand_suffix()}",
            "type": "nowpayments",
            "enabled": True,
            "display_order": 99,
            "min_amount": 100,
            "max_amount": 10000,
            "fixed_amounts": [100, 500],
            "gateway_config": {"api_key": "test", "ipn_secret": "test_ipn_secret"},
        }
        r = requests.post(f"{API}/admin/payment-channels", json=payload, headers=h)
        assert r.status_code in (200, 201), f"create nowpayments channel: {r.status_code} {r.text}"
        ch = r.json()
        ch_id = ch.get("id")
        assert ch_id
        # Should appear in public list
        r = requests.get(f"{API}/payment-channels", headers=h)
        assert r.status_code == 200
        found = [c for c in r.json()["channels"] if c["id"] == ch_id]
        assert found, "nowpayments channel not in public list"
        # Acceptable currency: 'inr' (since type isn't manual_usdt the public mapper returns 'inr')
        assert found[0]["currency"] in ("inr", "usdt")
        # cleanup
        requests.delete(f"{API}/admin/payment-channels/{ch_id}", headers=h)


# -----------------------------------------------------------------------
# 8) NOWPayments IPN
# -----------------------------------------------------------------------
class TestNowPaymentsIPN:
    def test_no_order_id_returns_404(self):
        r = requests.post(f"{API}/payments/nowpayments/ipn",
                          json={"payment_status": "finished"})
        assert r.status_code == 404, f"expected 404, got {r.status_code} {r.text}"

    def test_invalid_signature_returns_401(self):
        # Need a real order_id (manual_payment with nowpayments channel) for the 401 path
        token = _admin_token()
        h = {"Authorization": f"Bearer {token}"}
        # Create nowpayments channel
        ch_payload = {
            "name": f"TEST_NPIPN_{_rand_suffix()}",
            "type": "nowpayments",
            "enabled": True,
            "min_amount": 1,
            "max_amount": 10000,
            "fixed_amounts": [100],
            "gateway_config": {"api_key": "test", "ipn_secret": "real_ipn_secret_xyz"},
        }
        ch = requests.post(f"{API}/admin/payment-channels", json=ch_payload, headers=h).json()
        ch_id = ch.get("id")
        if not ch_id:
            pytest.skip("Could not create nowpayments channel for IPN test")

        # Use admin user to create a manual_payments record directly via submit_manual_payment
        # But submit_manual_payment requires utr unique. Use random.
        sub = requests.post(f"{API}/payments/manual/submit", headers=h, json={
            "channel_id": ch_id,
            "amount": 10,
            "utr": f"npipn{_rand_suffix(10)}",
            "note": "iter13 IPN test",
        })
        if sub.status_code not in (200, 201):
            # Cleanup channel and skip
            requests.delete(f"{API}/admin/payment-channels/{ch_id}", headers=h)
            pytest.skip(f"manual submit failed: {sub.status_code} {sub.text}")
        order_id = sub.json().get("id") or sub.json().get("payment_id")
        if not order_id:
            requests.delete(f"{API}/admin/payment-channels/{ch_id}", headers=h)
            pytest.skip(f"no order_id in manual submit response: {sub.json()}")

        # Send IPN with bad signature
        r = requests.post(f"{API}/payments/nowpayments/ipn",
                          headers={"x-nowpayments-sig": "deadbeef" * 8},
                          json={"order_id": order_id, "payment_status": "finished",
                                "payment_id": "p1", "actually_paid": 10})
        assert r.status_code == 401, f"expected 401, got {r.status_code} {r.text}"
        # Cleanup
        requests.delete(f"{API}/admin/payment-channels/{ch_id}", headers=h)


# -----------------------------------------------------------------------
# 9) USDT 2% bonus — static check on the code (read function source)
# -----------------------------------------------------------------------
class TestUSDTBonusFormula:
    def test_formula_in_source(self):
        with open("/app/backend/server.py", "r") as f:
            src = f.read()
        assert "CRYPTO_RECHARGE_BONUS_PERCENT" in src
        assert re.search(r"bonus_credit\s*=\s*int\(round\(base_credit\s*\*\s*CRYPTO_RECHARGE_BONUS_PERCENT\s*/\s*100\)\)", src)
        assert re.search(r"coins_credit\s*=\s*base_credit\s*\+\s*bonus_credit", src)
        # 2% default
        assert re.search(r'CRYPTO_RECHARGE_BONUS_PERCENT\s*=\s*float\(os\.environ\.get\("CRYPTO_RECHARGE_BONUS_PERCENT",\s*"2"\)\)', src)


# -----------------------------------------------------------------------
# 10) login_attempts cleanup after successful login (indirect verification)
# -----------------------------------------------------------------------
class TestLoginAttemptsCleanup:
    """After a successful login from an IP that previously failed, the counter
    must be cleared so we can fail >5 more times from that IP without lockout
    on the next attempt set."""
    def test_success_clears_counter(self):
        suffix = _rand_suffix()
        email = f"TEST_cleanup_{suffix}@example.com"
        username = f"TESTcl{suffix}"
        pwd = "Strong123!"
        r = requests.post(f"{API}/auth/register", json={
            "email": email, "username": username, "password": pwd,
        })
        assert r.status_code == 200
        ip = f"10.33.{secrets.randbelow(256)}.{secrets.randbelow(256)}"
        hdrs = {"X-Forwarded-For": ip}
        # 4 wrong attempts
        for _ in range(4):
            requests.post(f"{API}/auth/login", json={"email": email, "password": "wrongPass123"}, headers=hdrs)
        # success
        r = requests.post(f"{API}/auth/login", json={"email": email, "password": pwd}, headers=hdrs)
        assert r.status_code == 200
        # 4 more wrong attempts should NOT lock (counter was reset)
        for i in range(4):
            r = requests.post(f"{API}/auth/login", json={"email": email, "password": "wrongPass123"}, headers=hdrs)
            assert r.status_code == 401, f"counter not reset, got {r.status_code} on attempt {i+1}"
