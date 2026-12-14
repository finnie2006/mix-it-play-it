
import React, { useState, useEffect } from 'react';
import { formatTime, getTimeSettings, TimeSettings } from '@/lib/utils';
import { formatDuration, secondsToNextHour } from '@/lib/broadcastStatus';
import { useLanguage, useT } from '@/i18n/useT';

/** Last stretch before the top of the hour that is marked on the face and in the countdown. */
const FINAL_MINUTE = 60;

/** SVG arc on the clock face from minute `fromMinute` to the top of the hour. */
function hourEndArc(fromMinute: number, radius: number) {
  const start = (fromMinute * 6 - 90) * (Math.PI / 180);
  const x1 = 100 + Math.cos(start) * radius;
  const y1 = 100 + Math.sin(start) * radius;
  return `M ${x1} ${y1} A ${radius} ${radius} 0 0 1 100 ${100 - radius}`;
}

interface AnalogClockProps {
  /** Overrides this computer's time setting (the browser dashboard follows the studio app). */
  use24Hour?: boolean;
  /** Digital: no clock face, the time large instead (dashboard settings). */
  digital?: boolean;
}

export const AnalogClock: React.FC<AnalogClockProps> = ({ use24Hour, digital = false }) => {
  const t = useT();
  const language = useLanguage();
  const [time, setTime] = useState(new Date());
  const [timeSettings, setTimeSettings] = useState<TimeSettings>(getTimeSettings);

  useEffect(() => {
    const timer = setInterval(() => {
      setTime(new Date());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  // Load time settings
  useEffect(() => {
    // Listen for storage changes to update time settings in real-time
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'timeSettings') {
        const newTimeSettings = getTimeSettings();
        setTimeSettings(newTimeSettings);
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  const formatDate = (date: Date) => {
    return date.toLocaleDateString(language === 'nl' ? 'nl-NL' : 'en-US', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  // Calculate angles for clock hands
  const secondAngle = (time.getSeconds() * 6) - 90; // 6 degrees per second
  const minuteAngle = (time.getMinutes() * 6 + time.getSeconds() * 0.1) - 90; // 6 degrees per minute
  const hourAngle = ((time.getHours() % 12) * 30 + time.getMinutes() * 0.5) - 90; // 30 degrees per hour
  const untilHour = secondsToNextHour(time);
  const finalMinute = untilHour <= FINAL_MINUTE;

  return (
    <div className="flex w-full flex-col items-center space-y-4">
      {!digital && (
        <div className="relative aspect-square w-full max-w-64 bg-paper-3 rounded-full border-4 border-rule shadow-2xl">
          {/* Clock face with hour markers */}
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 200 200">
            {/* The last five minutes before the top of the hour (news, idents), brighter in the final minute */}
            <path d={hourEndArc(55, 88)} fill="none" stroke="var(--color-warn)" strokeWidth="3" strokeLinecap="round" opacity="0.35" />
            <path
              d={hourEndArc(59, 88)}
              fill="none"
              stroke="var(--color-bad)"
              strokeWidth="4"
              strokeLinecap="round"
              opacity={finalMinute ? 1 : 0.5}
            />

            {/* Hour markers */}
            {Array.from({ length: 12 }, (_, i) => {
              const angle = (i * 30) * (Math.PI / 180);
              const x1 = 100 + Math.cos(angle) * 80;
              const y1 = 100 + Math.sin(angle) * 80;
              const x2 = 100 + Math.cos(angle) * 70;
              const y2 = 100 + Math.sin(angle) * 70;
            
              return (
                <line
                  key={i}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="var(--scheme-primary, #10b981)"
                  strokeWidth="2"
                />
              );
            })}
          
            {/* Minute markers */}
            {Array.from({ length: 60 }, (_, i) => {
              if (i % 5 !== 0) { // Skip hour positions
                const angle = (i * 6) * (Math.PI / 180);
                const x1 = 100 + Math.cos(angle) * 80;
                const y1 = 100 + Math.sin(angle) * 80;
                const x2 = 100 + Math.cos(angle) * 75;
                const y2 = 100 + Math.sin(angle) * 75;
              
                return (
                  <line
                    key={i}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="var(--scheme-primary, #10b981)"
                    strokeWidth="1"
                    opacity="0.6"
                  />
                );
              }
              return null;
            })}
          
            {/* Hour hand */}
            <line
              x1="100"
              y1="100"
              x2={100 + Math.cos(hourAngle * Math.PI / 180) * 40}
              y2={100 + Math.sin(hourAngle * Math.PI / 180) * 40}
              stroke="var(--scheme-primary, #f59e0b)"
              strokeWidth="4"
              strokeLinecap="round"
            />
          
            {/* Minute hand */}
            <line
              x1="100"
              y1="100"
              x2={100 + Math.cos(minuteAngle * Math.PI / 180) * 60}
              y2={100 + Math.sin(minuteAngle * Math.PI / 180) * 60}
              stroke="var(--scheme-accent, #3b82f6)"
              strokeWidth="3"
              strokeLinecap="round"
            />
          
            {/* Second hand */}
            <line
              x1="100"
              y1="100"
              x2={100 + Math.cos(secondAngle * Math.PI / 180) * 70}
              y2={100 + Math.sin(secondAngle * Math.PI / 180) * 70}
              stroke="var(--scheme-danger, #ef4444)"
              strokeWidth="1"
              strokeLinecap="round"
            />
          
            {/* Center dot */}
            <circle
              cx="100"
              cy="100"
              r="4"
              fill="var(--scheme-primary, #10b981)"
            />
          </svg>
        </div>
      )}

      {/* Digital time display */}
      <div className="text-center">
        <div className={`font-mono font-semibold text-ink ${digital ? 'text-6xl tabular-nums' : 'text-3xl'}`}>
          {formatTime(time, use24Hour ?? timeSettings.use24Hour)}
        </div>
        <div className={`mt-1 text-muted ${digital ? 'text-lg' : 'text-sm'}`}>
          {formatDate(time)}
        </div>
        <div
          className={`mt-2 inline-flex items-center gap-2 rounded px-2 py-1 text-sm font-mono tabular-nums ${
            finalMinute ? 'bg-bad text-on-fill' : untilHour <= 5 * 60 ? 'bg-warn-soft text-warn' : 'text-ink-2'
          }`}
          title={t('clock.untilHourTitle')}
        >
          <span className="font-sans text-xs uppercase tracking-wide opacity-80">{t('clock.topOfHour')}</span>
          {formatDuration(untilHour)}
        </div>
      </div>
    </div>
  );
};
