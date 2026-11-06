import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck } from "lucide-react";

export default function Privacy() {
  return (
    <div className="max-w-3xl mx-auto pb-12" data-testid="privacy-page">
      <Link to="/account" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-yellow-300 mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </Link>
      <div className="mb-6">
        <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// legal</span>
        <h1 className="font-heading text-3xl sm:text-4xl font-semibold mt-2 inline-flex items-center gap-3">
          <ShieldCheck className="w-7 h-7 text-yellow-300" /> Privacy policy
        </h1>
        <div className="text-slate-500 text-xs mt-1">Effective: Feb 2026 · v1.1 · Strictly 18+ platform</div>
      </div>

      <div className="card-surface rounded-xl p-6 space-y-5 text-sm text-slate-300 leading-relaxed">
        <Section title="What we collect">
          • Account: email, username, referral chain.<br />
          • Transactions: deposits, withdrawals, bets, UPI / bank / USDT payout details when you save them.<br />
          • Device & session: IP address, browser user-agent, login time, presence pings.<br />
          • Activity: bets placed, wins, losses, total wagered, VIP tier, daily-bonus streak.
        </Section>
        <Section title="Why we collect it">
          • Operate your account, settle bets, credit referrals and process recharges / payouts.<br />
          • Detect fraud, multi-accounting, bot abuse and underage usage.<br />
          • Provide leaderboards, notifications and personalised promotions.<br />
          • Comply with applicable legal / tax obligations.
        </Section>
        <Section title="Sharing">
          We do not sell your data. We share it only with: (a) payment partners to credit your recharges,
          (b) regulatory authorities when legally compelled, (c) infrastructure providers (hosting / email)
          strictly to operate the service.
        </Section>
        <Section title="Security">
          We use industry-standard security practices. Payment channel credentials are encrypted at rest, and login attempts are rate-limited to block brute-force attacks.
          Admin access is IP-restricted and every privileged action is recorded in an immutable audit log.
        </Section>
        <Section title="Your rights">
          You can request a copy of your data or deletion of your account by contacting support.
          Note that some information must be retained for legal / accounting reasons even after deletion.
        </Section>
        <Section title="Cookies">
          We use first-party session cookies to keep you signed in. No third-party advertising trackers.
        </Section>
        <Section title="Children">
          The platform is strictly limited to users aged 18 years or older. Accounts found to belong
          to minors will be closed and funds forfeited.
        </Section>
        <Section title="Contact">
          For privacy-related queries write to <span className="text-yellow-300">privacy@coinclash.io</span>.
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-[0.25em] text-yellow-300 font-bold mb-2">{title}</div>
      <div>{children}</div>
    </div>
  );
}
