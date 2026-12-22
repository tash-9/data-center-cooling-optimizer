import { useState } from "react";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import { clearSession, getSession } from "./services/api";

export default function App() {
  const [session, setSession] = useState(getSession());

  if (!session.token) {
    return <LoginPage onLogin={setSession} />;
  }

  return (
    <DashboardPage
      session={session}
      onLogout={() => {
        clearSession();
        setSession({});
      }}
    />
  );
}
