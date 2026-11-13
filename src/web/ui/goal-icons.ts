import {
  Baby,
  Briefcase,
  Car,
  Gift,
  GraduationCap,
  Heart,
  House,
  Landmark,
  Laptop,
  PiggyBank,
  Plane,
  Shield,
  Target,
  TrendingUp,
  Umbrella,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { isGoalIconKey, type GoalIconKey } from '../../shared/goals';

export const GOAL_ICONS: Record<GoalIconKey, LucideIcon> = {
  target: Target,
  'piggy-bank': PiggyBank,
  house: House,
  car: Car,
  plane: Plane,
  'graduation-cap': GraduationCap,
  heart: Heart,
  gift: Gift,
  briefcase: Briefcase,
  landmark: Landmark,
  wallet: Wallet,
  shield: Shield,
  'trending-up': TrendingUp,
  baby: Baby,
  laptop: Laptop,
  umbrella: Umbrella,
};

export const DEFAULT_GOAL_ICON: LucideIcon = Target;

export const goalIcon = (key: string | null): LucideIcon => (key && isGoalIconKey(key) ? GOAL_ICONS[key] : DEFAULT_GOAL_ICON);
