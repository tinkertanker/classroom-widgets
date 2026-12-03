import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../../app/App.css';
import type {
  CompactWidgetPanelBridge,
  CompactWidgetSnapshot,
  JsonValue
} from '@shared/types/compactPanel';
import ErrorBoundary from '@shared/components/ErrorBoundary';
import { parseBackgroundOpacityFromSearch } from '@shared/utils/dashboardMode';
import { postNativeMessage } from '@shared/utils/nativeBridge';
import { widgetRegistry } from '../../services/WidgetRegistry';
import { ModalProvider } from '../../contexts/ModalContext';
import { ConfettiProvider } from '../../contexts/ConfettiContext';

declare global {
  interface Window {
    classroomWidgetPanel?: CompactWidgetPanelBridge;
  }
}

// JSON with object keys sorted, for comparing states by value. The macOS shell
// hands snapshots over as NSDictionary, which does not keep key order, so the
// echoed state and a widget's own copy of it can serialise differently. A
// report the host sees as a no-op publishes no revision, and the panel would
// then queue every later change behind a write that is never acknowledged.
const canonicalJson = (value: unknown): string | undefined => JSON.stringify(value, (_key, nested) => (
  nested !== null && typeof nested === 'object' && !Array.isArray(nested)
    ? Object.fromEntries(Object.keys(nested).sort().map((key) => [key, nested[key]]))
    : nested
));

const PanelContentReadyNotifier =({ onReady }: { onReady: () => void }) => {
  useEffect(() => {
    onReady();
  }, [onReady]);
  return null;
};

