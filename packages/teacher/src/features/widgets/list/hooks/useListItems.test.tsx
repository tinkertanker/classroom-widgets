import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useListItems, type ListWidgetState } from './useListItems';

it('notifies the parent once per change when changes are batched under StrictMode', () => {
  const onStateChange = vi.fn<(state: ListWidgetState) => void>();
  const { result } = renderHook(
    () => useListItems({ initialItems: [{ id: 'a', text: 'First', status: 0 }], onStateChange }),
    { wrapper: React.StrictMode }
  );

  act(() => {
    result.current.addItem();
    result.current.addItem();
  });

  expect(result.current.items).toHaveLength(3);
  expect(onStateChange.mock.calls.map(([state]) => state.items.length)).toEqual([2, 3]);
});
