import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { HttpMethod, RadioSoftwareConfig as RadioConfig, RadioSoftwareType, SettingsService } from '@/services/settingsService';
import { bridgeClient } from '@/services/bridgeClient';
import { Radio, Settings, Wifi, Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface RadioSoftwareConfigProps {
  onSettingsUpdate?: () => void;
}

export const RadioSoftwareConfig: React.FC<RadioSoftwareConfigProps> = ({ onSettingsUpdate }) => {
  const [config, setConfig] = useState<RadioConfig>(() =>
    SettingsService.loadSettings().radioSoftware
  );
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [testCommand, setTestCommand] = useState('');
  const { toast } = useToast();

  const handleSave = () => {
    SettingsService.updateRadioSoftware(config);

    // Trigger settings reload in fader mapping service
    if (onSettingsUpdate) {
      onSettingsUpdate();
    }

    toast({
      title: "Settings Saved",
      description: `Radio software configuration for ${softwareLabel} has been saved successfully.`,
    });
  };

  const softwareLabel = config.type === 'radiodj' ? 'RadioDJ' : config.type === 'http' ? 'Custom HTTP' : 'mAirList';

  // Browsers block most cross-origin requests, so custom HTTP is tested through the bridge
  // (which also sends the real commands). This fires the test command for real.
  const testHttp = async () => {
    setIsTestingConnection(true);
    try {
      const reply = await bridgeClient.request(
        { type: 'radio_test', config, command: testCommand },
        message => message.type === 'radio_test_result',
        8000,
      );
      if (reply.success) {
        toast({
          title: "Request Gelukt! ✅",
          description: `HTTP ${reply.statusCode}${reply.response ? `: ${String(reply.response).slice(0, 120)}` : ''}`,
        });
      } else {
        throw new Error(reply.error || `HTTP ${reply.statusCode}`);
      }
    } catch (error: unknown) {
      toast({
        title: "Request Mislukt ❌",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setIsTestingConnection(false);
    }
  };

  const testConnection = async () => {
    if (config.type === 'http') return testHttp();
    setIsTestingConnection(true);
    
    try {
      const testUrl = config.type === 'radiodj' 
        ? `http://${config.host}:${config.port}/opt?auth=${config.password || ''}&var=version`
        : `http://${config.host}:${config.port}/execute?command=hello`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000); // 5 second timeout

      const response = await fetch(testUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: config.type === 'mairlist' && (config.username || config.password) ? {
          'Authorization': `Basic ${btoa(`${config.username || ''}:${config.password || ''}`)}`
        } : {}
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        await response.text();
        toast({
          title: "Verbinding Gelukt! ✅",
          description: `Succesvol verbonden met ${softwareLabel} op ${config.host}:${config.port}`,
        });
      } else {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
    } catch (error: unknown) {
      let errorMessage = "Onbekende fout";
      
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          errorMessage = "Verbinding time-out (5 seconden)";
        } else if (error.message.includes('NetworkError') || error.message.includes('Failed to fetch')) {
          errorMessage = "Kan de server niet bereiken. Controleer host en port.";
        } else if (error.message.includes('401')) {
          errorMessage = "Authenticatie gefaald. Controleer gebruikersnaam/wachtwoord.";
        } else if (error.message.includes('404')) {
          errorMessage = "Endpoint niet gevonden. Controleer de server configuratie.";
        } else {
          errorMessage = error.message;
        }
      }

      toast({
        title: "Verbinding Mislukt ❌",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleConfigChange = (key: keyof RadioConfig, value: string | number | boolean) => {
    setConfig(prev => {
      const newConfig = { ...prev, [key]: value };

      // Auto-update port when software type changes
      if (key === 'type') {
        if (value === 'radiodj' && prev.port === 9300) {
          newConfig.port = 8090;
        } else if (value === 'mairlist' && prev.port === 8090) {
          newConfig.port = 9300;
        }
      }

      return newConfig;
    });
  };

  return (
    <Card className="bg-paper-2 border-rule">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-ink">
          <Radio className="text-muted" size={20} />
          Radio Software Configuration
        </CardTitle>
        <CardDescription className="text-ink-2">
          Configure connection to your radio automation software
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center space-x-2">
          <Switch
            checked={config.enabled}
            onCheckedChange={(checked) => handleConfigChange('enabled', checked)}
          />
          <Label className="text-ink">Enable Radio Software Integration</Label>
        </div>

        {config.enabled && (
          <>
            <div className="space-y-2">
              <Label className="text-ink">Software Type</Label>
              <Select
                value={config.type}
                onValueChange={(value: RadioSoftwareType) => handleConfigChange('type', value)}
              >
                <SelectTrigger className="bg-raise border-rule text-ink">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-raise border-rule">
                  <SelectItem value="mairlist" className="text-ink hover:bg-raise-2">mAirList</SelectItem>
                  <SelectItem value="radiodj" className="text-ink hover:bg-raise-2">RadioDJ</SelectItem>
                  <SelectItem value="http" className="text-ink hover:bg-raise-2">Custom HTTP (webhook)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {config.type === 'http' && (
              <div className="space-y-4">
                <div className="grid grid-cols-[8rem_1fr] gap-4">
                  <div className="space-y-2">
                    <Label className="text-ink">Method</Label>
                    <Select
                      value={config.httpMethod || 'GET'}
                      onValueChange={(value: HttpMethod) => handleConfigChange('httpMethod', value)}
                    >
                      <SelectTrigger className="bg-raise border-rule text-ink">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-raise border-rule">
                        {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as HttpMethod[]).map(method => (
                          <SelectItem key={method} value={method} className="text-ink hover:bg-raise-2">{method}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-ink">URL template</Label>
                    <Input
                      value={config.urlTemplate || ''}
                      onChange={(e) => handleConfigChange('urlTemplate', e.target.value)}
                      placeholder="http://192.168.1.20:8000/api/{command}"
                      className="bg-raise border-rule text-ink font-mono"
                    />
                  </div>
                </div>
                <p className="text-xs text-muted">
                  <code>{'{command}'}</code> wordt vervangen door het commando van de fader mapping.
                  Een commando dat zelf een volledige URL is (<code>http://…</code>) wordt direct aangeroepen.
                </p>

                {(config.httpMethod || 'GET') !== 'GET' && (
                  <div className="grid grid-cols-[1fr_12rem] gap-4">
                    <div className="space-y-2">
                      <Label className="text-ink">Body template (optional)</Label>
                      <Textarea
                        value={config.bodyTemplate || ''}
                        onChange={(e) => handleConfigChange('bodyTemplate', e.target.value)}
                        placeholder={'{"action": "{command}"}'}
                        rows={3}
                        className="bg-raise border-rule text-ink font-mono"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-ink">Content-Type</Label>
                      <Input
                        value={config.contentType || ''}
                        onChange={(e) => handleConfigChange('contentType', e.target.value)}
                        placeholder="application/json"
                        className="bg-raise border-rule text-ink font-mono"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label className="text-ink">Headers (optional, one per line)</Label>
                  <Textarea
                    value={config.headers || ''}
                    onChange={(e) => handleConfigChange('headers', e.target.value)}
                    placeholder={'Authorization: Bearer <token>'}
                    rows={2}
                    className="bg-raise border-rule text-ink font-mono"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-ink">Test command</Label>
                  <Input
                    value={testCommand}
                    onChange={(e) => setTestCommand(e.target.value)}
                    placeholder="bijv. PLAYER 1-1 START"
                    className="bg-raise border-rule text-ink font-mono"
                  />
                  <p className="text-xs text-muted">
                    De test stuurt dit commando echt via de bridge, dus kies iets onschuldigs.
                  </p>
                </div>
              </div>
            )}

            {config.type !== 'http' && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-ink">Host</Label>
                <Input
                  value={config.host}
                  onChange={(e) => handleConfigChange('host', e.target.value)}
                  placeholder="localhost"
                  className="bg-raise border-rule text-ink"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-ink">Port</Label>
                <Input
                  type="number"
                  value={config.port}
                  onChange={(e) => handleConfigChange('port', parseInt(e.target.value))}
                  placeholder={config.type === 'radiodj' ? '8090' : '9300'}
                  className="bg-raise border-rule text-ink"
                />
              </div>
            </div>
            )}

            {config.type === 'radiodj' && (
              <div className="space-y-2">
                <Label className="text-ink">Password (auth parameter)</Label>
                <Input
                  type="password"
                  value={config.password || ''}
                  onChange={(e) => handleConfigChange('password', e.target.value)}
                  placeholder="Password for RadioDJ auth"
                  className="bg-raise border-rule text-ink"
                />
                <p className="text-xs text-muted">
                  This will be used as the 'auth' parameter in RadioDJ requests
                </p>
              </div>
            )}

            {config.type === 'mairlist' && (
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-ink">Username (Optional)</Label>
                  <Input
                    value={config.username || ''}
                    onChange={(e) => handleConfigChange('username', e.target.value)}
                    placeholder="username"
                    className="bg-raise border-rule text-ink"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-ink">Password (Optional)</Label>
                  <Input
                    type="password"
                    value={config.password || ''}
                    onChange={(e) => handleConfigChange('password', e.target.value)}
                    placeholder="password"
                    className="bg-raise border-rule text-ink"
                  />
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <Button 
                onClick={testConnection} 
                disabled={isTestingConnection || (config.type === 'http' ? !config.urlTemplate && !/^https?:\/\//i.test(testCommand) : !config.host || !config.port)}
                variant="outline"
                className="flex-1 bg-raise border-rule text-ink hover:bg-raise-2"
              >
                {isTestingConnection ? (
                  <>
                    <Loader2 size={16} className="mr-2 animate-spin" />
                    Testing...
                  </>
                ) : (
                  <>
                    <Wifi size={16} className="mr-2" />
                    {config.type === 'http' ? 'Send Test Request' : 'Test Connection'}
                  </>
                )}
              </Button>
              
              <Button onClick={handleSave} className="flex-1 bg-primary hover:bg-primary/85">
                <Settings size={16} className="mr-2" />
                Save Configuration
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
};
