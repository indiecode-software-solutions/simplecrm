import { useState } from 'react';
import { Download, Check, Copy } from 'lucide-react';
import '../styles/download.css';

export default function DownloadView() {
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopyLink = async () => {
    const url = `${window.location.origin}/download`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <main className="download-page">
      <div className="download-spacer" aria-hidden="true" />

      <section className="download-card" aria-label="simplecrm Android APK Download">
        {/* Horizontal Brand Lockup */}
        <div className="download-header">
          <div className="download-app-icon">
            <img
              src="/logo_cropped.png"
              alt="simplecrm"
              width={28}
              height={28}
              fetchPriority="high"
            />
          </div>
          <div className="download-brand-meta">
            <span className="download-brand-name">simplecrm</span>
            <span className="download-brand-platform">Android APK</span>
          </div>
        </div>

        {/* Balanced Subtitle */}
        <p className="download-subtitle">
          Instant lead alerts, follow-up reminders, and your sales pipeline—built natively for your phone.
        </p>

        {/* Primary Download CTA */}
        <a
          href="/simplecrm.apk"
          download="simplecrm.apk"
          className="download-btn"
          onClick={() => {
            setDownloadStarted(true);
            setTimeout(() => setDownloadStarted(false), 3000);
          }}
        >
          <span className="download-btn-label">
            <Download size={16} strokeWidth={2.2} />
            <span>{downloadStarted ? 'Downloading APK...' : 'Download for Android'}</span>
          </span>
          <span className="download-btn-size">7.1 MB</span>
        </a>

        {/* Clean Footer Action Row inside Card */}
        <div className="download-card-footer">
          <button
            type="button"
            className="download-copy-link"
            onClick={handleCopyLink}
          >
            {copied ? <Check size={13} strokeWidth={2.2} /> : <Copy size={13} strokeWidth={1.9} />}
            <span>{copied ? 'Copied' : 'Copy link'}</span>
          </button>
        </div>
      </section>

      <div className="download-bottom-bar">
        <span className="download-version-badge">v1.0.27</span>
      </div>
    </main>
  );
}
