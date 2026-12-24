import React, { act } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import Visualiser from './Visualiser';

describe('Visualiser', () => {
  const originalMediaDevices = navigator.mediaDevices;
  const originalSrcObjectDescriptor = Object.getOwnPropertyDescriptor(
    HTMLMediaElement.prototype,
    'srcObject'
  );

  beforeEach(() => {
    vi.clearAllMocks();

    Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
      configurable: true,
      get() {
        return (this as HTMLMediaElement & { __srcObject?: MediaStream }).__srcObject ?? null;
      },
      set(value: MediaStream | null) {
        (this as HTMLMediaElement & { __srcObject?: MediaStream | null }).__srcObject = value;
      }
    });
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices
    });
  });

  afterAll(() => {
    if (originalSrcObjectDescriptor) {
      Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', originalSrcObjectDescriptor);
    } else {
      delete (HTMLMediaElement.prototype as { srcObject?: MediaStream }).srcObject;
    }
  });

  it('attaches the acquired stream after the gated video element renders and stops it on unmount', async () => {
    const stop = vi.fn();
    const stream = {
      getTracks: () => [{ label: 'Camera', stop }]
    } as unknown as MediaStream;
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'camera-1', label: 'Camera' }
    ] as unknown as MediaDeviceInfo[]);
    const getUserMedia = vi.fn().mockResolvedValue(stream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { enumerateDevices, getUserMedia }
    });

    const { unmount } = render(
      <Visualiser savedState={{ deviceId: 'camera-1' }} />
    );

    await waitFor(() => {
      const renderedVideo = document.querySelector('video') as HTMLVideoElement | null;
      expect(renderedVideo).not.toBeNull();
      expect(renderedVideo?.srcObject).toBe(stream);
    });

    unmount();

    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('ignores camera access failures that resolve after unmount', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let rejectUserMedia: (error: Error) => void = () => {};
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'camera-1', label: 'Camera' }
    ] as unknown as MediaDeviceInfo[]);
    const getUserMedia = vi.fn().mockImplementation(() => (
      new Promise((_resolve, reject) => {
        rejectUserMedia = reject;
      })
    ));

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { enumerateDevices, getUserMedia }
    });

    const { unmount } = render(
      <Visualiser savedState={{ deviceId: 'camera-1' }} />
    );

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalled();
    });

    unmount();

    await act(async () => {
      rejectUserMedia(new DOMException('Permission denied', 'NotAllowedError'));
    });

    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('opens the camera once on first use with no saved camera', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const stream = { getTracks: () => [{ label: 'Camera', stop: vi.fn() }] } as unknown as MediaStream;
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'camera-1', label: 'Camera' }
    ] as unknown as MediaDeviceInfo[]);
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { enumerateDevices, getUserMedia }
    });
    const onStateChange = vi.fn();

    render(<Visualiser onStateChange={onStateChange} />);

    // The first camera found becomes the saved choice.
    await waitFor(() => expect(onStateChange).toHaveBeenLastCalledWith({ deviceId: 'camera-1', isMirrored: true }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('restarts the camera with the one the teacher picks', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const stream = { getTracks: () => [{ label: 'Camera', stop: vi.fn() }] } as unknown as MediaStream;
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'camera-1', label: 'Front' },
      { kind: 'videoinput', deviceId: 'camera-2', label: 'Document camera' }
    ] as unknown as MediaDeviceInfo[]);
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { enumerateDevices, getUserMedia }
    });

    render(<Visualiser savedState={{ deviceId: 'camera-1' }} />);
    fireEvent.click(await screen.findByTitle('Change camera'));
    fireEvent.click(screen.getByText('Document camera'));

    await waitFor(() => expect(getUserMedia).toHaveBeenLastCalledWith({
      video: { deviceId: { ideal: 'camera-2' } },
      audio: false
    }));
  });

  it('selects the camera the browser actually opened, and can switch to the first one listed', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const track = { label: 'Document camera', stop: vi.fn(), getSettings: () => ({ deviceId: 'camera-2' }) };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'camera-1', label: 'Front' },
      { kind: 'videoinput', deviceId: 'camera-2', label: 'Document camera' }
    ] as unknown as MediaDeviceInfo[]);
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { enumerateDevices, getUserMedia }
    });
    const onStateChange = vi.fn();

    render(<Visualiser onStateChange={onStateChange} />);
    await waitFor(() => expect(onStateChange).toHaveBeenLastCalledWith({ deviceId: 'camera-2', isMirrored: true }));

    fireEvent.click(await screen.findByTitle('Change camera'));
    fireEvent.click(screen.getByText('Front'));
    await waitFor(() => expect(getUserMedia).toHaveBeenLastCalledWith({
      video: { deviceId: { ideal: 'camera-1' } },
      audio: false
    }));
  });

  it('keeps the saved camera when the browser falls back to another one', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const track = { label: 'Webcam', stop: vi.fn(), getSettings: () => ({ deviceId: 'webcam' }) };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'webcam', label: 'Webcam' }
    ] as unknown as MediaDeviceInfo[]);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { enumerateDevices, getUserMedia: vi.fn().mockResolvedValue(stream) }
    });
    const onStateChange = vi.fn();

    render(<Visualiser savedState={{ deviceId: 'document-camera' }} onStateChange={onStateChange} />);

    await waitFor(() => expect(document.querySelector('video')?.srcObject).toBe(stream));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(onStateChange).toHaveBeenLastCalledWith({ deviceId: 'document-camera', isMirrored: true });
  });
});
