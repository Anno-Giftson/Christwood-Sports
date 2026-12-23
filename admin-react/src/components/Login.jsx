import { useState } from "react";
import { supabase } from "../lib/supabase";

export function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function backToPortal(event) {
    if (window.parent === window) return;
    event.preventDefault();
    window.parent.postMessage({ type: "csw-open-public" }, window.location.origin);
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (signInError) setError(signInError.message);
    setBusy(false);
  }

  return (
    <div className="centered-page login-page">
      <div className="login-card">
        <div className="login-brand">
          <img src="../christwood-logo-192.png" alt="" width="56" height="56" />
          <div>
            <span>Christwood School</span>
            <strong>Athletics Admin</strong>
          </div>
        </div>
        <h1>Sign in</h1>
        <p className="login-lede">
          Use the same staff account you use for the main athletics portal. This is the new React admin shell.
        </p>
        <form onSubmit={submit} className="login-form">
          <label>
            <span>Email</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              placeholder="you@christwood.edu.in"
            />
          </label>
          <label>
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              placeholder="Your portal password"
            />
          </label>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <button className="button button-primary button-wide" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <div className="login-footer">
          <a href="../index.html" target="_top" onClick={backToPortal}>← Back to the public portal</a>
          <span>All admin modules · Live Supabase data</span>
        </div>
      </div>
    </div>
  );
}
