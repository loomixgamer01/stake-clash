import { useEffect, useState } from "react";
import { Network, Send, Copy } from "lucide-react";
import { toast } from "sonner";
import api, { errorText } from "@/lib/api";
import { safeCopy } from "@/lib/clipboard";

export default function ReferralTreeAdmin() {
  const [tab, setTab] = useState("top");
  const [top, setTop] = useState([]);
  const [tree, setTree] = useState([]);
  const [baseUrl, setBaseUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState({});  // { [id]: true }

  const loadTop = async () => {
    setBusy(true);
    try {
      const r = await api.get("/admin/top-referrers?limit=100");
      setTop(r.data.rows || []);
      setBaseUrl(r.data.base_url || "");
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  const loadTree = async () => {
    setBusy(true);
    try {
      const r = await api.get("/admin/referral-tree?depth=3");
      setTree(r.data.tree || []);
      setBaseUrl(r.data.base_url || "");
      // Auto-expand top-level
      const init = {};
      (r.data.tree || []).forEach((n) => { init[n.id] = true; });
      setExpanded(init);
    } catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (tab === "top") loadTop(); else loadTree();
  }, [tab]);

  const copy = async (text, label = "Copied") => {
    const ok = await safeCopy(text);
    if (ok) toast.success(label);
    else toast.error("Copy failed — long-press to copy manually");
  };

  // Flatten tree to list with depth, respecting expansion state
  const flatTree = [];
  const walk = (nodes, depth) => {
    for (const n of nodes) {
      flatTree.push({ node: n, depth });
      if (expanded[n.id] && (n.children || []).length > 0) {
        walk(n.children, depth + 1);
      }
    }
  };
  walk(tree, 0);

  const toggle = (id) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="card-surface rounded-2xl p-6 mt-8" data-testid="admin-referral-tree">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <Network className="w-4 h-4 text-yellow-400" />
        <h2 className="font-heading font-bold text-lg">Referral Tree &amp; Top Agents</h2>
        <span className="text-[10px] text-slate-500 ml-auto">
          {baseUrl && <>base · <span className="font-mono">{baseUrl}</span></>}
        </span>
      </div>

      <div className="flex items-center gap-2 mb-4">
        <button onClick={() => setTab("top")} data-testid="rt-tab-top"
                className={"px-4 py-1.5 rounded text-xs " + (tab === "top"
                  ? "bg-yellow-500/15 text-yellow-300 border border-yellow-500/40"
                  : "bg-black/30 border border-white/10 text-slate-300")}>
          Top 100 referrers
        </button>
        <button onClick={() => setTab("tree")} data-testid="rt-tab-tree"
                className={"px-4 py-1.5 rounded text-xs " + (tab === "tree"
                  ? "bg-yellow-500/15 text-yellow-300 border border-yellow-500/40"
                  : "bg-black/30 border border-white/10 text-slate-300")}>
          Full tree
        </button>
        <button onClick={() => { if (tab === "top") loadTop(); else loadTree(); }}
                disabled={busy} data-testid="rt-refresh"
                className="ml-auto btn-gold px-3 py-1.5 rounded text-xs">
          {busy ? "…" : "Refresh"}
        </button>
      </div>

      {tab === "top" && (
        <div className="overflow-x-auto -mx-2">
          <table className="w-full text-xs" data-testid="rt-top-table">
            <thead>
              <tr className="text-slate-500 text-[10px] uppercase tracking-widest border-b border-white/10">
                <th className="text-left p-2">#</th>
                <th className="text-left p-2">Agent</th>
                <th className="text-right p-2">Invited</th>
                <th className="text-right p-2">Team wager</th>
                <th className="text-right p-2">Commission</th>
                <th className="text-center p-2">Telegram</th>
                <th className="text-center p-2">Invite link</th>
              </tr>
            </thead>
            <tbody>
              {top.map((r, i) => (
                <tr key={r.user_id} className="border-b border-white/5 hover:bg-white/5"
                    data-testid={"rt-top-row-" + r.user_id}>
                  <td className="p-2 text-slate-500">{i + 1}</td>
                  <td className="p-2">
                    <div className="font-semibold">@{r.username}</div>
                    <div className="text-[10px] text-slate-500 font-mono">code · {r.referral_code}</div>
                  </td>
                  <td className="p-2 text-right font-mono text-emerald-300">{r.invited_count}</td>
                  <td className="p-2 text-right font-mono text-yellow-300">₹{r.invited_wagered.toLocaleString()}</td>
                  <td className="p-2 text-right font-mono">₹{r.commission_earned.toLocaleString()}</td>
                  <td className="p-2 text-center">
                    {r.telegram_url ? (
                      <a href={r.telegram_url} target="_blank" rel="noopener noreferrer"
                         data-testid={"rt-tg-" + r.user_id}
                         className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 text-[11px]">
                        <Send className="w-3 h-3" /> @{r.telegram_username}
                      </a>
                    ) : <span className="text-slate-600">—</span>}
                  </td>
                  <td className="p-2 text-center">
                    <button onClick={() => copy(r.invite_link, "Invite link copied")}
                            data-testid={"rt-copy-" + r.user_id}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-yellow-500/10 border border-yellow-500/30 text-yellow-200 text-[10px]">
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                  </td>
                </tr>
              ))}
              {!top.length && !busy && (
                <tr><td colSpan={7} className="text-center text-slate-500 py-6 text-sm">No referrers yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "tree" && (
        <div className="space-y-2" data-testid="rt-tree">
          {flatTree.map(({ node, depth }) => {
            const has = (node.children || []).length > 0;
            const isOpen = !!expanded[node.id];
            return (
              <div key={node.id}
                   style={{ paddingLeft: depth * 18 }}
                   className="flex items-center gap-2 p-2.5 rounded-lg bg-black/30 border border-white/5 hover:border-yellow-500/30"
                   data-testid={"rt-tree-row-" + node.id}>
                {has ? (
                  <button onClick={() => toggle(node.id)}
                          data-testid={"rt-tree-toggle-" + node.id}
                          className="w-5 h-5 rounded bg-yellow-500/10 text-yellow-300 flex items-center justify-center text-xs">
                    {isOpen ? "−" : "+"}
                  </button>
                ) : (
                  <div className="w-5 h-5 rounded bg-slate-700/30 text-slate-500 flex items-center justify-center text-xs">·</div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm">@{node.username}</span>
                    {node.banned && <span className="text-[9px] text-red-300 bg-red-500/10 px-1.5 py-0.5 rounded">banned</span>}
                    {has && <span className="text-[10px] text-emerald-300">· {node.children.length} invited</span>}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    code <span className="font-mono text-yellow-300">{node.referral_code}</span> ·
                    today <span className="font-mono text-yellow-300">₹{(node.daily_wagered || 0).toLocaleString()}</span> ·
                    lifetime <span className="font-mono">₹{(node.lifetime_wagered || 0).toLocaleString()}</span> ·
                    commission <span className="font-mono">₹{(node.commission_earned || 0).toLocaleString()}</span>
                  </div>
                </div>
                {node.telegram_url ? (
                  <a href={node.telegram_url} target="_blank" rel="noopener noreferrer"
                     title={"Contact @" + node.telegram_username + " on Telegram"}
                     data-testid={"rt-tree-tg-" + node.id}
                     className="px-2 py-1 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300 text-[10px] inline-flex items-center gap-1">
                    <Send className="w-3 h-3" />
                  </a>
                ) : null}
                <button onClick={() => copy(node.invite_link, "Invite link copied")}
                        title="Copy invite link"
                        data-testid={"rt-tree-copy-" + node.id}
                        className="px-2 py-1 rounded bg-yellow-500/10 border border-yellow-500/30 text-yellow-200 text-[10px] inline-flex items-center gap-1">
                  <Copy className="w-3 h-3" />
                </button>
              </div>
            );
          })}
          {!flatTree.length && !busy && (
            <div className="text-center text-slate-500 py-6 text-sm">No referral trees yet</div>
          )}
        </div>
      )}
    </div>
  );
}
