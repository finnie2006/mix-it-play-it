import React, { useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useT } from '@/i18n/useT';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}

/**
 * Confirmation for destructive mixer actions (loading or overwriting a scene).
 * Focus starts on Cancel so a stray Enter/Space never confirms by accident.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
}) => {
  const t = useT();
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onCancel(); }}>
      <DialogContent
        className="bg-paper-2 border-rule text-ink"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-ink">
            <AlertTriangle className="text-warn" size={20} />
            {title}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="text-ink-2 space-y-2">{description}</div>
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2">
          <Button
            ref={cancelRef}
            onClick={onCancel}
            disabled={busy}
            variant="outline"
            className="border-rule text-ink-2 hover:bg-raise"
          >
            {t('common.cancel')}
          </Button>
          <Button
            onClick={onConfirm}
            disabled={busy}
            className="bg-warn hover:bg-warn/85 text-on-fill"
          >
            {busy ? t('common.working') : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
