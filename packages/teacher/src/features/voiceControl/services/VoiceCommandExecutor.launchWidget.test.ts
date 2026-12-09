import { describe, it, expect, beforeEach, vi } from 'vitest';
import { WidgetType } from '@shared/types';

const addWidget = vi.fn((_type: WidgetType, _pos: { x: number; y: number }) => 'widget-id');

vi.mock('../../../store/workspaceStore', () => ({
  useWorkspaceStore: {
    getState: () => ({
      scale: 1,
      addWidget,
      widgets: new Map()
    })
  }
}));

vi.mock('../../../services/WidgetRegistry', () => ({
  widgetRegistry: {
    get: () => ({ defaultSize: { width: 350, height: 350 } })
  }
}));

import { VoiceCommandExecutor } from './VoiceCommandExecutor';

const launch = (target: string) =>
  new VoiceCommandExecutor().executeCommand({
    command: { action: 'LAUNCH_WIDGET', target, parameters: {} }
  } as any);

describe('executeLaunchWidget target resolution', () => {
  beforeEach(() => {
    addWidget.mockClear();
  });

  it('resolves aliases and case-folded enum-zero targets', async () => {
    // 'Randomiser' checks case folding and ensures WidgetType.RANDOMISER === 0
    // is not rejected by a falsy check (P2-A).
    for (const [name, expectedType] of [
      ['Randomiser', WidgetType.RANDOMISER],
      ['randomizer', WidgetType.RANDOMISER]
    ] as const) {
      addWidget.mockClear();
      const result = await launch(name);

      expect(result.success, `launching '${name}' should succeed: ${result.error}`).toBe(true);
      expect(result.action).toBe('LAUNCH_WIDGET');
      expect(addWidget).toHaveBeenCalledTimes(1);
      expect(addWidget.mock.calls[0][0]).toBe(expectedType);
    }
  });

  it('still rejects a target that is not in the map', async () => {
    const result = await launch('definitelynotawidget');

    expect(result.success).toBe(false);
    expect(result.error).toContain('Unknown widget type');
    expect(addWidget).not.toHaveBeenCalled();
  });
});
