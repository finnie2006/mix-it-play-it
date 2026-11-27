import type React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { Severity } from '@/lib/rta/analysis';

export const SEVERITY_STYLES: Record<Severity, { icon: React.ElementType; text: string; border: string; bg: string }> = {
  critical: { icon: XCircle, text: 'text-red-400', border: 'border-red-500/40', bg: 'bg-red-500/10' },
  warning: { icon: AlertTriangle, text: 'text-amber-400', border: 'border-amber-500/40', bg: 'bg-amber-500/10' },
  info: { icon: Info, text: 'text-sky-400', border: 'border-sky-500/30', bg: 'bg-sky-500/5' },
  success: { icon: CheckCircle2, text: 'text-emerald-400', border: 'border-emerald-500/40', bg: 'bg-emerald-500/10' },
};
