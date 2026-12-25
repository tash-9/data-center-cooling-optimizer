import { FormEvent, useState } from "react";
import { login } from "../services/api";
import { Session } from "../types";

interface LoginPageProps {
  onLogin: (session: Session) => void;
}

export default function LoginPage({ onLogin }: LoginPageProps) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin123");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      const session = await login(username, password);
      onLogin(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "login failed");
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-dc-canvas px-4 py-10">
      <form
        onSubmit={submit}
        className="grid w-full max-w-sm gap-4 rounded-xl border border-dc-line bg-white p-6 shadow-sm"
      >
        <div>
          <h1 className="m-0 text-xl font-semibold text-dc-ink">Cooling Dashboard</h1>
          <p className="mt-1 text-sm text-dc-muted">Sign in to view live room data.</p>
        </div>
        <label className="grid gap-1.5 text-sm">
          Username
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="h-11 rounded-lg border border-dc-border px-3 font-sans"
            autoComplete="username"
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 rounded-lg border border-dc-border px-3 font-sans"
            autoComplete="current-password"
          />
        </label>
        {error ? <p className="m-0 text-sm text-dc-crit">{error}</p> : null}
        <button
          type="submit"
          className="h-11 rounded-lg border-0 bg-dc-primary px-4 font-sans font-semibold text-white hover:bg-dc-primary-hover"
        >
          Sign in
        </button>
      </form>
    </div>
  );
}