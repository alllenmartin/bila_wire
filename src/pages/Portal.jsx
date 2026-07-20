// src/pages/Portal.jsx
import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import "../styles/portal.css";
import loginImage from "../assets/logo_bila_waya.png";

/* ------------------------------------------------------------------ */
/*  Config — point these at your NAS/payment backend + billing system  */
/*  Set VITE_MPESA_API_BASE / VITE_BILLING_API_BASE in a .env file so   */
/*  you can swap the ngrok URL without touching code (see .env.example)*/
/* ------------------------------------------------------------------ */
const NAS_API_BASE = (import.meta.env.VITE_MPESA_API_BASE || "http://127.0.0.1:5000").replace(/\/$/, "");
const BILLING_API_BASE = (import.meta.env.VITE_BILLING_API_BASE || NAS_API_BASE).replace(/\/$/, "");

/* ngrok's free tier shows an HTML "you are about to visit..." interstitial
   to browser requests unless this header is present — harmless to send
   even against a non-ngrok host. */
const JSON_HEADERS = {
  "Content-Type": "application/json",
  "ngrok-skip-browser-warning": "true",
};

/* Real Hotspot Module endpoints from the billing platform's captive-portal
   API — these are the ones this file actually wires up below. */
const VOUCHER_AUTH_URL = `${BILLING_API_BASE}/api/v1/hotspot/auth/voucher`;
const accountingUrl = (sessionId, action) =>
  `${BILLING_API_BASE}/api/v1/hotspot/accounting/${sessionId}/${action}`;

/* The docs give the short error code (e.g. "voucher_used") but not the exact
   response envelope, so redeemVoucher() checks a few common spots for it. */
const VOUCHER_ERROR_MESSAGES = {
  not_found: "That voucher code doesn't exist — check and try again.",
  voucher_void: "This voucher has been voided.",
  voucher_used: "This voucher has already been used.",
  voucher_expired: "This voucher has expired.",
  conflict: "This device already has an active session.",
  nas_authorization_failed: "We couldn't get you online. Please ask staff for help.",
  session_error: "We couldn't get you online. Please ask staff for help.",
};

/* Dummy/fallback plans — shown instantly and used if the live catalog
   can't be reached, so the portal never looks broken to a walk-up user. */
const FALLBACK_PACKAGES = [
  { id: "10d0f990-db74-4cd4-82af-8da16c76fa3d", title: "1 Hour", price: 1, duration_minutes: 60, tag: "Quick browse" },
  { id: "dummy-2", title: "3 Hours", price: 25, duration_minutes: 180, tag: "Popular" },
  { id: "dummy-3", title: "6 Hours", price: 45, duration_minutes: 360, tag: null },
  { id: "dummy-4", title: "24 Hours", price: 80, duration_minutes: 1440, tag: "Best value" },
  { id: "dummy-5", title: "7 Days", price: 400, duration_minutes: 10080, tag: null },
];

/* Captive-portal NAS redirects (MikroTik/RADIUS walled garden) usually
   append identifying params to the splash URL — pull them in if present. */
function readDeviceContext() {
  const params = new URLSearchParams(window.location.search);
  return {
    device_mac: params.get("mac") || params.get("client-mac") || null,
    device_ip: params.get("ip") || null,
    site_id: params.get("site") || params.get("ap") || "default-site",
    link_login: params.get("link-login-only") || null,
  };
}