const CompactWidgetApp = () => {
  // A desktop shell may load a spare panel without a widget before one is
  // opened; it then belongs to the widget of the first snapshot it receives.
  const widgetIdRef = useRef(new URLSearchParams(window.location.search).get('widgetId'));
  const requestedBackgroundOpacity = useMemo(
    () => parseBackgroundOpacityFromSearch(window.location.search),
    []
  );
  const [snapshot, setSnapshot] = useState<CompactWidgetSnapshot | null>(null);
  const snapshotRef = useRef<CompactWidgetSnapshot | null>(null);
  const lastReportedStateRef = useRef<string | undefined>(undefined);
  const inFlightStateRef = useRef<string | null>(null);
  const queuedStateRef = useRef<string | null>(null);
  const closingRef = useRef(false);
  const contentReadyPostedRef = useRef(false);
  const randomiserListListenersRef = useRef(new Set<(lists: CompactWidgetSnapshot['savedRandomiserLists']) => void>());

  const reportState = useCallback((serializedState: string, baseRevision: number) => {
    const currentSnapshot = snapshotRef.current;
    if (!currentSnapshot || closingRef.current) return;
    inFlightStateRef.current = serializedState;
    lastReportedStateRef.current = canonicalJson(JSON.parse(serializedState));
    postNativeMessage('classroomWidgetPanel', {
      type: 'panel-state-change',
      schemaVersion: 1,
      widgetId: currentSnapshot.widgetId,
      baseRevision,
      state: JSON.parse(serializedState) as JsonValue
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('compact-widget-panel');
    document.documentElement.style.setProperty(
      '--compact-widget-background-opacity',
      String(requestedBackgroundOpacity)
    );
    window.classroomWidgetPanel = {
      receiveSnapshot: (nextSnapshot) => {
        if (nextSnapshot.schemaVersion !== 1) return;
        if (widgetIdRef.current === null) {
          widgetIdRef.current = nextSnapshot.widgetId;
          // Name the widget in the URL too, so a former spare reads like any
          // other panel page to dev tools and the desktop benchmarks.
          // A host that refuses the rewrite must still get its snapshot shown.
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('widgetId', nextSnapshot.widgetId);
            window.history.replaceState(window.history.state, '', url);
          } catch {
            // The URL keeps its spare form; the messages still name the widget.
          }
        }
        if (nextSnapshot.widgetId !== widgetIdRef.current) return;
        const currentSnapshot = snapshotRef.current;
        const metadataAdvanced = nextSnapshot.revision > (currentSnapshot?.revision ?? -1);
        const stateRevisionAdvanced = nextSnapshot.stateRevision > (currentSnapshot?.stateRevision ?? -1);
        if (!metadataAdvanced && !stateRevisionAdvanced) return;
        randomiserListListenersRef.current.forEach((listener) => listener(nextSnapshot.savedRandomiserLists));
        if (!stateRevisionAdvanced && inFlightStateRef.current !== null) {
          const optimisticState = queuedStateRef.current ?? inFlightStateRef.current;
          const metadataSnapshot = {
            ...nextSnapshot,
            state: JSON.parse(optimisticState) as JsonValue
          };
          snapshotRef.current = metadataSnapshot;
          setSnapshot(metadataSnapshot);
          return;
        }
        snapshotRef.current = nextSnapshot;
        const echoedState = canonicalJson(nextSnapshot.state);
        lastReportedStateRef.current = echoedState;
        inFlightStateRef.current = null;
        const queuedState = queuedStateRef.current;
        queuedStateRef.current = null;
        if (queuedState !== null && canonicalJson(JSON.parse(queuedState)) !== echoedState) {
          const optimisticSnapshot = {
            ...nextSnapshot,
            state: JSON.parse(queuedState) as JsonValue
          };
          snapshotRef.current = optimisticSnapshot;
          setSnapshot(optimisticSnapshot);
          reportState(queuedState, nextSnapshot.stateRevision);
        } else {
          setSnapshot(nextSnapshot);
        }
      },
      getRandomiserLists: () => snapshotRef.current?.savedRandomiserLists ?? [],
      subscribeRandomiserLists: (listener) => {
        randomiserListListenersRef.current.add(listener);
        listener(snapshotRef.current?.savedRandomiserLists ?? []);
        return () => randomiserListListenersRef.current.delete(listener);
      },
      saveRandomiserList: (name, choices) => {
        const currentSnapshot = snapshotRef.current;
        if (!currentSnapshot || closingRef.current) return;
        postNativeMessage('classroomWidgetPanel', {
          type: 'randomiser-list-save',
          schemaVersion: 1,
          widgetId: currentSnapshot.widgetId,
          name,
          choices
        });
      },
      deleteRandomiserList: (id) => {
        const currentSnapshot = snapshotRef.current;
        if (!currentSnapshot || closingRef.current) return;
        postNativeMessage('classroomWidgetPanel', {
          type: 'randomiser-list-delete',
          schemaVersion: 1,
          widgetId: currentSnapshot.widgetId,
          id
        });
      },
      takePendingState: () => {
        const currentSnapshot = snapshotRef.current;
        const pendingState = queuedStateRef.current ?? inFlightStateRef.current;
        closingRef.current = true;
        postNativeMessage('classroomWidgetPanel', {
          type: 'panel-writes-checkpoint',
          schemaVersion: 1,
          widgetId: widgetIdRef.current
        });
        queuedStateRef.current = null;
        inFlightStateRef.current = null;
        if (!currentSnapshot || pendingState === null) return null;
        return {
          schemaVersion: 1,
          widgetId: currentSnapshot.widgetId,
          baseRevision: currentSnapshot.stateRevision,
          state: JSON.parse(pendingState) as JsonValue,
          flush: true
        };
      }
    };
    postNativeMessage('classroomWidgetPanel', {
      type: 'panel-ready',
      schemaVersion: 1,
      widgetId: widgetIdRef.current
    });

    return () => {
      document.documentElement.classList.remove('compact-widget-panel', 'dark');
      document.documentElement.style.removeProperty('--compact-widget-background-opacity');
      randomiserListListenersRef.current.clear();
      delete window.classroomWidgetPanel;
    };
  }, [reportState]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', snapshot?.theme === 'dark');
  }, [snapshot?.theme]);

  const handleStateChange = useCallback((state: unknown) => {
    const currentSnapshot = snapshotRef.current;
    if (!currentSnapshot) return;
    const serializedState = JSON.stringify(state);
    if (serializedState === undefined) return;
    if (inFlightStateRef.current !== null) {
      queuedStateRef.current = serializedState;
      return;
    }
    if (canonicalJson(state) === lastReportedStateRef.current) return;
    reportState(serializedState, currentSnapshot.stateRevision);
  }, [reportState]);

  const handleContentReady = useCallback(() => {
    if (contentReadyPostedRef.current) return;
    contentReadyPostedRef.current = true;
    postNativeMessage('classroomWidgetPanel', {
      type: 'panel-content-ready',
      schemaVersion: 1,
      widgetId: snapshotRef.current?.widgetId ?? widgetIdRef.current
    });
  }, []);

  if (!snapshot) {
    return <div className="compact-widget-panel-loading" aria-label="Loading widget" />;
  }

  const config = widgetRegistry.get(snapshot.widgetType);
  if (!config?.compactPanel?.supported) return null;
  const Component = config.component;

  return (
    <ConfettiProvider>
      <ModalProvider>
        <div className="compact-widget-panel-root">
          <ErrorBoundary widgetName={snapshot.title}>
            <Suspense fallback={<div className="compact-widget-panel-loading" aria-label="Loading widget" />}>
              <Component
                widgetId={snapshot.widgetId}
                savedState={snapshot.state ?? undefined}
                onStateChange={handleStateChange}
                renderTheme={snapshot.theme}
                isCompactPanel
                isActive
              />
              <PanelContentReadyNotifier onReady={handleContentReady} />
            </Suspense>
          </ErrorBoundary>
        </div>
      </ModalProvider>
    </ConfettiProvider>
  );
};

export default CompactWidgetApp;
