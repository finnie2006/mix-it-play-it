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

const STATUS_POLL_MS = 2000;

const secondsAgo = (time: number) => {
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  return seconds < 2 ? 'just now' : `${seconds}s ago`;
};

/** Server mode: whether the sync server runs and which studio computers are connected to it. */
const ServerConnections: React.FC<{ status: SyncServerStatus | null }> = ({ status }) => {
  if (!status) return null;
  if (!status.running) {
    return (
      <div className="rounded-md border border-rule bg-paper-3 p-3 text-sm text-muted">
        {status.error
          ? <span className="text-bad">The sync server could not start: {status.error}</span>
          : 'The sync server is not running. Save the settings to start it (desktop app only).'}
      </div>
    );
  }
  const clients = status.clients ?? [];
  return (
    <div className="space-y-2 rounded-md border border-rule bg-paper-3 p-3">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-ink">
          <span className="h-2 w-2 rounded-full bg-ok" />
          Server running on port {status.port}
        </span>
        <span className="flex items-center gap-1.5 font-medium text-ink">
          <Users size={14} className="text-muted" />
          {clients.length} {clients.length === 1 ? 'client' : 'clients'} connected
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
        <p className="text-xs text-muted">No clients yet. Clients show up here as soon as they connect with the same API key.</p>
      )}
      <p className="text-xs text-muted">Connected clients can follow this computer's playout in their Playout tab.</p>
    </div>
  );
};

