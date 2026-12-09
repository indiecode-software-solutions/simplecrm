import { corsHeaders, createServiceClients, jsonResponse } from "../_shared/authBridge.ts";

Deno.serve(async (req) => {
  // 1. CORS Preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // 2. Serve 1-line Pixel JS, Health check, or 1x1 GIF tracking pixel (GET)
  if (req.method === "GET") {
    const url = new URL(req.url);
    const trackingId = url.searchParams.get("id") || url.searchParams.get("pid") || url.searchParams.get("tracking_id");

    // 2a. Serve universal auto-detect & form-capture script when ?script=1
    if (url.searchParams.get("script") === "1") {
      const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      const proto = isLocal ? url.protocol : "https:";
      const originBase = `${proto}//${url.host}/functions/v1`;
      const pid = (trackingId || "").replace(/[^a-zA-Z0-9_-]/g, "");
      const jsBody = buildUniversalPixelScript(pid, originBase);
      return new Response(jsBody, {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-cache, no-store, must-revalidate",
        },
      });
    }

    if (!trackingId) {
      return jsonResponse({
        status: "active",
        service: "simplecrm Website Pixel Ingestion",
        timestamp: new Date().toISOString(),
      });
    }

    // Process lightweight GET beacon
    await processPixelHit({
      tracking_id: trackingId,
      event_name: url.searchParams.get("event") || "PageView",
      page_url: url.searchParams.get("url") || req.headers.get("referer") || "",
      page_title: url.searchParams.get("title") || "",
      site_domain: url.searchParams.get("domain") || "",
      referrer: url.searchParams.get("ref") || "",
      utm_source: url.searchParams.get("utm_source") || "",
      utm_medium: url.searchParams.get("utm_medium") || "",
      utm_campaign: url.searchParams.get("utm_campaign") || "",
      session_id: url.searchParams.get("sid") || "",
      metadata: {},
    }, req);

    // Return 1x1 transparent GIF for image-tag tracking
    const gif1x1 = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00,
      0x80, 0x00, 0x00, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x21,
      0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00,
      0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44,
      0x01, 0x00, 0x3b,
    ]);

    return new Response(gif1x1, {
      headers: {
        ...corsHeaders,
        "Content-Type": "image/gif",
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    });
  }

  // 3. Process POST payload (sendBeacon or fetch)
  if (req.method === "POST") {
    try {
      const url = new URL(req.url);
      let payload: Record<string, any> = {};

      const contentType = req.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        try {
          payload = await req.json();
        } catch {
          payload = {};
        }
      } else {
        try {
          const text = await req.text();
          payload = JSON.parse(text);
        } catch {
          payload = {};
        }
      }

      if (payload.action === "scan_url") {
        const targetUrl = String(payload.url || "").trim();
        if (!targetUrl) {
          return jsonResponse({ success: false, error: "Please enter a website URL to scan." }, 400);
        }
        const scanResult = await scanWebsiteForForms(targetUrl, payload.tracking_id || payload.pid || "");
        return jsonResponse(scanResult, scanResult.success ? 200 : 400);
      }

      const trackingId =
        payload.tracking_id ||
        payload.pixel_id ||
        payload.id ||
        url.searchParams.get("id") ||
        url.searchParams.get("pid") ||
        url.searchParams.get("tracking_id");

      if (!trackingId) {
        return jsonResponse({ error: "Missing required tracking_id" }, 400);
      }

      payload.tracking_id = trackingId;
      const res = await processPixelHit(payload, req);

      return jsonResponse(res);
    } catch (err: any) {
      console.error("[Website Pixel] Error:", err);
      return jsonResponse({ error: err.message || "Failed to log event" }, 500);
    }
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
});

