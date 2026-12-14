import React, { useEffect, useState } from 'react';
import { hasStoredPassword, isPasswordProtectionEnabled, setPasswordProtection, verifyPassword } from '@/services/passwordService';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { PasswordUnlockModal } from '@/components/PasswordUnlockModal';
import { Settings, Shield, Eye, EyeOff, Save, Wifi, Clock, AlertTriangle, Palette } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { getTimeSettings, saveTimeSettings, TimeSettings } from '@/lib/utils';
import { silenceDetectionService, SilenceDetectionConfig } from '@/services/silenceDetectionService';
import { colorSchemeService } from '@/services/colorSchemeService';
import { bridgeAccessService, validateBridgeAccess } from '@/services/bridgeAccessService';
import { BridgeNetworkAccess } from '@/components/BridgeNetworkAccess';
import { useT } from '@/i18n/useT';
import { usePlayoutOnly } from '@/services/appModeService';
import { LanguageSetting } from '@/components/LanguageSetting';

interface AdvancedSettingsModalProps {
  onPasswordProtectionChange?: (enabled: boolean, password: string) => void;
  onAutoConnectChange?: (enabled: boolean, ip: string) => void;
  onTimeSettingsChange?: (settings: TimeSettings) => void;
}

interface StoredAdvancedSettings {
  passwordProtectionEnabled?: boolean;
  autoConnectEnabled?: boolean;
  autoConnectIP?: string;
}

const loadStoredAdvancedSettings = (): StoredAdvancedSettings => {
  try {
    return JSON.parse(localStorage.getItem('advancedSettings') || '{}') as StoredAdvancedSettings;
  } catch (error) {
    console.error('Failed to load advanced settings:', error);
    return {};
  }
};

