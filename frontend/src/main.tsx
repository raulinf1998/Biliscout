import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App";
import { registerSW } from "virtual:pwa-register";
import { wipeBrowserStorage } from "./lib/offline";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Se borra CUALQUIER resto de versiones anteriores en este navegador: a partir
// de ahora las fotos y los datos solo viven en el servidor.
void wipeBrowserStorage();

// Service worker: solo precachea la carcasa (HTML/JS/CSS) para que la app abra.
// Ni la API ni las fotos se guardan en el navegador.
registerSW({ immediate: true });

window.addEventListener("offline", () => {
  console.warn("[Biliscout] Sin conexión: no se pueden cargar datos ni subir fotos.");
});