/** Client mode: whether the server answers. */
const ClientConnection: React.FC = () => {
  const view = useServerPlayout();
  if (!view.active) {
    return <div className="rounded-md border border-rule bg-paper-3 p-3 text-sm text-muted">Save the settings to connect to the server.</div>;
  }
  return (
    <div className={`rounded-md border p-3 text-sm ${view.connected ? 'border-ok bg-ok-soft' : 'border-bad bg-bad-soft'}`}>
      <div className="flex items-center gap-2 text-ink">
        <span className={`h-2 w-2 rounded-full ${view.connected ? 'bg-ok' : 'bg-bad'}`} />
        {view.connected
          ? <>Connected to <strong>{view.serverName || 'the server'}</strong></>
          : 'Not connected to the server'}
      </div>
      {!view.connected && view.error && <p className="mt-1 text-xs text-ink-2">{view.error}</p>}
      {view.connected && <p className="mt-1 text-xs text-ink-2">The server's playout is shown in the Playout tab.</p>}
    </div>
  );
};

export const CloudSyncModal: React.FC = () => {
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
        title: 'Settings not saved',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
      return;
    }
    
    if (deviceName) {
      cloudSyncService.setDeviceName(deviceName);
    }

    toast({
      title: 'Settings Saved',
      description: 'Studio Sync settings have been saved.',
    });

    setIsOpen(false);
  };

  const handleSyncToCloud = async () => {
    setIsSyncing(true);
    const success = await cloudSyncService.syncToCloud();
    setIsSyncing(false);

    if (success) {
      toast({
        title: 'Uploaded to the server',
        description: 'Your configuration has been uploaded successfully.',
      });
      loadAvailableConfigs();
    } else {
      toast({
        title: 'Sync Failed',
        description: 'Failed to upload configuration. Check your settings.',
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
        title: 'Downloaded from the server',
        description: 'Configuration downloaded. Page will reload to apply changes.',
      });
      
      setTimeout(() => {
        window.location.reload();
      }, 2000);
    } else {
      toast({
        title: 'Sync Failed',
        description: 'Failed to download configuration. Check your settings.',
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
              Device Name
            </Label>
            <Input
              id="deviceName"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="Studio Computer 1"
              className="bg-raise border-rule text-ink"
            />
            <p className="text-xs text-muted">
              Identify this computer in your studio setup
            </p>
          </div>

          {/* Enable Studio Sync */}
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-ink">Enable Studio Sync</Label>
              <p className="text-xs text-muted">
                Share settings and the playout between studio computers on this network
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
                <Label className="text-ink">Mode</Label>
                <Select
                  value={settings.mode}
                  onValueChange={(value: 'server' | 'client') => setSettings({ ...settings, mode: value })}
                >
                  <SelectTrigger className="bg-raise border-rule text-ink">
                    <SelectValue placeholder="Select mode" />
                  </SelectTrigger>
                  <SelectContent className="bg-raise border-rule">
                    <SelectItem value="server" className="text-ink hover:bg-raise-2">
                      <div className="flex items-center gap-2">
                        <Server size={14} />
                        <span>Server - Host configs for other computers</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="client" className="text-ink hover:bg-raise-2">
                      <div className="flex items-center gap-2">
                        <Cloud size={14} />
                        <span>Client - Connect to another computer</span>
                      </div>
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted">
                  {settings.mode === 'server' 
                    ? 'Run a sync server on this computer that others can connect to'
                    : 'Connect to a sync server running on another studio computer'}
                </p>
              </div>

              {/* API key: required in both modes, must match on server and clients */}
              <div className="space-y-2">
                <Label htmlFor="apiKey" className="text-ink">
                  API Key
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="apiKey"
                    type={settings.mode === 'server' ? 'text' : 'password'}
                    value={settings.apiKey}
                    onChange={(e) => setSettings({ ...settings, apiKey: e.target.value.trim() })}
                    placeholder={settings.mode === 'server' ? 'Generate a key, then enter it on every client' : 'Same key as on the server computer'}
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
                      <KeyRound size={14} className="mr-1" /> Generate
                    </Button>
                  )}
                </div>
                <p className={`text-xs ${settings.apiKey.length >= MIN_API_KEY_LENGTH ? 'text-muted' : 'text-warn'}`}>
                  {settings.apiKey.length >= MIN_API_KEY_LENGTH
                    ? 'Only computers with this key can read or change the shared configurations.'
                    : `Required: at least ${MIN_API_KEY_LENGTH} characters.`}
                </p>
              </div>

              {/* Server Mode Settings */}
              {settings.mode === 'server' && (
                <>
                  {savedServerMode && <ServerConnections status={serverStatus} />}
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <Label className="text-ink">Allow clients to control the playout</Label>
                      <p className="text-xs text-muted">
                        Clients can then start, stop and fade players, load and reorder the playlist, fire carts and switch automation.
                        What they do goes on air from this computer.
                      </p>
                    </div>
                    <Switch
                      checked={settings.allowRemoteControl}
                      onCheckedChange={(allowRemoteControl) => setSettings({ ...settings, allowRemoteControl })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="serverPort" className="text-ink">
                      Server Port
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
                      Other computers will connect to http://&lt;this-ip&gt;:{settings.serverPort}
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
                      Server Address
                    </Label>
                    <Input
                      id="syncUrl"
                      value={settings.syncUrl}
                      onChange={(e) => setSettings({ ...settings, syncUrl: e.target.value })}
                      placeholder="http://192.168.1.100:8081"
                      className="bg-raise border-rule text-ink"
                    />
                    <p className="text-xs text-muted">
                      Enter the IP address and port of the server computer
                    </p>
                  </div>

                </>
              )}

              {/* Auto Sync (Client mode only) */}
              {settings.mode === 'client' && (
                <>
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-ink">Auto Sync</Label>
                      <p className="text-xs text-muted">
                        Automatically sync at regular intervals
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
                        Sync Interval (minutes)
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
                  <Label className="text-ink">Sync Actions</Label>
                  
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
                    Upload Configuration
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
                    Download Latest
                  </Button>
                </div>

                  {backupInfo && (
                    <div className="flex items-center justify-between gap-2 rounded-md border border-rule bg-paper-3 p-2 text-xs text-ink-2">
                      <span className="flex items-center gap-2">
                        <History size={14} className="text-muted" />
                        Settings from before downloading "{backupInfo.sourceName}" ({formatDate(new Date(backupInfo.date).getTime())})
                      </span>
                      <Button size="sm" variant="outline" onClick={() => setConfirmRestore(true)}
                        className="border-rule bg-raise hover:bg-raise-2 text-ink h-7">
                        Restore
                      </Button>
                    </div>
                  )}

                  {/* Available Configurations */}
                  {availableConfigs.length > 0 && (
                  <div className="space-y-3 pt-4 border-t border-rule">
                    <Label className="text-ink">Available Configurations</Label>
                    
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
                            Download
                          </Button>
                        </div>
                        <div className="text-xs text-muted">
                          Last modified: {formatDate(config.lastModified)}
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
              Cancel
            </Button>
            <Button
              onClick={handleSaveSettings}
              className="bg-primary hover:bg-primary/85 text-on-fill"
            >
              <Check size={16} className="mr-2" />
              Save Settings
            </Button>
          </div>
        </div>
      </DialogContent>

      <ConfirmDialog
        open={pendingDownload !== null}
        title="Replace settings with downloaded configuration?"
        description={
          <>
            <p>
              Your fader mappings, speaker mute, monitoring, channel names, silence detection and color scheme will be replaced by
              {' '}<strong className="text-ink">
                {pendingDownload === 'latest' ? 'the most recent configuration on the server' : `"${availableConfigs.find(c => c.id === pendingDownload)?.name ?? pendingDownload}"`}
              </strong>.
            </p>
            <p>Your end-user password stays as it is. A backup is kept, so you can restore the current settings afterwards.</p>
          </>
        }
        confirmLabel="Download and replace"
        onConfirm={handleSyncFromCloud}
        onCancel={() => setPendingDownload(null)}
        busy={isSyncing}
      />

      <ConfirmDialog
        open={confirmRestore}
        title="Restore previous settings?"
        description={<p>The settings from before the last download come back. The app reloads to apply them.</p>}
        confirmLabel="Restore"
        onConfirm={() => {
          try {
            cloudSyncService.restoreBackup();
            window.location.reload();
          } catch (error) {
            setConfirmRestore(false);
            toast({ title: 'Restore failed', description: error instanceof Error ? error.message : 'Unknown error', variant: 'destructive' });
          }
        }}
        onCancel={() => setConfirmRestore(false)}
      />
    </Dialog>
  );
};
