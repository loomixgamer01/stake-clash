"""Iteration 34 backend tests: demo accounts, change password, removed email endpoints, AI support orders."""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stake-clash-2.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = "admin@coinclash.io"
ADMIN_PW = "admin123"
PLAYER_EMAIL = "player@coinclash.io"
PLAYER_PW = "player123"
ROOT_REF = "000000009"


def _auth(email, pw):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": pw}, timeout=15)
    assert r.status_code == 200, f"login {email}: {r.status_code} {r.text}"
    return r.json()["token"]


def _h(tok):
    return {"X-Auth-Token": tok, "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def admin_tok():
    return _auth(ADMIN_EMAIL, ADMIN_PW)


@pytest.fixture(scope="module")
def player_tok():
    return _auth(PLAYER_EMAIL, PLAYER_PW)


@pytest.fixture(scope="module")
def manager_tok(admin_tok):
    """Register a TEST_ manager user, promote via admin."""
    import secrets as _s
    uname = f"TEST_mgr_{_s.token_hex(3)}"
    email = f"{uname.lower()}@example.com"
    pw = "Mgr12345!"
    r = requests.post(f"{BASE_URL}/api/auth/register", json={
        "email": email, "username": uname, "password": pw, "referral_code": ROOT_REF}, timeout=15)
    assert r.status_code in (200, 201), f"register manager candidate: {r.status_code} {r.text}"
    # find user id as admin
    me = requests.get(f"{BASE_URL}/api/auth/me", headers=_h(r.json()["token"]), timeout=10).json()
    uid = (me.get("user") or me).get("id")
    pr = requests.post(f"{BASE_URL}/api/admin/users/{uid}/promote-manager", headers=_h(admin_tok), timeout=15)
    assert pr.status_code == 200, f"promote: {pr.status_code} {pr.text}"
    return _auth(email, pw), uid


class TestDemoAccounts:
    created = []

    def test_player_forbidden(self, player_tok):
        r = requests.post(f"{BASE_URL}/api/demo-accounts", headers=_h(player_tok),
                          json={"balance": 1000}, timeout=15)
        assert r.status_code == 403

    def test_admin_creates(self, admin_tok):
        r = requests.post(f"{BASE_URL}/api/demo-accounts", headers=_h(admin_tok),
                          json={"balance": 5000}, timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["email"].endswith("@demo.loomix")
        assert d["balance"] == 5000
        assert d.get("password") and len(d["password"]) >= 8
        assert "username" in d and "id" in d
        TestDemoAccounts.created.append(("admin", d))

    def test_manager_creates(self, manager_tok):
        tok, _ = manager_tok
        r = requests.post(f"{BASE_URL}/api/demo-accounts", headers=_h(tok),
                          json={"balance": 7777}, timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["email"].endswith("@demo.loomix")
        assert d["balance"] == 7777
        TestDemoAccounts.created.append(("manager", d))

    def test_demo_login_and_me(self):
        _, d = TestDemoAccounts.created[0]
        tok = _auth(d["email"], d["password"])
        me = requests.get(f"{BASE_URL}/api/auth/me", headers=_h(tok), timeout=10).json()
        u = me.get("user") or me
        assert u.get("is_demo") is True
        assert int(u.get("coins", 0)) == 5000

    def test_duplicate_username_400(self, admin_tok):
        _, d = TestDemoAccounts.created[0]
        r = requests.post(f"{BASE_URL}/api/demo-accounts", headers=_h(admin_tok),
                          json={"balance": 100, "username": d["username"]}, timeout=15)
        assert r.status_code == 400

    def test_admin_lists_all(self, admin_tok):
        r = requests.get(f"{BASE_URL}/api/demo-accounts", headers=_h(admin_tok), timeout=15)
        assert r.status_code == 200
        ids = {x["id"] for x in r.json()["items"]}
        for _, d in TestDemoAccounts.created:
            assert d["id"] in ids

    def test_manager_lists_own_only(self, manager_tok):
        tok, _ = manager_tok
        r = requests.get(f"{BASE_URL}/api/demo-accounts", headers=_h(tok), timeout=15)
        assert r.status_code == 200
        ids = {x["id"] for x in r.json()["items"]}
        admin_demo = TestDemoAccounts.created[0][1]["id"]
        mgr_demo = TestDemoAccounts.created[1][1]["id"]
        assert mgr_demo in ids
        assert admin_demo not in ids

    def test_manager_cannot_delete_admin_demo(self, manager_tok):
        tok, _ = manager_tok
        admin_demo_id = TestDemoAccounts.created[0][1]["id"]
        r = requests.delete(f"{BASE_URL}/api/demo-accounts/{admin_demo_id}", headers=_h(tok), timeout=15)
        assert r.status_code == 404

    def test_demo_excluded_from_leaderboard(self, player_tok):
        r = requests.get(f"{BASE_URL}/api/leaderboard", headers=_h(player_tok), timeout=15)
        assert r.status_code == 200
        demo_ids = {d["id"] for _, d in TestDemoAccounts.created}
        items = r.json() if isinstance(r.json(), list) else r.json().get("items", r.json().get("leaderboard", []))
        for it in items:
            assert it.get("id") not in demo_ids


class TestChangePasswordAndRemovedEndpoints:
    def test_change_password_only_new(self, player_tok):
        r = requests.post(f"{BASE_URL}/api/account/change-password", headers=_h(player_tok),
                          json={"new_password": PLAYER_PW}, timeout=15)
        assert r.status_code == 200, r.text
        # verify still works
        _auth(PLAYER_EMAIL, PLAYER_PW)

    def test_forgot_password_404(self):
        r = requests.post(f"{BASE_URL}/api/auth/forgot-password/request",
                          json={"email": PLAYER_EMAIL}, timeout=15)
        assert r.status_code == 404

    def test_email_settings_404(self, admin_tok):
        r = requests.get(f"{BASE_URL}/api/admin/email-settings", headers=_h(admin_tok), timeout=15)
        assert r.status_code == 404


class TestAISupportOrders:
    def test_player_orders_shape(self, player_tok):
        r = requests.get(f"{BASE_URL}/api/ai/support/orders", headers=_h(player_tok), timeout=15)
        assert r.status_code == 200
        orders = r.json().get("orders", [])
        for o in orders:
            for k in ("type", "id", "amount", "currency", "status"):
                assert k in o, f"missing {k} in {o}"

    def test_chat_other_users_order_404(self, player_tok, admin_tok):
        # grab an admin order id (manual_payment) that doesn't belong to player
        r = requests.get(f"{BASE_URL}/api/admin/manual-payments?status=&limit=5",
                         headers=_h(admin_tok), timeout=15)
        other_id = None
        if r.status_code == 200:
            items = r.json().get("items", [])
            for it in items:
                if it.get("user_id") and it.get("id"):
                    # ensure not player
                    me = requests.get(f"{BASE_URL}/api/auth/me", headers=_h(player_tok), timeout=10).json()
                    me = me.get("user") or me
                    if it["user_id"] != me["id"]:
                        other_id = it["id"]
                        break
        if not other_id:
            pytest.skip("No non-player order available to test")
        r2 = requests.post(f"{BASE_URL}/api/ai/support/chat", headers=_h(player_tok),
                           json={"message": "x", "order_type": "recharge", "order_id": other_id,
                                 "session_id": None}, timeout=20)
        assert r2.status_code == 404


def test_zz_cleanup(admin_tok, manager_tok):
    """Delete the demo accounts and the TEST_ manager."""
    for _, d in TestDemoAccounts.created:
        requests.delete(f"{BASE_URL}/api/demo-accounts/{d['id']}", headers=_h(admin_tok), timeout=15)
    # delete the TEST_ manager user via admin
    _, mgr_uid = manager_tok
    r = requests.delete(f"{BASE_URL}/api/admin/users/{mgr_uid}", headers=_h(admin_tok), timeout=15)
    # some apis don't allow deleting managers; ok either way
    assert r.status_code in (200, 204, 400, 403, 404, 405)
