import * as React from "react";
import { lazy, Suspense, useCallback, useMemo, useState, useEffect } from "react";
import SlotMachine from "./SlotMachine";
import RandomiserSettings from "./RandomiserSettings";
import { useModal } from "../../../contexts/ModalContext";
import { useConfetti } from "../../../contexts/ConfettiContext";
import { RandomiserProps } from "./types";
import { FaGear } from 'react-icons/fa6';
import celebrateSoundFile from "./celebrate.mp3";
import {
  useChoiceManager,
  useSlotMachineAnimation,
  useRandomiserAudio,
  useResponsiveHeight
} from './hooks';
import { widgetWrapper, widgetContainer } from '@shared/utils/styles';
import { RandomiserControlBar } from '../shared/components';
import type { RandomiserView } from './types';

const PrizeWheel = lazy(() => import('./PrizeWheel'));

const WHEEL_SPIN_MS = 4600;
// With reduced motion the wheel stays still for a short pause instead.
const STILL_SPIN_MS = 1200;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function Randomiser({ savedState, onStateChange }: RandomiserProps) {
  const widgetRef = React.useRef<HTMLDivElement>(null);
  const [result, setResult] = useState("Enter a list to randomise!");
  const [buttonSettings, setButtonSettings] = useState<"normal" | "result">("normal");

  const { showModal, hideModal } = useModal();
  const { triggerConfetti, prepareConfetti } = useConfetti();
  const [view, setView] = useState<RandomiserView | undefined>(savedState?.view);
  // A new identity when the view changes makes the choice manager save it.
  const saveState = useCallback<NonNullable<typeof onStateChange>>(
    (state) => onStateChange?.(view ? { ...state, view } : state),
    [onStateChange, view]
  );

  const {
    input,
    setInput,
    choices,
    removedChoices,
    processChoices,
    getActiveChoices,
    removeChoice,
    updateChoices,
    updateRemovedChoices
  } = useChoiceManager({
    initialInput: savedState?.input || "",
    initialChoices: savedState?.choices || [],
    initialRemovedChoices: savedState?.removedChoices ?? [],
    onStateChange: saveState
  });

  useEffect(() => {
    if (savedState?.removedChoices) updateRemovedChoices(savedState.removedChoices);
  }, [savedState?.removedChoices, updateRemovedChoices]);

  const {
    selectedItemIndex,
    isSpinning,
    spinDuration,
    displayChoices,
    startAnimation,
    replaceChoices
  } = useSlotMachineAnimation({
    onAnimationComplete: (selectedItem) => {
      setResult(selectedItem);
      setButtonSettings("result");
      triggerConfetti(widgetRef.current);
      playCelebration();
    }
  });

  const { playCelebration, stopSound } = useRandomiserAudio({
    soundFile: celebrateSoundFile
  });

  const { textRef, boxRef, shouldAlignTop } = useResponsiveHeight();

  const openSettings = () => {
    showModal({
      title: "Randomiser Settings",
      content: (
        <RandomiserSettings
          choices={choices}
          removedChoices={removedChoices}
          onUpdateChoices={(newChoices) => {
            updateChoices(newChoices);
          }}
          onUpdateRemovedChoices={(newRemovedChoices) => {
            updateRemovedChoices(newRemovedChoices);
          }}
          onSave={(activeChoices) => {
            replaceChoices(activeChoices);
            setResult(activeChoices.length ? "Ready to randomise!" : "Enter a list to randomise!");
            setButtonSettings("normal");
            hideModal();
          }}
          onClose={() => {
            // Just close without updating display
            hideModal();
          }}
        />
      ),
      className: "bg-soft-white dark:bg-warm-gray-800 rounded-lg shadow-xl w-[calc(100vw-1rem)] max-w-3xl max-h-[calc(100vh-1rem)] overflow-auto",
      noPadding: true
    });
  };

  const handleRandomise = () => {
    stopSound();

    const processedChoices = processChoices(input);
    updateChoices(processedChoices);

    if (processedChoices.length !== 0) {
      const activeChoices = getActiveChoices();

      if (activeChoices.length === 0) {
        alert("All items have been removed! Please restore some items or add new ones.");
        openSettings();
        return;
      }

      prepareConfetti();
      startAnimation(activeChoices, view && (reducedMotion() ? STILL_SPIN_MS : WHEEL_SPIN_MS));
    } else {
      setResult("Nothing to randomise! Click me to enter a list to randomise!");
      setInput("");
      updateChoices([]);
      setTimeout(() => {
        setResult("Enter a list to randomise!");
      }, 2000);
    }
  };

  const handleRemoveResult = () => {
    if (result && !removedChoices.includes(result)) {
      const removalResult = removeChoice(result);
      if (removalResult) {
        replaceChoices(removalResult.activeChoices);
        if (removalResult.activeChoices.length === 0) {
          setResult("Enter a list to randomise!");
        }
        setButtonSettings("normal");
      }
    }
  };

  // Initialize display choices on mount if there are saved choices
  useEffect(() => {
    if (savedState?.choices && savedState.choices.length > 0) {
      const activeChoices = getActiveChoices();
      if (activeChoices.length > 0) {
        replaceChoices(activeChoices);
        setResult("Ready to randomise!");
      }
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The reel shows a shuffled list. The wheel keeps the names where they are, so
  // that it can start from where it last stopped.
  const wheelNames = useMemo(() => {
    const shown = new Set(displayChoices);
    return choices.filter((choice) => shown.has(choice));
  }, [choices, displayChoices]);
  const reel = displayChoices.length > 0 && (
    <SlotMachine
      key={displayChoices.join(',')}
      items={displayChoices}
      selectedIndex={selectedItemIndex}
      isSpinning={isSpinning}
      duration={spinDuration}
    />
  );

  return (
    <div className={widgetWrapper} ref={widgetRef}>
      <div className={`${widgetContainer} relative`}>
        <div className={`flex-1 overflow-hidden ${view && displayChoices.length > 0 ? 'p-1' : 'p-4'}`}>
          <div
            className={`w-full h-full rounded transition-colors duration-200 cursor-pointer ${
              displayChoices.length > 0
                ? 'hover:bg-white/10'
                : 'hover:bg-warm-gray-200 dark:hover:bg-warm-gray-600'
            }`}
            onDoubleClick={() => {
              if (!isSpinning) {
                openSettings();
              }
            }}
            title="Double-click to open settings"
          >
            <div
              ref={boxRef}
              className="h-full w-full overflow-y-auto flex justify-center"
              style={{
                alignItems: shouldAlignTop ? "start" : "center"
              }}
            >
              {displayChoices.length > 0 ? (
                <div className="w-full h-full flex items-center justify-center">
                  {view === 'wheel' && wheelNames.length > 0 ? (
                    <Suspense fallback={
                      // Holds the place where the wheel will stand.
                      <div className="w-full h-full flex items-center [container-type:size]">
                        <div className="mx-auto aspect-square rounded-full border-4 border-amber-300 bg-warm-gray-200 dark:bg-warm-gray-700 [@container(min-aspect-ratio:3/2)]:ml-[14cqh]" style={{ height: 'min(80cqh, 80cqw)' }} />
                      </div>
                    }>
                      <PrizeWheel
                        names={wheelNames}
                        winner={displayChoices[selectedItemIndex]}
                        isSpinning={isSpinning}
                        isSettled={!isSpinning && buttonSettings === 'result'}
                        duration={spinDuration}
                        fallback={reel}
                      />
                    </Suspense>
                  ) : reel}
                </div>
              ) : (
                <div className="flex flex-col justify-center items-center w-[95%] gap-3">
                  <p
                    className="whitespace-normal break-words text-lg font-medium text-center text-warm-gray-700 dark:text-warm-gray-300"
                    ref={textRef}
                  >
                    {result}
                  </p>
                  {result === "Enter a list to randomise!" && (
                    <button
                      type="button"
                      className="px-3 py-1.5 bg-gradient-to-r from-terracotta-500 to-transparent hover:from-terracotta-600 hover:to-terracotta-100 dark:from-terracotta-600 dark:to-transparent dark:hover:from-terracotta-700 dark:hover:to-terracotta-900/20 border border-terracotta-500 dark:border-terracotta-400 text-terracotta-700 dark:text-terracotta-300 font-medium text-sm rounded transition-all duration-200 flex items-center gap-1.5"
                      onClick={openSettings}
                    >
                      <FaGear className="text-xs" />
                      Settings
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <RandomiserControlBar
        buttonSettings={buttonSettings}
        isLoading={isSpinning}
        result={result}
        removedChoices={removedChoices}
        onRandomise={handleRandomise}
        onRemoveResult={handleRemoveResult}
        onSettings={openSettings}
        isWheel={view === 'wheel'}
        onToggleWheel={() => setView(view ? undefined : 'wheel')}
      />
    </div>
  );
}

export default Randomiser;
