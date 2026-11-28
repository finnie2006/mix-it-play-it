import type { CartColor } from '@/lib/playout/model';

const HUES: Record<CartColor, number | null> = {
  grey: null, red: 25, orange: 55, yellow: 90, green: 150, teal: 190, blue: 250, purple: 305,
};

/** Cart colours are user labels, not status: same lightness for every hue so none shouts louder. */
export const cartColors = (color: CartColor) => {
  const hue = HUES[color];
  if (hue === null) return { ground: 'oklch(25% 0.01 250)', accent: 'oklch(80% 0.01 250)' };
  return { ground: `oklch(27% 0.05 ${hue})`, accent: `oklch(78% 0.13 ${hue})` };
};
