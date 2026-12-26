import { useEffect, useState } from "react";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import { SESSION_EXPIRED_EVENT, clearSession, getSession } from "./services/api";
import { Session } from "./types";

export default function App() {
  const [session, setSession] = useState<Session>(getSession());
  const [sessionMessage, setSessionMessage] = useState("");

  useEffect(() => {
    function onExpired() {
      clearSession();
      setSession({ token: null, role: null, username: null });
      setSessionMessage("Session expired");
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  if (!session.token) {
    return (
      <LoginPage
        notice={sessionMessage}
        onLogin={(next) => {
          setSessionMessage("");
          setSession(next);
        }}
      />
    );
  }

  return (
    <DashboardPage
      session={session}
      onLogout={() => {
        clearSession();
        setSession({ token: null, role: null, username: null });
      }}
    />
  );
}
