import React, { useState, useEffect } from 'react';
import { sceneService, Scene } from '@/services/sceneService';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Film } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { ConfirmDialog } from '@/components/ConfirmDialog';

interface SceneQuickSwitcherProps {
  isConnected?: boolean;
}

export const SceneQuickSwitcher: React.FC<SceneQuickSwitcherProps> = ({ isConnected = false }) => {
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [currentSceneId, setCurrentSceneId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingSceneId, setPendingSceneId] = useState<number | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (!isConnected) return;

    // Subscribe to scene updates
    const unsubscribeScenes = sceneService.onScenesUpdate((updatedScenes) => {
      // Filter to only show scenes that have names (non-empty scenes)
      const namedScenes = updatedScenes.filter(s => s.name && s.name.trim() !== '');
      setScenes(namedScenes);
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

  // Picking a scene in the dropdown (mouse or keyboard typeahead) only stages it.
  // Loading replaces the whole live mixer state, so it always needs confirmation.
  const handleSceneChange = (sceneIdStr: string) => {
    const sceneId = Number.parseInt(sceneIdStr, 10);
    if (!Number.isInteger(sceneId) || sceneId === currentSceneId) return;
    setPendingSceneId(sceneId);
  };

  const confirmLoad = async () => {
    if (pendingSceneId === null) return;
    const sceneId = pendingSceneId;
    const scene = scenes.find(s => s.id === sceneId);

    setIsLoading(true);
    try {
      await sceneService.loadScene(sceneId);
      toast({
        title: "Scene Loaded",
        description: `Switched to: ${scene?.name || `Scene ${sceneId + 1}`}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to load scene",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
      setPendingSceneId(null);
    }
  };

  const pendingScene = scenes.find(s => s.id === pendingSceneId);

  if (!isConnected || scenes.length === 0) {
    return null; // Don't show if not connected or no scenes available
  }

  return (
    <div className="flex items-center gap-2 bg-paper-2 border border-rule rounded-lg px-3 py-2">
      <Film className="text-muted" size={16} />
      <span className="text-sm text-ink-2">Scene:</span>
      <Select
        value={currentSceneId?.toString() || ''}
        onValueChange={handleSceneChange}
        disabled={isLoading}
      >
        <SelectTrigger className="w-[200px] bg-raise border-rule text-ink h-8">
          <SelectValue placeholder="Select scene..." />
        </SelectTrigger>
        <SelectContent className="bg-paper-2 border-rule">
          {scenes.map((scene) => (
            <SelectItem
              key={scene.id}
              value={scene.id.toString()}
              className="text-ink hover:bg-raise focus:bg-raise"
            >
              <div className="flex items-center justify-between w-full">
                <span>{scene.name}</span>
                <span className="text-xs text-muted ml-2">#{scene.id + 1}</span>
              </div>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <ConfirmDialog
        open={pendingSceneId !== null}
        title="Load scene?"
        description={
          <>
            <p>
              Load <strong className="text-ink">{pendingScene?.name || `Scene ${(pendingSceneId ?? 0) + 1}`}</strong> (#{(pendingSceneId ?? 0) + 1}) on the mixer?
            </p>
            <p>All current mixer settings that are not saved in a scene will be replaced.</p>
          </>
        }
        confirmLabel="Load scene"
        onConfirm={confirmLoad}
        onCancel={() => setPendingSceneId(null)}
        busy={isLoading}
      />
    </div>
  );
};
