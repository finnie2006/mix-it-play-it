import type React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { Severity } from '@/lib/rta/analysis';

export const SEVERITY_STYLES: Record<Severity, { icon: React.ElementType; text: string; border: string; bg: string }> = {
  critical: { icon: XCircle, text: 'text-bad', border: 'border-bad/40', bg: 'bg-bad-soft' },
  warning: { icon: AlertTriangle, text: 'text-warn', border: 'border-warn/40', bg: 'bg-warn-soft' },
  info: { icon: Info, text: 'text-ink-2', border: 'border-rule-2', bg: 'bg-paper-2' },
  success: { icon: CheckCircle2, text: 'text-ok', border: 'border-ok/40', bg: 'bg-ok-soft' },
};