async function processPixelHit(payload: Record<string, any>, req: Request) {
  const { adminClient } = createServiceClients();
  const rawId = String(payload.tracking_id || "").trim();

  // Find company by pixel_id, id, or slug
  let companyId: string | null = null;

  // 1. Check direct pixel_id
  const { data: compByPixel } = await adminClient
    .from("companies")
    .select("id")
    .eq("pixel_id", rawId)
    .maybeSingle();

  if (compByPixel?.id) {
    companyId = compByPixel.id;
  } else {
    // 2. Check if rawId is UUID matching companies.id
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (uuidRegex.test(rawId)) {
      const { data: compById } = await adminClient
        .from("companies")
        .select("id")
        .eq("id", rawId)
        .maybeSingle();
      if (compById?.id) companyId = compById.id;
    } else if (rawId.startsWith("px_")) {
      // Stripped uuid (32 hex), 16-char prefix, or slug
      const cleaned = rawId.replace(/^px_/, "");
      if (/^[0-9a-f]{32}$/i.test(cleaned)) {
        const fullUuid = `${cleaned.slice(0, 8)}-${cleaned.slice(8, 12)}-${cleaned.slice(12, 16)}-${cleaned.slice(16, 20)}-${cleaned.slice(20)}`;
        const { data: compByUuid } = await adminClient
          .from("companies")
          .select("id")
          .eq("id", fullUuid)
          .maybeSingle();
        if (compByUuid?.id) companyId = compByUuid.id;
      } else if (/^[0-9a-f]{12,31}$/i.test(cleaned)) {
        const { data: allComps } = await adminClient.from("companies").select("id");
        const matched = (allComps || []).find((c: any) =>
          String(c.id || "").replace(/-/g, "").toLowerCase().startsWith(cleaned.toLowerCase())
        );
        if (matched?.id) companyId = matched.id;
      }
      if (!companyId) {
        const { data: compBySlug } = await adminClient
          .from("companies")
          .select("id")
          .eq("slug", cleaned)
          .maybeSingle();
        if (compBySlug?.id) companyId = compBySlug.id;
      }
    }
  }

  if (!companyId) {
    // Fallback: look up default or single company
    const { data: fallbackComp } = await adminClient
      .from("companies")
      .select("id")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    companyId = fallbackComp?.id || null;
  }

  if (!companyId) {
    return { success: false, error: "Workspace not found for tracking_id" };
  }

  let domain = String(payload.site_domain || "").trim();
  if (!domain) {
    const origin = req.headers.get("origin") || req.headers.get("referer") || payload.page_url;
    if (origin) {
      try {
        domain = new URL(origin).hostname;
      } catch {
        domain = "";
      }
    }
  }

  const eventName = String(payload.event_name || payload.event || "PageView").trim();

  // If this is a FormDetected event, register the form directly in connected_forms
  // so form discovery works even if website_pixel_events table hasn't been migrated yet.
  let registeredFormId: string | null = null;
  if (eventName === "FormDetected" && payload.metadata?.form_key) {
    const rawFormKey = String(payload.metadata.form_key).trim();
    const formKey = domain && !rawFormKey.startsWith(domain) ? `${domain}:${rawFormKey}` : rawFormKey;
    const formName = String(payload.metadata.form_name || rawFormKey).trim().slice(0, 120);
    const fieldTags = Array.isArray(payload.metadata.fields)
      ? payload.metadata.fields.map((f: any) => String(f?.name || "")).filter(Boolean).slice(0, 12)
      : [];

    const { data: existingForm } = await adminClient
      .from("connected_forms")
      .select("id, form_id")
      .eq("company_id", companyId)
      .in("form_id", [formKey, rawFormKey])
      .maybeSingle();

    if (existingForm?.id) {
      registeredFormId = existingForm.form_id;
    } else {
      const { data: firstPipeline } = await adminClient
        .from("pipelines")
        .select("id")
        .eq("company_id", companyId)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();

      const nowIso = new Date().toISOString();
      const { data: createdForm, error: createFormErr } = await adminClient
        .from("connected_forms")
        .insert([{
          company_id: companyId,
          form_id: formKey,
          form_name: formName,
          source: "website",
          page_name: domain || String(payload.metadata.page_path || ""),
          pipeline_id: firstPipeline?.id || null,
          entry_stage_id: "new",
          allocation_mode: "inherit_global",
          tags: fieldTags,
          is_active: true,
          created_at: nowIso,
          updated_at: nowIso,
        }])
        .select("form_id")
        .maybeSingle();

      if (createFormErr) {
        console.warn("[Website Pixel] connected_forms insert error:", createFormErr.message);
      } else if (createdForm?.form_id) {
        registeredFormId = createdForm.form_id;
      }
    }
  }

  const eventPayload = {
    company_id: companyId,
    tracking_id: rawId,
    event_name: eventName,
    page_url: String(payload.page_url || payload.url || "").trim(),
    page_title: String(payload.page_title || payload.title || "").trim(),
    site_domain: domain,
    referrer: String(payload.referrer || payload.ref || "").trim(),
    utm_source: String(payload.utm_source || "").trim(),
    utm_medium: String(payload.utm_medium || "").trim(),
    utm_campaign: String(payload.utm_campaign || "").trim(),
    session_id: String(payload.session_id || payload.sid || "").trim(),
    metadata: payload.metadata && typeof payload.metadata === "object" ? payload.metadata : {},
  };

  const { data: inserted, error: insertError } = await adminClient
    .from("website_pixel_events")
    .insert([eventPayload])
    .select("id, event_name, created_at")
    .single();

  if (insertError) {
    console.warn("[Website Pixel] Insert error:", insertError.message);
    if (registeredFormId) {
      return {
        success: true,
        event_name: eventName,
        form_id: registeredFormId,
      };
    }
    return { success: false, error: insertError.message };
  }

  return {
    success: true,
    event_id: inserted.id,
    event_name: inserted.event_name,
    form_id: registeredFormId,
    timestamp: inserted.created_at,
  };
}

