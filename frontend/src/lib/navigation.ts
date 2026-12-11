/** Definición única de la navegación de Biliscout.
 *
 * Vive fuera del componente para poder comprobarla con pruebas: si una sección
 * nueva no aparece ni en la barra inferior ni en el menú «Más», el móvil se
 * queda sin forma de llegar a ella (pasó con Ajustes).
 */

import {
  Home, BookOpen, PlusCircle, Map as MapIcon, Camera, Target, Award,
  BarChart3, Settings as SettingsIcon, Plus,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  /** Icono de lucide (se tipa como `any` para no acoplar los datos a React). */
  icon: any;
  group?: string;
}

export const NAV: NavItem[] = [
  { to: "/", label: "Inicio", icon: Home, group: "principal" },
  { to: "/pokedex", label: "Pokédex", icon: BookOpen, group: "principal" },
  { to: "/anadir", label: "Añadir especie", icon: PlusCircle, group: "principal" },
  { to: "/mapa", label: "Mapa", icon: MapIcon, group: "principal" },
  { to: "/album", label: "Álbum", icon: Camera, group: "colección" },
  { to: "/objetivos", label: "Objetivos", icon: Target, group: "colección" },
  { to: "/logros", label: "Logros", icon: Award, group: "colección" },
  { to: "/estadisticas", label: "Estadísticas", icon: BarChart3, group: "colección" },
  { to: "/ajustes", label: "Ajustes", icon: SettingsIcon, group: "sistema" },
];

export const MOBILE_NAV: NavItem[] = [
  { to: "/", label: "Inicio", icon: Home },
  { to: "/pokedex", label: "Pokédex", icon: BookOpen },
  { to: "/anadir", label: "Añadir", icon: Plus },
  { to: "/mapa", label: "Mapa", icon: MapIcon },
  { to: "/album", label: "Álbum", icon: Camera },
];

export const MOBILE_MORE: (NavItem & { desc: string })[] = [
  { to: "/objetivos", label: "Objetivos", icon: Target, desc: "Listas de especies que quieres ver" },
  { to: "/logros", label: "Logros", icon: Award, desc: "Progreso y desbloqueos" },
  { to: "/estadisticas", label: "Estadísticas", icon: BarChart3, desc: "Números de tu colección" },
  { to: "/ajustes", label: "Ajustes", icon: SettingsIcon, desc: "Tema, fuentes, copias y token" },
];

/** Rutas que no están en la barra inferior: si estamos en una, «Más» se marca. */
export const MORE_PATHS = MOBILE_MORE.map((m) => m.to);
