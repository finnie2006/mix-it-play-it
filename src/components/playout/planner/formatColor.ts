import { LabelColor, labelColor } from '@/lib/playout/catalog';
import type { HourFormat } from '@/lib/playout/planner';

/** Far apart in hue for formats that come after each other; no red, that means something is wrong. */
const COLORS: LabelColor[] = ['blue', 'green', 'purple', 'yellow', 'teal', 'pink', 'orange'];

/** The colour an hour format has in the planner; undefined when it is gone. */
export const formatColor = (formats: HourFormat[], id: string) => {
  const i = formats.findIndex(format => format.id === id);
  return i < 0 ? undefined : labelColor(COLORS[i % COLORS.length]);
};
