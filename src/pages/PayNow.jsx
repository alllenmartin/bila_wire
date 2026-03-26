// src/components/PayNow.jsx
import { useState, useEffect } from "react";
import "../styles/paynow.css";

export default function PayNow() {
  const [phone, setPhone] = useState("");
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [loaded, setLoaded] = useState(false);

  const packages = [
    { title: "2 Hour Unlimited", price: 10 },
    { title: "4 Hour Unlimited", price: 15 },
    { title: "8 Hour Unlimited", price: 20 },
    { title: "12 Hour Unlimited", price: 50 },
    { title: "24 Hour Unlimited", price: 80 },
  ];

  useEffect(() => {
    const t = setTimeout(() => setLoaded(true), 80);
    return () => clearTimeout(t);
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!selectedPackage || !phone) {
      alert("Please enter phone and select a package!");
      return;
    }
    console.log({ phone, selectedPackage });
    alert(`Payment of KE ${selectedPackage.price} submitted!`);
  };

  return (
    <div className={`paynow-full ${loaded ? "show" : ""}`}>
      <div className="paynow-card">
        <h1 className="paynow-title">Bila Waya Payment</h1>
        <p className="support-phone">0706 239 624</p>

        <form onSubmit={handleSubmit} className="paynow-form">
          <select
            value={selectedPackage?.title || ""}
            onChange={(e) =>
              setSelectedPackage(
                packages.find((p) => p.title === e.target.value)
              )
            }
          >
            <option value="" disabled>
              Select a package
            </option>
            {packages.map((pkg, i) => (
              <option key={i} value={pkg.title}>
                {pkg.title} - KE {pkg.price}
              </option>
            ))}
          </select>

          <input
            type="text"
            placeholder="Enter phone 2547XXXXXXXX"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />

          <button type="submit" className="btn big pay">
            Pay Now
          </button>
        </form>
      </div>
    </div>
  );
}
