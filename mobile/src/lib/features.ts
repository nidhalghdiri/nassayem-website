import { router } from 'expo-router';
import {
  CalendarSearch,
  ChartPie,
  Banknote,
  Bell,
  Building2,
  CalendarDays,
  CalendarOff,
  ClipboardCheck,
  ClipboardList,
  ConciergeBell,
  Contact,
  FileText,
  Gavel,
  HandCoins,
  IdCard,
  KeyRound,
  Landmark,
  MessageCircle,
  Receipt,
  ScrollText,
  Shirt,
  ShoppingCart,
  Target,
  Undo2,
  UsersRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react-native';

/**
 * Every area of the app. Features marked `live` have screens;
 * the others open a "coming soon" page so the navigation already shows where
 * the app is going.
 */
export type FeatureKey =
  // Reception
  | 'reservations'
  | 'checkInOut'
  | 'customers'
  | 'units'
  | 'availability'
  | 'occupancy'
  // Finance
  | 'payments'
  | 'statement'
  | 'returns'
  | 'expenses'
  | 'purchases'
  | 'salesTarget'
  | 'dailyReport'
  // Tasks
  | 'tasks'
  | 'maintenance'
  | 'laundry'
  // Human resources
  | 'employeeInfo'
  | 'leave'
  | 'salary'
  | 'penalties'
  // App
  | 'messages'
  | 'notifications';

export type SoonFeature = Exclude<FeatureKey, 'tasks'>;

export const FEATURES: Record<FeatureKey, { icon: LucideIcon; color: string; live: boolean }> = {
  reservations: { icon: CalendarDays, color: '#7c3aed', live: true },
  checkInOut: { icon: KeyRound, color: '#0891b2', live: true },
  customers: { icon: Contact, color: '#2563eb', live: true },
  units: { icon: Building2, color: '#0d9488', live: true },
  availability: { icon: CalendarSearch, color: '#059669', live: true },
  occupancy: { icon: ChartPie, color: '#e11d48', live: true },

  payments: { icon: HandCoins, color: '#16a34a', live: true },
  statement: { icon: ScrollText, color: '#0f766e', live: true },
  returns: { icon: Undo2, color: '#dc2626', live: false },
  expenses: { icon: Receipt, color: '#d97706', live: false },
  purchases: { icon: ShoppingCart, color: '#db2777', live: false },
  salesTarget: { icon: Target, color: '#4f46e5', live: true },
  dailyReport: { icon: FileText, color: '#0369a1', live: true },

  tasks: { icon: ClipboardList, color: '#2a7475', live: true },
  maintenance: { icon: Wrench, color: '#ea580c', live: false },
  laundry: { icon: Shirt, color: '#0891b2', live: false },

  employeeInfo: { icon: IdCard, color: '#2563eb', live: false },
  leave: { icon: CalendarOff, color: '#7c3aed', live: false },
  salary: { icon: Banknote, color: '#16a34a', live: false },
  penalties: { icon: Gavel, color: '#dc2626', live: false },

  messages: { icon: MessageCircle, color: '#059669', live: false },
  notifications: { icon: Bell, color: '#ea580c', live: true },
};

/** The four main areas shown as big cards on the dashboard. */
export type SectionKey = 'reception' | 'finance' | 'operations' | 'hr';

export const SECTION_KEYS: SectionKey[] = ['reception', 'finance', 'operations', 'hr'];

export const SECTIONS: Record<SectionKey, { icon: LucideIcon; color: string; features: FeatureKey[] }> = {
  reception: { icon: ConciergeBell, color: '#2a7475', features: ['reservations', 'checkInOut', 'customers', 'units', 'availability', 'occupancy'] },
  finance: {
    icon: Landmark,
    color: '#15803d',
    features: ['payments', 'statement', 'returns', 'expenses', 'purchases', 'salesTarget', 'dailyReport'],
  },
  operations: { icon: ClipboardCheck, color: '#c2410c', features: ['tasks', 'maintenance', 'laundry'] },
  hr: { icon: UsersRound, color: '#6d28d9', features: ['employeeInfo', 'leave', 'salary', 'penalties'] },
};

export function isSectionKey(value: string | undefined): value is SectionKey {
  return !!value && value in SECTIONS;
}

/** What the center "+" button can create, and the area each belongs to. */
export type AddKey = 'reservation' | 'payment' | 'expense' | 'purchase' | 'task' | 'maintenance';

export const ADD_ACTIONS: { key: AddKey; feature: FeatureKey }[] = [
  { key: 'reservation', feature: 'reservations' },
  { key: 'payment', feature: 'payments' },
  { key: 'expense', feature: 'expenses' },
  { key: 'purchase', feature: 'purchases' },
  { key: 'task', feature: 'tasks' },
  { key: 'maintenance', feature: 'maintenance' },
];

export function isAddKey(value: string | undefined): value is AddKey {
  return ADD_ACTIONS.some((action) => action.key === value);
}

export function isSoonFeature(value: string | undefined): value is SoonFeature {
  return !!value && value in FEATURES && !FEATURES[value as FeatureKey].live;
}

/** Opens a feature: its tab when it has one, otherwise its own page. */
export function openFeature(key: FeatureKey) {
  if (key === 'tasks') router.navigate('/tasks');
  else if (key === 'messages') router.navigate('/messages');
  else if (key === 'notifications') router.push('/notifications');
  else if (key === 'reservations') router.push('/reservations');
  else if (key === 'checkInOut') router.push('/front-desk');
  else if (key === 'units') router.push('/units');
  else if (key === 'availability') router.push('/availability');
  else if (key === 'occupancy') router.push('/occupancy');
  else if (key === 'customers') router.push('/customers');
  else if (key === 'payments') router.push('/payments');
  else if (key === 'statement') router.push({ pathname: '/customers', params: { pick: 'statement' } });
  else if (key === 'salesTarget') router.push('/sales-target');
  else if (key === 'dailyReport') router.push('/daily-report');
  else router.push({ pathname: '/soon/[feature]', params: { feature: key } });
}

export function openSection(key: SectionKey) {
  router.push({ pathname: '/section/[section]', params: { section: key } });
}

/** Creating things is not built yet: each choice opens its "coming soon" page. */
export function openAdd(key: AddKey) {
  router.push({ pathname: '/soon/[feature]', params: { feature: key, create: '1' } });
}
