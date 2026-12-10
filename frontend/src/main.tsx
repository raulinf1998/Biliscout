import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App";
import { registerSW } from "virtual:pwa-register";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service worker: precachea el shell de la app para uso offline.
registerSW({
  immediate: true,
  onOfflineReady() {
    console.info("[Biliscout] Listo para funcionar sin conexión.");
  },
});

// Avisa al usuario cuando cambie la conectividad.
window.addEventListener("offline", () => {
  console.warn("[Biliscout] Sin conexión: los cambios se guardarán localmente.");
});
