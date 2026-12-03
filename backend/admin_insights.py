import os
import re
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException

IST = timezone(timedelta(hours=5, minutes=30))
WD_DONE = ["approved", "paid"]


def _uid(oid) -> str:
    return str(oid)[-8:].upper()


def _iso(v):
    return v.isoformat() if isinstance(v, datetime) else v


def build_insights_router(db, get_admin_user) -> APIRouter:
    r = APIRouter()

    async def _sum_by_user(coll, match: dict, user_field: str, stake_expr, payout_expr) -> dict:
        out = {}
        async for row in db[coll].aggregate([
            {"$match": match},
            {"$group": {"_id": f"${user_field}", "stake": {"$sum": stake_expr}, "payout": {"$sum": payout_expr},
                        "n": {"$sum": 1}}}]):
            out[row["_id"]] = row
        return out

    async def game_pnl(since: datetime | None, user_ids: list[str] | None = None) -> dict:
        """Per-user wagered / returned across every game. net > 0 means the player is up."""
        def m(extra: dict, ufield="user_id"):
            q = dict(extra)
            if since:
                q["created_at"] = {"$gte": since}
            if user_ids is not None:
                q[ufield] = {"$in": user_ids}
            return q
        parts = [
            await _sum_by_user("game_plays", m({}), "user_id", "$stake", "$payout"),
            await _sum_by_user("mines_sessions", m({"status": {"$ne": "active"}}), "user_id", "$stake", {"$ifNull": ["$payout", 0]}),
            await _sum_by_user("lottery_bets", m({"settled": True, "is_bot": {"$ne": True}}), "user_id", "$stake", {"$ifNull": ["$payout", 0]}),
            await _sum_by_user("casino_rounds", m({}), "user_id", "$bet", "$win"),
        ]
        for side in ("creator_id", "opponent_id"):
            parts.append(await _sum_by_user("bets", m({"status": "completed"}, side), side, "$stake", {
                "$cond": [{"$eq": ["$winner_id", f"${side}"]}, "$payout",
                          {"$cond": [{"$eq": ["$is_draw", True]}, "$stake", 0]}]}))
        tot: dict = {}
        for part in parts:
            for k, v in part.items():
                if not k:
                    continue
                t = tot.setdefault(k, {"wagered": 0, "returned": 0, "plays": 0})
                t["wagered"] += v["stake"] or 0
                t["returned"] += v["payout"] or 0
                t["plays"] += v["n"]
        for t in tot.values():
            t["net"] = round(t["returned"] - t["wagered"], 2)
        return tot

    async def cash_totals(user_ids: list[str]) -> dict:
        out = {u: {"deposits": 0, "deposit_count": 0, "withdrawals": 0, "withdraw_pending": 0} for u in user_ids}
        async for row in db.manual_payments.aggregate([
            {"$match": {"user_id": {"$in": user_ids}, "status": "approved"}},
            {"$group": {"_id": "$user_id", "n": {"$sum": 1}, "coins": {"$sum": {
                "$cond": [{"$eq": ["$currency", "usdt"]}, {"$ifNull": ["$credited_coins", 0]}, "$amount"]}}}}]):
            out[row["_id"]].update(deposits=row["coins"], deposit_count=row["n"])
        async for row in db.withdrawals.aggregate([
            {"$match": {"user_id": {"$in": user_ids}}},
            {"$group": {"_id": {"u": "$user_id", "s": "$status"}, "sum": {"$sum": "$amount"}}}]):
            o = out[row["_id"]["u"]]
            if row["_id"]["s"] in WD_DONE:
                o["withdrawals"] += row["sum"]
            elif row["_id"]["s"] == "pending":
                o["withdraw_pending"] += row["sum"]
        return out

    @r.get("/admin/players/lookup")
    async def admin_player_lookup(q: str, admin=Depends(get_admin_user)):
        q = q.strip().lstrip("@")
        if len(q) < 2:
            raise HTTPException(status_code=400, detail="Type at least 2 characters")
        ors = [{"username": {"$regex": f"^{re.escape(q)}", "$options": "i"}},
               {"email": {"$regex": f"^{re.escape(q)}", "$options": "i"}}]
        if re.fullmatch(r"[0-9a-fA-F]{4,24}", q):
            ors.append({"$expr": {"$regexMatch": {"input": {"$toString": "$_id"}, "regex": f"{q.lower()}$"}}})
        exact = [{"username": {"$regex": f"^{re.escape(q)}$", "$options": "i"}},
                 {"email": {"$regex": f"^{re.escape(q)}$", "$options": "i"}}]
        if re.fullmatch(r"[0-9a-fA-F]{8}", q):
            exact.append({"$expr": {"$regexMatch": {"input": {"$toString": "$_id"}, "regex": f"{q.lower()}$"}}})
        first = await db.users.find({"$or": exact}).limit(3).to_list(3)
        seen = {u["_id"] for u in first}
        rest = [u for u in await db.users.find({"$or": ors}).limit(12).to_list(12) if u["_id"] not in seen]
        users = (first + rest)[:8]
        ids = [str(u["_id"]) for u in users]
        cash = await cash_totals(ids)
        pnl = await game_pnl(None, ids)
        refs = {str(x["_id"]): x["username"] async for x in db.users.find(
            {"_id": {"$in": [ObjectId(u["referred_by_user_id"]) for u in users if u.get("referred_by_user_id")]}}, {"username": 1})}
        out = []
        for u in users:
            uid = str(u["_id"])
            g = pnl.get(uid, {"wagered": 0, "returned": 0, "plays": 0, "net": 0})
            c = cash[uid]
            out.append({
                "id": uid, "uid": _uid(uid), "username": u.get("username"), "email": u.get("email"),
                "role": u.get("role"), "is_demo": bool(u.get("is_demo")), "banned": bool(u.get("banned")),
                "balance": u.get("coins", 0), "created_at": _iso(u.get("created_at")),
                "referred_by": refs.get(u.get("referred_by_user_id")),
                "direct_referrals": await db.users.count_documents({"referred_by_user_id": uid}),
                "turnover_done": u.get("wager_progress", 0), "turnover_required": u.get("withdraw_unlock_required", 0),
                **c, "wagered": g["wagered"], "returned": g["returned"], "plays": g["plays"],
                "game_net": g["net"], "cash_net": c["deposits"] - c["withdrawals"],
            })
        return {"items": out}

    @r.get("/admin/players/pnl")
    async def admin_players_pnl(days: int = 7, limit: int = 30, admin=Depends(get_admin_user)):
        since = datetime.now(timezone.utc) - timedelta(days=days) if days > 0 else None
        pnl = await game_pnl(since)
        demo = {str(u["_id"]) async for u in db.users.find({"is_demo": True}, {"_id": 1})}
        house = {str(u["_id"]) async for u in db.users.find({"role": {"$in": ["bot", "house", "admin"]}}, {"_id": 1})}
        house |= {str(u["_id"]) async for u in db.users.find({"username": "house"}, {"_id": 1})}
        rows = [(k, v) for k, v in pnl.items() if k not in demo and k not in house and v["wagered"] > 0]
        alive = {str(u["_id"]) async for u in db.users.find(
            {"_id": {"$in": [ObjectId(k) for k, _ in rows if ObjectId.is_valid(k)]}}, {"_id": 1})}
        rows = [x for x in rows if x[0] in alive]
        limit = max(5, min(100, limit))
        winners = sorted([x for x in rows if x[1]["net"] > 0], key=lambda x: -x[1]["net"])[:limit]
        losers = sorted([x for x in rows if x[1]["net"] < 0], key=lambda x: x[1]["net"])[:limit]
        ids = [k for k, _ in winners + losers]
        users = {str(u["_id"]): u async for u in db.users.find(
            {"_id": {"$in": [ObjectId(i) for i in ids if ObjectId.is_valid(i)]}}, {"username": 1, "coins": 1})}
        cash = await cash_totals(ids) if ids else {}

        def fmt(lst):
            return [{"id": k, "uid": _uid(k), "username": users.get(k, {}).get("username", "?"),
                     "balance": users.get(k, {}).get("coins", 0), "wagered": v["wagered"], "net": v["net"],
                     "plays": v["plays"], **cash.get(k, {})} for k, v in lst]
        house_net = -sum(v["net"] for _, v in rows)
        return {"days": days, "winners": fmt(winners), "losers": fmt(losers),
                "platform_game_profit": round(house_net, 2),
                "players_up": sum(1 for _, v in rows if v["net"] > 0),
                "players_down": sum(1 for _, v in rows if v["net"] < 0)}

    @r.get("/admin/agents/performing")
    async def admin_performing_agents(admin=Depends(get_admin_user)):
        now_ist = datetime.now(IST)
        start = now_ist.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        deps = await db.manual_payments.find(
            {"status": "approved", "created_at": {"$gte": start}},
            {"user_id": 1, "amount": 1, "currency": 1, "credited_coins": 1}).to_list(5000)
        if not deps:
            return {"date": now_ist.strftime("%Y-%m-%d"), "items": []}
        dep_ids = list({d["user_id"] for d in deps})
        members = {str(u["_id"]): u async for u in db.users.find(
            {"_id": {"$in": [ObjectId(i) for i in dep_ids]}, "is_demo": {"$ne": True}},
            {"referred_by_user_id": 1, "username": 1})}
        first_ever = {row["_id"] async for row in db.manual_payments.aggregate([
            {"$match": {"user_id": {"$in": dep_ids}, "status": "approved"}},
            {"$group": {"_id": "$user_id", "first": {"$min": "$created_at"}}},
            {"$match": {"first": {"$gte": start}}}])}
        parent_cache: dict = {}

        async def chain(uid: str) -> list[str]:
            """Direct referrer plus the nearest manager above (up to 5 levels)."""
            out, cur = [], uid
            for depth in range(5):
                if cur not in parent_cache:
                    u = await db.users.find_one({"_id": ObjectId(cur)}, {"referred_by_user_id": 1, "role": 1})
                    parent_cache[cur] = (u or {}).get("referred_by_user_id")
                cur = parent_cache[cur]
                if not cur:
                    break
                p = await db.users.find_one({"_id": ObjectId(cur)}, {"role": 1})
                if depth == 0 or (p and p.get("role") == "manager"):
                    out.append(cur)
                if p and p.get("role") == "manager":
                    break
            return list(dict.fromkeys(out))

        agg: dict = {}
        for d in deps:
            if d["user_id"] not in members:
                continue
            coins = d.get("credited_coins") if d.get("currency") == "usdt" else d.get("amount", 0)
            for a in await chain(d["user_id"]):
                x = agg.setdefault(a, {"members": set(), "deposits": 0, "count": 0, "first": set()})
                x["members"].add(d["user_id"])
                x["deposits"] += coins or 0
                x["count"] += 1
                if d["user_id"] in first_ever:
                    x["first"].add(d["user_id"])
        agents = {str(u["_id"]): u async for u in db.users.find(
            {"_id": {"$in": [ObjectId(a) for a in agg]}, "is_demo": {"$ne": True}},
            {"username": 1, "role": 1, "coins": 1})}
        pend: dict = {}
        async for w in db.withdrawals.find({"user_id": {"$in": list(agents)}, "status": "pending"}):
            pend.setdefault(w["user_id"], []).append(
                {"id": str(w["_id"]), "amount": w["amount"], "created_at": _iso(w.get("created_at"))})
        items = [{"id": a, "uid": _uid(a), "username": u["username"], "role": u.get("role", "player"),
                  "balance": u.get("coins", 0), "depositing_members": len(agg[a]["members"]),
                  "first_deposits": len(agg[a]["first"]), "team_deposits_today": agg[a]["deposits"],
                  "deposit_count": agg[a]["count"], "pending_withdrawals": pend.get(a, [])}
                 for a, u in agents.items()]
        items.sort(key=lambda x: (-x["depositing_members"], -x["team_deposits_today"]))
        return {"date": now_ist.strftime("%Y-%m-%d"), "items": items}

    @r.get("/admin/invite-link")
    async def admin_invite_link(admin=Depends(get_admin_user)):
        me = await db.users.find_one({"_id": admin["_id"]}, {"referral_code": 1})
        code = (me or {}).get("referral_code")
        base = os.environ["FRONTEND_URL"].rstrip("/")
        return {"code": code, "url": f"{base}/register?ref={code}" if code else None,
                "signups": await db.users.count_documents({"referred_by_user_id": str(admin["_id"])})}

    return r
