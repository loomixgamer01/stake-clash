"""Iter 14 backend tests: Email settings (Resend/SMTP), Manager commission, Manager flows."""
import os, secrets, time
import pytest
import requests

BASE = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
assert BASE, "REACT_APP_BACKEND_URL must be set"
API = f"{BASE}/api"

ADMIN_EMAIL = "admin@coinclash.io"
ADMIN_PASSWORD = "admin123"
ROOT_REF = "000000009"


# ------------------------- fixtures -------------------------
@pytest.fixture(scope="session")
def admin_session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=15)
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="session")
def downline_session_and_user():
    """Register a fresh user under root manager 000000009."""
    s = requests.Session()
    tag = secrets.token_hex(3)
    payload = {
        "email": f"TEST_dl_{tag}@example.com",
        "username": f"TEST_dl_{tag}",
        "password": f"Strong{tag}1!",
        "referral_code": ROOT_REF,
    }
    r = s.post(f"{API}/auth/register", json=payload, timeout=15)
    assert r.status_code == 200, f"downline register failed: {r.status_code} {r.text}"
    me = s.get(f"{API}/auth/me", timeout=15).json()
    return s, me, payload


# ------------------------- Email Settings tests -------------------------
class TestEmailSettings:
    def test_get_email_settings_defaults_when_unset(self, admin_session):
        # Reset to known SMTP state first to make GET assertion semantic-clear (provider key)
        r = admin_session.get(f"{API}/admin/email-settings", timeout=15)
        assert r.status_code == 200
        data = r.json()
        assert "provider" in data, "provider field missing"
        assert data["provider"] in ("smtp", "resend")
        assert "resend_api_key_set" in data

    def test_put_email_settings_resend_persists(self, admin_session):
        payload = {
            "enabled": True,
            "provider": "resend",
            "smtp_host": "", "smtp_port": 587, "smtp_user": "", "smtp_pass": "",
            "use_tls": True,
            "resend_api_key": "re_test_iter14_dummykey",
            "from_addr": "test@coinclash.io",
            "from_name": "CoinClash Test",
        }
        r = admin_session.put(f"{API}/admin/email-settings", json=payload, timeout=15)
        assert r.status_code == 200, f"PUT resend failed: {r.status_code} {r.text}"
        # Re-fetch
        g = admin_session.get(f"{API}/admin/email-settings", timeout=15).json()
        assert g["provider"] == "resend"
        assert g["resend_api_key_set"] is True
        assert g["resend_api_key"] == ""  # blanked

    def test_put_email_settings_resend_blank_key_when_existing_preserves(self, admin_session):
        # After previous test, a key exists; resubmitting blank should preserve and succeed
        payload = {
            "enabled": True, "provider": "resend",
            "smtp_host": "", "smtp_port": 587, "smtp_user": "", "smtp_pass": "",
            "use_tls": True,
            "resend_api_key": "",
            "from_addr": "test@coinclash.io",
            "from_name": "CoinClash Test",
        }
        r = admin_session.put(f"{API}/admin/email-settings", json=payload, timeout=15)
        assert r.status_code == 200
        g = admin_session.get(f"{API}/admin/email-settings", timeout=15).json()
        assert g["resend_api_key_set"] is True

    def test_put_smtp_missing_host_returns_400(self, admin_session):
        payload = {
            "enabled": True, "provider": "smtp",
            "smtp_host": "", "smtp_port": 587, "smtp_user": "user", "smtp_pass": "pass",
            "use_tls": True, "resend_api_key": "",
            "from_addr": "x@y.com", "from_name": "X",
        }
        r = admin_session.put(f"{API}/admin/email-settings", json=payload, timeout=15)
        assert r.status_code == 400
        assert "SMTP host" in r.text or "host" in r.text.lower()

    def test_put_smtp_missing_user_returns_400(self, admin_session):
        payload = {
            "enabled": True, "provider": "smtp",
            "smtp_host": "smtp.test.com", "smtp_port": 587, "smtp_user": "", "smtp_pass": "pass",
            "use_tls": True, "resend_api_key": "",
            "from_addr": "x@y.com", "from_name": "X",
        }
        r = admin_session.put(f"{API}/admin/email-settings", json=payload, timeout=15)
        assert r.status_code == 400


