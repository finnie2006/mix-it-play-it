import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Cloud, Upload, Download, RefreshCw, Server, Check, KeyRound, History, Monitor, Users } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/hooks/use-toast';
import { cloudSyncService, CloudSyncSettings, SyncConfig, SyncServerStatus, MIN_API_KEY_LENGTH, generateApiKey } from '@/services/cloudSyncService';
import { useServerPlayout } from '@/hooks/useServerPlayout';
import { useT } from '@/i18n/useT';
import { t as tr } from '@/i18n/i18n';

const STATUS_POLL_MS = 2000;

const secondsAgo = (time: number) => {
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  return seconds < 2 ? tr('sync.justNow') : tr('sync.sAgo', { seconds });
};

/** Server mode: whether the sync server runs and which studio computers are connected to it. */
const ServerConnections: React.FC<{ status: SyncServerStatus | null }> = ({ status }) => {
  const t = useT();
  if (!status) return null;
  if (!status.running) {
    return (
      <div className="rounded-md border border-rule bg-paper-3 p-3 text-sm text-muted">
        {status.error
          ? <span className="text-bad">{t('sync.theSyncServerCouldNot', { error: status.error })}</span>
          : t('sync.theSyncServerIsNot')}
      </div>
    );
  }
  const clients = status.clients ?? [];
  return (
    <div className="space-y-2 rounded-md border border-rule bg-paper-3 p-3">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-ink">
          <span className="h-2 w-2 rounded-full bg-ok" />
          {t('sync.serverRunningOnPort', { port: status.port ?? '' })}
        </span>
        <span className="flex items-center gap-1.5 font-medium text-ink">
          <Users size={14} className="text-muted" />
          {clients.length} {clients.length === 1 ? 'client' : 'clients'}{' '}{t('sync.connected')}
        </span>
      </div>
      {clients.length > 0 ? (
        <ul className="space-y-1">
          {clients.map(client => (
            <li key={client.id} className="flex items-center justify-between gap-2 rounded bg-raise px-2 py-1.5 text-xs">
              <span className="flex min-w-0 items-center gap-2 text-ink">
                <Monitor size={12} className="shrink-0 text-muted" />
                <span className="truncate">{client.name}</span>
              </span>
              <span className="shrink-0 font-mono text-muted">{client.address} · {secondsAgo(client.lastSeen)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">{t('sync.noClientsYetClientsShow')}</p>
      )}
      <p className="text-xs text-muted">{t('sync.connectedClientsCanFollowThis')}</p>
    </div>
  );
};

/** Client mode: whether the server answers. */
const ClientConnection: React.FC = () => {
  const t = useT();
  const view = useServerPlayout();
  if (!view.active) {
    return <div className="rounded-md border border-rule bg-paper-3 p-3 text-sm text-muted">{t('sync.saveTheSettingsToConnect')}</div>;
  }
  return (
    <div className={`rounded-md border p-3 text-sm ${view.connected ? 'border-ok bg-ok-soft' : 'border-bad bg-bad-soft'}`}>
      <div className="flex items-center gap-2 text-ink">
        <span className={`h-2 w-2 rounded-full ${view.connected ? 'bg-ok' : 'bg-bad'}`} />
        {view.connected
          ? <>{t('sync.connectedTo')}{' '}<strong>{view.serverName || t('sync.theServer')}</strong></>
          : t('sync.notConnectedToTheServer')}
      </div>
      {!view.connected && view.error && <p className="mt-1 text-xs text-ink-2">{view.error}</p>}
      {view.connected && <p className="mt-1 text-xs text-ink-2">{t('sync.theServersPlayoutIsShown')}</p>}
    </div>
  );
};

export const CloudSyncModal: React.FC = () => {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  const [settings, setSettings] = useState<CloudSyncSettings>(cloudSyncService.getSettings());
  const [isSyncing, setIsSyncing] = useState(false);
  const [availableConfigs, setAvailableConfigs] = useState<SyncConfig[]>([]);
  const [deviceName, setDeviceName] = useState('');
  // Download target awaiting confirmation: a config id, or 'latest'
  const [pendingDownload, setPendingDownload] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [backupInfo, setBackupInfo] = useState(() => cloudSyncService.getBackupInfo());
  const [serverStatus, setServerStatus] = useState<SyncServerStatus | null>(null);
  const { toast } = useToast();

  // While the menu is open in server mode, keep the list of connected clients fresh
  const savedServerMode = isOpen && cloudSyncService.getSettings().enabled && cloudSyncService.getSettings().mode === 'server';
  useEffect(() => {
    if (!savedServerMode) return;
    let cancelled = false;
    const refresh = () => cloudSyncService.getServerStatus().then(status => { if (!cancelled) setServerStatus(status); });
    refresh();
    const timer = setInterval(refresh, STATUS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [savedServerMode]);

  const loadAvailableConfigs = async () => {
    const configs = await cloudSyncService.listAvailableConfigs();
    setAvailableConfigs(configs);
  };

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (open) {
      setDeviceName(localStorage.getItem('device-name') || '');
      setSettings(cloudSyncService.getSettings());
      setBackupInfo(cloudSyncService.getBackupInfo());
      setServerStatus(null);
      loadAvailableConfigs();
    }
  };

  const handleSaveSettings = async () => {
    try {
      await cloudSyncService.saveSettings(settings);
    } catch (error) {
      toast({
        title: t('sync.settingsNotSaved'),
        description: error instanceof Error ? error.message : t('ui.unknownError'),
        variant: 'destructive',
      });
      return;
    }
    
    if (deviceName) {
      cloudSyncService.setDeviceName(deviceName);
    }

    toast({
      title: t('ui.settingsSaved'),
      description: t('sync.studioSyncSettingsHaveBeen'),
    });

    setIsOpen(false);
  };

  const handleSyncToCloud = async () => {
    setIsSyncing(true);
    const success = await cloudSyncService.syncToCloud();
    setIsSyncing(false);

    if (success) {
      toast({
        title: t('sync.uploadedToTheServer'),
        description: t('sync.yourConfigurationHasBeenUploaded'),
      });
      loadAvailableConfigs();
    } else {
      toast({
        title: t('sync.syncFailed'),
        description: t('sync.failedToUploadConfigurationCheck'),
        variant: 'destructive',
      });
    }
  };

  const handleSyncFromCloud = async () => {
    const target = pendingDownload;
    if (!target) return;
    setIsSyncing(true);
    const success = await cloudSyncService.syncFromCloud(target === 'latest' ? undefined : target);
    setIsSyncing(false);
    setPendingDownload(null);

    if (success) {
      toast({
        title: t('sync.downloadedFromTheServer'),
        description: t('sync.configurationDownloadedPageWillReloa'),
      });
      
      setTimeout(() => {
        window.location.reload();
      }, 2000);
    } else {
      toast({
        title: t('sync.syncFailed'),
        description: t('sync.failedToDownloadConfigurationCheck'),
        variant: 'destructive',
      });
    }
  };

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleString();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="flex items-center gap-2 border-rule bg-paper-2 hover:bg-raise text-ink"
        >
          <Cloud size={16} />
          Studio Sync
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-2xl bg-paper-2 border-rule text-ink max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-ink">
            <Cloud size={20} />
            Studio Sync
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Device Name */}
          <div className="space-y-2">
            <Label htmlFor="deviceName" className="text-ink">
              {t('sync.deviceName')}
            </Label>
            <Input
              id="deviceName"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="Studio Computer 1"
              className="bg-raise border-rule text-ink"
            />
            <p className="text-xs text-muted">
              {t('sync.identifyThisComputerInYour')}
            </p>
          </div>

          {/* Enable Studio Sync */}
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-ink">{t('sync.enableStudioSync')}</Label>
              <p className="text-xs text-muted">
                {t('sync.shareSettingsAndThePlayout')}
              </p>
            </div>
            <Switch
              checked={settings.enabled}
              onCheckedChange={(enabled) => setSettings({ ...settings, enabled })}
            />
          </div>

          {settings.enabled && (
            <>
              {/* Sync Mode Selection */}
              <div className="space-y-2">
                <Label className="text-ink">{t('ui.mode')}</Label>
                <Select
                  value={settings.mode}
                  onValueChange={(value: 'server' | 'client') => setSettings({ ...settings, mode: value })}
                >
                  <SelectTrigger className="bg-raise border-rule text-ink">
                    <SelectValue placeholder={t('sync.selectMode')} />
                  </SelectTrigger>
                  <SelectContent className="bg-raise border-rule">
                    <SelectItem value="server" className="text-ink hover:bg-raise-2">
                      <div className="flex items-center gap-2">
                        <Server size={14} />
                        <span>{t('sync.serverHostConfigsForOther')}</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="client" className="text-ink hover:bg-raise-2">
                      <div className="flex items-center gap-2">
                        <Cloud size={14} />
                        <span>{t('sync.clientConnectToAnotherComputer')}</span>
                      </div>
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted">
                  {settings.mode === 'server' 
                    ? t('sync.runASyncServerOn')
                    : t('sync.connectToASyncServer')}
                </p>
              </div>

              {/* API key: required in both modes, must match on server and clients */}
              <div className="space-y-2">
                <Label htmlFor="apiKey" className="text-ink">
                  {t('sync.apiKey')}
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="apiKey"
                    type={settings.mode === 'server' ? 'text' : 'password'}
                    value={settings.apiKey}
                    onChange={(e) => setSettings({ ...settings, apiKey: e.target.value.trim() })}
                    placeholder={settings.mode === 'server' ? t('sync.generateAKeyThenEnter') : t('sync.sameKeyAsOnThe')}
                    className="bg-raise border-rule text-ink font-mono"
                    autoComplete="off"
                  />
                  {settings.mode === 'server' && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setSettings({ ...settings, apiKey: generateApiKey() })}
                      className="border-rule bg-raise hover:bg-raise-2 text-ink shrink-0"
                    >
                      <KeyRound size={14} className="mr-1" />{' '}{t('sync.generate')}
                    </Button>
                  )}
                </div>
                <p className={`text-xs ${settings.apiKey.length >= MIN_API_KEY_LENGTH ? 'text-muted' : 'text-warn'}`}>
                  {settings.apiKey.length >= MIN_API_KEY_LENGTH
                    ? t('sync.onlyComputersWithThisKey')
                    : t('sync.requiredAtLeastCharacters', { MIN_API_KEY_LENGTH })}
                </p>
              </div>

              {/* Server Mode Settings */}
              {settings.mode === 'server' && (
                <>
                  {savedServerMode && <ServerConnections status={serverStatus} />}
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <Label className="text-ink">{t('sync.allowClientsToControlThe')}</Label>
                      <p className="text-xs text-muted">
                        {t('sync.clientsCanThenStartStop')}
                      </p>
                    </div>
                    <Switch
                      checked={settings.allowRemoteControl}
                      onCheckedChange={(allowRemoteControl) => setSettings({ ...settings, allowRemoteControl })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="serverPort" className="text-ink">
                      {t('sync.serverPort')}
                    </Label>
                    <Input
                      id="serverPort"
                      type="number"
                      value={settings.serverPort}
                      onChange={(e) => setSettings({ ...settings, serverPort: parseInt(e.target.value) || 8081 })}
                      placeholder="8081"
                      className="bg-raise border-rule text-ink"
                    />
                    <p className="text-xs text-muted">
                      {t('sync.otherComputersWillConnectTo', { serverPort: settings.serverPort })}
                    </p>
                  </div>
                </>
              )}

              {/* Client Mode Settings */}
              {settings.mode === 'client' && (
                <>
                  {cloudSyncService.getSettings().mode === 'client' && <ClientConnection />}
                  <div className="space-y-2">
                    <Label htmlFor="syncUrl" className="text-ink">
                      {t('sync.serverAddress')}
                    </Label>
                    <Input
                      id="syncUrl"
                      value={settings.syncUrl}
                      onChange={(e) => setSettings({ ...settings, syncUrl: e.target.value })}
                      placeholder="http://192.168.1.100:8081"
                      className="bg-raise border-rule text-ink"
                    />
                    <p className="text-xs text-muted">
                      {t('sync.enterTheIpAddressAnd')}
                    </p>
                  </div>

                </>
              )}

              {/* Auto Sync (Client mode only) */}
              {settings.mode === 'client' && (
                <>
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-ink">{t('sync.autoSync')}</Label>
                      <p className="text-xs text-muted">
                        {t('sync.automaticallySyncAtRegularIntervals')}
                      </p>
                    </div>
                    <Switch
                      checked={settings.autoSync}
                      onCheckedChange={(autoSync) => setSettings({ ...settings, autoSync })}
                    />
                  </div>

                  {settings.autoSync && (
                    <div className="space-y-2">
                      <Label htmlFor="syncInterval" className="text-ink">
                        {t('sync.syncIntervalMinutes')}
                      </Label>
                      <Input
                        id="syncInterval"
                        type="number"
                        min={1}
                        max={60}
                        value={settings.syncInterval}
                        onChange={(e) => setSettings({ ...settings, syncInterval: parseInt(e.target.value) || 5 })}
                        className="bg-raise border-rule text-ink"
                      />
                    </div>
                  )}
                </>
              )}

              {/* Sync Actions (Client mode only) */}
              {settings.mode === 'client' && (
                <div className="space-y-3 pt-4 border-t border-rule">
                  <Label className="text-ink">{t('sync.syncActions')}</Label>
                  
                  <div className="flex gap-2">
                    <Button
                      onClick={handleSyncToCloud}
                      disabled={isSyncing}
                      className="flex-1 bg-primary hover:bg-primary/85 text-on-fill"
                    >
                    {isSyncing ? (
                      <RefreshCw size={16} className="mr-2 animate-spin" />
                    ) : (
                      <Upload size={16} className="mr-2" />
                    )}
                    {t('sync.uploadConfiguration')}
                  </Button>

                  <Button
                    onClick={() => setPendingDownload('latest')}
                    disabled={isSyncing}
                    className="flex-1 bg-primary hover:bg-primary/85 text-on-fill"
                  >
                    {isSyncing ? (
                      <RefreshCw size={16} className="mr-2 animate-spin" />
                    ) : (
                      <Download size={16} className="mr-2" />
                    )}
                    {t('sync.downloadLatest')}
                  </Button>
                </div>

                  {backupInfo && (
                    <div className="flex items-center justify-between gap-2 rounded-md border border-rule bg-paper-3 p-2 text-xs text-ink-2">
                      <span className="flex items-center gap-2">
                        <History size={14} className="text-muted" />
                        {t('sync.settingsFromBeforeDownloading', { sourceName: backupInfo.sourceName, value: formatDate(new Date(backupInfo.date).getTime()) })}
                      </span>
                      <Button size="sm" variant="outline" onClick={() => setConfirmRestore(true)}
                        className="border-rule bg-raise hover:bg-raise-2 text-ink h-7">
                        {t('ui.restore')}
                      </Button>
                    </div>
                  )}

                  {/* Available Configurations */}
                  {availableConfigs.length > 0 && (
                  <div className="space-y-3 pt-4 border-t border-rule">
                    <Label className="text-ink">{t('sync.availableConfigurations')}</Label>
                    
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {availableConfigs.map((config) => (
                        <div
                          key={config.id}
                          className="p-3 bg-raise rounded-lg border border-rule"
                        >
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <Server size={16} className="text-muted" />
                              <span className="font-medium">{config.name}</span>
                            </div>
                            <Button
                              size="sm"
                              onClick={() => setPendingDownload(config.id)}
                              disabled={isSyncing}
                              className="bg-primary hover:bg-primary/85 text-on-fill"
                            >
                              <Download size={14} className="mr-1" />
                            {t('sync.download')}
                          </Button>
                        </div>
                        <div className="text-xs text-muted">
                          {t('sync.lastModified', { value: formatDate(config.lastModified) })}
                          </div>
                          <div className="text-xs text-muted mt-1">
                            ID: {config.id.substring(0, 20)}...
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Save Button */}
          <div className="flex justify-end gap-2 pt-4 border-t border-rule">
            <Button
              variant="outline"
              onClick={() => setIsOpen(false)}
              className="border-rule bg-raise hover:bg-raise-2 text-ink"
            >
              {t('ui.cancel')}
            </Button>
            <Button
              onClick={handleSaveSettings}
              className="bg-primary hover:bg-primary/85 text-on-fill"
            >
              <Check size={16} className="mr-2" />
              {t('sync.saveSettings')}
            </Button>
          </div>
        </div>
      </DialogContent>

      <ConfirmDialog
        open={pendingDownload !== null}
        title={t('sync.replaceSettingsWithDownloadedConfigu')}
        description={
          <>
            <p>
              {t('sync.yourFaderMappingsSpeakerMute')}
              {' '}<strong className="text-ink">
                {pendingDownload === 'latest' ? t('sync.theMostRecentConfigurationOn') : `"${availableConfigs.find(c => c.id === pendingDownload)?.name ?? pendingDownload}"`}
              </strong>.
            </p>
            <p>{t('sync.yourEndUserPasswordStays')}</p>
          </>
        }
        confirmLabel={t('sync.downloadAndReplace')}
        onConfirm={handleSyncFromCloud}
        onCancel={() => setPendingDownload(null)}
        busy={isSyncing}
      />

      <ConfirmDialog
        open={confirmRestore}
        title={t('sync.restorePreviousSettings')}
        description={<p>{t('sync.theSettingsFromBeforeThe')}</p>}
        confirmLabel={t('ui.restore')}
        onConfirm={() => {
          try {
            cloudSyncService.restoreBackup();
            window.location.reload();
          } catch (error) {
            setConfirmRestore(false);
            toast({ title: t('ui.restoreFailed'), description: error instanceof Error ? error.message : t('ui.unknownError'), variant: 'destructive' });
          }
        }}
        onCancel={() => setConfirmRestore(false)}
      />
    </Dialog>
  );
};
