// WidgetRenderer - Renders individual widgets with proper wrapping
// The enclosing wrapper is injected so the canvas and column layouts can share
// one renderer (they only differ in which wrapper encloses the widget).

import React, { Suspense, useCallback } from 'react';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { widgetRegistry } from '../../../services/WidgetRegistry';
import WidgetWrapper from '../../widgets/shared/WidgetWrapper';
import ColumnWidgetWrapper from '../../widgets/shared/ColumnWidgetWrapper';
import ErrorBoundary from '@shared/components/ErrorBoundary';
import { Card } from '../../../components/ui';
import { useWorkspaceUiStore } from '../../../store/workspaceUiStore';

interface WidgetWrapperComponentProps {
  widgetId: string;
  children: React.ReactNode;
}

interface BoundWidgetRendererProps {
  widgetId: string;
}

export type BoundWidgetRenderer = React.ComponentType<BoundWidgetRendererProps>;

interface WidgetRendererProps extends BoundWidgetRendererProps {
  wrapper: React.ComponentType<WidgetWrapperComponentProps>;
}

const WidgetLoader: React.FC = () => (
  <Card className="flex items-center justify-center h-full">
    <div className="flex flex-col items-center">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sage-600"></div>
      <p className="mt-2 text-sm text-warm-gray-600 dark:text-warm-gray-400">Loading widget...</p>
    </div>
  </Card>
);

const WidgetRenderer: React.FC<WidgetRendererProps> = ({ widgetId, wrapper: Wrapper }) => {
  // Subscribe to the type only: position, size and zIndex changes (drag,
  // resize, bringing to front) re-render the wrapper, not the widget's content
  const widgetType = useWorkspaceStore(
    useCallback((s) => s.widgets.find(w => w.id === widgetId)?.type, [widgetId])
  );
  const state = useWorkspaceStore(useCallback((s) => s.widgetStates.get(widgetId), [widgetId]));
  const updateWidgetState = useWorkspaceStore((s) => s.updateWidgetState);
  const setState = useCallback(
    (next: unknown) => updateWidgetState(widgetId, next),
    [widgetId, updateWidgetState]
  );
  // Subscribe only to whether THIS widget is focused, not the focusedWidgetId value
  // This prevents all widgets from re-rendering when focus changes
  const isActive = useWorkspaceUiStore((state) => state.focusedWidgetId === widgetId);

  if (widgetType === undefined) return null;

  const config = widgetRegistry.get(widgetType);
  if (!config) {
    console.error(`Widget type ${widgetType} not found in registry`);
    return null;
  }

  const Component = config.component;
  const widgetName = config.name;

  // Props to pass to the widget
  const widgetProps = {
    widgetId,
    savedState: state,
    onStateChange: setState,
    isActive
  };

  return (
    <Wrapper widgetId={widgetId}>
      <ErrorBoundary widgetName={widgetName}>
        <Suspense fallback={<WidgetLoader />}>
          <Component {...widgetProps} />
        </Suspense>
      </ErrorBoundary>
    </Wrapper>
  );
};

// Module-level bindings so their identity stays stable across renders.
export const CanvasWidgetRenderer: BoundWidgetRenderer = (props) => (
  <WidgetRenderer {...props} wrapper={WidgetWrapper} />
);

export const ColumnWidgetRenderer: BoundWidgetRenderer = (props) => (
  <WidgetRenderer {...props} wrapper={ColumnWidgetWrapper} />
);