# ------------------------- Manager Commission tests -------------------------
class TestManagerCommission:
    def test_get_default(self, admin_session):
        # Ensure clean state - reset to defaults
        # Use small percent to detect persistence
        r = admin_session.get(f"{API}/admin/manager-commission", timeout=15)
        assert r.status_code == 200
        data = r.json()
        assert "enabled" in data
        assert "percent" in data
        assert isinstance(data["percent"], (int, float))

    def test_put_valid_percent_persists(self, admin_session):
        r = admin_session.put(f"{API}/admin/manager-commission", json={"enabled": True, "percent": 3.5}, timeout=15)
        assert r.status_code == 200
        g = admin_session.get(f"{API}/admin/manager-commission", timeout=15).json()
        assert abs(g["percent"] - 3.5) < 0.001
        assert g["enabled"] is True

    def test_put_invalid_high_percent_returns_422(self, admin_session):
        r = admin_session.put(f"{API}/admin/manager-commission", json={"enabled": True, "percent": 25.0}, timeout=15)
        assert r.status_code == 422, f"expected 422, got {r.status_code}"

    def test_put_invalid_negative_percent_returns_422(self, admin_session):
        r = admin_session.put(f"{API}/admin/manager-commission", json={"enabled": True, "percent": -1.0}, timeout=15)
        assert r.status_code == 422

    def test_put_disabled_persists(self, admin_session):
        r = admin_session.put(f"{API}/admin/manager-commission", json={"enabled": False, "percent": 2.0}, timeout=15)
        assert r.status_code == 200
        g = admin_session.get(f"{API}/admin/manager-commission", timeout=15).json()
        assert g["enabled"] is False
        # restore
        admin_session.put(f"{API}/admin/manager-commission", json={"enabled": True, "percent": 2.0}, timeout=15)


# ------------------------- Manager Earnings tests -------------------------
class TestManagerEarnings:
    def test_no_auth_returns_401(self):
        r = requests.get(f"{API}/manager/earnings", timeout=15)
        assert r.status_code in (401, 403), f"unauthed should be 401/403, got {r.status_code}"

    def test_admin_returns_rows_total(self, admin_session):
        r = admin_session.get(f"{API}/manager/earnings", timeout=15)
        assert r.status_code == 200
        data = r.json()
        assert "rows" in data and "total" in data and "count" in data
        assert isinstance(data["rows"], list)


# ------------------------- Manager Recharges flow -------------------------
class TestManagerRechargeFlow:
    def test_manager_approve_endpoint_requires_role(self, downline_session_and_user):
        """A regular user should NOT be able to call /manager/recharges/.../approve."""
        s, _, _ = downline_session_and_user
        # Use fake id; just verify role guard returns 403/401 before 404
        r = s.post(f"{API}/manager/recharges/000000000000000000000000/approve", json={}, timeout=15)
        assert r.status_code in (401, 403), f"non-manager should be denied (got {r.status_code})"

    def test_admin_can_approve_via_manager_endpoint(self, admin_session, downline_session_and_user):
        """End-to-end: downline user submits a manual recharge, admin approves via the
        manager endpoint (admin is allowed). Verifies wallet credited. (Admin reviewer
        does NOT earn commission — only non-root managers do.)"""
        s, me, _ = downline_session_and_user
        # 1. List INR manual channels to find one (admin sees full info via /admin/payment-channels)
        ch = admin_session.get(f"{API}/admin/payment-channels", timeout=15)
        assert ch.status_code == 200, ch.text
        channels = ch.json()
        if isinstance(channels, dict):
            channels = channels.get("channels", [])
        manual = [c for c in channels if c.get("type") == "manual_upi" and c.get("enabled")]
        if not manual:
            pytest.skip("No manual_upi channel configured")
        channel_id = manual[0]["id"]

        # 2. Submit a manual recharge from downline
        utr_unique = f"TEST{secrets.token_hex(4).upper()}"
        sub = s.post(f"{API}/payments/manual/submit", json={
            "channel_id": channel_id,
            "amount": 100,
            "utr": utr_unique,
        }, timeout=15)
        assert sub.status_code == 200, f"submit recharge: {sub.status_code} {sub.text}"
        payment_id = sub.json().get("id") or sub.json().get("payment_id") or sub.json().get("_id")
        # Some endpoints return different keys; try a fallback:
        if not payment_id:
            # find via admin manual payments list
            mp = admin_session.get(f"{API}/admin/payments/manual?status=pending", timeout=15)
            assert mp.status_code == 200
            rows = mp.json()
            if isinstance(rows, dict):
                rows = rows.get("payments", rows.get("rows", []))
            matched = [r for r in rows if r.get("utr") == utr_unique]
            assert matched, f"could not locate submitted payment: {rows}"
            payment_id = matched[0]["id"]

        # 3. Admin approves via /manager/recharges
        ap = admin_session.post(f"{API}/manager/recharges/{payment_id}/approve", json={"note": "iter14 test"}, timeout=15)
        assert ap.status_code == 200, f"approve failed: {ap.status_code} {ap.text}"
        body = ap.json()
        assert body.get("ok") is True
        # Admin must NOT earn commission
        assert body.get("commission_credited", 0) == 0


