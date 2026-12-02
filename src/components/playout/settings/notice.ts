/** A message of the settings window, shaped like a toast. */
export interface Notice {
  title: string;
  description?: string;
  variant?: 'destructive';
}

export type Notify = (notice: Notice) => void;
