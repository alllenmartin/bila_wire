import { useState, useEffect } from "react";
import "../styles/login.css";

export default function Login() {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setLoaded(true), 80);
    return () => clearTimeout(t);
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    console.log({ phone, password });
    alert("Login submitted!");
  };

  return (
    <div className={`login-full ${loaded ? "show" : ""}`}>
      <div className="login-card">
        <h1 className="login-title">Bila Waya Login</h1>
        <p className="support-phone">0706 239 624</p>

        <form onSubmit={handleSubmit} className="login-form">
          <input
            type="text"
            placeholder="Enter phone 2547XXXXXXXX"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <input
            type="password"
            placeholder="Enter password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="submit" className="btn big pay">
            Login
          </button>
        </form>
      </div>
    </div>
  );
}
