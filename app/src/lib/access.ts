import { useCallback } from 'react';
import { useSettings } from '@/data/queries';
import { canUse, NO_FEATURES_OFF } from '@/domain/access';
import { usePerms } from './auth';
import type { NavItem } from './nav';

/** Can the signed-in user see this page? Role rules plus what the admin switched off in Settings → Employee access. */
export function useCanSee() {
  const { role } = usePerms();
  const { data } = useSettings();
  const off = data?.featureOff ?? NO_FEATURES_OFF;
  return useCallback((item: Pick<NavItem, 'key' | 'role'>) => canUse(item.key, item.role, role, off), [role, off]);
}
