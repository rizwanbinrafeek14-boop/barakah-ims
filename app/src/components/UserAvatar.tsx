import { useState } from 'react';
import { cn } from '@/lib/utils';

export const initialsOf = (name?: string | null) => (name || '?').trim().split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase() || '?';

/** A person's picture, or their initials when they haven't added one (or it fails to load). */
export function UserAvatar({ name, url, className, children }: { name?: string | null; url?: string | null; className?: string; children?: React.ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  const show = url && broken !== url;
  return (
    <span className={cn('relative grid shrink-0 place-items-center rounded-full font-semibold select-none', className)}>
      {show ? <img src={url} alt="" loading="lazy" draggable={false} onError={() => setBroken(url)} className="absolute inset-0 size-full rounded-[inherit] object-cover" /> : initialsOf(name)}
      {children}
    </span>
  );
}
