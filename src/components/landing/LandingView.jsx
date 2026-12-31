import { useRef, useState, useEffect } from 'react';
import {
  ArrowRight,
  Smartphone
} from 'lucide-react';
import ConversionJourney from './ConversionJourney';
import { useSpotlightSurface } from '../../hooks/useKineticMotion';
import { trackPricingClick, trackStartTrialClick } from '../../lib/metaPixel';
import { getCommercialChannel } from '../../lib/domainRouting';
import '../../styles/kinetic-motion.css';
import '../../styles/landing.css';

const CURRENT_YEAR = new Date().getFullYear();

export default function LandingView({ onGoToLogin, onGoToDownload, currentUser, onGoToDashboard, onGoToPricing, onGoToTrial, onNavigate }) {
  const pageRef = useRef(null);
  const heroRef = useRef(null);
  const ctaRef = useRef(null);
  const [showStickyHeader, setShowStickyHeader] = useState(false);
  const channel = getCommercialChannel();

  useSpotlightSurface(ctaRef);

  useEffect(() => {
    const heroEl = heroRef.current;
    if (!heroEl || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setShowStickyHeader(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
      },
      { threshold: 0 }
    );

    observer.observe(heroEl);
    return () => observer.disconnect();
  }, []);

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div ref={pageRef} className="landing-page">
      <header
        className={`landing-sticky-header${showStickyHeader ? ' visible' : ''}`}
        aria-hidden={!showStickyHeader}
      >
        <div className="landing-sticky-header-inner">
          <a
            href="/"
            className="landing-brand-link"
            tabIndex={showStickyHeader ? 0 : -1}
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <span className="landing-brand-name">simplecrm</span>
          </a>

          <div className="landing-sticky-actions">
            {currentUser ? (
              <>
                <button
                  type="button"
                  className="landing-sticky-btn-secondary"
                  tabIndex={showStickyHeader ? 0 : -1}
                  onClick={() => {
                    trackPricingClick({ source: 'landing_sticky_header' });
                    if (onGoToPricing) onGoToPricing();
                  }}
                >
                  Pricing
                </button>
                <button
                  type="button"
                  className="landing-pill-btn-pricing"
                  tabIndex={showStickyHeader ? 0 : -1}
                  onClick={onGoToDashboard}
                >
                  Open Dashboard &rarr;
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="landing-sticky-btn-secondary"
                  tabIndex={showStickyHeader ? 0 : -1}
                  onClick={() => {
                    trackPricingClick({ source: 'landing_sticky_header' });
                    if (onGoToPricing) onGoToPricing();
                  }}
                >
                  Pricing
                </button>
                <button
                  type="button"
                  className="landing-pill-btn-pricing"
                  tabIndex={showStickyHeader ? 0 : -1}
                  onClick={() => {
                    trackStartTrialClick({ source: 'landing_sticky_header' });
                    const go = onGoToTrial || onGoToPricing || onGoToLogin;
                    if (go) go();
                  }}
                >
                  Start Free Trial
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* ------------------------------------------------------------------
          1. FRAMED HERO SECTION (matching indiecode HRMS architectural frame)
          ------------------------------------------------------------------ */}
      <div className="landing-outer-frame">
        <section ref={heroRef} className="landing-sky-hero" aria-label="Hero Section">
          {/* Background Sky Image */}
          <div className="landing-sky-bg" />

          {/* Soft Contrast Gradient Overlay */}
          <div className="landing-sky-gradient" />

          {/* Header Navigation Bar (Integrated Inside Hero Frame) */}
          <header className="landing-hero-header">
            <a
              href="/"
              className="landing-brand-link"
              onClick={(e) => {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <span className="landing-brand-name">
                simplecrm
              </span>
            </a>

            <div className="landing-hero-actions">
              {currentUser ? (
                <button
                  type="button"
                  className="landing-pill-btn-signin"
                  onClick={onGoToDashboard}
                >
                  Open Dashboard &rarr;
                </button>
              ) : (
                <button
                  type="button"
                  className="landing-pill-btn-signin"
                  onClick={onGoToLogin}
                >
                  Sign In
                </button>
              )}
              <button
                type="button"
                className="landing-pill-btn-pricing"
                onClick={() => {
                  trackPricingClick({ source: 'landing_header' });
                  if (onGoToPricing) onGoToPricing();
                }}
              >
                Pricing
              </button>
            </div>
          </header>

          {/* Centered Hero Content */}
          <div className="landing-hero-content">
            {/* Main Display Headline (Thin, minimal aesthetic) */}
            <div className="hero-headline-container">
              <h1 className="hero-main-title">
                <span className="hero-title-row-1">
                  Sales that feels
                </span>
                <span className="hero-title-row-2">
                  <span className="hero-title-accent">Just comfortable.</span>
                </span>
              </h1>
            </div>

            {/* Subtitle */}
            <p className="hero-subtitle">
              Designed for modern sales teams that need speed. Capture Meta ad leads instantly,
              trigger personalized WhatsApp follow-ups, and close deals without the friction.
            </p>

            {/* Call to Action Buttons */}
            <div className="hero-cta-wrapper">
              <button
                type="button"
                className="hero-cta-pill"
                onClick={() => {
                  if (currentUser) {
                    if (onGoToDashboard) onGoToDashboard();
                    return;
                  }
                  trackStartTrialClick({ source: 'landing_hero' });
                  const go = onGoToTrial || onGoToPricing || onGoToLogin;
                  if (go) go();
                }}
              >
                <span>{currentUser ? 'Go to your CRM' : 'Start 14-day free trial'}</span>
                <span className="hero-cta-arrow">
                  <ArrowRight size={15} strokeWidth={2.5} />
                </span>
              </button>

              <button
                type="button"
                className="hero-cta-secondary"
                onClick={() => scrollToSection('workflow')}
              >
                Explore workflow &darr;
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* ------------------------------------------------------------------
          2. WORKFLOW, CAPABILITIES, TRANSPARENCY MATRIX & FAQ
          ------------------------------------------------------------------ */}
      <ConversionJourney onGoToPricing={onGoToPricing} />

      {/* ------------------------------------------------------------------
          3. CALL TO ACTION BANNER
          ------------------------------------------------------------------ */}
      <section className="landing-cta-section" aria-label="Get Started Banner">
        <div className="lp-container">
          <div ref={ctaRef} className="cta-box spotlight-surface">
            <div className="spotlight-grid-overlay" aria-hidden="true" />
            <h2 className="cta-box-title">Start your 14-day free trial.</h2>
            <p className="cta-box-subtitle">
              Give your sales team one fast, uncluttered workspace for 14 days at zero upfront cost.
              Available on web and native Android app.
            </p>
            <div className="cta-box-actions">
              <button
                type="button"
                className="cta-btn-white"
                onClick={() => {
                  if (currentUser) {
                    if (onGoToDashboard) onGoToDashboard();
                    return;
                  }
                  trackStartTrialClick({ source: 'landing_bottom_cta' });
                  const go = onGoToTrial || onGoToPricing || onGoToLogin;
                  if (go) go();
                }}
              >
                {currentUser ? 'Open simplecrm Dashboard' : 'Start 14-day free trial'} &rarr;
              </button>
              <a
                href="/download"
                className="cta-btn-outline"
                onClick={(e) => {
                  e.preventDefault();
                  if (onGoToDownload) onGoToDownload();
                }}
              >
                <Smartphone size={14} aria-hidden="true" />
                Download Android App
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------
          4. ARCHITECTURAL MULTI-COLUMN FOOTER
          ------------------------------------------------------------------ */}
      <footer className="lp-footer" aria-label="Footer">
        <div className="lp-container">
          <div className="lp-footer-top">
            <div className="lp-footer-brand">
              <span className="lp-footer-wordmark">simplecrm</span>
              <h2 className="lp-footer-headline">
                Sales workspace built for speed —
                <span className="lp-footer-headline-sub"> zero bloat, full pipeline clarity, and real-time mobile execution.</span>
              </h2>
            </div>

            <div className="lp-footer-col">
              <h3 className="lp-footer-col-title">Product</h3>
              <ul className="lp-footer-list">
                <li>
                  <button type="button" className="lp-footer-link" onClick={() => scrollToSection('workflow')}>
                    How it works
                  </button>
                </li>
                <li>
                  <button type="button" className="lp-footer-link" onClick={() => scrollToSection('capabilities')}>
                    Capabilities
                  </button>
                </li>
                <li>
                  <button type="button" className="lp-footer-link" onClick={() => scrollToSection('included')}>
                    What&apos;s included
                  </button>
                </li>
                <li>
                  <button type="button" className="lp-footer-link" onClick={() => scrollToSection('faq')}>
                    FAQ
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="lp-footer-link"
                    onClick={() => {
                      trackPricingClick({ source: 'landing_footer' });
                      if (onGoToPricing) onGoToPricing();
                    }}
                  >
                    Pricing
                  </button>
                </li>
              </ul>
            </div>

            <div className="lp-footer-col">
              <h3 className="lp-footer-col-title">Access</h3>
              <ul className="lp-footer-list">
                <li>
                  <button
                    type="button"
                    className="lp-footer-link"
                    onClick={() => {
                      if (currentUser) {
                        if (onGoToDashboard) onGoToDashboard();
                        return;
                      }
                      trackStartTrialClick({ source: 'landing_footer' });
                      const go = onGoToTrial || onGoToPricing || onGoToLogin;
                      if (go) go();
                    }}
                  >
                    {currentUser ? 'Open Dashboard' : 'Start 14-day free trial'}
                  </button>
                </li>
                <li>
                  <button type="button" className="lp-footer-link" onClick={onGoToLogin}>
                    Work Account Sign In
                  </button>
                </li>
                <li>
                  <a
                    href="/download"
                    className="lp-footer-link"
                    onClick={(e) => {
                      e.preventDefault();
                      if (onGoToDownload) onGoToDownload();
                    }}
                  >
                    Download Android App
                  </a>
                </li>
                <li>
                  <a
                    href="/terms"
                    className="lp-footer-link"
                    onClick={(e) => {
                      if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                        e.preventDefault();
                        onNavigate('/terms');
                      }
                    }}
                  >
                    Terms of Service
                  </a>
                </li>
                <li>
                  <a
                    href="/privacy"
                    className="lp-footer-link"
                    onClick={(e) => {
                      if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                        e.preventDefault();
                        onNavigate('/privacy');
                      }
                    }}
                  >
                    Privacy Policy
                  </a>
                </li>
                <li>
                  <a
                    href="/refunds"
                    className="lp-footer-link"
                    onClick={(e) => {
                      if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                        e.preventDefault();
                        onNavigate('/refunds');
                      }
                    }}
                  >
                    Cancellation &amp; Refunds
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="lp-footer-bottom">
            <span className="lp-footer-copy">
              &copy; {CURRENT_YEAR} simplecrm by {channel.brandBy}. All rights reserved.
            </span>
            <span className="lp-footer-note">Web &amp; Native Android</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
