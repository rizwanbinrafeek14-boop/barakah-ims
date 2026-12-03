import { cn } from '@/lib/utils';

/**
 * Barakah Group wordmark. `variant` picks the ink colour: white for the navy sidebar / dark
 * surfaces, navy for light surfaces, `auto` flips with the theme. `mark` drops "SINCE 2025".
 */
export function Logo({ variant = 'auto', mark = true, className, alt = 'Barakah Group' }: { variant?: 'white' | 'navy' | 'auto'; mark?: boolean; className?: string; alt?: string }) {
  const file = (c: 'white' | 'navy') => `/brand/${mark ? 'logo-mark' : 'logo'}-${c}.png`;
  if (variant === 'auto') {
    return (
      <>
        <img src={file('navy')} alt={alt} className={cn('object-contain dark:hidden', className)} />
        <img src={file('white')} alt={alt} className={cn('hidden object-contain dark:block', className)} />
      </>
    );
  }
  return <img src={file(variant)} alt={alt} className={cn('object-contain', className)} />;
}

/** Square app icon (black tile with the white wordmark). */
export function AppIcon({ className }: { className?: string }) {
  return <img src="/icon-192.png" alt="Barakah" className={cn('rounded-xl', className)} />;
}
