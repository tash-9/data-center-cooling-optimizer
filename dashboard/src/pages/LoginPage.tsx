import { FormEvent, useState } from "react";
import { login } from "../services/api";
import { Session } from "../types";

interface LoginPageProps {
  notice?: string;
  onLogin: (session: Session) => void;
}

export default function LoginPage({ notice, onLogin }: LoginPageProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError("Enter your username and password");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const session = await login(username, password);
      onLogin(session);
    } catch (err) {
      const message = err instanceof Error ? err.message : "login failed";
      setError(message === "Failed to fetch" ? "Cannot reach the server. Try again." : message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-dc-canvas px-4 py-10">
      <form
        onSubmit={submit}
        noValidate
        className="grid w-full max-w-sm gap-4 rounded-3xl bg-dc-card p-7 shadow-dc-card ring-1 ring-dc-line"
      >
        <div>
          <p className="m-0 text-[13px] tracking-wide text-dc-muted">Room 1 cooling</p>
          <h1 className="mt-1 mb-0 text-2xl font-semibold text-dc-ink">Sign in</h1>
          <p className="mt-2 mb-0 text-sm leading-relaxed text-dc-muted">
            View live temperature, forecast, and cooling alerts.
          </p>
        </div>
        <label className="grid gap-1.5 text-sm">
          Username
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="h-11 rounded-xl border border-dc-border bg-dc-canvas px-3 font-sans text-dc-ink"
            autoComplete="username"
            required
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 rounded-xl border border-dc-border bg-dc-canvas px-3 font-sans text-dc-ink"
            autoComplete="current-password"
            required
          />
        </label>
        {notice ? <p className="m-0 text-sm text-dc-warn-ink">{notice}</p> : null}
        {error ? (
          <p className="m-0 text-sm text-dc-crit" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy}
          className="h-11 rounded-xl border-0 bg-dc-primary px-4 font-sans font-semibold text-white hover:bg-dc-primary-hover disabled:opacity-70"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
