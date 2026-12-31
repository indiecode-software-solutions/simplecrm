import { useState, useRef, useEffect } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Lock,
  Headphones,
  Users,
  Copy,
  Check,
  ArrowRight,
  AlertCircle
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { parseEdgeFunctionResult } from '../../lib/billing';
import { getCommercialChannel } from '../../lib/domainRouting';
import { useSpotlightSurface } from '../../hooks/useKineticMotion';
import {
  trackStartTrialClick,
  trackFormStart,
  trackCompleteRegistration,
  trackTrialActivated
} from '../../lib/metaPixel';
import '../../styles/kinetic-motion.css';
import '../../styles/pricing.css';

const CURRENT_YEAR = new Date().getFullYear();

export default function PricingView({ onGoToHome, onGoToLogin, onNavigate }) {
  const pageRef = useRef(null);
  const heroSubtitleRef = useRef(null);
  const ctaRef = useRef(null);
  const [showStickyHeader, setShowStickyHeader] = useState(false);
  const channel = getCommercialChannel();
  const [teamSize, setTeamSize] = useState(5);
  const [seatsInput, setSeatsInput] = useState('5');
  const [openFaq, setOpenFaq] = useState(0);

  useSpotlightSurface(ctaRef);

  useEffect(() => {
    const subtitleEl = heroSubtitleRef.current;
    if (!subtitleEl || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setShowStickyHeader(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
      },
      { threshold: 0 }
    );

    observer.observe(subtitleEl);
    return () => observer.disconnect();
  }, []);

  const scrollToTrialForm = () => {
    const el = document.getElementById('trial-form');
    if (!el) return;
    const fitsInViewport = el.getBoundingClientRect().height <= window.innerHeight - 84;
    el.scrollIntoView({ behavior: 'smooth', block: fitsInViewport ? 'end' : 'start' });
    const firstInput = el.querySelector('input');
    if (firstInput) {
      firstInput.focus({ preventScroll: true });
    }
  };

  // Detect URL hash on page load (e.g. /pricing#trial-form) and smoothly scroll after render
  useEffect(() => {
    const scrollToHashTarget = () => {
      if (typeof window === 'undefined' || !window.location.hash) return;
      const targetId = window.location.hash.replace(/^#/, '');
      if (!targetId) return;
      if (targetId === 'trial-form') {
        scrollToTrialForm();
        return;
      }
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };

    let rafId1 = 0;
    let rafId2 = 0;
    let timerId = 0;

    if (typeof window !== 'undefined' && window.location.hash) {
      rafId1 = window.requestAnimationFrame(() => {
        rafId2 = window.requestAnimationFrame(() => {
          timerId = window.setTimeout(scrollToHashTarget, 60);
        });
      });
    }

    window.addEventListener('hashchange', scrollToHashTarget);
    return () => {
      if (rafId1) window.cancelAnimationFrame(rafId1);
      if (rafId2) window.cancelAnimationFrame(rafId2);
      if (timerId) window.clearTimeout(timerId);
      window.removeEventListener('hashchange', scrollToHashTarget);
    };
  }, []);

  // Lead Form State
  const [leadFormData, setLeadFormData] = useState({
    name: '',
    companyName: '',
    workEmail: '',
    phone: ''
  });
  const [leadErrors, setLeadErrors] = useState({});
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [isSubmittingLead, setIsSubmittingLead] = useState(false);
  const [leadSubmitted, setLeadSubmitted] = useState(false);
  const [trialResult, setTrialResult] = useState(null);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const hasTrackedFormStartRef = useRef(false);

  const handleCopyTempPassword = async () => {
    const pwd = trialResult?.tempPassword;
    if (!pwd || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(pwd);
      setCopiedPassword(true);
      window.setTimeout(() => setCopiedPassword(false), 2000);
    } catch {}
  };

  const handleFormStart = (e) => {
    if (hasTrackedFormStartRef.current) return;
    const tag = e?.target?.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
    hasTrackedFormStartRef.current = true;
    trackFormStart({
      form: 'trial_enrollment',
      field: e.target.name || e.target.placeholder || e.target.type || 'input'
    });
  };

  const validateEmail = (email) => {
    const trimmed = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(trimmed);
  };

  const isTrialFormReady =
    leadFormData.name.trim().length > 0 &&
    validateEmail(leadFormData.workEmail) &&
    leadFormData.phone.trim().length >= 8 &&
    leadFormData.companyName.trim().length > 0 &&
    acceptedTerms;

  const handleLeadSubmit = async (e) => {
    e.preventDefault();
    const errors = {};

    if (!leadFormData.name.trim()) {
      errors.name = 'Please enter your name';
    }

    if (!leadFormData.workEmail.trim()) {
      errors.workEmail = 'Please enter your work email';
    } else if (!validateEmail(leadFormData.workEmail)) {
      errors.workEmail = 'Please enter a valid email address';
    }

    if (!leadFormData.phone.trim()) {
      errors.phone = 'Please enter your phone number';
    } else if (leadFormData.phone.trim().length < 8) {
      errors.phone = 'Please enter a valid phone number';
    }

    if (!leadFormData.companyName.trim()) {
      errors.companyName = 'Please enter your company or workspace name';
    }

    if (!acceptedTerms) {
      errors.terms = 'Please agree to the Terms of Service and Privacy Policy to continue';
    }

    if (Object.keys(errors).length > 0) {
      setLeadErrors(errors);
      return;
    }

    setLeadErrors({});
    setIsSubmittingLead(true);

    try {
      const normalizedEmail = leadFormData.workEmail.trim().toLowerCase();
      const loginUrl =
        typeof window !== 'undefined' && window.location?.origin
          ? `${window.location.origin}/login`
          : 'https://simplecrm.capoasis.com/login';

      // Capture UTM parameters from URL for ad attribution
      const utmObj = {};
      try {
        if (typeof window !== 'undefined' && window.location?.search) {
          const searchParams = new URLSearchParams(window.location.search);
          ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach((k) => {
            const val = searchParams.get(k);
            if (val) utmObj[k] = val;
          });
        }
      } catch {}

      const { data, error } = await supabase.functions.invoke('enroll-trial', {
        body: {
          name: leadFormData.name.trim(),
          companyName: leadFormData.companyName.trim(),
          workEmail: normalizedEmail,
          phone: leadFormData.phone.trim(),
          requestedSeats: teamSize > 25 ? 26 : Math.max(1, teamSize || 5),
          requestedEnterprise: teamSize > 25,
          loginUrl,
          partnerKey: channel.key,
          utmParams: Object.keys(utmObj).length > 0 ? utmObj : undefined
        }
      });

      const result = await parseEdgeFunctionResult(data, error);
      if (!result?.success) {
        if (result?.code === 'EMAIL_EXISTS') {
          setLeadErrors({
            workEmail: result.error || 'An account with this work email already exists.',
            form: result.error || 'An account with this work email already exists. Please sign in instead.',
            existingEmail: normalizedEmail
          });
        } else {
          setLeadErrors({
            form: result?.error || 'Could not start your trial right now. Please try again.'
          });
        }
        return;
      }

      // Fire Meta Pixel conversion events
      const requestedSeatsFinal = teamSize > 25 ? 26 : Math.max(1, teamSize || 5);
      trackCompleteRegistration({
        content_name: '14-Day Free Trial',
        requested_seats: requestedSeatsFinal,
        is_enterprise: teamSize > 25,
        currency: 'INR',
        value: 0
      });

      if (result.provisioned) {
        trackTrialActivated({
          content_name: '14-Day Free Trial Workspace',
          company_name: result.company?.name || leadFormData.companyName.trim() || undefined,
          seat_limit: result.company?.seat_limit || requestedSeatsFinal,
          currency: 'INR',
          value: 0
        });
      }

      setTrialResult({
        provisioned: Boolean(result.provisioned),
        company: result.company || null,
        adminEmail: result.adminEmail || normalizedEmail,
        emailSent: Boolean(result.emailSent),
        tempPassword: result.tempPassword || null
      });
      setLeadSubmitted(true);
    } catch (err) {
      setLeadErrors({
        form: err?.message || 'Network error while provisioning your trial. Please try again.'
      });
    } finally {
      setIsSubmittingLead(false);
    }
  };

  const pricePerUser = 999;
  const traditionalAvgPrice = 2200;
  const monthlyTotal = teamSize * pricePerUser;
  const traditionalMonthlyTotal = teamSize * traditionalAvgPrice;
  const monthlySavings = traditionalMonthlyTotal - monthlyTotal;

  const comparisonData = [
    {
      feature: 'Monthly price per seat',
      traditional: '₹1,200 – ₹3,500 / seat',
      traditionalNote: '+ tier add-ons & lock-in',
      teamstuff: '₹999 / seat',
      teamstuffNote: 'Flat rate · Add seats anytime',
      highlight: true
    },
    {
      feature: 'Setup & Onboarding Fees',
      traditional: '₹25,000 – ₹1,00,000',
      traditionalNote: 'Mandatory implementation charges',
      teamstuff: '₹0 Free',
      teamstuffNote: 'Zero setup fee',
      highlight: false
    },
    {
      feature: 'Meta Lead Ads & Instant Ingestion',
      traditional: 'Zapier / Make ($30–$80/mo)',
      traditionalNote: '15-minute polling delays',
      teamstuff: 'Included',
      teamstuffNote: 'Direct server webhook · 12ms',
      highlight: false
    },
    {
      feature: 'WhatsApp Cloud API Automated Intro',
      traditional: '3rd Party Add-on ($50–$150/mo)',
      traditionalNote: 'Third-party middleware cost',
      teamstuff: 'Included',
      teamstuffNote: 'Official Meta Cloud API triggers',
      highlight: false
    },
    {
      feature: 'Visual Kanban Pipelines & Deal Tracking',
      traditional: 'Paywalled by tier',
      traditionalNote: 'Seat tier limitations',
      teamstuff: 'Included',
      teamstuffNote: 'Unlimited pipelines & stages',
      highlight: false
    },
    {
      feature: 'B2B Lead Discovery & Scraper',
      traditional: 'Apollo / ZoomInfo ($99/mo)',
      traditionalNote: 'Expensive external data tool',
      teamstuff: 'Included',
      teamstuffNote: 'Integrated Google Places scraper',
      highlight: false
    },
    {
      feature: 'Android Native Mobile App',
      traditional: 'Slow, clunky web wrapper',
      traditionalNote: 'Delayed mobile notifications',
      teamstuff: 'Included',
      teamstuffNote: 'Instant push & 1-tap dialer',
      highlight: false
    },
    {
      feature: 'Meta CAPI (Conversions API) Auto-Sync',
      traditional: 'Enterprise Tier only',
      traditionalNote: 'Requires manual offline CSV uploads',
      teamstuff: 'Included',
      teamstuffNote: 'Real-time Closed Won sync',
      highlight: false
    },
    {
      feature: 'Contracts & Commitment',
      traditional: '1 to 3 Year Lock-in',
      traditionalNote: 'Strict early termination fees',
      teamstuff: 'Monthly, Cancel Anytime',
      teamstuffNote: '14-day free trial · Zero lock-in',
      highlight: false
    }
  ];

  const faqs = [
    {
      q: 'Are there any setup fees or hidden charges?',
      a: 'No. After your 14-day free trial, pricing is strictly ₹999 per active sales seat per month. There are zero onboarding fees, module unlock charges, or surprise extras. You can easily add more seats as your team expands at the same flat ₹999 rate.'
    },
    {
      q: 'Are Meta Ads and WhatsApp Cloud API included?',
      a: 'Yes! Direct server-level Meta webhook capture and official WhatsApp Cloud API triggers are completely built-in, saving you from expensive Zapier, Make, or third-party BSP subscriptions.'
    },
    {
      q: 'How does billing work when we add sales seats later?',
      a: 'Once your workspace is live, you can add or purchase more seats anytime as your team grows at the same flat ₹999/month per seat rate.'
    },
    {
      q: 'How does the 14-day free trial work?',
      a: 'Your team can start a 14-day free trial of simplecrm with zero upfront cost and no credit card required. Enter your details and expected seat count below to enroll — our team will get your workspace started and follow up with you at the end of your trial.'
    },
    {
      q: 'What payment methods are supported after the trial?',
      a: 'When you choose to continue after the 14-day free trial, we support UPI, Net Banking, Debit/Credit cards via Razorpay, and GST invoice billing.'
    }
  ];

  return (
    <div ref={pageRef} className="pricing-page-root">
      <header
        className={`pricing-sticky-header${showStickyHeader ? ' visible' : ''}`}
        aria-hidden={!showStickyHeader}
      >
        <div className="pricing-sticky-header-inner">
          <a
            href="/"
            className="pricing-brand-link"
            tabIndex={showStickyHeader ? 0 : -1}
            onClick={(e) => {
              e.preventDefault();
              onGoToHome();
            }}
          >
            <span className="pricing-brand-text">simplecrm</span>
          </a>

          <div className="pricing-sticky-actions">
            <button
              type="button"
              className="pricing-btn-home"
              tabIndex={showStickyHeader ? 0 : -1}
              onClick={onGoToHome}
            >
              Home
            </button>
            <button
              type="button"
              className="pricing-sticky-cta-btn"
              tabIndex={showStickyHeader ? 0 : -1}
              onClick={() => {
                trackStartTrialClick({ source: 'pricing_sticky_header' });
                scrollToTrialForm();
              }}
            >
              Start Free Trial
            </button>
          </div>
        </div>
      </header>

      {/* Outer Clean Container Frame */}
      <div className="pricing-outer-frame">
        {/* Main Hero Container */}
        <div className="pricing-main-hero">
          {/* Header */}
          <header className="pricing-header">
            <a
              href="/"
              className="pricing-brand-link"
              onClick={(e) => {
                e.preventDefault();
                onGoToHome();
              }}
            >
              <span className="pricing-brand-text">simplecrm</span>
            </a>

            <div className="pricing-header-actions">
              <button
                type="button"
                className="pricing-btn-signin"
                onClick={onGoToLogin}
              >
                Sign In
              </button>
              <button
                type="button"
                className="pricing-btn-home"
                onClick={onGoToHome}
              >
                <span className="pricing-btn-home-prefix">Back to{'\u00A0'}</span>Home
              </button>
            </div>
          </header>

          {/* Hero Content & Pricing Headline */}
          <div className="pricing-hero-content">
            <h1 className="pricing-hero-h1">
              One flat price. Every module included.
            </h1>

            <p ref={heroSubtitleRef} className="pricing-hero-subtitle">
              <span className="pricing-subtitle-desktop">
                Start with a 14-day free trial and zero upfront cost. After your trial, pay flat{' '}
                <span className="pricing-highlight-price">
                  ₹999 per seat
                  <svg
                    viewBox="0 0 160 14"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="pricing-svg-underline"
                  >
                    <path
                      pathLength="1"
                      d="M3 8.5C38 3.5 118 2 157 9.5C132 12.5 75 13 42 11"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="pricing-svg-path"
                    />
                  </svg>
                </span>{' '}
                per month — add more seats anytime at the same flat rate.
              </span>
              <span className="pricing-subtitle-mobile">
                14-day free trial, then{' '}
                <span className="pricing-highlight-price">
                  ₹999/seat
                  <svg
                    viewBox="0 0 160 14"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="pricing-svg-underline"
                  >
                    <path
                      pathLength="1"
                      d="M3 8.5C38 3.5 118 2 157 9.5C132 12.5 75 13 42 11"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="pricing-svg-path"
                    />
                  </svg>
                </span>{' '}
                per month.
              </span>
            </p>

            {/* Comparison & Calculator Table */}
            <div className="pricing-table-wrapper">
              <div className="pricing-table-card">
                <div className="pricing-table-scroll">
                  <table className="pricing-table">
                    <thead>
                      <tr>
                        <th style={{ width: '36%' }}>Capabilities</th>
                        <th style={{ width: '30%' }}>Traditional CRMs</th>
                        <th className="th-teamstuff">simplecrm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparisonData.map((row, idx) => (
                        <tr
                          key={idx}
                          className={row.highlight ? 'row-highlight' : ''}
                        >
                          <td>
                            <span className={`pricing-feature-name ${row.highlight ? 'highlight' : ''}`}>
                              {row.feature}
                            </span>
                          </td>
                          <td>
                            <p className="pricing-trad-val">{row.traditional}</p>
                            <p className="pricing-trad-note">{row.traditionalNote}</p>
                          </td>
                          <td className="pricing-td-teamstuff">
                            <div className="pricing-teamstuff-val-box">
                              <CheckCircle2 size={16} color="#18181B" />
                              <span className="pricing-teamstuff-val">{row.teamstuff}</span>
                            </div>
                            <p className="pricing-teamstuff-note">
                              {row.teamstuffNote}
                            </p>
                          </td>
                        </tr>
                      ))}

                      {/* Seats Calculator Row */}
                      <tr className="pricing-calculator-row">
                        {/* Col 1: Slider */}
                        <td>
                          <div className="pricing-calc-label-box">
                            <Users size={17} color="#18181B" />
                            <span>Calculate For Your Team</span>
                          </div>
                          <div className="pricing-calc-slider-box">
                            <div className="pricing-calc-count-header">
                              <span>Seats:</span>
                              <span className="pricing-calc-count-val">
                                {teamSize > 25 ? '25+ seats' : `${teamSize} seats`}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={1}
                              max={26}
                              step={1}
                              value={teamSize}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setTeamSize(val);
                                setSeatsInput(val > 25 ? 'Enterprise (25+ seats)' : String(val));
                              }}
                              className="pricing-range-slider"
                              aria-label="Select Number of Seats"
                            />
                          </div>
                        </td>

                        {/* Col 2: Traditional Cost */}
                        <td>
                          {teamSize > 25 ? (
                            <>
                              <p className="pricing-trad-total-val" style={{ textDecoration: 'none', color: '#09090B' }}>
                                Custom Enterprise
                              </p>
                              <p className="pricing-trad-note">High setup &amp; annual lock-in</p>
                            </>
                          ) : (
                            <>
                              <p className="pricing-trad-total-val">
                                ₹{traditionalMonthlyTotal.toLocaleString('en-IN')} / mo
                              </p>
                              <p className="pricing-trad-note">+ mandatory setup fees</p>
                            </>
                          )}
                        </td>

                        {/* Col 3: simplecrm Real-Time Total */}
                        <td className="pricing-td-teamstuff">
                          {teamSize > 25 ? (
                            <div className="pricing-enterprise-cta-box">
                              <button
                                type="button"
                                className="pricing-contact-sales-btn"
                                onClick={() => {
                                  trackStartTrialClick({ source: 'pricing_enterprise_cta' });
                                  scrollToTrialForm();
                                }}
                              >
                                Request Enterprise Trial &rarr;
                              </button>
                              <p className="pricing-total-savings">
                                Volume pricing &amp; 14-day pilot onboarding
                              </p>
                            </div>
                          ) : (
                            <>
                              <div className="pricing-total-box">
                                <span key={monthlyTotal} className="pricing-total-price pricing-price-pop">
                                  ₹{monthlyTotal.toLocaleString('en-IN')}
                                </span>
                                <span className="pricing-total-period">/ month</span>
                              </div>
                              <p className="pricing-total-savings">
                                Save ~₹{monthlySavings.toLocaleString('en-IN')}/mo • All modules
                              </p>
                            </>
                          )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Standalone Lead Form Section */}
              <div id="trial-form" className="pricing-lead-form-card">
                <div className="pricing-lead-form-wrap">
                  {leadSubmitted ? (
                    <div className="pricing-lead-success-card">
                      <div className="pricing-lead-success-icon">
                        <CheckCircle2 size={20} strokeWidth={2} />
                      </div>
                      <h4 className="pricing-lead-success-title">
                        {trialResult?.provisioned
                          ? `${trialResult.company?.name || 'Your workspace'} is ready`
                          : teamSize > 25
                          ? 'Enterprise trial request received'
                          : '14-day trial request received'}
                      </h4>
                      <p className="pricing-lead-success-desc">
                        {trialResult?.provisioned ? (
                          trialResult.emailSent ? (
                            <>
                              Your workspace has been created. We sent your temporary sign-in password to{' '}
                              <span className="pricing-lead-email-highlight">{trialResult.adminEmail}</span>.
                            </>
                          ) : (
                            <>
                              Your workspace is ready for{' '}
                              <span className="pricing-lead-email-highlight">{trialResult.adminEmail}</span>.
                            </>
                          )
                        ) : (
                          <>
                            We&apos;ll reach out to{' '}
                            <span className="pricing-lead-email-highlight">{leadFormData.workEmail}</span>{' '}
                            shortly to activate your {teamSize > 25 ? '25+ seat' : `${teamSize}-seat`} trial.
                          </>
                        )}
                      </p>

                      {trialResult?.provisioned && (
                        <div className="pricing-success-meta">
                          <span className="pricing-success-pill">14-day free trial</span>
                          <span className="pricing-success-pill">
                            {trialResult.company?.seat_limit || teamSize} seats
                          </span>
                          <span className="pricing-success-pill">₹0 upfront</span>
                        </div>
                      )}

                      {trialResult?.provisioned && trialResult?.tempPassword && (
                        <div className="pricing-cred-card">
                          <div className="pricing-cred-header">Temporary Sign-In Details</div>
                          <div className="pricing-cred-row">
                            <span className="pricing-cred-key">Work Email</span>
                            <span className="pricing-cred-val">{trialResult.adminEmail}</span>
                          </div>
                          <div className="pricing-cred-row">
                            <span className="pricing-cred-key">Temporary Password</span>
                            <span className="pricing-cred-pwd-wrap">
                              <span className="pricing-cred-pwd">{trialResult.tempPassword}</span>
                              <button
                                type="button"
                                onClick={handleCopyTempPassword}
                                className="pricing-cred-copy-btn"
                              >
                                {copiedPassword ? <Check size={13} /> : <Copy size={13} />}
                                <span>{copiedPassword ? 'Copied' : 'Copy'}</span>
                              </button>
                            </span>
                          </div>
                          <p className="pricing-cred-note">
                            You&apos;ll set a permanent password on your first sign-in.
                          </p>
                        </div>
                      )}

                      {trialResult?.provisioned && typeof onGoToLogin === 'function' && (
                        <div className="pricing-success-actions">
                          <button
                            type="button"
                            onClick={() => onGoToLogin(trialResult.adminEmail)}
                            className="pricing-lead-submit-btn pricing-success-primary-btn"
                          >
                            <span>Sign In to Workspace</span>
                            <ArrowRight size={15} />
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleLeadSubmit} onInputCapture={handleFormStart}>
                      <div className="pricing-lead-header">
                        <h4 className="pricing-lead-title">
                          Start your 14-day free trial
                        </h4>
                        <span className="pricing-lead-subtitle">
                          Zero upfront cost • Instant workspace setup
                        </span>
                      </div>

                      {leadErrors.form && (
                        <div className="pricing-form-error-banner" role="alert">
                          <span className="pricing-form-error-content">
                            <AlertCircle size={15} className="pricing-form-error-icon" />
                            <span>{leadErrors.form}</span>
                          </span>
                          {leadErrors.existingEmail && typeof onGoToLogin === 'function' && (
                            <button
                              type="button"
                              onClick={() => onGoToLogin(leadErrors.existingEmail)}
                              className="pricing-form-error-action"
                            >
                              Sign in instead
                            </button>
                          )}
                        </div>
                      )}

                      <div className="pricing-lead-grid">
                        {/* Name */}
                        <div className="pricing-input-group">
                          <div className={`pricing-float-field${leadErrors.name ? ' error' : ''}`}>
                            <input
                              id="trial-name"
                              type="text"
                              name="name"
                              placeholder=" "
                              value={leadFormData.name}
                              onChange={(e) => {
                                setLeadFormData({ ...leadFormData, name: e.target.value });
                                if (leadErrors.name) setLeadErrors({ ...leadErrors, name: '' });
                              }}
                              className={`pricing-input-field${leadErrors.name ? ' error' : ''}`}
                            />
                            <label htmlFor="trial-name" className="pricing-float-label">
                              Your Name
                            </label>
                          </div>
                          {leadErrors.name && (
                            <p className="pricing-input-error-msg">{leadErrors.name}</p>
                          )}
                        </div>

                        {/* Work Email */}
                        <div className="pricing-input-group">
                          <div className={`pricing-float-field${leadErrors.workEmail ? ' error' : ''}`}>
                            <input
                              id="trial-email"
                              type="email"
                              name="email"
                              placeholder=" "
                              value={leadFormData.workEmail}
                              onChange={(e) => {
                                setLeadFormData({ ...leadFormData, workEmail: e.target.value });
                                if (leadErrors.workEmail) setLeadErrors({ ...leadErrors, workEmail: '' });
                              }}
                              className={`pricing-input-field${leadErrors.workEmail ? ' error' : ''}`}
                            />
                            <label htmlFor="trial-email" className="pricing-float-label">
                              Work Email
                            </label>
                          </div>
                          {leadErrors.workEmail && (
                            <p className="pricing-input-error-msg">{leadErrors.workEmail}</p>
                          )}
                        </div>

                        {/* Phone */}
                        <div className="pricing-input-group">
                          <div className={`pricing-float-field${leadErrors.phone ? ' error' : ''}`}>
                            <input
                              id="trial-phone"
                              type="tel"
                              name="phone"
                              placeholder=" "
                              value={leadFormData.phone}
                              onChange={(e) => {
                                setLeadFormData({ ...leadFormData, phone: e.target.value });
                                if (leadErrors.phone) setLeadErrors({ ...leadErrors, phone: '' });
                              }}
                              className={`pricing-input-field${leadErrors.phone ? ' error' : ''}`}
                            />
                            <label htmlFor="trial-phone" className="pricing-float-label">
                              Phone Number
                            </label>
                          </div>
                          {leadErrors.phone && (
                            <p className="pricing-input-error-msg">{leadErrors.phone}</p>
                          )}
                        </div>

                        {/* Team Size (Seats) */}
                        <div className="pricing-input-group">
                          <div className={`pricing-float-field${seatsInput !== '' ? ' has-value' : ''}`}>
                            <div className="pricing-team-size-wrap">
                              <input
                                id="trial-seats"
                                type="text"
                                name="seats"
                                placeholder=" "
                                value={seatsInput}
                                onFocus={(e) => {
                                  if (seatsInput.includes('Enterprise') || seatsInput.includes('25+')) {
                                    e.target.select();
                                  }
                                }}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  // Allow user to backspace and clear the field freely
                                  if (raw === '') {
                                    setSeatsInput('');
                                    return;
                                  }

                                  if (raw.toLowerCase().includes('ent') || raw.includes('25+')) {
                                    setSeatsInput('Enterprise (25+ seats)');
                                    setTeamSize(26);
                                    return;
                                  }

                                  const numeric = raw.replace(/[^0-9]/g, '');
                                  if (numeric === '') {
                                    setSeatsInput('');
                                    return;
                                  }

                                  const val = parseInt(numeric, 10);
                                  if (val > 25) {
                                    setSeatsInput('Enterprise (25+ seats)');
                                    setTeamSize(26);
                                  } else {
                                    setSeatsInput(String(val));
                                    setTeamSize(val);
                                  }
                                }}
                                onBlur={() => {
                                  if (!seatsInput || seatsInput.trim() === '') {
                                    const fallback = teamSize && teamSize >= 1 ? teamSize : 5;
                                    setSeatsInput(fallback > 25 ? 'Enterprise (25+ seats)' : String(fallback));
                                    setTeamSize(fallback);
                                  } else {
                                    const numeric = seatsInput.replace(/[^0-9]/g, '');
                                    const val = parseInt(numeric, 10);
                                    if (isNaN(val) || val < 1) {
                                      setSeatsInput('1');
                                      setTeamSize(1);
                                    } else if (val > 25) {
                                      setSeatsInput('Enterprise (25+ seats)');
                                      setTeamSize(26);
                                    } else {
                                      setSeatsInput(String(val));
                                      setTeamSize(val);
                                    }
                                  }
                                }}
                                className="pricing-team-size-input"
                              />
                              {seatsInput !== '' && !seatsInput.includes('Enterprise') && (
                                <span className="pricing-team-size-suffix">
                                  {seatsInput === '1' ? 'seat' : 'seats'}
                                </span>
                              )}
                            </div>
                            <label htmlFor="trial-seats" className="pricing-float-label">
                              Seats Needed
                            </label>
                          </div>
                        </div>

                        {/* Company / Workspace Name (Mandatory) */}
                        <div className="pricing-input-group" style={{ gridColumn: '1 / -1' }}>
                          <div className={`pricing-float-field${leadErrors.companyName ? ' error' : ''}`}>
                            <input
                              id="trial-company"
                              type="text"
                              name="company"
                              placeholder=" "
                              value={leadFormData.companyName}
                              onChange={(e) => {
                                setLeadFormData({ ...leadFormData, companyName: e.target.value });
                                if (leadErrors.companyName) setLeadErrors({ ...leadErrors, companyName: '' });
                              }}
                              className={`pricing-input-field${leadErrors.companyName ? ' error' : ''}`}
                            />
                            <label htmlFor="trial-company" className="pricing-float-label">
                              Company / Workspace Name
                            </label>
                          </div>
                          {leadErrors.companyName && (
                            <p className="pricing-input-error-msg">{leadErrors.companyName}</p>
                          )}
                        </div>
                      </div>

                      <div className="pricing-consent-group">
                        <label
                          className={`pricing-consent-label${acceptedTerms ? ' checked' : ''}${leadErrors.terms ? ' error' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={acceptedTerms}
                            onChange={(e) => {
                              setAcceptedTerms(e.target.checked);
                              if (leadErrors.terms) setLeadErrors({ ...leadErrors, terms: '' });
                            }}
                            className="pricing-consent-checkbox"
                          />
                          <span>
                            By continuing, I agree to simplecrm&apos;s{' '}
                            <a
                              href="/terms"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pricing-consent-link"
                              onClick={(e) => e.stopPropagation()}
                            >
                              Terms of Service
                            </a>
                            ,{' '}
                            <a
                              href="/privacy"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pricing-consent-link"
                              onClick={(e) => e.stopPropagation()}
                            >
                              Privacy Policy
                            </a>
                            , and{' '}
                            <a
                              href="/refunds"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pricing-consent-link"
                              onClick={(e) => e.stopPropagation()}
                            >
                              Cancellation &amp; Refund Policy
                            </a>
                            .
                          </span>
                        </label>
                        {leadErrors.terms && (
                          <p className="pricing-input-error-msg">{leadErrors.terms}</p>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmittingLead}
                        aria-disabled={!isTrialFormReady || isSubmittingLead}
                        className={`pricing-lead-submit-btn${!isTrialFormReady && !isSubmittingLead ? ' incomplete' : ''}`}
                      >
                        {isSubmittingLead ? (
                          <span className="pricing-btn-loading">
                            <span>Setting up workspace</span>
                            <span className="pricing-btn-dots" aria-hidden="true">
                              <span className="pricing-btn-dot" />
                              <span className="pricing-btn-dot" />
                              <span className="pricing-btn-dot" />
                            </span>
                          </span>
                        ) : (
                          <span>Start 14-Day Free Trial</span>
                        )}
                      </button>
                    </form>
                  )}
                </div>
              </div>

              {/* Trust Guarantees */}
              <div className="pricing-trust-bar">
                <div className="pricing-trust-item">
                  <ShieldCheck size={16} color="#18181B" />
                  <span>14-day free trial • ₹0 upfront</span>
                </div>
                <div className="pricing-trust-item">
                  <Lock size={16} color="#18181B" />
                  <span>No lock-in contracts</span>
                </div>
                <div className="pricing-trust-item">
                  <Headphones size={16} color="#18181B" />
                  <span>Priority support</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Frequently Asked Questions Section */}
      <section className="pricing-faq-section">
        <div className="pricing-faq-container">
          <div className="pricing-faq-header">
            <h2 className="pricing-faq-title">
              Frequently Asked Questions
            </h2>
            <p className="pricing-faq-subtitle">
              Clear answers to common questions about simplecrm pricing.
            </p>
          </div>

          <div className="pricing-faq-list">
            {faqs.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={idx}
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className={`pricing-faq-item ${isOpen ? 'open' : ''}`}
                >
                  <div className="pricing-faq-q-row">
                    <h3 className="pricing-faq-question">
                      {faq.q}
                    </h3>
                    <span className="pricing-faq-icon">
                      {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </span>
                  </div>

                  {isOpen && (
                    <p className="pricing-faq-answer">
                      {faq.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Full-Width Pre-Footer CTA */}
      <section ref={ctaRef} className="pricing-bottom-cta spotlight-surface">
        <div className="spotlight-grid-overlay" aria-hidden="true" />
        <div className="pricing-bottom-cta-content">
          <h2 className="pricing-bottom-cta-h2">
            Try simplecrm free for 14 days.
          </h2>
          <p className="pricing-bottom-cta-subtitle">
            Zero upfront cost during your trial, then flat ₹999 per seat per month. Add more seats anytime, cancel whenever.
          </p>
          <div className="pricing-bottom-cta-actions">
            <button
              type="button"
              onClick={() => {
                trackStartTrialClick({ source: 'pricing_bottom_cta' });
                scrollToTrialForm();
              }}
              className="pricing-bottom-btn-demo"
            >
              Start 14-Day Free Trial
            </button>
            <button
              type="button"
              onClick={onGoToHome}
              className="pricing-bottom-btn-home"
            >
              Back to Home
            </button>
          </div>
        </div>
      </section>

      {/* Pricing Footer */}
      <footer className="pricing-footer">
        <div className="pricing-footer-content">
          <a
            href="/"
            className="pricing-brand-link"
            onClick={(e) => {
              e.preventDefault();
              onGoToHome();
            }}
          >
            <span className="pricing-brand-text">simplecrm</span>
          </a>
          <div className="pricing-footer-links">
            <a
              href="/terms"
              className="pricing-footer-link"
              onClick={(e) => {
                if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                  e.preventDefault();
                  onNavigate('/terms');
                }
              }}
            >
              Terms of Service
            </a>
            <a
              href="/privacy"
              className="pricing-footer-link"
              onClick={(e) => {
                if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                  e.preventDefault();
                  onNavigate('/privacy');
                }
              }}
            >
              Privacy Policy
            </a>
            <a
              href="/refunds"
              className="pricing-footer-link"
              onClick={(e) => {
                if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                  e.preventDefault();
                  onNavigate('/refunds');
                }
              }}
            >
              Cancellation &amp; Refunds
            </a>
          </div>
          <p className="pricing-footer-copy">
            &copy; {CURRENT_YEAR} simplecrm by {channel.brandBy}. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
