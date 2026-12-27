import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  Globe,
  Copy,
  Check,
  Zap,
  RefreshCw,
  Compass,
  AlertCircle,
  X,
  Code
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getActiveCompanyId } from '../lib/tenant';
import Skeleton from './common/Skeleton';
import '../styles/meta.css';
import '../styles/website.css';

const formatEventTime = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const decorateEvent = (event) => ({
  ...event,
  display_time: formatEventTime(event.created_at)
});

const getStartOfTodayTime = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
};

export default function WebsitePixelView() {
  const [pixelId, setPixelId] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [events, setEvents] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isScriptModalOpen, setIsScriptModalOpen] = useState(false);
  const [scriptCopied, setScriptCopied] = useState(false);
  const [pixelIdCopied, setPixelIdCopied] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState(null);

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';

  // 1. Fetch Pixel Config & Initial Events
  const fetchData = async () => {
    const companyId = getActiveCompanyId();
    if (!companyId) {
      setIsLoading(false);
      return;
    }

    try {
      // Get company pixel_id
      const { data: comp } = await supabase
        .from('companies')
        .select('id, name, slug, pixel_id')
        .eq('id', companyId)
        .maybeSingle();

      if (comp) {
        setCompanyName(comp.name || 'Workspace');
        const resolvedPid = comp.pixel_id || `px_${comp.id.replace(/-/g, '').slice(0, 16)}`;
        setPixelId(resolvedPid);
      }

      // Fetch recent 60 events
      const { data: eventsRes, error: eventsErr } = await supabase
        .from('website_pixel_events')
        .select('*')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(60);

      if (!eventsErr && eventsRes) {
        setEvents(eventsRes.map(decorateEvent));
      }
    } catch (err) {
      console.warn('Error loading website pixel data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    // 2. Realtime Stream Subscription
    const companyId = getActiveCompanyId();
    if (!companyId) return;

    const channel = supabase
      .channel(`pixel-stream-${companyId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'website_pixel_events',
          filter: `company_id=eq.${companyId}`
        },
        (payload) => {
          if (payload.new) {
            setEvents((prev) => [decorateEvent(payload.new), ...prev.slice(0, 79)]);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Compute Analytics
  const analytics = useMemo(() => {
    const startOfToday = getStartOfTodayTime();

    const todayEvents = events.filter((e) => new Date(e.created_at).getTime() >= startOfToday);
    const pageviews = todayEvents.filter((e) => e.event_name === 'PageView');
    const clicks = todayEvents.filter((e) => e.event_name !== 'PageView');

    // Page frequency map
    const pageMap = {};
    todayEvents.forEach((e) => {
      let path = '/';
      if (e.page_url) {
        try {
          path = new URL(e.page_url).pathname || '/';
        } catch {
          path = e.page_url;
        }
      }
      pageMap[path] = (pageMap[path] || 0) + 1;
    });

    const topPages = Object.entries(pageMap)
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // Source frequency map
    const sourceMap = {};
    todayEvents.forEach((e) => {
      let src = 'Direct';
      if (e.utm_source) {
        src = `Ad: ${e.utm_source}`;
      } else if (e.referrer) {
        try {
          src = new URL(e.referrer).hostname.replace(/^www\./, '');
        } catch {
          src = 'Referral';
        }
      }
      sourceMap[src] = (sourceMap[src] || 0) + 1;
    });

    const topSources = Object.entries(sourceMap)
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);

    return {
      totalToday: todayEvents.length,
      pageviewsToday: pageviews.length,
      clicksToday: clicks.length,
      topPages,
      topSources,
      lastEvent: events.length > 0 ? events[0] : null
    };
  }, [events]);

  const pixelSnippet = `<!-- simplecrm Website Pixel -->
<script>
(function() {
  var pid = '${pixelId}';
  var endpoint = '${supabaseUrl}/functions/v1/website-pixel';

  function track(eventName, customData) {
    var payload = Object.assign({
      tracking_id: pid,
      event_name: eventName || 'PageView',
      page_url: window.location.href,
      page_title: document.title,
      site_domain: window.location.hostname,
      referrer: document.referrer || '',
      session_id: window.sessionStorage.getItem('_sc_sid') || (function() {
        var sid = 'sid_' + Math.random().toString(36).substring(2, 10);
        window.sessionStorage.setItem('_sc_sid', sid);
        return sid;
      })()
    }, customData || {});

    var params = new URLSearchParams(window.location.search);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach(function(k) {
      if (params.get(k)) payload[k] = params.get(k);
    });

    var body = JSON.stringify(payload);
    if (navigator.sendBeacon) {
      navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' }));
    } else {
      fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true }).catch(function(){});
    }
  }

  // Automatic PageView on page load
  track('PageView');

  // Expose global helper for custom click tracking
  window.scPixel = { track: track };
})();
</script>`;

  const handleCopyScript = () => {
    navigator.clipboard.writeText(pixelSnippet);
    setScriptCopied(true);
    setTimeout(() => setScriptCopied(false), 2000);
  };

  const handleCopyPixelId = () => {
    navigator.clipboard.writeText(pixelId);
    setPixelIdCopied(true);
    setTimeout(() => setPixelIdCopied(false), 2000);
  };

  const handleSendTestEvent = async () => {
    setIsTesting(true);
    setTestFeedback(null);
    try {
      const endpoint = `${supabaseUrl}/functions/v1/website-pixel`;
      const payload = {
        tracking_id: pixelId,
        event_name: 'PageView',
        page_url: `${window.location.origin}/pricing`,
        page_title: 'Pricing & Plans | simplecrm Simulator',
        site_domain: window.location.hostname || 'simulator.local',
        utm_source: 'meta_instagram',
        utm_medium: 'story_ad',
        utm_campaign: 'spring_special'
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const resJson = await res.json();
      if (!res.ok || resJson.error) {
        throw new Error(resJson.error || 'Failed to send test event');
      }

      setTestFeedback({
        type: 'success',
        message: 'Live event recorded! It will appear at the top of your activity stream.'
      });
      setTimeout(() => setTestFeedback(null), 4000);
    } catch (err) {
      setTestFeedback({
        type: 'error',
        message: err.message || 'Error communicating with pixel endpoint'
      });
    } finally {
      setIsTesting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="website-pixel-view">
        <div className="fb-master-header">
          <div className="fb-master-title-group">
            <div className="fb-master-title-row">
              <h1 className="meta-master-title">Website Pixel</h1>
            </div>
          </div>
          <div className="fb-header-actions">
            <Skeleton width="108px" height="36px" borderRadius="8px" />
            <Skeleton width="138px" height="36px" borderRadius="8px" />
          </div>
        </div>

        <div className="fb-morph-stack">
          <div className="fb-panel">
            <div className="fb-panel-head">
              <span className="fb-panel-title">Pixel Overview</span>
            </div>
            <div className="fb-account-strip">
              <div className="fb-account-identity">
                <Skeleton width="36px" height="36px" borderRadius="9px" />
                <div className="fb-account-meta">
                  <Skeleton width="176px" height="15px" borderRadius="4px" />
                  <Skeleton width="280px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                </div>
              </div>
              <Skeleton width="104px" height="24px" borderRadius="6px" />
            </div>
            {[1, 2].map((i) => (
              <div key={i} className="fb-setting-row">
                <div className="fb-setting-info">
                  <Skeleton width={i === 1 ? '92px' : '78px'} height="13px" borderRadius="4px" />
                  <Skeleton width="220px" height="11px" borderRadius="3px" style={{ marginTop: 4 }} />
                </div>
                <div className="fb-setting-control">
                  <Skeleton width="100%" height="36px" borderRadius="8px" />
                </div>
              </div>
            ))}
          </div>

          <div className="fb-panel">
            <div className="fb-panel-head">
              <span className="fb-panel-title">Today&apos;s Activity</span>
            </div>
            <div className="fb-metrics-grid">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="fb-metric-cell">
                  <Skeleton width="84px" height="20px" borderRadius="4px" />
                  <Skeleton width="96px" height="12px" borderRadius="3px" />
                </div>
              ))}
            </div>
          </div>

          <div className="website-pixel-columns">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
              {[1, 2].map((i) => (
                <div key={i} className="fb-panel">
                  <div className="fb-panel-head">
                    <span className="fb-panel-title">
                      {i === 1 ? 'Top Active Pages' : 'Traffic Sources'}
                    </span>
                  </div>
                  <div style={{ padding: '16px 20px' }}>
                    <Skeleton width="100%" height="120px" borderRadius="8px" />
                  </div>
                </div>
              ))}
            </div>
            <div className="fb-panel">
              <div className="fb-panel-head">
                <span className="fb-panel-title">Live Activity Stream</span>
              </div>
              <div style={{ padding: '16px 20px' }}>
                <Skeleton width="100%" height="360px" borderRadius="8px" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isLive = events.length > 0;
  const endpointLabel = supabaseUrl
    ? `${supabaseUrl.replace(/^https?:\/\//, '')}/functions/v1/website-pixel`
    : 'Not configured';

  return (
    <div className="website-pixel-view">
      {/* Master Header */}
      <div className="fb-master-header">
        <div className="fb-master-title-group">
          <div className="fb-master-title-row">
            <h1 className="meta-master-title">Website Pixel</h1>
          </div>
        </div>

        <div className="fb-header-actions">
          <button
            type="button"
            className="fb-btn-secondary"
            onClick={handleSendTestEvent}
            disabled={isTesting}
          >
            <Zap size={13} />
            <span>{isTesting ? 'Sending…' : 'Test Event'}</span>
          </button>
          <button
            type="button"
            className="fb-btn-primary"
            onClick={() => setIsScriptModalOpen(true)}
          >
            <Code size={13} />
            <span>Get Pixel Code</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {testFeedback && (
        <div
          className={`meta-sync-banner ${
            testFeedback.type === 'error' ? 'error fb-error-banner' : 'success fb-error-banner'
          }`}
          role={testFeedback.type === 'success' ? 'status' : 'alert'}
        >
          {testFeedback.type === 'success' ? (
            <Check size={16} className="fb-error-icon" />
          ) : (
            <AlertCircle size={16} className="fb-error-icon" />
          )}
          <span className="fb-error-text">{testFeedback.message}</span>
          <button
            type="button"
            className="fb-error-close"
            onClick={() => setTestFeedback(null)}
            aria-label="Dismiss message"
            title="Dismiss"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      )}

      <div className="fb-morph-stack">
        {/* Panel 1: Pixel Overview */}
        <div className="fb-panel">
          <div className="fb-panel-head">
            <span className="fb-panel-title">Pixel Overview</span>
          </div>

          <div className="fb-account-strip">
            <div className="fb-account-identity">
              <div className="fb-brand-tile">
                <Activity size={18} color="var(--ink-heading)" />
              </div>
              <div className="fb-account-meta">
                <span className="fb-account-name">Website Activity Pixel</span>
                <span className="fb-account-sub">
                  {companyName || 'Your workspace'} ·{' '}
                  {isLive && analytics.lastEvent?.display_time
                    ? `Last event at ${analytics.lastEvent.display_time}`
                    : 'Waiting for the first event'}
                </span>
              </div>
            </div>

            <span className={`fb-status-pill ${isLive ? 'is-connected' : 'is-disconnected'}`}>
              <span className="fb-status-dot" />
              {isLive ? 'Live' : 'Waiting for Events'}
            </span>
          </div>

          <div className="fb-setting-row">
            <div className="fb-setting-info">
              <span className="fb-setting-title">Tracking ID</span>
              <span className="fb-setting-desc">
                Identifies events sent from {companyName || 'this workspace'}.
              </span>
            </div>
            <div className="fb-setting-control website-copy-control">
              <code className="website-copy-code">{pixelId || '—'}</code>
              <button
                type="button"
                className="fb-btn-icon-view"
                onClick={handleCopyPixelId}
                disabled={!pixelId}
                title={pixelIdCopied ? 'Copied' : 'Copy tracking ID'}
                aria-label="Copy tracking ID"
              >
                {pixelIdCopied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </div>

          <div className="fb-setting-row">
            <div className="fb-setting-info">
              <span className="fb-setting-title">Endpoint</span>
              <span className="fb-setting-desc">Events are delivered to this edge function.</span>
            </div>
            <div className="fb-setting-control website-copy-control">
              <code className="website-copy-code website-endpoint-code" title={endpointLabel}>
                {endpointLabel}
              </code>
            </div>
          </div>
        </div>

        {/* Panel 2: Today's Metrics */}
        <div className="fb-panel">
          <div className="fb-panel-head">
            <span className="fb-panel-title">Today&apos;s Activity</span>
            <div className="fb-panel-head-actions">
              <span className="fb-panel-count">{analytics.totalToday.toLocaleString()} events</span>
            </div>
          </div>

          <div className="fb-metrics-grid">
            <div className="fb-metric-cell">
              <span className="fb-metric-val">{analytics.totalToday.toLocaleString()}</span>
              <span className="fb-metric-lbl">Total Events</span>
            </div>
            <div className="fb-metric-cell">
              <span className="fb-metric-val">{analytics.pageviewsToday.toLocaleString()}</span>
              <span className="fb-metric-lbl">Pageviews</span>
            </div>
            <div className="fb-metric-cell">
              <span className="fb-metric-val">{analytics.clicksToday.toLocaleString()}</span>
              <span className="fb-metric-lbl">Clicks &amp; Actions</span>
            </div>
            <div className="fb-metric-cell">
              <span className="fb-metric-val">{analytics.topPages.length}</span>
              <span className="fb-metric-lbl">Active Pages</span>
            </div>
          </div>
        </div>

        {/* Panel 3: Analytics & Live Stream */}
        <div className="website-pixel-columns">
          <div className="website-pixel-column">
            {/* Top Pages */}
            <div className="fb-panel">
              <div className="fb-panel-head">
                <div className="fb-panel-head-left">
                  <span className="fb-panel-title">Top Active Pages</span>
                  <span className="fb-panel-count">{analytics.topPages.length}</span>
                </div>
              </div>

              {analytics.topPages.length === 0 ? (
                <div className="fb-empty-state">
                  <Globe size={22} color="var(--ink-subtle)" />
                  <p className="fb-empty-text">No page views recorded today yet.</p>
                </div>
              ) : (
                <div className="fb-rows-list">
                  {analytics.topPages.map((item) => {
                    const pct = Math.round((item.count / (analytics.pageviewsToday || 1)) * 100);
                    return (
                      <div key={item.path} className="website-page-row">
                        <div className="website-page-row-top">
                          <code className="website-page-path">{item.path}</code>
                          <span className="website-page-stat">
                            <strong>{item.count}</strong> views · {pct}%
                          </span>
                        </div>
                        <div className="website-page-bar">
                          <span className="website-page-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Traffic Sources */}
            <div className="fb-panel">
              <div className="fb-panel-head">
                <div className="fb-panel-head-left">
                  <span className="fb-panel-title">Traffic Sources</span>
                  <span className="fb-panel-count">{analytics.topSources.length}</span>
                </div>
              </div>

              {analytics.topSources.length === 0 ? (
                <div className="fb-empty-state">
                  <Compass size={22} color="var(--ink-subtle)" />
                  <p className="fb-empty-text">No traffic sources recorded yet.</p>
                </div>
              ) : (
                <div className="fb-rows-list">
                  {analytics.topSources.map((item) => {
                    const isCampaign = item.source.startsWith('Ad:');
                    return (
                      <div key={item.source} className="website-source-row">
                        <div className="website-source-left">
                          <span
                            className={`website-source-tag ${isCampaign ? 'is-campaign' : 'is-referrer'}`}
                          >
                            {isCampaign ? 'Campaign' : 'Referrer'}
                          </span>
                          <span className="website-source-name">{item.source}</span>
                        </div>
                        <span className="website-source-hits">{item.count} hits</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Live Activity Stream */}
          <div className="fb-panel website-stream-panel">
            <div className="fb-panel-head fb-panel-head--flush">
              <div className="fb-panel-head-left">
                <span className="fb-panel-title">Live Activity Stream</span>
                <span className="fb-panel-count">{events.length}</span>
              </div>

              <div className="fb-panel-head-actions fb-panel-head-actions--flush">
                <button
                  type="button"
                  className="fb-head-cell"
                  onClick={fetchData}
                  title="Refresh stream"
                >
                  <RefreshCw size={12} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {events.length === 0 ? (
              <div className="fb-empty-state">
                <Activity size={22} color="var(--ink-subtle)" />
                <p className="fb-empty-text">
                  No events recorded yet. Install your pixel snippet or fire a sample event to
                  verify the stream.
                </p>
                <button
                  type="button"
                  className="fb-btn-secondary fb-btn-sm"
                  onClick={handleSendTestEvent}
                  disabled={isTesting}
                >
                  <Zap size={13} />
                  <span>Fire Sample Event</span>
                </button>
              </div>
            ) : (
              <div className="website-event-list">
                {events.map((ev) => {
                  let displayPath = '/';
                  if (ev.page_url) {
                    try {
                      displayPath = new URL(ev.page_url).pathname || '/';
                    } catch {
                      displayPath = ev.page_url;
                    }
                  }

                  const isPageview = ev.event_name === 'PageView';

                  return (
                    <div key={ev.id} className="website-event-row">
                      <div className="website-event-main">
                        <span
                          className={`website-event-tag ${isPageview ? 'is-pageview' : 'is-action'}`}
                        >
                          {ev.event_name}
                        </span>
                        <div className="website-event-detail">
                          <div className="website-event-path-row">
                            <span className="website-event-path">{displayPath}</span>
                            {ev.site_domain && (
                              <span className="website-event-domain">{ev.site_domain}</span>
                            )}
                          </div>

                          {ev.page_title && (
                            <div className="website-event-title" title={ev.page_title}>
                              {ev.page_title}
                            </div>
                          )}

                          {(ev.utm_source || ev.utm_campaign) && (
                            <span className="website-event-utm">
                              Ad: {ev.utm_source || 'ad'}
                              {ev.utm_campaign ? ` (${ev.utm_campaign})` : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      <span className="website-event-time">{ev.display_time}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MODAL: Install Pixel */}
      {isScriptModalOpen && createPortal(
        <div className="meta-modal-backdrop" onClick={() => setIsScriptModalOpen(false)}>
          <div className="meta-modal website-script-modal" onClick={(e) => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div>
                <div className="website-modal-title-row">
                  <Code size={20} color="var(--ink-heading)" />
                  <h3 className="meta-modal-title">Install Website Pixel</h3>
                </div>
                <p className="meta-modal-subtitle" style={{ marginTop: '4px' }}>
                  {companyName || 'Your workspace'} · Tracking ID: {pixelId || 'Not generated'}
                </p>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => setIsScriptModalOpen(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="meta-modal-body">
              <div className="meta-sync-banner info" style={{ margin: 0 }}>
                <Code size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  Paste this snippet inside the <code>&lt;head&gt;</code> tag of your website. It
                  records pageviews, page routes, and ad campaign referrers automatically.
                </div>
              </div>

              <div className="website-script-box">
                <div className="website-script-bar">
                  <span className="website-script-filename">simplecrm-pixel.html</span>
                  <button
                    type="button"
                    className="website-script-copy"
                    onClick={handleCopyScript}
                  >
                    {scriptCopied ? <Check size={12} /> : <Copy size={12} />}
                    <span>{scriptCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="website-script-code">{pixelSnippet}</pre>
              </div>

              <div className="website-custom-callout">
                <span className="website-callout-title">Optional: Custom Click Tracking</span>
                <p className="website-callout-text">
                  Track a specific button click by adding this one-liner to its{' '}
                  <code>onClick</code> handler.
                </p>
                <code className="website-callout-code">
                  window.scPixel && window.scPixel.track(&apos;Click&apos;, &#123; label:
                  &apos;Proceed to Pay&apos; &#125;);
                </code>
              </div>
            </div>

            <div className="meta-modal-footer">
              <button
                type="button"
                className="meta-modal-btn-cancel"
                onClick={() => setIsScriptModalOpen(false)}
              >
                Close
              </button>
              <button
                type="button"
                className="fb-btn-primary fb-btn-sm"
                onClick={handleCopyScript}
              >
                {scriptCopied ? <Check size={13} /> : <Copy size={13} />}
                <span>{scriptCopied ? 'Copied Snippet' : 'Copy Pixel Code'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
