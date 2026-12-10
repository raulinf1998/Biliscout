import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Shell } from "./components/Shell";
import { Dashboard } from "./pages/Dashboard";
import { Pokedex } from "./pages/Pokedex";
import { SpeciesPage } from "./pages/SpeciesDetail";
import { AddSpecies } from "./pages/AddSpecies";
import { MapPage } from "./pages/MapPage";
import { Album } from "./pages/Album";
import { Targets } from "./pages/Targets";
import { Achievements } from "./pages/Achievements";
import { Stats } from "./pages/Stats";
import { SettingsPage } from "./pages/SettingsPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Dashboard />} />
          <Route path="pokedex" element={<Pokedex />} />
          <Route path="pokedex/:id" element={<SpeciesPage />} />
          <Route path="anadir" element={<AddSpecies />} />
          <Route path="mapa" element={<MapPage />} />
          <Route path="album" element={<Album />} />
          <Route path="objetivos" element={<Targets />} />
          <Route path="logros" element={<Achievements />} />
          <Route path="estadisticas" element={<Stats />} />
          <Route path="ajustes" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
