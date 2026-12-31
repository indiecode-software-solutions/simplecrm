import { useEffect } from 'react';
import { getCommercialChannel } from '../../lib/domainRouting';
import '../../styles/legal.css';

const CURRENT_YEAR = new Date().getFullYear();
const LAST_UPDATED = 'December 31, 2026';

const DOC_META = {
  terms: {
    path: '/terms',
    label: 'Terms of Service',
    title: 'Terms of Service'
  },
  privacy: {
    path: '/privacy',
    label: 'Privacy Policy',
    title: 'Privacy Policy'
  },
  refunds: {
    path: '/refunds',
    label: 'Cancellation & Refunds',
    title: 'Cancellation & Refund Policy'
  }
};

export default function LegalView({ docType = 'terms', onNavigate, onGoToHome }) {
  const channel = getCommercialChannel();
  const activeKey = DOC_META[docType] ? docType : 'terms';
  const activeDoc = DOC_META[activeKey];

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.title = `${activeDoc.title} — simplecrm`;
  }, [activeDoc.title]);

  const handleLinkClick = (e, path) => {
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    ) {
      return;
    }
    if (onNavigate) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  const handleHomeClick = (e) => {
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    ) {
      return;
    }
    if (onGoToHome) {
      e.preventDefault();
      onGoToHome();
    }
  };

  return (
    <div className="legal-page">
      <header className="legal-header">
        <div className="legal-header-inner">
          <a href="/" className="legal-brand" onClick={handleHomeClick}>
            simplecrm
          </a>

          <nav className="legal-nav" aria-label="Legal Documents">
            {Object.entries(DOC_META).map(([key, meta]) => (
              <a
                key={key}
                href={meta.path}
                className={`legal-nav-link${key === activeKey ? ' active' : ''}`}
                aria-current={key === activeKey ? 'page' : undefined}
                onClick={(e) => handleLinkClick(e, meta.path)}
              >
                {meta.label}
              </a>
            ))}
          </nav>

          <a href="/" className="legal-home-btn" onClick={handleHomeClick}>
            Back to Home
          </a>
        </div>
      </header>

      <main className="legal-main">
        <article className="legal-card">
          <div className="legal-doc-header">
            <h1 className="legal-title">{activeDoc.title}</h1>
            <p className="legal-meta">
              Last updated: {LAST_UPDATED} &bull; Operated by {channel.brandBy}
            </p>
          </div>

          {activeKey === 'terms' && (
            <div className="legal-content">
              <p>
                These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of the{' '}
                <strong>simplecrm</strong> web platform, mobile application, and related services
                (&ldquo;Service&rdquo;), operated by <strong>{channel.brandBy}</strong>{' '}
                (&ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;). By creating a workspace,
                starting a free trial, or accessing the Service, you agree to be bound by these Terms.
              </p>

              <h2>1. Acceptance of Terms &amp; Eligibility</h2>
              <p>
                You represent that you are at least 18 years old and authorized to bind the company
                or organization on whose behalf you register. If you are agreeing on behalf of an
                organization, &ldquo;you&rdquo; refers to that organization and its authorized users.
              </p>

              <h2>2. Account &amp; Workspace Ownership</h2>
              <p>
                You are responsible for maintaining the confidentiality of your account credentials
                and for all activity occurring under your workspace. Workspace administrators control
                team member access, role permissions, connected integrations, and billing settings.
              </p>

              <h2>3. 14-Day Free Trial</h2>
              <p>
                New workspaces may begin with a 14-day free trial at ₹0 upfront cost and no credit
                card required. At the end of the trial period, workspace access transitions to paid
                billing only if an administrator activates a subscription mandate.
              </p>

              <h2>4. Subscription Pricing &amp; Automatic Billing</h2>
              <ul>
                <li>
                  <strong>Flat Per-Seat Pricing:</strong> After your trial, simplecrm is billed at
                  ₹999 per active seat per month (unless a custom enterprise rate is agreed in
                  writing).
                </li>
                <li>
                  <strong>Recurring Mandate (Autopay):</strong> When you activate a subscription via
                  Razorpay (UPI Autopay, Credit/Debit Card, or eMandate), you authorize recurring
                  charges for your active seat count on each renewal date, subject to RBI e-mandate
                  guidelines, pre-debit notifications, and the maximum mandate limit approved during
                  authorization.
                </li>
                <li>
                  <strong>Dynamic Seat Changes:</strong> Adding or removing team members updates
                  your active seat count, and your next renewal amount adjusts automatically to
                  match your active seats.
                </li>
              </ul>

              <h2>5. Acceptable Use</h2>
              <p>
                You agree not to use the Service to send unsolicited spam, misleading
                communications, or unlawful messages through WhatsApp Cloud API, Meta integrations,
                email, or any connected channel. You must comply with all applicable anti-spam,
                telecommunications, and data protection laws when contacting leads stored in your
                workspace.
              </p>

              <h2>6. Third-Party Integrations</h2>
              <p>
                simplecrm integrates with third-party platforms including Meta Lead Ads, WhatsApp
                Cloud API, Razorpay, Google Calendar, and email/SMTP providers. Your use of those
                integrations is also subject to each third party&apos;s own terms and policies. We
                are not responsible for outages or policy changes initiated by third-party services.
              </p>

              <h2>7. Intellectual Property &amp; Confidentiality</h2>
              <p>
                We retain all rights, title, and interest in the simplecrm software, design, and
                branding. You retain full ownership of all leads, contacts, notes, pipelines, and
                business data uploaded to or captured within your workspace.
              </p>

              <h2>8. Service Availability &amp; Limitation of Liability</h2>
              <p>
                We strive to keep the Service reliable and available at all times, though
                scheduled maintenance or unforeseen events may cause brief interruptions. To the
                maximum extent permitted by law, {channel.brandBy}&apos;s total liability under
                these Terms shall not exceed the fees paid by you in the three (3) months preceding
                the claim.
              </p>

              <h2>9. Governing Law</h2>
              <p>
                These Terms are governed by the laws of India, without regard to conflict-of-law
                principles. Any disputes arising out of these Terms shall be subject to the
                exclusive jurisdiction of the competent courts in India.
              </p>

              <h2>10. Contact Us</h2>
              <p>
                If you have questions about these Terms of Service, contact us at{' '}
                <a href={`mailto:${channel.supportEmail}`}>{channel.supportEmail}</a>.
              </p>
            </div>
          )}

          {activeKey === 'privacy' && (
            <div className="legal-content">
              <p>
                This Privacy Policy applies to the <strong>simplecrm</strong> web platform and
                mobile application (&ldquo;App&rdquo;, &ldquo;Service&rdquo;), owned and operated
                by <strong>{channel.brandBy}</strong> (&ldquo;we&rdquo;, &ldquo;us&rdquo;, or
                &ldquo;our&rdquo;). We are committed to protecting your personal information and
                your right to privacy.
              </p>

              <h2>1. Overview of the Service</h2>
              <p>
                simplecrm is a customer relationship management and lead management platform
                designed for businesses to organize, track, and follow up with sales leads gathered
                from authorized marketing channels, website forms, and messaging integrations.
              </p>

              <h2>2. Information We Collect</h2>
              <p>We collect information in the following categories:</p>
              <ul>
                <li>
                  <strong>Account &amp; Trial Information:</strong> When you enroll in a trial or
                  log in, we collect your name, work email address, phone number, company/workspace
                  name, and authentication credentials.
                </li>
                <li>
                  <strong>CRM Lead &amp; Contact Information:</strong> Information about prospects
                  and leads that you or your integrated channels import into your workspace, such as
                  names, phone numbers, email addresses, campaign IDs, and custom form fields.
                </li>
                <li>
                  <strong>Device &amp; App Diagnostics:</strong> Device model, operating system
                  version, app version, IP address, and crash reports used to maintain security and
                  stability.
                </li>
              </ul>

              <h2>3. How We Use Your Information</h2>
              <p>We use collected data solely to deliver and improve our CRM services, including:</p>
              <ul>
                <li>Provisioning your workspace and delivering real-time lead ingestion.</li>
                <li>Sending follow-up reminders, task alerts, and push notifications.</li>
                <li>
                  Displaying Meta Ads account status, budget, and campaign insights inside your
                  dashboard.
                </li>
                <li>Processing subscription billing and enforcing multi-tenant access controls.</li>
                <li>Detecting, preventing, and resolving technical or security issues.</li>
              </ul>

              <h2>4. Third-Party Service Providers</h2>
              <p>
                simplecrm integrates with trusted third-party infrastructure partners that process
                data strictly on our behalf under confidentiality safeguards:
              </p>
              <ul>
                <li>
                  <strong>Supabase:</strong> Cloud database infrastructure for secure storage and
                  real-time synchronization.
                </li>
                <li>
                  <strong>Razorpay:</strong> PCI-DSS compliant payment processing and recurring
                  subscription mandates (we never store raw card numbers or UPI PINs).
                </li>
                <li>
                  <strong>Meta Platforms (Facebook &amp; Instagram Lead Ads):</strong> Retrieving
                  leads from your authorized Facebook Pages and Instant Lead Forms.
                </li>
                <li>
                  <strong>WhatsApp Cloud API:</strong> Enabling direct business messaging and
                  automated follow-ups.
                </li>
                <li>
                  <strong>Resend / SMTP Providers:</strong> Dispatching transactional emails,
                  workspace invitations, and billing notifications.
                </li>
              </ul>
              <div className="legal-highlight-box">
                <strong>Notice on Third-Party Data:</strong> We never sell, rent, or trade your
                personal data or your leads&apos; contact information to third parties or data
                brokers.
              </div>

              <h2>5. Data Storage, Security &amp; Retention</h2>
              <p>
                All data transmitted between the App and our servers is encrypted in transit using
                TLS/SSL. Database access is strictly isolated per tenant via Row Level Security
                (RLS) policies. We retain your personal information and CRM records for as long as
                your account remains active or as required to comply with legal and tax obligations.
              </p>

              <h2>6. Your Rights &amp; Data Deletion (DPDP Act)</h2>
              <p>
                In accordance with India&apos;s Digital Personal Data Protection (DPDP) Act and
                applicable privacy regulations, you have the right to access, correct, export, or
                permanently delete personal information associated with your account.
              </p>
              <div className="legal-contact-card">
                <strong>Data Protection / Support Team:</strong>
                <br />
                Email: <a href={`mailto:${channel.supportEmail}`}>{channel.supportEmail}</a>
                <br />
                Subject: <em>Data Deletion Request — simplecrm</em>
                <br />
                Response Time: Within 48 hours
              </div>

              <h2>7. Children&apos;s Privacy</h2>
              <p>
                Our Services are intended exclusively for business professionals and are not aimed
                at individuals under the age of 13. We do not knowingly collect personal data from
                children.
              </p>

              <h2>8. Changes to This Policy</h2>
              <p>
                We may update this Privacy Policy periodically. Updated versions will be posted on
                this page with a revised &ldquo;Last updated&rdquo; date.
              </p>

              <h2>9. Contact Us</h2>
              <p>
                If you have questions or concerns regarding this Privacy Policy, email us at{' '}
                <a href={`mailto:${channel.supportEmail}`}>{channel.supportEmail}</a>.
              </p>
            </div>
          )}

          {activeKey === 'refunds' && (
            <div className="legal-content">
              <p>
                This Cancellation &amp; Refund Policy applies to subscriptions for{' '}
                <strong>simplecrm</strong>, operated by <strong>{channel.brandBy}</strong>. We keep
                our billing straightforward with no lock-in contracts or hidden cancellation fees.
              </p>

              <h2>1. 14-Day Free Trial</h2>
              <p>
                Every new workspace starts with a 14-day free trial at ₹0 upfront cost and requires
                no credit card or payment mandate. If you choose not to continue after your trial
                ends, you will not be charged anything.
              </p>

              <h2>2. Subscription Cancellation</h2>
              <p>
                You may cancel your subscription or revoke your recurring Autopay mandate at any
                time directly from <strong>Settings &rarr; Billing &amp; Seats</strong> inside your
                workspace, through your bank/UPI app, or by emailing{' '}
                <a href={`mailto:${channel.supportEmail}`}>{channel.supportEmail}</a>.
              </p>
              <ul>
                <li>No further recurring charges will be initiated once cancelled.</li>
                <li>
                  Your workspace remains accessible through the end of the current paid billing
                  period.
                </li>
                <li>There are no lock-in periods or early termination penalties.</li>
              </ul>

              <h2>3. Seat Changes &amp; Billing Adjustments</h2>
              <p>
                When you remove team members from your workspace, your active seat count decreases
                and your next renewal charge is automatically adjusted downward to reflect the
                remaining seats. Because subscription billing is month-to-month, partial-month
                prorated refunds are not issued for seats removed mid-cycle.
              </p>

              <h2>4. Duplicate or Erroneous Charges</h2>
              <p>
                If you experience a duplicate payment, technical billing error, or unauthorized
                charge, please notify us within 7 days of the transaction date at{' '}
                <a href={`mailto:${channel.supportEmail}`}>{channel.supportEmail}</a> with your
                workspace name and payment reference ID.
              </p>
              <div className="legal-highlight-box">
                <strong>Refund Processing Timeline:</strong> Once verified, approved refunds are
                issued via Razorpay directly to your original payment method within{' '}
                <strong>5&ndash;7 business days</strong>.
              </div>

              <h2>5. Contact Billing Support</h2>
              <div className="legal-contact-card">
                <strong>Billing &amp; Accounts Team:</strong>
                <br />
                Email: <a href={`mailto:${channel.supportEmail}`}>{channel.supportEmail}</a>
                <br />
                Subject: <em>Billing / Refund Inquiry — simplecrm</em>
                <br />
                Response Time: Within 1 business day
              </div>
            </div>
          )}
        </article>
      </main>

      <footer className="legal-footer">
        <div className="legal-footer-inner">
          <span className="legal-footer-copy">
            &copy; {CURRENT_YEAR} simplecrm by {channel.brandBy}. All rights reserved.
          </span>
          <div className="legal-footer-links">
            <a href="/terms" onClick={(e) => handleLinkClick(e, '/terms')}>
              Terms of Service
            </a>
            <a href="/privacy" onClick={(e) => handleLinkClick(e, '/privacy')}>
              Privacy Policy
            </a>
            <a href="/refunds" onClick={(e) => handleLinkClick(e, '/refunds')}>
              Cancellation &amp; Refunds
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