function durationLabel(minutes) {
  if (!minutes) return "";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} hr`;
  return `${Math.round(minutes / 1440)} day${minutes >= 2880 ? "s" : ""}`;
}

function packageIcon(minutes = 0) {
  if (minutes <= 60) return "⚡";
  if (minutes <= 360) return "☕";
  if (minutes <= 1440) return "🌙";
  return "📅";
}

export default function Portal() {
  const [loaded, setLoaded] = useState(false);
  const [packages, setPackages] = useState(FALLBACK_PACKAGES);
  const [usingFallbackData, setUsingFallbackData] = useState(true);
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [phone, setPhone] = useState("");
  const [showPopup, setShowPopup] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState("idle"); // idle | pending | success | failed
  const [paymentRef, setPaymentRef] = useState(null);
  const [toast, setToast] = useState(null); // { type, message }

  // Voucher / hotspot-session state — this is the real Hotspot Module flow
  const [showVoucherForm, setShowVoucherForm] = useState(false);
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherStatus, setVoucherStatus] = useState("idle"); // idle | checking
  const [session, setSession] = useState(null); // active session from /auth/voucher
  const sessionStartRef = useRef(null);

  const deviceCtx = useMemo(() => readDeviceContext(), []);

  const notify = useCallback((message, type = "error") => {
    setToast({ message, type });
    window.clearTimeout(notify._t);
    notify._t = window.setTimeout(() => setToast(null), 4000);
  }, []);

  // Entrance animation
  useEffect(() => {
    const t = setTimeout(() => setLoaded(true), 80);
    return () => clearTimeout(t);
  }, []);

  // Fetch live plans from the billing platform's Hotspot Module API. Fallback
  // dummy data is only used when the request itself can't be completed
  // (network error / non-2xx) — an empty-but-successful response is trusted
  // as-is rather than silently swapped for the dummy plans.
  useEffect(() => {
    let cancelled = false;
    // Goes through this app's own backend (see routes/mpesa_routes.py
    // GET /api/plans), which logs into the billing platform itself and
    // proxies to the billing platform — the token itself never ships to
    // this public captive-portal page.
    fetch(`${NAS_API_BASE}/api/plans`, { headers: JSON_HEADERS })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((body) => {
        if (cancelled) return;
        const rawPlans = Array.isArray(body?.data) ? body.data : [];
        const mapped = rawPlans
          .filter((p) => p.is_active !== false)
          .map((p) => ({
            id: p.id,
            title: p.name,
            price: Number(p.price),
            duration_minutes: p.duration_minutes,
            device_limit: p.device_limit,
            data_cap_mb: p.data_cap_mb,
            tag: p.data_cap_mb ? `${(p.data_cap_mb / 1024).toFixed(p.data_cap_mb % 1024 === 0 ? 0 : 1)}GB` : null,
          }));
        setPackages(mapped);
        setUsingFallbackData(false);
      })
      .catch((err) => {
        console.warn("Could not reach billing plans endpoint, showing sample plans:", err.message);
        if (!cancelled) {
          setPackages(FALLBACK_PACKAGES);
          setUsingFallbackData(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const normalizePhone = (raw) => {
    let p = raw.trim();
    if (p.startsWith("07") || p.startsWith("01")) p = "254" + p.substring(1);
    else if (p.startsWith("+254")) p = p.substring(1);
    return p;
  };

  const handlePayNow = async () => {
    if (!selectedPackage) {
      notify("Please select a package first.");
      return;
    }
    if (!phone.trim()) {
      notify("Please enter your phone number.");
      return;
    }

    const normalizedPhone = normalizePhone(phone);
    // Keys must match initiate_stk_push(phone_number, amount, order_id, description, device_mac)
    // exactly — the backend unpacks this JSON body via **request_form, so any
    // extra or missing key raises a TypeError server-side.
    // device_mac is required so the M-Pesa callback can redeem the minted
    // voucher straight onto this device — same value already used below
    // for the manual voucher-auth call, from the captive-portal redirect params.
    const payload = {
      phone_number: normalizedPhone,
      amount: selectedPackage.price ?? 1,
      order_id: String(selectedPackage.id ?? "Test50"),
      description: selectedPackage.title ?? "Hotspot access",
      device_mac: deviceCtx.device_mac || "00:00:00:00:00:00",
    };

    try {
      const response = await fetch(`${NAS_API_BASE}/stk-push`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "STK Push failed");

      const checkoutRef = data?.checkout_request_id || data?.CheckoutRequestID;
      if (!checkoutRef) throw new Error("No checkout_request_id returned from STK Push");

      setPaymentRef(checkoutRef);
      setPaymentStatus("pending");
      setShowPopup(true);
    } catch (error) {
      console.error("STK Push error:", error);
      notify(error.message || "Failed to send STK Push. Please try again.");
    }
  };

  /* ---------------------------------------------------------------- */
  /*  Voucher auth — POST /api/v1/hotspot/auth/voucher                 */
  /*  codeOverride lets the M-Pesa flow redeem automatically once the   */
  /*  backend mints a voucher for a completed payment (see polling      */
  /*  effect below); silent suppresses the "enter a code" nag for that. */
  /* ---------------------------------------------------------------- */
  const redeemVoucher = async (codeOverride, { silent = false } = {}) => {
    const codeToUse = (codeOverride ?? voucherCode).trim();
    if (!codeToUse) {
      if (!silent) notify("Enter your voucher code.");
      return;
    }
    setVoucherStatus("checking");
    try {
      const res = await fetch(VOUCHER_AUTH_URL, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          code: codeToUse.toUpperCase(),
          device_mac: deviceCtx.device_mac || "00:00:00:00:00:00",
          site_id: deviceCtx.site_id,
        }),
      });
      const body = await res.json().catch(() => ({}));

      if (res.status === 201) {
        setSession(body.data);
        sessionStartRef.current = Date.now();
        notify("Connected! Enjoy your Wi-Fi.", "success");
        return;
      }

      const errCode = body?.error?.code || body?.code || body?.error;
      throw new Error(
        VOUCHER_ERROR_MESSAGES[errCode] ||
          body?.message ||
          `Voucher redemption failed (${res.status}).`
      );
    } catch (error) {
      notify(
        silent
          ? `Payment received, but connecting you automatically failed: ${error.message} Please try your voucher code manually, or ask staff for help.`
          : error.message
      );
    } finally {
      setVoucherStatus("idle");
    }
  };

  // Poll payment status, then bridge straight into a hotspot session once
  // the backend confirms payment and mints a voucher for it.
  useEffect(() => {
    if (paymentStatus !== "pending" || !paymentRef) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(
          `${NAS_API_BASE}/stk-push/status?checkout_request_id=${paymentRef}`,
          { headers: JSON_HEADERS }
        );
        const data = await res.json();

        if (data.status === "completed") {
          setPaymentStatus("success");
          clearInterval(interval);

          if (data.voucher_code) {
            await redeemVoucher(data.voucher_code, { silent: true });
          } else {
            // Backend hasn't been updated to mint+return a voucher_code yet —
            // see stk_push_status()/mpesa_callback() on the Flask side.
            notify(
              "Payment received! Ask staff to connect you while we finish wiring automatic connection.",
              "success"
            );
          }

          setSelectedPackage(null);
          setPhone("");
          setTimeout(() => setShowPopup(false), 3000);
        }

        if (data.status === "failed") {
          setPaymentStatus("failed");
          clearInterval(interval);
          setTimeout(() => setShowPopup(false), 3000);
        }
      } catch (err) {
        console.error("Payment polling error:", err);
      }
    }, 3000);

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentStatus, paymentRef]);

  /* ---------------------------------------------------------------- */
  /*  Interim accounting — POST .../accounting/{id}/interim every 5min  */
  /*  NOTE: real byte counters live on your NAS/RADIUS, not the browser. */
  /*  Wire input_octets/output_octets to your NAS's Interim-Update once  */
  /*  you're fronting real accounting — these are placeholders so the    */
  /*  endpoint contract is exercised end-to-end today.                   */
  /* ---------------------------------------------------------------- */
  useEffect(() => {
    if (!session || session.status !== "active") return;

    const interval = setInterval(() => {
      const session_time_seconds = Math.floor(
        (Date.now() - sessionStartRef.current) / 1000
      );
      fetch(accountingUrl(session.id, "interim"), {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          input_octets: 0,
          output_octets: 0,
          session_time_seconds,
        }),
      }).catch((err) => console.warn("Interim accounting ping failed:", err));
    }, 5 * 60 * 1000);

    return () => clearInterval(interval);
  }, [session]);

  /* ---------------------------------------------------------------- */
  /*  Stop accounting — POST .../accounting/{id}/stop                   */
  /* ---------------------------------------------------------------- */
  const stopSession = useCallback(
    (cause = "User-Request") => {
      if (!session) return;
      const session_time_seconds = Math.floor(
        (Date.now() - sessionStartRef.current) / 1000
      );
      const payload = JSON.stringify({
        input_octets: 0,
        output_octets: 0,
        session_time_seconds,
        terminate_cause: cause,
      });
      // sendBeacon fires reliably even as the tab/page is closing.
      const sent = navigator.sendBeacon?.(
        accountingUrl(session.id, "stop"),
        new Blob([payload], { type: "application/json" })
      );
      if (!sent) {
        fetch(accountingUrl(session.id, "stop"), {
          method: "POST",
          headers: JSON_HEADERS,
          body: payload,
          keepalive: true,
        }).catch((err) => console.warn("Stop accounting call failed:", err));
      }
    },
    [session]
  );

  // Fire a stop call automatically if the tab/page closes mid-session
  useEffect(() => {
    if (!session) return;
    const handler = () => stopSession();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [session, stopSession]);

  const handleDisconnect = () => {
    stopSession();
    setSession(null);
    setVoucherCode("");
  };

  const step = !selectedPackage ? 1 : !phone.trim() ? 2 : 3;

  return (
    <div className="portal-shell">
      <div className={`portal-full ${loaded ? "show" : ""}`}>
        <header className="portal-header">
          <img src={loginImage} alt="Bila Waya" className="login-logo" />
          <div className="brand-block">
            <h1 className="portal-title">Bila Waya</h1>
            <p className="brand-tag">Fast &amp; reliable Wi-Fi, wherever you are</p>
          </div>
          <a href="tel:0706239624" className="support-pill">
            <span className="support-dot" />
            0706 239 624
          </a>
        </header>

        {usingFallbackData && (
          <div className="fallback-banner">
            Showing sample plans — live pricing will appear once connected.
          </div>
        )}

        {!session && !showVoucherForm && (
          <ol className="stepper">
            <li className={step >= 1 ? "active" : ""}>
              <span>1</span>Choose plan
            </li>
            <li className={step >= 2 ? "active" : ""}>
              <span>2</span>Enter number
            </li>
            <li className={step >= 3 ? "active" : ""}>
              <span>3</span>Pay &amp; connect
            </li>
          </ol>
        )}

        {session ? (
          <div className="checkout-card connected-card">
            <span className="connected-badge">✅ Connected</span>
            <p className="connected-text">
              You're online via voucher <strong>{session.voucher_code}</strong>.
            </p>
            <div className="session-meta">
              <span>Session ID</span>
              <code>{session.id}</code>
            </div>
            <button className="btn big pay" onClick={handleDisconnect}>
              Disconnect
            </button>
          </div>
        ) : showVoucherForm ? (
          <div className="checkout-card">
            <button
              type="button"
              className="change-plan"
              onClick={() => setShowVoucherForm(false)}
            >
              ← Back to plans
            </button>

            <label className="field-label" htmlFor="voucher-input">
              Voucher code
            </label>
            <input
              id="voucher-input"
              className="phone-input voucher-input"
              placeholder="e.g. K7M2P9QRXT"
              value={voucherCode}
              onChange={(e) => setVoucherCode(e.target.value)}
              autoFocus
            />

            <button
              className="btn big pay"
              onClick={() => redeemVoucher()}
              disabled={voucherStatus === "checking"}
            >
              {voucherStatus === "checking" ? "Checking…" : "Connect with voucher"}
            </button>
          </div>
        ) : !selectedPackage ? (
          <>
            <h2 className="subtitle">Choose your package</h2>
            <div className="packages-grid">
              {packages.map((pkg, i) => (
                <button
                  type="button"
                  key={pkg.id ?? pkg.title ?? i}
                  className="package-box"
                  style={{ animationDelay: `${i * 90}ms` }}
                  onClick={() => setSelectedPackage(pkg)}
                >
                  {pkg.tag && <span className="package-tag">{pkg.tag}</span>}
                  <span className="package-icon">{packageIcon(pkg.duration_minutes)}</span>
                  <span className="package-name">{pkg.title}</span>
                  {pkg.duration_minutes ? (
                    <span className="package-duration">{durationLabel(pkg.duration_minutes)} access</span>
                  ) : null}
                  <span className="package-price">KES {pkg.price}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              className="voucher-toggle"
              onClick={() => setShowVoucherForm(true)}
            >
              Have a voucher code instead?
            </button>
          </>
        ) : (
          <div className="checkout-card">
            <button
              type="button"
              className="change-plan"
              onClick={() => setSelectedPackage(null)}
            >
              ← Change plan
            </button>

            <div className="checkout-summary">
              <span className="package-icon">{packageIcon(selectedPackage.duration_minutes)}</span>
              <div className="checkout-summary-info">
                <span className="package-name">{selectedPackage.title}</span>
                {selectedPackage.duration_minutes ? (
                  <span className="package-duration">
                    {durationLabel(selectedPackage.duration_minutes)} access
                  </span>
                ) : null}
              </div>
              <span className="package-price">KES {selectedPackage.price}</span>
            </div>

            <label className="field-label" htmlFor="phone-input">
              M-Pesa number
            </label>
            <input
              id="phone-input"
              className="phone-input"
              placeholder="Enter phone 2547XXXXXXXX"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoFocus
            />

            <button className="btn big pay" onClick={handlePayNow}>
              Pay KES {selectedPackage.price} &amp; Connect
            </button>
          </div>
        )}

        <footer className="portal-footer">
          <span>🔒 Secure checkout</span>
          <span className="dot-sep">•</span>
          <span>Powered by Bila Waya Billing</span>
        </footer>
      </div>

      {toast && <div className={`toast toast-${toast.type}`}>{toast.message}</div>}

      {showPopup && (
        <div className="mpesa-overlay">
          <div className="mpesa-popup slide-down">
            <div className="mpesa-header">
              <span className="mpesa-logo">M-PESA</span>
            </div>

            <div className="mpesa-body">
              {paymentStatus === "pending" && (
                <>
                  <p className="mpesa-title">STK Push Sent</p>
                  <p className="mpesa-text">
                    Enter your M-PESA PIN on your phone to complete the payment.
                  </p>
                  <div className="mpesa-spinner"></div>
                  <p className="mpesa-amount">
                    {selectedPackage
                      ? `KES ${selectedPackage.price} – ${selectedPackage.title}`
                      : ""}
                  </p>
                  <p className="mpesa-phone">To: {phone}</p>
                </>
              )}

              {paymentStatus === "success" && (
                <>
                  <p className="mpesa-success">✅ Payment Successful!</p>
                  <p className="mpesa-text">Connecting you to Wi-Fi now…</p>
                </>
              )}

              {paymentStatus === "failed" && (
                <p className="mpesa-failed">❌ Payment Failed — please try again.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}