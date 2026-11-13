import { ArrowLeftRight, ChartLine, Clock, Ellipsis, FileText, Landmark, LayoutDashboard, Hourglass, Settings, Target, Wallet, type LucideIcon } from 'lucide-react';

export interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly icon: LucideIcon;
}

/** The five main sections (spec §11). On phones they form the bottom bar. */
export const PRIMARY_NAV: readonly NavItem[] = [
  { to: '/', label: 'Inicio', icon: LayoutDashboard },
  { to: '/movimientos', label: 'Movimientos', icon: ArrowLeftRight },
  { to: '/inversiones', label: 'Inversiones', icon: Landmark },
  { to: '/objetivos', label: 'Objetivos', icon: Target },
  { to: '/mas', label: 'Más', icon: Ellipsis },
];

/** What lives under "Más" on phones; shown directly in the PC sidebar (spec §11). */
export const SECONDARY_NAV: readonly NavItem[] = [
  { to: '/cuentas', label: 'Cuentas', icon: Wallet },
  { to: '/pendientes', label: 'Pendientes', icon: Hourglass },
  { to: '/proyecciones', label: 'Proyecciones', icon: ChartLine },
  { to: '/historial', label: 'Historial', icon: Clock },
  { to: '/reportes', label: 'Reportes', icon: FileText },
  { to: '/configuracion', label: 'Configuración', icon: Settings },
];