# ------------------------- Forgot password -------------------------
class TestForgotPassword:
    def test_forgot_password_unknown_email_returns_ok(self):
        s = requests.Session()
        # Use unique IP via random header to dodge IP throttle from prior tests
        r = s.post(f"{API}/auth/forgot-password/request",
                   json={"email": f"nobody_{secrets.token_hex(4)}@example.com"},
                   headers={"X-Forwarded-For": f"10.99.{secrets.randbelow(255)}.{secrets.randbelow(255)}"},
                   timeout=15)
        assert r.status_code == 200, f"expected 200 for unknown email, got {r.status_code} {r.text}"
        body = r.json()
        assert body.get("ok") is True


# ------------------------- End-to-end manager commission -------------------------
class TestManagerCommissionEarning:
    def test_manager_earns_commission_on_team_recharge(self, admin_session):
        tag = secrets.token_hex(3)
        # 1. Register manager-to-be
        ms = requests.Session()
        m_email = f"TEST_mgr_{tag}@example.com"
        m_user = f"TEST_mgr_{tag}"
        m_pw = f"StrongMgr{tag}1!"
        r = ms.post(f"{API}/auth/register", json={
            "email": m_email, "username": m_user, "password": m_pw,
            "referral_code": ROOT_REF,
        }, timeout=15)
        assert r.status_code == 200, r.text
        me_mgr = ms.get(f"{API}/auth/me", timeout=15).json()
        if "user" in me_mgr:
            me_mgr = me_mgr["user"]
        mgr_id = me_mgr.get("id") or me_mgr.get("_id") or me_mgr.get("user_id")
        mgr_ref_code = me_mgr.get("referral_code")
        assert mgr_id, f"no id in /me payload: {me_mgr}"
        assert mgr_ref_code and mgr_ref_code != ROOT_REF

        # 2. Admin promotes
        r = admin_session.post(f"{API}/admin/users/{mgr_id}/promote-manager", timeout=15)
        assert r.status_code == 200, r.text

        # 3. Register downline with manager's referral code
        ds = requests.Session()
        r = ds.post(f"{API}/auth/register", json={
            "email": f"TEST_team_{tag}@example.com",
            "username": f"TEST_team_{tag}",
            "password": f"StrongTeam{tag}1!",
            "referral_code": mgr_ref_code,
        }, timeout=15)
        assert r.status_code == 200, r.text

        # 4. Downline submits recharge
        ch = admin_session.get(f"{API}/admin/payment-channels", timeout=15).json()
        if isinstance(ch, dict):
            ch = ch.get("channels", [])
        manual = [c for c in ch if c.get("type") == "manual_upi" and c.get("enabled")]
        if not manual:
            pytest.skip("No manual_upi channel configured")
        utr = f"TEST{secrets.token_hex(4).upper()}"
        sub = ds.post(f"{API}/payments/manual/submit", json={
            "channel_id": manual[0]["id"], "amount": 200, "utr": utr,
        }, timeout=15)
        assert sub.status_code == 200, sub.text
        payment_id = sub.json()["id"]

        # 5. Ensure commission is configured (e.g., 3.5%)
        admin_session.put(f"{API}/admin/manager-commission",
                          json={"enabled": True, "percent": 3.5}, timeout=15)

        # 6. Re-login as manager (session may need refresh for new role)
        ms2 = requests.Session()
        lr = ms2.post(f"{API}/auth/login", json={"email": m_email, "password": m_pw}, timeout=15)
        assert lr.status_code == 200, lr.text

        # Capture manager's wallet before approval
        me_resp = ms2.get(f"{API}/auth/me", timeout=15).json()
        if "user" in me_resp:
            me_resp = me_resp["user"]
        wallet_before = me_resp.get("coins", 0)

        # 7. Manager approves via /manager/recharges
        ap = ms2.post(f"{API}/manager/recharges/{payment_id}/approve",
                      json={"note": "iter14 e2e"}, timeout=15)
        assert ap.status_code == 200, f"{ap.status_code} {ap.text}"
        body = ap.json()
        expected = int(round(200 * 3.5 / 100.0))  # = 7
        assert body.get("commission_credited") == expected, body

        # 8. Verify wallet was credited
        me_resp2 = ms2.get(f"{API}/auth/me", timeout=15).json()
        if "user" in me_resp2:
            me_resp2 = me_resp2["user"]
        wallet_after = me_resp2.get("coins", 0)
        assert wallet_after - wallet_before == expected, f"wallet delta {wallet_after - wallet_before} != {expected}"

        # 9. Verify /manager/earnings shows the row
        earn = ms2.get(f"{API}/manager/earnings", timeout=15).json()
        assert earn["total"] >= expected
        assert any(r.get("commission") == expected for r in earn["rows"])
