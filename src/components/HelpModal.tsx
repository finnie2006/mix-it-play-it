import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { HelpCircle, Radio, Volume2, Activity, Settings } from 'lucide-react';
import { UpdateCheck } from '@/components/UpdateNotice';
import { localBridgePort } from '@/lib/bridgePort';

export const HelpModal = ({ triggerClassName = 'gap-2' }: { triggerClassName?: string }) => {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className={triggerClassName}>
          <HelpCircle size={16} />
          Help
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto bg-paper-3 border-rule">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-ink">
            <Radio className="text-ok" size={24} />
            X-Air Radio Control - Help & Information
          </DialogTitle>
          <DialogDescription className="text-muted">
            Professional X-Air mixer control for radio broadcasting
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-6">
          <div>
            <h3 className="text-lg font-semibold mb-2 text-ink">Getting Started</h3>
            <ol className="list-decimal list-inside space-y-1 text-sm text-ink-2">
              <li>Connect your X-Air 16 or X-Air 18 mixer to your network</li>
              <li>Enter your mixer's IP address in the connection panel</li>
              <li>Click "Connect to Mixer" to establish connection</li>
              <li>Configure your fader mappings in the Configuration tab</li>
              <li>Start using the mixer controls and VU meters</li>
            </ol>
          </div>

          <div>
            <h3 className="text-lg font-semibold mb-2 flex items-center gap-2 text-ink">
              <Volume2 size={18} />
              Mixer Dashboard
            </h3>
            <p className="text-sm text-ink-2">
              Control your mixer channels with real-time fader and mute controls. 
              Supports both X-Air 16 (16 channels) and X-Air 18 (18 channels) models.
            </p>
          </div>

          <div>
            <h3 className="text-lg font-semibold mb-2 flex items-center gap-2 text-ink">
              <Activity size={18} />
              VU Meters & Clock
            </h3>
            <p className="text-sm text-ink-2">
              Monitor audio levels in real-time with professional VU meters. 
              Includes integrated clock display for radio broadcast timing.
            </p>
          </div>

          <div>
            <h3 className="text-lg font-semibold mb-2 flex items-center gap-2 text-ink">
              <Settings size={18} />
              Configuration
            </h3>
            <p className="text-sm text-ink-2">
              Set up fader mappings for radio automation software integration. 
              Configure which mixer channels correspond to your automation players.
            </p>
          </div>

          <div>
            <h3 className="text-lg font-semibold mb-2 text-ink">Technical Information</h3>
            <div className="text-sm space-y-1 text-ink-2">
              <p><strong>OSC Port:</strong> 10024 (mixer communication)</p>
              <p><strong>WebSocket Port:</strong> {localBridgePort()} (API server)</p>
              <p><strong>Local OSC Port:</strong> 10023 (bridge)</p>
              <UpdateCheck />
            </div>
          </div>

          <div className="pt-4 border-t border-rule">
            <p className="text-xs text-muted text-center">
              © {new Date().getFullYear()} X-Air Radio Control. All rights reserved.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
