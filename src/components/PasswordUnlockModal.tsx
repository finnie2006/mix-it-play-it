import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Shield, Unlock, Eye, EyeOff } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useT } from '@/i18n/useT';

interface PasswordUnlockModalProps {
  isOpen: boolean;
  onUnlock: (password: string) => boolean | Promise<boolean>;
  onClose?: () => void;
  allowClose?: boolean;
}

export const PasswordUnlockModal: React.FC<PasswordUnlockModalProps> = ({
  isOpen,
  onUnlock,
  onClose,
  allowClose = true
}) => {
  const t = useT();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const { toast } = useToast();

  // Reset state when the modal (re)opens ("adjust state when props change" pattern)
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setPassword('');
      setAttempts(0);
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!password.trim()) {
      toast({
        title: t('password.passwordRequired'),
        description: t('password.pleaseEnterThePasswordTo'),
        variant: "destructive",
      });
      return;
    }

    const result = onUnlock(password);
    const success = result instanceof Promise ? await result : result;
    
    if (success) {
      setPassword('');
      setAttempts(0);
      toast({
        title: t('password.unlocked'),
        description: t('password.interfaceUnlockedSuccessfully'),
      });
    } else {
      setAttempts(prev => prev + 1);
      setPassword('');
      toast({
        title: t('password.incorrectPassword'),
        description: t('password.invalidPasswordAttempt5', { attempts: attempts + 1 }),
        variant: "destructive",
      });

      // Show warning after 3 attempts
      if (attempts >= 2) {
        toast({
          title: t('password.securityWarning'),
          description: t('password.multipleFailedAttemptsDetected'),
          variant: "destructive",
        });
      }
    }
  };

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && allowClose && onClose) {
        e.preventDefault();
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen, onClose, allowClose]);

  return (
    <Dialog open={isOpen} onOpenChange={allowClose ? onClose : () => {}}>
      <DialogContent 
        className="sm:max-w-md bg-paper-2 border-rule text-ink" 
        onEscapeKeyDown={(e) => !allowClose && e.preventDefault()}
        onPointerDownOutside={(e) => !allowClose && e.preventDefault()}
        onInteractOutside={(e) => !allowClose && e.preventDefault()}
      >
        <DialogHeader className="relative">
          <DialogTitle className="flex items-center gap-2 text-center justify-center text-ink">
            <Shield size={20} className="text-warn" />
            {t('password.interfaceLocked')}
          </DialogTitle>
          {/* Removed custom close button to avoid duplicate; using built-in one from DialogContent */}
        </DialogHeader>
        
        <div className="space-y-6 py-4">
          <div className="text-center text-sm text-ink-2">
            <p>{t('password.thisInterfaceIsPasswordProtected')}</p>
            <p>{t('password.enterThePasswordToContinue')}</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="unlock-password" className="text-sm text-ink">
                {t('password.password')}
              </Label>
              <div className="relative">
                <Input
                  id="unlock-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('password.enterPassword')}
                  className="pr-10 bg-raise border-rule text-ink placeholder:text-muted focus:border-ok"
                  autoFocus
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent text-muted hover:text-ink"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? (
                    <EyeOff size={16} />
                  ) : (
                    <Eye size={16} />
                  )}
                </Button>
              </div>
            </div>

            {attempts > 0 && (
              <div className="text-xs text-bad bg-bad-soft p-2 rounded border border-bad/30">
                {t('password.failedAttempts5', { attempts })}
              </div>
            )}

            <Button type="submit" className="w-full flex items-center gap-2 bg-primary hover:bg-primary/85 text-on-fill">
              <Unlock size={16} />
              {t('password.unlockInterface')}
            </Button>
          </form>

          <div className="text-xs text-muted text-center bg-raise p-3 rounded border border-rule">
            <p className="font-medium mb-1 text-ink-2">{t('password.securityNotice')}</p>
            <p>
              {t('password.theVuMetersClockDashboard')}
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
