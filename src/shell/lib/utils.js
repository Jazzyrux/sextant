import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** shadcn's class joiner: later Tailwind utilities win over earlier ones. */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
