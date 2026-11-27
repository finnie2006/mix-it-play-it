import React, { useState, useEffect, useRef } from 'react';
import { usePeakHold } from '@/hooks/usePeakHold';

interface VUMeterProps {
  level: number;
  label: string;
  className?: string;
  height?: 'normal' | 'tall' | 'extra-tall';
  showScale?: boolean;
}

// Convert dB level to percentage for display.
// Professional broadcast range: -50dB to +5dB
const normalizeLevel = (db: number) => {
  const minDb = -50;
  const maxDb = 5;
  return Math.max(0, Math.min(100, ((db - minDb) / (maxDb - minDb)) * 100));
};

export const VUMeter: React.FC<VUMeterProps> = ({ level, label, className = '', height = 'normal', showScale = true }) => {
  const [isClassicMode, setIsClassicMode] = useState(false);
  const meterRef = useRef<HTMLDivElement>(null);

  // Detect if we're in the Windows classic mode
  useEffect(() => {
    const checkClassicMode = () => {
      const htmlElement = document.documentElement;
      const colorScheme = htmlElement.getAttribute('data-color-scheme');
      setIsClassicMode(colorScheme === 'winclassic' || colorScheme === 'classic-broadcast');
    };

    checkClassicMode();

    // Watch for changes to the data-color-scheme attribute
    const observer = new MutationObserver(() => {
      checkClassicMode();
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme']
    });

    return () => observer.disconnect();
  }, []);

  const { peak: peakHold, isHolding: isShowingPeak } = usePeakHold(level, 2000, normalizeLevel);
  const percentage = normalizeLevel(level);
  const peakPercentage = normalizeLevel(peakHold);


  // Determine color based on level - different for classic mode
  const getBarColor = (position: number) => {
    if (isClassicMode) {
      if (position > 85) return 'bg-red-600'; // Peak/danger zone
      if (position > 70) return 'bg-yellow-400'; // Warning zone
      return 'bg-green-600'; // Safe zone
    } else {
      if (position > 85) return 'bg-red-500'; // Peak/danger zone
      if (position > 70) return 'bg-yellow-500'; // Warning zone
      return 'bg-green-500'; // Safe zone
    }
  };

  // Get height and segment count based on height prop
  const getHeightConfig = () => {
    switch (height) {
      case 'tall':
        return { segments: 30, heightClass: 'h-72', segmentHeight: 'h-2' };
      case 'extra-tall':
        return { segments: 40, heightClass: 'h-96', segmentHeight: 'h-2' };
      default:
        return { segments: 20, heightClass: 'h-48', segmentHeight: 'h-2' };
    }
  };

  const { segments: segmentCount, heightClass, segmentHeight } = getHeightConfig();

  // Create meter segments
  const segments = Array.from({ length: segmentCount }, (_, index) => {
    const segmentPosition = ((index + 1) / segmentCount) * 100; // Each segment represents a percentage
    const isActive = percentage >= segmentPosition;
    
    // Check if this segment should show the peak hold
    // We want to light up the segment that corresponds to the peak level
    const segmentThreshold = (index / segmentCount) * 100;
    const nextSegmentThreshold = ((index + 1) / segmentCount) * 100;
    const isPeakHold = isShowingPeak && 
                       peakPercentage > segmentThreshold && 
                       peakPercentage <= nextSegmentThreshold && 
                       peakHold > -50 && 
                       !isActive; // Only show peak hold if segment is not already active
    
    let colorClass;
    if (isPeakHold) {
      // Peak hold indicator - subtle but visible styling
      const baseColor = getBarColor(peakPercentage);
      colorClass = `${baseColor} ring-1 ring-white/60 brightness-125 transition-all duration-500 ease-out`;
    } else if (isActive) {
      colorClass = getBarColor(segmentPosition);
    } else {
      // Inactive segment - different colors for classic vs normal mode
      colorClass = isClassicMode ? 'bg-gray-300' : 'bg-slate-700';
    }
    
    return (
      <div
        key={index}
        className={`${segmentHeight} w-full mb-1 rounded-sm transition-all duration-300 ease-out ${colorClass}`}
      />
    );
  });

  // Get background and border styles based on mode
  const meterBackgroundClass = isClassicMode 
    ? 'bg-white border-2' 
    : 'bg-slate-800 border';
  
  const meterBorderClass = isClassicMode
    ? 'border-gray-400'
    : 'border-slate-600';

  const labelColorClass = isClassicMode
    ? 'text-black'
    : 'text-slate-300';

  const valueColorClass = isClassicMode
    ? 'text-black'
    : 'text-slate-400';

  return (
    <div className={`flex flex-col items-center space-y-2 vu-meter-container ${className}`} ref={meterRef}>
      <div className={`text-xs font-mono text-center min-h-8 flex items-center font-bold ${labelColorClass}`}>
        {label}
      </div>
      
      <div className="relative flex justify-center">
        <div className={`flex flex-col-reverse space-y-reverse space-y-1 ${heightClass} w-6 p-1 rounded vu-meter-segment ${meterBackgroundClass} ${meterBorderClass}`}>
          {segments}
        </div>
        
        {/* dB scale markers - positioned to the left of the meter */}
        {showScale && (
          <div className={`absolute -left-10 top-0 ${heightClass} w-9 pointer-events-none`}>
            <div className={`relative h-full text-[10px] font-mono ${isClassicMode ? 'text-black' : 'text-slate-500'}`}>
              <div className="absolute" style={{ top: '0%', transform: 'translateY(-50%)' }}>+5</div>
              <div className="absolute" style={{ top: '9.09%', transform: 'translateY(-50%)' }}>0</div>
              <div className="absolute" style={{ top: '18.18%', transform: 'translateY(-50%)' }}>-5</div>
              <div className="absolute" style={{ top: '27.27%', transform: 'translateY(-50%)' }}>-10</div>
              <div className="absolute" style={{ top: '36.36%', transform: 'translateY(-50%)' }}>-15</div>
              <div className="absolute" style={{ top: '45.45%', transform: 'translateY(-50%)' }}>-20</div>
              <div className="absolute" style={{ top: '54.54%', transform: 'translateY(-50%)' }}>-25</div>
              <div className="absolute" style={{ top: '63.64%', transform: 'translateY(-50%)' }}>-30</div>
              <div className="absolute" style={{ top: '81.82%', transform: 'translateY(-50%)' }}>-40</div>
              <div className="absolute" style={{ top: '100%', transform: 'translateY(-50%)' }}>-50</div>
            </div>
          </div>
        )}
      </div>
      
      <div className={`text-xs font-mono text-center ${valueColorClass}`}>
        {level > -50 ? `${level.toFixed(1)}` : '-∞'}
      </div>
    </div>
  );
};