function buildUniversalPixelScript(pid: string, functionsBaseUrl: string): string {
  const safePid = JSON.stringify(pid);
  const pixelEndpoint = JSON.stringify(`${functionsBaseUrl}/website-pixel`);
  const webhookEndpoint = JSON.stringify(`${functionsBaseUrl}/website-webhook`);

  return `(function(){
  var PID = ${safePid};
  if (!PID) return;
  var PIXEL_EP = ${pixelEndpoint};
  var WEBHOOK_EP = ${webhookEndpoint};
  var reported = {};

  function getSid(){
    try {
      var s = window.sessionStorage.getItem('_sc_sid');
      if (!s) { s = 'sid_' + Math.random().toString(36).slice(2, 10); window.sessionStorage.setItem('_sc_sid', s); }
      return s;
    } catch(e) { return ''; }
  }

  function getUtms(){
    var out = {};
    try {
      var p = new URLSearchParams(window.location.search);
      ['utm_source','utm_medium','utm_campaign','utm_term','utm_content'].forEach(function(k){
        var v = p.get(k);
        if (v) out[k] = v;
      });
    } catch(e){}
    return out;
  }

  function sendJson(url, data){
    try {
      var body = JSON.stringify(data);
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([body], { type: 'text/plain;charset=UTF-8' }));
      } else {
        fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: body, keepalive: true }).catch(function(){});
      }
    } catch(e){}
  }

  function track(eventName, extra){
    var payload = Object.assign({
      tracking_id: PID,
      event_name: eventName || 'PageView',
      page_url: window.location.href,
      page_title: document.title || '',
      site_domain: window.location.hostname || '',
      referrer: document.referrer || '',
      session_id: getSid()
    }, getUtms(), extra || {});
    sendJson(PIXEL_EP, payload);
  }

  function isAuthOrPasswordField(el){
    if (!el) return false;
    var t = (el.type || '').toLowerCase();
    if (t === 'password') return true;
    var meta = [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.getAttribute('autocomplete')].join(' ').toLowerCase();
    return /password|passcode|current-password|new-password|\bpin\b/.test(meta);
  }

  function isLeadForm(form){
    if (!form) return false;
    if (window.__CRM_PIXEL_ENABLED === false) return false;
    if (form.closest && form.closest('[data-crm-pixel-ignore], [data-no-pixel]')) return false;
    var role = (form.getAttribute('role') || '').toLowerCase();
    if (role === 'search') return false;
    var path = (window.location.pathname || '').toLowerCase();
    if (/\/(login|signin|sign-in|auth|reset-password|forgot-password|master)(\/|$)/.test(path)) return false;
    var inputs = form.querySelectorAll('input, textarea, select');
    var hasPass = false, leadFields = 0;
    for (var i = 0; i < inputs.length; i++) {
      var t = (inputs[i].type || '').toLowerCase();
      if (isAuthOrPasswordField(inputs[i])) hasPass = true;
      if (t === 'email' || t === 'tel' || t === 'text' || inputs[i].tagName === 'TEXTAREA') leadFields++;
    }
    if (hasPass) return false;
    var formHint = [form.id, form.getAttribute('name'), form.getAttribute('data-name'), form.getAttribute('aria-label')].join(' ').toLowerCase();
    if (/\b(login|sign[\s_-]*in|log[\s_-]*in|forgot[\s_-]*password|reset[\s_-]*password|otp|2fa)\b/.test(formHint)) return false;
    return leadFields > 0;
  }

  function getFormKey(form, idx){
    var raw = form.getAttribute('data-sc-form') || form.id || form.getAttribute('name') || '';
    if (raw) return raw.trim();
    var path = (window.location.pathname || '/').replace(/\\/+$/, '') || '/';
    return path + '#form-' + idx;
  }

  function getFormLabel(form, idx){
    var explicit = form.getAttribute('data-name') || form.getAttribute('aria-label') || form.getAttribute('name') || form.id;
    if (explicit) return explicit.trim();
    var heading = form.querySelector('h1,h2,h3,h4');
    if (heading && heading.textContent) return heading.textContent.trim().slice(0, 60);
    var container = form.closest('section, [role="dialog"], article, main') || form.parentElement;
    if (container) {
      var cLabel = container.getAttribute('aria-label');
      if (cLabel) return cLabel.trim().slice(0, 60);
      var cHeading = container.querySelector('h1,h2,h3,h4');
      if (cHeading && cHeading.textContent) return cHeading.textContent.trim().slice(0, 60);
    }
    var submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
    if (submitBtn) {
      var btnTxt = (submitBtn.textContent || submitBtn.value || '').trim();
      if (btnTxt) return btnTxt.slice(0, 60);
    }
    return (document.title ? document.title.split('|')[0].trim() : 'Website Form') + ' (Form #' + (idx + 1) + ')';
  }

  function extractFields(form){
    var list = [];
    var inputs = form.querySelectorAll('input, textarea, select');
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      var type = (el.type || el.tagName || 'text').toLowerCase();
      if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') continue;
      var name = el.name || el.id || el.placeholder || ('field_' + i);
      list.push({ name: String(name), type: type, placeholder: el.placeholder || '' });
    }
    return list;
  }

  function scanForms(){
    var forms = document.querySelectorAll('form');
    for (var i = 0; i < forms.length; i++) {
      var f = forms[i];
      if (!isLeadForm(f)) continue;
      var key = getFormKey(f, i);
      if (reported[key]) continue;
      reported[key] = true;
      var fields = extractFields(f);
      track('FormDetected', {
        metadata: {
          form_key: key,
          form_name: getFormLabel(f, i),
          page_path: window.location.pathname || '/',
          fields: fields
        }
      });
    }
  }

  document.addEventListener('submit', function(e){
    var form = e.target;
    if (!form || form.tagName !== 'FORM' || !isLeadForm(form)) return;
    var forms = document.querySelectorAll('form');
    var idx = 0;
    for (var i = 0; i < forms.length; i++) { if (forms[i] === form) { idx = i; break; } }
    var data = {};
    try {
      var fd = new FormData(form);
      fd.forEach(function(val, k){
        if (/password|passcode|current-password|new-password/i.test(String(k))) return;
        if (typeof val === 'string' && val.trim()) {
          data[k] = data[k] ? (data[k] + ', ' + val.trim()) : val.trim();
        }
      });
      // Fallback for React/SPA inputs without a name attribute
      var els = form.querySelectorAll('input, textarea, select');
      for (var j = 0; j < els.length; j++) {
        var el = els[j];
        var t = (el.type || el.tagName || '').toLowerCase();
        if (t === 'hidden' || t === 'submit' || t === 'button' || t === 'reset' || isAuthOrPasswordField(el)) continue;
        if ((t === 'checkbox' || t === 'radio') && !el.checked) continue;
        if (el.name) continue;
        var rawVal = (el.value || '').trim();
        if (!rawVal) continue;
        var hint = (el.id || el.getAttribute('aria-label') || el.placeholder || '').trim();
        var key = hint || ('field_' + j);
        if (/your name|full name|^name$/i.test(hint)) key = 'name';
        else if (/email/i.test(hint)) key = 'email';
        else if (/phone|mobile|whatsapp|tel/i.test(hint)) key = 'phone';
        else if (el.tagName === 'TEXTAREA' && !el.id) key = 'message';
        if (!data[key]) data[key] = rawVal;
      }
    } catch(err){}
    var payload = Object.assign({}, data, getUtms(), {
      tracking_id: PID,
      form_key: getFormKey(form, idx),
      form_name: getFormLabel(form, idx),
      site_domain: window.location.hostname || '',
      page_url: window.location.href
    });
    sendJson(WEBHOOK_EP, payload);
  }, true);

  track('PageView');
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scanForms);
  } else {
    scanForms();
  }
  setTimeout(scanForms, 1500);
  try {
    var timer = null;
    new MutationObserver(function(){
      clearTimeout(timer);
      timer = setTimeout(scanForms, 600);
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch(e){}

  window.scPixel = { track: track, scanForms: scanForms };
})();`;
}

