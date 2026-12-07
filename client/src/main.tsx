import { createRoot } from "react-dom/client";
import App from "./App";
import { useEffect } from "react";
import "./index.css";

// Mount the lightweight public shell; portal services are lazy-loaded by its route.
const rootElement = document.getElementById("root")!;

// Render app function
function BootReady() {
  useEffect(() => {
    (window as any).__APP_BOOTED__ = true;
    try { sessionStorage.removeItem('sowa-cache-recovery-attempted'); } catch { /* storage unavailable */ }
  }, []);
  return <App />;
}
function renderApp() { createRoot(rootElement).render(<BootReady />); }

renderApp();