export const AdvancedSettingsModal: React.FC<AdvancedSettingsModalProps> = ({
  onPasswordProtectionChange,
  onAutoConnectChange,
  onTimeSettingsChange
}) => {
  const t = useT();
  const playoutOnly = usePlayoutOnly();
  // Lazy initializers read persisted settings once on mount.
  const [stored] = useState(loadStoredAdvancedSettings);
  const [initialSilenceConfig] = useState(() => silenceDetectionService.getConfig());

  const [isOpen, setIsOpen] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [passwordProtectionEnabled, setPasswordProtectionEnabled] = useState(stored.passwordProtectionEnabled ?? false);
  // Never pre-filled: only a hash is stored. Empty means "keep the current password".
  const [password, setPassword] = useState('');
  const [hasExistingPassword, setHasExistingPassword] = useState(hasStoredPassword);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [autoConnectEnabled, setAutoConnectEnabled] = useState(stored.autoConnectEnabled ?? false);
  const [autoConnectIP, setAutoConnectIP] = useState(stored.autoConnectIP || '192.168.1.10');
  const [timeSettings, setTimeSettings] = useState<TimeSettings>(getTimeSettings);
  const [bridgeAccess, setBridgeAccess] = useState(() => bridgeAccessService.load());

  // Silence detection settings
  const [silenceDetectionEnabled, setSilenceDetectionEnabled] = useState(initialSilenceConfig.enabled);
  const [silenceThreshold, setSilenceThreshold] = useState(initialSilenceConfig.threshold);
  const [silenceDuration, setSilenceDuration] = useState(initialSilenceConfig.duration / 1000); // ms -> s
  const [silenceMonitorSource, setSilenceMonitorSource] = useState<'main' | 'bus' | 'channels'>(initialSilenceConfig.monitorChannels);
  const [silenceBusNumber, setSilenceBusNumber] = useState(initialSilenceConfig.busNumber || 1);

  // Color scheme settings
  const [selectedColorScheme, setSelectedColorScheme] = useState<string>(() => colorSchemeService.getCurrentScheme().id);
  // Also chosen in the playout settings (Appearance): saving here must not put the old one back
  useEffect(() => colorSchemeService.subscribe(() => setSelectedColorScheme(colorSchemeService.getCurrentScheme().id)), []);

  const { toast } = useToast();

  // Check if password protection is enabled for this modal
  const checkPasswordRequired = () => isPasswordProtectionEnabled();

  // Handle opening the modal
  const handleOpenModal = () => {
    setPassword('');
    setConfirmPassword('');
    setHasExistingPassword(hasStoredPassword());
    setBridgeAccess(bridgeAccessService.load());
    if (checkPasswordRequired()) {
      setIsUnlocked(false);
    } else {
      setIsUnlocked(true);
    }
    setIsOpen(true);
  };

  // Handle password unlock for settings access
  const handleSettingsUnlock = async (enteredPassword: string): Promise<boolean> => {
    const ok = await verifyPassword(enteredPassword);
    if (ok) setIsUnlocked(true);
    return ok;
  };


  const saveSettings = async () => {
    // A new password is needed when there is none yet; otherwise empty keeps the current one
    const changingPassword = password !== '' || confirmPassword !== '' || !hasExistingPassword;
    if (passwordProtectionEnabled && changingPassword) {
      if (!password.trim()) {
        toast({
          title: "Password Required",
          description: "Please enter a password to enable protection.",
          variant: "destructive",
        });
        return;
      }

      if (password !== confirmPassword) {
        toast({
          title: "Password Mismatch",
          description: "Passwords do not match. Please try again.",
          variant: "destructive",
        });
        return;
      }

      if (password.length < 4) {
        toast({
          title: "Password Too Short",
          description: "Password must be at least 4 characters long.",
          variant: "destructive",
        });
        return;
      }
    }

    if (autoConnectEnabled && !autoConnectIP.trim()) {
      toast({
        title: "IP Address Required",
        description: "Please enter an IP address for auto-connect.",
        variant: "destructive",
      });
      return;
    }

    // Validate IP format if auto-connect is enabled
    if (autoConnectEnabled) {
      const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
      if (!ipRegex.test(autoConnectIP.trim())) {
        toast({
          title: "Invalid IP Address",
          description: "Please enter a valid IP address (e.g., 192.168.1.10).",
          variant: "destructive",
        });
        return;
      }
    }

    const bridgeAccessError = validateBridgeAccess(bridgeAccess);
    if (bridgeAccessError) {
      toast({
        title: "Invalid Access Token",
        description: bridgeAccessError,
        variant: "destructive",
      });
      return;
    }

    // Save the lock (hashed), then merge the other settings so no other keys are lost
    try {
      await setPasswordProtection(passwordProtectionEnabled, passwordProtectionEnabled && changingPassword ? password : undefined);
    } catch (error) {
      toast({
        title: "Password not saved",
        description: error instanceof Error ? error.message : "Could not store the password.",
        variant: "destructive",
      });
      return;
    }
    const settings = {
      ...loadStoredAdvancedSettings(),
      autoConnectEnabled,
      autoConnectIP: autoConnectEnabled ? autoConnectIP.trim() : '',
    };

    localStorage.setItem('advancedSettings', JSON.stringify(settings));
    setPassword('');
    setConfirmPassword('');
    setHasExistingPassword(passwordProtectionEnabled);

    // Save time settings separately
    saveTimeSettings(timeSettings);
    
    // Save silence detection settings
    const silenceConfig: SilenceDetectionConfig = {
      enabled: silenceDetectionEnabled,
      threshold: silenceThreshold,
      duration: silenceDuration * 1000, // Convert seconds to ms
      monitorChannels: silenceMonitorSource,
      busNumber: silenceMonitorSource === 'bus' ? silenceBusNumber : undefined,
    };
    silenceDetectionService.saveConfig(silenceConfig);
    
    // Apply color scheme
    colorSchemeService.setScheme(selectedColorScheme);

    // Open or close the bridge to other computers (applied immediately)
    bridgeAccessService.save(bridgeAccess);

    // Notify parent components
    if (onPasswordProtectionChange) {
      // The plain password is never handed around; listeners only learn whether the lock is on
      onPasswordProtectionChange(passwordProtectionEnabled, '');
    }
    
    if (onAutoConnectChange) {
      onAutoConnectChange(autoConnectEnabled, autoConnectEnabled ? autoConnectIP.trim() : '');
    }

    if (onTimeSettingsChange) {
      onTimeSettingsChange(timeSettings);
    }

    toast({
      title: "Settings Saved",
      description: "Advanced settings have been saved successfully.",
    });

    setIsOpen(false);
  };

  const handlePasswordProtectionToggle = (enabled: boolean) => {
    setPasswordProtectionEnabled(enabled);
    if (!enabled) {
      setPassword('');
      setConfirmPassword('');
    }
  };

  return (
    <>
      <Button 
        variant="outline" 
        size="sm" 
        className="flex items-center gap-2 border-rule bg-paper-2 hover:bg-raise text-ink"
        onClick={handleOpenModal}
      >
        <Settings size={16} />
        {t('advanced.button')}
      </Button>

      {/* Password unlock modal - separate from settings modal */}
      {isOpen && !isUnlocked && (
        <PasswordUnlockModal
          isOpen={true}
          onUnlock={handleSettingsUnlock}
          onClose={() => setIsOpen(false)}
          allowClose={true}
        />
      )}

      {/* Settings modal - only show when unlocked */}
      <Dialog open={isOpen && isUnlocked} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-md bg-paper-2 border-rule text-ink max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-ink">
              <Settings size={20} />
              {t('advanced.title')}
            </DialogTitle>
          </DialogHeader>
          
          <div className="space-y-6 py-4 overflow-y-auto pr-2 -mr-2">
            <LanguageSetting />

            {/* Color Scheme Section */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="text-sm font-medium flex items-center gap-2 text-ink">
                    <Palette size={16} />
                    Color Scheme
                  </Label>
                  <p className="text-xs text-muted">
                    Choose a color theme for the application
                  </p>
                </div>
              </div>

              <div className="space-y-2 pl-6 border-l-2 border-rule">
                <Select value={selectedColorScheme} onValueChange={setSelectedColorScheme}>
                  <SelectTrigger className="bg-raise border-rule text-ink">
                    <SelectValue placeholder="Select color scheme" />
                  </SelectTrigger>
                  <SelectContent className="bg-raise border-rule">
                    {colorSchemeService.getAllSchemes().map((scheme) => (
                      <SelectItem 
                        key={scheme.id} 
                        value={scheme.id}
                        className="text-ink hover:bg-raise-2 focus:bg-raise-2"
                      >
                        {scheme.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted">
                  Changes take effect immediately when saved
                </p>
              </div>
            </div>

            {/* Silence Detection Section */}
            {!playoutOnly && <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="text-sm font-medium flex items-center gap-2 text-ink">
                    <AlertTriangle size={16} />
                    Silence Detection
                  </Label>
                  <p className="text-xs text-muted">
                    Alert when audio levels drop below threshold
                  </p>
                </div>
                <Switch
                  checked={silenceDetectionEnabled}
                  onCheckedChange={setSilenceDetectionEnabled}
                />
              </div>

              {silenceDetectionEnabled && (
                <div className="space-y-4 pl-6 border-l-2 border-rule">
                  <div className="space-y-2">
                    <Label className="text-sm text-ink">
                      Monitor Source
                    </Label>
                    <Select value={silenceMonitorSource} onValueChange={(value: 'main' | 'bus' | 'channels') => setSilenceMonitorSource(value)}>
                      <SelectTrigger className="bg-raise border-rule text-ink">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-raise border-rule">
                        <SelectItem value="main" className="text-ink hover:bg-raise-2 focus:bg-raise-2">Main LR</SelectItem>
                        <SelectItem value="bus" className="text-ink hover:bg-raise-2 focus:bg-raise-2">Bus Output</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {silenceMonitorSource === 'bus' && (
                    <div className="space-y-2">
                      <Label className="text-sm text-ink">
                        Bus Number
                      </Label>
                      <Select 
                        value={silenceBusNumber.toString()} 
                        onValueChange={(value) => setSilenceBusNumber(parseInt(value))}
                      >
                        <SelectTrigger className="bg-raise border-rule text-ink">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-raise border-rule">
                          {[1, 2, 3, 4, 5, 6].map(num => (
                            <SelectItem 
                              key={num} 
                              value={num.toString()}
                              className="text-ink hover:bg-raise-2 focus:bg-raise-2"
                            >
                              Bus {num}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label className="text-sm text-ink">
                      Silence Threshold: {silenceThreshold} dB
                    </Label>
                    <Slider
                      value={[silenceThreshold]}
                      onValueChange={(values) => setSilenceThreshold(values[0])}
                      min={-80}
                      max={-20}
                      step={1}
                      className="w-full"
                    />
                    <p className="text-xs text-muted">
                      Audio levels below this are considered silence
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="silenceDuration" className="text-sm text-ink">
                      Alert After (seconds)
                    </Label>
                    <Input
                      id="silenceDuration"
                      type="number"
                      min={1}
                      max={60}
                      value={silenceDuration}
                      onChange={(e) => setSilenceDuration(parseInt(e.target.value) || 5)}
                      className="bg-raise border-rule text-ink"
                    />
                    <p className="text-xs text-muted">
                      Trigger alarm after this many seconds of silence
                    </p>
                  </div>
                </div>
              )}
            </div>}

            {/* Time Format Section */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="text-sm font-medium flex items-center gap-2 text-ink">
                    <Clock size={16} />
                    Time Format
                  </Label>
                  <p className="text-xs text-muted">
                    Choose between 12-hour and 24-hour time display
                  </p>
                </div>
              </div>

              <div className="space-y-2 pl-6 border-l-2 border-rule">
                <div className="flex gap-2">
                  <Button
                    variant={timeSettings.use24Hour ? "default" : "outline"}
                    size="sm"
                    onClick={() => setTimeSettings({ use24Hour: true })}
                    className={timeSettings.use24Hour 
                      ? "bg-primary hover:bg-primary/85 text-on-fill border-info" 
                      : "border-rule bg-raise hover:bg-raise-2 text-ink-2"
                    }
                  >
                    24-Hour (23:45:30)
                  </Button>
                  <Button
                    variant={!timeSettings.use24Hour ? "default" : "outline"}
                    size="sm"
                    onClick={() => setTimeSettings({ use24Hour: false })}
                    className={!timeSettings.use24Hour 
                      ? "bg-primary hover:bg-primary/85 text-on-fill border-info" 
                      : "border-rule bg-raise hover:bg-raise-2 text-ink-2"
                    }
                  >
                    12-Hour (11:45:30 PM)
                  </Button>
                </div>
              </div>
            </div>

            {/* Auto Connect Section */}
            {!playoutOnly && <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="text-sm font-medium flex items-center gap-2 text-ink">
                    <Wifi size={16} />
                    Auto Connect
                  </Label>
                  <p className="text-xs text-muted">
                    Automatically connect to mixer on app startup
                  </p>
                </div>
                <Switch
                  checked={autoConnectEnabled}
                  onCheckedChange={setAutoConnectEnabled}
                />
              </div>

              {autoConnectEnabled && (
                <div className="space-y-2 pl-6 border-l-2 border-rule">
                  <Label htmlFor="autoConnectIP" className="text-sm text-ink">
                    Mixer IP Address
                  </Label>
                  <Input
                    id="autoConnectIP"
                    type="text"
                    value={autoConnectIP}
                    onChange={(e) => setAutoConnectIP(e.target.value)}
                    placeholder="192.168.1.10"
                    className="bg-raise border-rule text-ink placeholder:text-muted focus:border-ok"
                  />
                  <p className="text-xs text-muted">
                    IP address of the X-Air mixer to connect to automatically
                  </p>
                </div>
              )}
            </div>}

            {/* Network Access Section */}
            <BridgeNetworkAccess value={bridgeAccess} onChange={setBridgeAccess} />

            {/* Password Protection Section */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="text-sm font-medium flex items-center gap-2 text-ink">
                    <Shield size={16} />
                    Password Protection
                  </Label>
                  <p className="text-xs text-muted">
                    Lock VU Meters & Clock dashboard in fullscreen mode
                  </p>
                </div>
                <Switch
                  checked={passwordProtectionEnabled}
                  onCheckedChange={handlePasswordProtectionToggle}
                />
              </div>

              {passwordProtectionEnabled && (
                <div className="space-y-4 pl-6 border-l-2 border-rule">
                  <div className="space-y-2">
                    <Label htmlFor="password" className="text-sm text-ink">
                      Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={hasExistingPassword ? "Leave empty to keep the current password" : "Enter password"}
                        className="pr-10 bg-raise border-rule text-ink placeholder:text-muted focus:border-ok"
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

                  <div className="space-y-2">
                    <Label htmlFor="confirmPassword" className="text-sm text-ink">
                      Confirm Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="confirmPassword"
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm password"
                        className="pr-10 bg-raise border-rule text-ink placeholder:text-muted focus:border-ok"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent text-muted hover:text-ink"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      >
                        {showConfirmPassword ? (
                          <EyeOff size={16} />
                        ) : (
                          <Eye size={16} />
                        )}
                      </Button>
                    </div>
                  </div>

                  <div className="text-xs text-muted bg-raise p-3 rounded border border-rule">
                    <p className="font-medium mb-1 text-ink-2">Protected Features:</p>
                    <ul className="list-disc list-inside space-y-0.5">
                      <li>VU Meters & Clock dashboard</li>
                      <li>Fullscreen mode exit</li>
                      <li>Tab switching when locked</li>
                    </ul>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-rule">
              <Button 
                variant="outline" 
                onClick={() => setIsOpen(false)}
                className="border-rule bg-raise hover:bg-raise-2 text-ink"
              >
                Cancel
              </Button>
              <Button 
                onClick={saveSettings} 
                className="flex items-center gap-2 bg-primary hover:bg-primary/85 text-on-fill"
              >
                <Save size={16} />
                Save Settings
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
