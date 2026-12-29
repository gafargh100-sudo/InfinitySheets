import type { ReactNode } from "react";

type PremiumScreenProps = {
  active: boolean;
  loading: boolean;
  accountEmail: string;
  onSignIn: () => void;
  onRefresh: () => void;
};

const features: Array<{ title: string; description: string; status: "Available" | "In development" | "Planned" }> = [
  { title: "Advanced formula pack", description: "Deeper statistical and analytical calculations, including COUNT, variance, standard deviation, ranking and aggregation functions.", status: "Available" },
  { title: "Advanced data analysis", description: "Richer data summaries, analysis workflows and decision-ready insights from your workbooks.", status: "In development" },
  { title: "Expanded document tools", description: "Premium document production, reusable layouts and advanced export workflows.", status: "Planned" },
  { title: "Enhanced file workspace", description: "Larger workspace capabilities, improved organisation and premium file workflows.", status: "Planned" },
  { title: "Cloud workspace and sync", description: "Access and keep your work in sync across signed-in devices.", status: "Planned" },
  { title: "Collaboration", description: "Share workspaces and collaborate with other people using controlled access.", status: "Planned" },
];

export default function PremiumScreen({ active, loading, accountEmail, onSignIn, onRefresh }: PremiumScreenProps) {
  return (
    <section className="premium-page">
      <div className="premium-hero">
        <div>
          <span className="eyebrow">INFINITY SHEETS · SUBSCRIPTION</span>
          <h1>ULTRA <span>PLUS</span></h1>
          <p>More capability for serious work. Your Free workspace remains available whether or not you subscribe.</p>
        </div>
        <div className="premium-status">
          <span className={active ? "premium-status-dot premium-status-active" : "premium-status-dot"} />
          <strong>{loading ? "Checking access…" : active ? "Subscription active" : "Free plan"}</strong>
          <small>{accountEmail || "Sign in to connect your account"}</small>
        </div>
      </div>
      <div className="premium-section-heading">
        <div><h2>Premium workspace features</h2><p>Feature availability is controlled by your verified subscription.</p></div>
        <button className="toolbar-button" onClick={onRefresh} disabled={loading}>Refresh access</button>
      </div>
      <div className="premium-feature-grid">
        {features.map((feature) => (
          <article className="premium-feature-card" key={feature.title}>
            <div className="premium-feature-top"><span className="premium-feature-symbol">∞</span><span className={feature.status === "Available" ? "premium-feature-state premium-feature-ready" : "premium-feature-state"}>{feature.status}</span></div>
            <h3>{feature.title}</h3><p>{feature.description}</p>
            {feature.status === "Available" && active ? <span className="premium-feature-access">Included in your subscription</span> : feature.status === "Available" ? <span className="premium-feature-access">Locked · ULTRA PLUS required</span> : <span className="premium-feature-access">Part of the ULTRA PLUS roadmap</span>}
          </article>
        ))}
      </div>
      <div className="premium-footer-panel">
        <div><strong>{active ? "Your ULTRA PLUS access is verified." : "Unlock the ULTRA PLUS workspace."}</strong><p>{active ? "Advanced formula functions are enabled in Sheets. Other premium capabilities will appear here as they are completed." : "Subscription activation is not available until secure account and payment services are connected. No payment or access is simulated."}</p></div>
        {!active && <button className="toolbar-button primary-button" onClick={onSignIn}>{accountEmail ? "Check subscription" : "Sign in or create account"}</button>}
      </div>
      <p className="premium-free-note">Free access stays intact: your existing spreadsheets, documents, notes and basic file tools are not removed when you are not subscribed.</p>
    </section>
  );
}