async function scanWebsiteForForms(rawUrl: string, trackingId: string) {
  let parsed: URL;
  try {
    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    parsed = new URL(normalized);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { success: false, error: "Only http and https URLs are supported." };
    }
  } catch {
    return { success: false, error: "Invalid website URL." };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "simplecrm-form-detector/1.0",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    clearTimeout(timeout);

    if (!resp.ok) {
      return { success: false, error: `Website returned HTTP ${resp.status}.` };
    }

    const html = await resp.text();
    const pixelInstalled =
      html.includes("website-pixel") ||
      (Boolean(trackingId) && html.includes(trackingId));

    const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
    const inputRegex = /<(?:input|textarea|select)\b([^>]*)>/gi;
    const getAttr = (attrs: string, name: string): string => {
      const m = attrs.match(new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
      return (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim();
    };

    const discovered: Array<{
      form_key: string;
      form_name: string;
      page_url: string;
      site_domain: string;
      fields: Array<{ name: string; type: string; placeholder: string }>;
    }> = [];

    let formMatch: RegExpExecArray | null;
    let idx = 0;
    while ((formMatch = formRegex.exec(html)) !== null) {
      const formAttrs = formMatch[1] || "";
      const formInner = formMatch[2] || "";
      const role = getAttr(formAttrs, "role").toLowerCase();
      if (role === "search") {
        idx += 1;
        continue;
      }

      const fields: Array<{ name: string; type: string; placeholder: string }> = [];
      let hasPassword = false;
      let leadFieldCount = 0;
      let inputMatch: RegExpExecArray | null;

      while ((inputMatch = inputRegex.exec(formInner)) !== null) {
        const attrs = inputMatch[1] || "";
        const type = (getAttr(attrs, "type") || "text").toLowerCase();
        if (type === "password") hasPassword = true;
        if (["hidden", "submit", "button", "reset"].includes(type)) continue;

        const name = getAttr(attrs, "name") || getAttr(attrs, "id") || getAttr(attrs, "placeholder") || `field_${fields.length}`;
        const placeholder = getAttr(attrs, "placeholder");
        if (["email", "tel", "text", "textarea", ""].includes(type) || inputMatch[0].toLowerCase().startsWith("<textarea")) {
          leadFieldCount += 1;
        }
        fields.push({ name, type, placeholder });
      }

      if (!hasPassword && leadFieldCount > 0) {
        const idAttr = getAttr(formAttrs, "id");
        const nameAttr = getAttr(formAttrs, "name") || getAttr(formAttrs, "data-name") || getAttr(formAttrs, "aria-label");
        const path = parsed.pathname.replace(/\/+$/, "") || "/";
        const formKey = idAttr || nameAttr || `${path}#form-${idx}`;
        const formName = nameAttr || idAttr || `Form on ${path} (#${idx + 1})`;
        discovered.push({
          form_key: formKey,
          form_name: formName,
          page_url: parsed.toString(),
          site_domain: parsed.hostname,
          fields,
        });
      }
      idx += 1;
    }

    return {
      success: true,
      url: parsed.toString(),
      site_domain: parsed.hostname,
      pixel_installed: pixelInstalled,
      forms: discovered,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.name === "AbortError" ? "Timed out fetching that URL." : (err?.message || "Could not scan URL."),
    };
  }
}

