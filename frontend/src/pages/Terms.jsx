import { Link } from "react-router-dom";
import { ArrowLeft, FileText, AlertTriangle } from "lucide-react";

export default function Terms() {
  return (
    <div className="max-w-3xl mx-auto pb-12" data-testid="terms-page">
      <Link to="/account" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-yellow-300 mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </Link>
      <div className="mb-6">
        <span className="text-xs uppercase tracking-[0.25em] text-yellow-400 font-bold font-mono">// legal</span>
        <h1 className="font-heading text-3xl sm:text-4xl font-black mt-2 inline-flex items-center gap-3">
          <FileText className="w-7 h-7 text-yellow-300" /> Terms &amp; conditions
        </h1>
        <div className="text-slate-500 text-xs mt-1">Effective: Feb 2026 · v1.1</div>
      </div>

      <div className="card-surface rounded-2xl p-5 mb-5 border border-red-500/30 bg-red-500/5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-300 mt-0.5 shrink-0" />
          <div>
            <div className="font-heading font-bold text-red-200">Strictly 18+ only</div>
            <div className="text-xs text-red-200/80 mt-1">
              CoinClash is intended exclusively for adults aged 18 years or older.
              By accessing this platform you confirm that you meet the legal age for online wagering
              in your jurisdiction and that such activity is not prohibited in your country, state or region.
              Underage use is strictly forbidden and may result in permanent account suspension.
            </div>
          </div>
        </div>
      </div>

      <div className="card-surface rounded-2xl p-6 space-y-5 text-sm text-slate-300 leading-relaxed">
        <Section title="1. Acceptance of terms">
          By creating an account, depositing funds, or placing any bet on CoinClash you accept these
          terms in full. If you do not agree with any clause, please discontinue use immediately.
        </Section>
        <Section title="2. Eligibility">
          You must be at least <b>18 years old</b> and legally permitted to participate in skill or chance
          based wagering in your jurisdiction. You are solely responsible for ensuring local compliance.
          We reserve the right to verify your age and identity at any time.
        </Section>
        <Section title="3. Account">
          You agree to provide accurate registration details and to keep your password confidential.
          Only one account per person is allowed. Sharing accounts, bot use, multi-accounting or any
          form of collusion will result in forfeiture of balance and permanent ban.
        </Section>
        <Section title="4. Deposits & withdrawals">
          • Minimum / maximum recharge limits are visible on each payment channel.<br />
          • USDT withdrawals are available only after at least one USDT recharge has been approved.<br />
          • Approval can take up to 24 working hours. Manual UPI / bank methods are reviewed by our team.<br />
          • You may withdraw to UPI, Indian bank account, or TRC-20 USDT address — provided you have linked the relevant payout method under "Bank card".
        </Section>
        <Section title="5. Game outcomes & RTP">
          All games operate under a configurable Return To Player (RTP) percentage and provably-fair
          mechanism described on the "How to play" page. Outcomes are final once a round settles.
          We make no guarantee of profit. Past results do not influence future outcomes.
        </Section>
        <Section title="6. Bonuses & promotions">
          Welcome bonuses, daily login rewards, referral commissions and tier rewards are subject to
          wagering or qualification conditions described on the relevant promotion. We reserve the
          right to revoke unused bonuses or modify promotion terms at any time.
        </Section>
        <Section title="7. Responsible play">
          Wagering can be addictive. Play only with money you can afford to lose. If you feel that
          gaming is affecting your life, please seek help or contact our support to self-restrict
          your account.
        </Section>
        <Section title="8. Limitation of liability">
          To the maximum extent permitted by law, CoinClash and its operators shall not be liable
          for indirect, incidental or consequential damages arising from your use of the platform.
        </Section>
        <Section title="9. Changes to these terms">
          We may update these terms from time to time. Continued use after a change constitutes
          acceptance of the revised terms.
        </Section>
        <Section title="10. Contact">
          For any concerns reach us via the Support row in your account, or email
          <span className="text-yellow-300"> support@coinclash.io</span>.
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
