import React, { useState } from 'react';
import { Music } from 'lucide-react';
import { artUrl } from '@/services/playout/audioEngine';

/** A track's cover, or a quiet placeholder when it has none. */
export const Artwork: React.FC<{ path?: string; className?: string; iconSize?: number }> = ({ path, className = '', iconSize = 18 }) => {
  const src = artUrl(path);
  const [failed, setFailed] = useState<string | null>(null);
  const show = src && failed !== src;
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden bg-paper-3 text-rule-2 ${className}`} aria-hidden>
      {show ? (
        <img src={src} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" onError={() => setFailed(src)} />
      ) : (
        <Music size={iconSize} />
      )}
    </span>
  );
};
