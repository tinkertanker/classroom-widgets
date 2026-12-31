import React from 'react';
import { FaPaw, FaRegClock, FaVolumeXmark } from 'react-icons/fa6';
import { WidgetControlBar } from './WidgetControlBar';
import { cn, buttons } from '@shared/utils/styles';

const pressedButtonClass = cn(
  'translate-y-px shadow-inner',
  'from-sage-400 to-sage-300/60 hover:from-sage-400 hover:to-sage-300/60',
  'dark:from-sage-950/80 dark:to-sage-900/50 dark:hover:from-sage-950/80 dark:hover:to-sage-900/50'
);

// A narrow timer shows only the symbols, so that every button fits.
const label = '[@container(max-width:319px)]:sr-only';

interface TimerControlBarProps {
  timerFinished: boolean;
  showStartButton: boolean;
  showPauseButton: boolean;
  showResumeButton: boolean;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onRestart: () => void;
  onSoundModeToggle?: () => void;
  soundModeIcon?: React.ReactNode;
  soundModeTitle?: string;
  muted?: boolean;
  onMuteToggle?: () => void;
  showQuickAddToggle?: boolean;
  quickAddExpanded?: boolean;
  onQuickAddToggle?: () => void;
  showTargetTimeToggle?: boolean;
  targetTimeExpanded?: boolean;
  onTargetTimeToggle?: () => void;
  showRunnersToggle?: boolean;
  runnersExpanded?: boolean;
  onRunnersToggle?: () => void;
}

export const TimerControlBar: React.FC<TimerControlBarProps> = ({
  timerFinished,
  showStartButton,
  showPauseButton,
  showResumeButton,
  onStart,
  onPause,
  onResume,
  onRestart,
  onSoundModeToggle,
  soundModeIcon,
  soundModeTitle,
  muted = false,
  onMuteToggle,
  showQuickAddToggle = false,
  quickAddExpanded = false,
  onQuickAddToggle,
  showTargetTimeToggle = false,
  targetTimeExpanded = false,
  onTargetTimeToggle,
  showRunnersToggle = false,
  runnersExpanded = false,
  onRunnersToggle
}) => {
  return (
    <WidgetControlBar>
      {timerFinished ? (
        <button
          type="button"
          className={cn(buttons.primary, "whitespace-nowrap px-2.5 py-1.5 text-sm")}
          onClick={onRestart}
        >
          {'\u21BB'} <span className={label}>Restart</span>
        </button>
      ) : showStartButton ? (
        <button
          type="button"
          className={cn(buttons.primary, "whitespace-nowrap px-2.5 py-1.5 text-sm")}
          onClick={onStart}
        >
          {'\u25B6'} Start
        </button>
      ) : (
        <div className="flex items-center gap-2">
          {showPauseButton && (
            <button
              type="button"
              className={cn(buttons.primary, "whitespace-nowrap px-2.5 py-1.5 text-sm")}
              onClick={onPause}
            >
              {'\u23F8'} <span className={label}>Pause</span>
            </button>
          )}
          {showResumeButton && (
            <button
              type="button"
              className={cn(buttons.primary, "whitespace-nowrap px-2.5 py-1.5 text-sm")}
              onClick={onResume}
            >
              {'\u25B6'} <span className={label}>Resume</span>
            </button>
          )}
          <button
            type="button"
            className={cn(buttons.primary, "whitespace-nowrap px-2.5 py-1.5 text-sm")}
            onClick={onRestart}
          >
            {'\u21BB'} <span className={label}>Restart</span>
          </button>
        </div>
      )}

      <div className="flex items-center gap-1">
        {showTargetTimeToggle && onTargetTimeToggle && (
          <button
            type="button"
            onClick={onTargetTimeToggle}
            className={cn(
              buttons.primary,
              "inline-flex items-center justify-center px-3.5 py-[9px] text-sm leading-none",
              targetTimeExpanded && "ring-2 ring-sage-400",
              targetTimeExpanded && pressedButtonClass
            )}
            title={targetTimeExpanded ? 'Hide target time picker' : 'Set timer to end at a specific time'}
            aria-label={targetTimeExpanded ? 'Hide target time picker' : 'Set target time'}
            aria-expanded={targetTimeExpanded}
            aria-controls="timer-target-time-tray"
          >
            {targetTimeExpanded ? '\u00D7' : <FaRegClock className="h-[13px] w-[13px]" />}
          </button>
        )}

        {showQuickAddToggle && onQuickAddToggle && (
          <button
            type="button"
            onClick={onQuickAddToggle}
            className={cn(
              buttons.primary,
              "px-3 py-1.5 text-sm",
              quickAddExpanded && pressedButtonClass
            )}
            title={quickAddExpanded ? 'Hide add time options' : 'Show add time options'}
            aria-label={quickAddExpanded ? 'Hide add time options' : 'Show add time options'}
            aria-expanded={quickAddExpanded}
            aria-controls="timer-quick-add-tray"
          >
            {quickAddExpanded ? '\u00D7' : '+'}
          </button>
        )}

        {showRunnersToggle && onRunnersToggle && (
          <button
            type="button"
            onClick={onRunnersToggle}
            className={cn(
              'p-2 rounded transition-colors',
              runnersExpanded
                ? 'text-sage-700 bg-sage-100 dark:text-sage-200 dark:bg-sage-900/50'
                : 'text-warm-gray-500 hover:text-warm-gray-700 dark:text-warm-gray-400 dark:hover:text-warm-gray-200 hover:bg-warm-gray-100 dark:hover:bg-warm-gray-700'
            )}
            title={runnersExpanded ? 'Hide the runners' : 'Choose who runs around the timer'}
            aria-label={runnersExpanded ? 'Hide timer runners' : 'Choose timer runner'}
            aria-expanded={runnersExpanded}
            aria-controls="timer-runners-tray"
          >
            <FaPaw className="text-xs" />
          </button>
        )}

        {onSoundModeToggle && soundModeIcon && !muted && (
          <button
            type="button"
            onClick={onSoundModeToggle}
            className="p-2 text-warm-gray-500 hover:text-warm-gray-700 dark:text-warm-gray-400 dark:hover:text-warm-gray-200 hover:bg-warm-gray-100 dark:hover:bg-warm-gray-700 rounded transition-colors"
            title={soundModeTitle || 'Toggle sound mode'}
          >
            {soundModeIcon}
          </button>
        )}

        {onMuteToggle && (
          <button
            type="button"
            onClick={onMuteToggle}
            className={cn(
              'p-2 rounded transition-colors',
              muted
                ? 'text-dusty-rose-500 hover:text-dusty-rose-600 bg-dusty-rose-50 hover:bg-dusty-rose-100 dark:text-dusty-rose-400 dark:hover:text-dusty-rose-300 dark:bg-dusty-rose-900/30 dark:hover:bg-dusty-rose-900/50'
                : 'text-warm-gray-500 hover:text-warm-gray-700 dark:text-warm-gray-400 dark:hover:text-warm-gray-200 hover:bg-warm-gray-100 dark:hover:bg-warm-gray-700'
            )}
            title={muted ? 'Sound muted — click to unmute' : 'Mute timer sound'}
            aria-label={muted ? 'Unmute timer sound' : 'Mute timer sound'}
            aria-pressed={muted}
          >
            <FaVolumeXmark className="text-xs" />
          </button>
        )}
      </div>
    </WidgetControlBar>
  );
};
