import * as React from 'react';
import { cn } from '@/lib/utils';

/** The browser's own select. Unlike the Radix one it also works in a window of its own (see usePopout). */
export const NativeSelect: React.FC<React.ComponentProps<'select'>> = ({ className, ...props }) => (
  <select
    className={cn('h-10 w-full rounded-md border border-rule bg-raise px-3 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-50', className)}
    {...props}
  />
);
