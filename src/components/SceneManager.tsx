import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { sceneService, Scene } from '@/services/sceneService';
import { Play, Save, RefreshCw, Film, CheckCircle, AlertTriangle } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useT } from '@/i18n/useT';

interface SceneManagerProps {
  isConnected?: boolean;
}

export const SceneManager: React.FC<SceneManagerProps> = ({ isConnected = false }) => {
  const t = useT();
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [currentSceneId, setCurrentSceneId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaveDialogOpen, setIsSaveDialogOpen] = useState(false);
  const [saveSceneId, setSaveSceneId] = useState<number>(0);
  const [saveSceneName, setSaveSceneName] = useState('');
  const [overwriteAcknowledged, setOverwriteAcknowledged] = useState(false);
  const [pendingLoad, setPendingLoad] = useState<{ id: number; name: string } | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (!isConnected) return;

    // Subscribe to scene updates
    const unsubscribeScenes = sceneService.onScenesUpdate((updatedScenes) => {
      setScenes(updatedScenes);
    });

    // Subscribe to current scene changes
    const unsubscribeCurrentScene = sceneService.onCurrentSceneChange((sceneId) => {
      setCurrentSceneId(sceneId);
    });

    return () => {
      unsubscribeScenes();
      unsubscribeCurrentScene();
    };
  }, [isConnected]);

  const handleLoadScene = async () => {
    if (!pendingLoad) return;
    const { id: sceneId, name: sceneName } = pendingLoad;
    setIsLoading(true);
    try {
      await sceneService.loadScene(sceneId);
      toast({
        title: t('scene.sceneLoaded'),
        description: t('scene.successfullyLoadedScene', { sceneName: sceneName || t('scene.scene', { sceneId: sceneId + 1 }) }),
      });
    } catch (error) {
      toast({
        title: t('ui.error'),
        description: error instanceof Error ? error.message : t('scene.failedToLoadScene'),
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
      setPendingLoad(null);
    }
  };

  const existingSaveScene = scenes.find(s => s.id === saveSceneId);
  const saveSlotOccupied = !!existingSaveScene?.name?.trim();

  const handleSaveScene = async () => {
    if (saveSlotOccupied && !overwriteAcknowledged) return;
    setIsLoading(true);
    try {
      await sceneService.saveScene(saveSceneId, saveSceneName);
      toast({
        title: t('scene.sceneSaved'),
        description: t('scene.successfullySavedToScene', { saveSceneId: saveSceneId + 1, value: saveSceneName ? `: ${saveSceneName}` : '' }),
      });
      setIsSaveDialogOpen(false);
      setSaveSceneName('');
    } catch (error) {
      toast({
        title: t('ui.error'),
        description: error instanceof Error ? error.message : t('scene.failedToSaveScene'),
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const openSaveDialog = (sceneId: number) => {
    setSaveSceneId(sceneId);
    const existingScene = scenes.find(s => s.id === sceneId);
    setSaveSceneName(existingScene?.name || '');
    setOverwriteAcknowledged(false);
    setIsSaveDialogOpen(true);
  };

  // Group scenes by banks of 16 for better organization
  const sceneGroups = [];
  for (let i = 0; i < 64; i += 16) {
    sceneGroups.push({
      name: t('scene.scenes', { i: i + 1, i2: i + 16 }),
      scenes: Array.from({ length: 16 }, (_, idx) => {
        const sceneId = i + idx;
        const scene = scenes.find(s => s.id === sceneId);
        return scene || { id: sceneId, name: '', timestamp: 0 };
      })
    });
  }

  if (!isConnected) {
    return (
      <Card className="bg-paper-2 border-rule">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-ink">
            <Film className="text-muted" size={20} />
            {t('scene.sceneManager')}
          </CardTitle>
          <CardDescription className="text-ink-2">
            {t('scene.connectToMixerToManage')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-muted text-sm">
            {t('scene.mixerConnectionRequiredToLoad')}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="bg-paper-2 border-rule">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-ink">
          <Film className="text-muted" size={20} />
          {t('scene.sceneManager')}
        </CardTitle>
        <CardDescription className="text-ink-2">
          {t('scene.saveAndLoadMixerConfigurations')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex items-center justify-between pb-4 border-b border-rule">
          <div className="flex items-center gap-2">
            <CheckCircle className="text-ok" size={16} />
            <span className="text-sm text-ink-2">
              {t('scene.currentScene')}{' '}{currentSceneId !== null ?
                (scenes.find(s => s.id === currentSceneId)?.name || t('scene.scene2', { currentSceneId: currentSceneId + 1 })) :
                t('ui.none')}
            </span>
          </div>
          <Button
            onClick={() => sceneService.requestSceneList()}
            size="sm"
            variant="outline"
            className="border-rule text-ink-2 hover:bg-raise"
          >
            <RefreshCw size={14} className="mr-2" />
            {t('scene.refresh')}
          </Button>
        </div>

        {sceneGroups.map((group, groupIdx) => (
          <div key={groupIdx} className="space-y-3">
            <h3 className="text-sm font-semibold text-muted">{group.name}</h3>
            <div className="grid grid-cols-4 gap-3">
              {group.scenes.map((scene) => {
                const isCurrentScene = currentSceneId === scene.id;
                const hasName = scene.name && scene.name.trim() !== '';

                return (
                  <div
                    key={scene.id}
                    className={`p-3 rounded-lg border transition-colors ${
                      isCurrentScene
                        ? 'bg-ok-soft border-ok/50'
                        : 'bg-raise border-rule hover:border-rule-2'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-muted">
                        #{scene.id + 1}
                      </span>
                      {isCurrentScene && (
                        <CheckCircle className="text-ok" size={12} />
                      )}
                    </div>
                    
                    <p className={`text-sm mb-3 truncate ${
                      hasName ? 'text-ink font-medium' : 'text-muted italic'
                    }`}>
                      {hasName ? scene.name : t('scene.empty')}
                    </p>

                    <div className="flex gap-2">
                      <Button
                        onClick={() => setPendingLoad({ id: scene.id, name: scene.name })}
                        disabled={isLoading || isCurrentScene}
                        size="sm"
                        className="flex-1 bg-primary hover:bg-primary/85 text-on-fill h-8"
                      >
                        <Play size={12} className="mr-1" />
                        {t('ui.load')}
                      </Button>
                      <Button
                        onClick={() => openSaveDialog(scene.id)}
                        disabled={isLoading}
                        size="sm"
                        variant="outline"
                        className="flex-1 border-rule text-ink-2 hover:bg-raise h-8"
                      >
                        <Save size={12} className="mr-1" />
                        {t('ui.save')}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {/* Save Dialog */}
        <Dialog open={isSaveDialogOpen} onOpenChange={setIsSaveDialogOpen}>
          <DialogContent className="bg-paper-2 border-rule text-ink">
            <DialogHeader>
              <DialogTitle className="text-ink">{t('scene.saveCurrentMixerState')}</DialogTitle>
              <DialogDescription className="text-ink-2">
                {t('scene.saveTheCurrentMixerConfiguration', { saveSceneId: saveSceneId + 1 })}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="scene-name" className="text-ink">
                  {t('scene.sceneNameOptional')}
                </Label>
                <Input
                  id="scene-name"
                  value={saveSceneName}
                  onChange={(e) => setSaveSceneName(e.target.value)}
                  placeholder={t('scene.eGMorningShowNews')}
                  className="bg-raise border-rule text-ink"
                  maxLength={32}
                />
                <p className="text-xs text-muted">
                  {t('scene.giveThisSceneADescriptive')}
                </p>
              </div>

              {saveSlotOccupied ? (
                <div className="rounded-md border border-bad/50 bg-bad-soft p-3 space-y-3">
                  <p className="flex items-start gap-2 text-sm text-bad">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-bad" />
                    <span>
                      {t('scene.slotAlreadyContains', { saveSceneId: saveSceneId + 1 })}{' '}<strong className="text-ink">"{existingSaveScene?.name}"</strong>{t('scene.savingReplacesItPermanentlyWith')}
                    </span>
                  </p>
                  <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overwriteAcknowledged}
                      onChange={(e) => setOverwriteAcknowledged(e.target.checked)}
                      className="h-4 w-4 accent-bad"
                    />
                    {t('scene.yesOverwrite', { name: existingSaveScene?.name ?? '' })}
                  </label>
                </div>
              ) : (
                <p className="text-xs text-warn">
                  {t('scene.anythingStoredInSlotOn', { saveSceneId: saveSceneId + 1 })}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                onClick={() => setIsSaveDialogOpen(false)}
                variant="outline"
                className="border-rule text-ink-2 hover:bg-raise"
              >
                {t('ui.cancel')}
              </Button>
              <Button
                onClick={handleSaveScene}
                disabled={isLoading || (saveSlotOccupied && !overwriteAcknowledged)}
                className={saveSlotOccupied
                  ? 'bg-bad hover:bg-bad/85 text-on-fill'
                  : 'bg-ok hover:bg-ok/85 text-on-fill'}
              >
                <Save size={16} className="mr-2" />
                {isLoading ? t('scene.saving') : saveSlotOccupied ? t('scene.overwriteScene') : t('scene.saveScene')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <ConfirmDialog
          open={pendingLoad !== null}
          title={t('scene.loadScene')}
          description={
            <>
              <p>
                {t('scene.confirmLoad')}{' '}<strong className="text-ink">{pendingLoad?.name || t('scene.scene3', { value: (pendingLoad?.id ?? 0) + 1 })}</strong>{' '}{t('scene.onTheMixer', { value: (pendingLoad?.id ?? 0) + 1 })}
              </p>
              <p>{t('scene.allCurrentMixerSettingsThat')}</p>
            </>
          }
          confirmLabel={t('scene.loadScene2')}
          onConfirm={handleLoadScene}
          onCancel={() => setPendingLoad(null)}
          busy={isLoading}
        />
      </CardContent>
    </Card>
  );
};
