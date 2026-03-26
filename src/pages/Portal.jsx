// src/pages/Portal.jsx
import { useEffect, useState } from "react";
import "../styles/portal.css";
import { useNavigate } from "react-router-dom";
import loginImage from "../assets/logo_bila_waya.png";

export default function Portal() {
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState(false);
  const [packages, setPackages] = useState([]);
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [phone, setPhone] = useState("");
  const [showPopup, setShowPopup] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState("idle"); // idle | pending | success | failed
  const [paymentRef, setPaymentRef] = useState(null);

  // Load animation
  useEffect(() => {
    const t = setTimeout(() => setLoaded(true), 80);
    return () => clearTimeout(t);
  }, []);

  // Fetch packages from backend
  useEffect(() => {
    fetch("http://127.0.0.1:5000/api/packages")
      .then((res) => res.json())
      .then((data) => {
        if (data.packages) {
          setPackages(data.packages);
          console.log(data.packages)
        }
      })
      .catch((err) => console.error("Error fetching packages:", err));
  }, []);

  const handlePayNow = async () => {
    if (!phone) {
      alert("Enter phone number first");
      return;
    }

    if (!selectedPackage) {
      alert("Select a package first");
      return;
    }

    let normalizedPhone = phone.trim();

    if (normalizedPhone.startsWith("07")) {
      normalizedPhone = "254" + normalizedPhone.substring(1);
    } else if (normalizedPhone.startsWith("+254")) {
      normalizedPhone = normalizedPhone.substring(1);
    } else if (normalizedPhone.startsWith("01")) {
      normalizedPhone = "254" + normalizedPhone.substring(1);
    };

    const payload = {
      phone_number: normalizedPhone,
      amount: selectedPackage.price ?? 1,
      reference: selectedPackage.id?? 'Test50',
    };

    console.log(payload)

    try {
      const response = await fetch(
        "http://127.0.0.1:5000/initiate_push",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "STK Push failed");
      }

      console.log("STK Push initiated:", data);

      const checkoutRef = data?.CheckoutRequestID;
      if (!checkoutRef) {
        throw new Error("No CheckoutRequestID returned from STK Push");
      }

      setPaymentRef(checkoutRef);
      setPaymentStatus("pending");

      setShowPopup(true);
    } catch (error) {
      console.error("❌ STK Push error:", error);
      alert(error.message || "Failed to send STK Push");
    }
  };

  // payment polling
  useEffect(() => {
    if (paymentStatus !== "pending" || !paymentRef) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(
          `http://127.0.0.1:5000/payment_status?checkout_request_id=${paymentRef}`,
        );
        const data = await res.json();

        console.log("Polling payment status:", data.status);

        if (data.status === "success") {
          setPaymentStatus("success");
          setSelectedPackage(null);
          setPhone("");
          clearInterval(interval);

          // ✅ show success modal for 3s
          setTimeout(() => setShowPopup(false), 3000);
        }

        if (data.status === "failed") {
          setPaymentStatus("failed");
          clearInterval(interval);

          // ✅ show failure modal for 3s
          setTimeout(() => setShowPopup(false), 3000);
        }
      } catch (err) {
        console.error("Payment polling error:", err);
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [paymentStatus, paymentRef]);

  return (
    <div className={`portal-full ${loaded ? "show" : ""}`}>
      <h1 className="portal-title">Bila Waya</h1>
      <p className="support-phone">0706 239 624</p>

      <img src={loginImage} alt="Login" className="login-logo" />

      <h2 className="subtitle">Buy a Package</h2>

      <div className="packages-grid">
        {packages.map((pkg, i) => (
          <div
            className={`package-box ${
              selectedPackage?.title === pkg.title ? "selected" : ""
            }`}
            key={i}
            style={{ animationDelay: `${i * 120}ms` }}
          >
            <span>{pkg.title}</span>
            <button onClick={() => setSelectedPackage(pkg)}>
              KE {pkg.price}
            </button>
          </div>
        ))}
      </div>

      <input
        className="phone-input"
        placeholder="Enter phone 2547XXXXXXXX"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
      />

      <button className="btn big pay" onClick={handlePayNow}>
        Pay Now
      </button>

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
                <p className="mpesa-success">✅ Payment Successful!</p>
              )}

              {paymentStatus === "failed" && (
                <p className="mpesa-failed">❌ Payment Failed</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
