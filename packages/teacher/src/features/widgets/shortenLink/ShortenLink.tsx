import React, { useState } from 'react';
import { WidgetInput } from '@shared/components/WidgetInput';
import { ShortenResult } from './ShortenResult';
import { widgetContainer } from '@shared/utils/styles';
import { validateTargetUrl } from '@shared/utils/urlShortener';
import { useWorkspaceUiStore } from '../../../store/workspaceUiStore';

interface ShortenResponse {
  success?: boolean;
  shortUrl?: string;
  error?: unknown;
  message?: unknown;
}

const ShortenLink: React.FC = () => {
  const serverUrl = useWorkspaceUiStore((state) => state.serverStatus.url);
  const [link, setLink] = useState<string>('');
  const [shortenedLink, setShortenedLink] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const urlError = validateTargetUrl(link);
    if (urlError) {
      setError(urlError);
      return;
    }
    
    setIsLoading(true);
    setError(null);
    setShortenedLink('');
    
    try {
      const response = await fetch(`${serverUrl}/api/shorten`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: link })
      });
      let data: ShortenResponse = {};
      try {
        data = await response.json();
      } catch {
        // The server may return an empty or non-JSON error response.
      }

      if (response.ok && data.success && data.shortUrl) {
        setShortenedLink(data.shortUrl);
        setError(null);
      } else if (response.status === 503) {
        setError('Link shortening is not configured on this server.');
      } else if (typeof data.message === 'string') {
        setError(data.message);
      } else if (typeof data.error === 'string') {
        setError(data.error);
      } else {
        setError('Failed to shorten the link. Please try again.');
      }
    } catch {
      setError('Unable to shorten link. Please check your internet connection.');
    } finally {
      setIsLoading(false);
    }
  };

  const resetForm = () => {
    setLink('');
    setShortenedLink('');
    setError(null);
  };

  return (
    <div className={`${widgetContainer} p-4`}>
      {!shortenedLink ? (
        // Input state
        <form onSubmit={handleSubmit} className="flex flex-col h-full">
          <div className="flex-1 flex flex-col justify-center space-y-4">
            <div>
              <h2 className="text-lg font-medium text-warm-gray-700 dark:text-warm-gray-300 mb-4 text-center">
                Shorten Your Link
              </h2>
              <WidgetInput
                type="url"
                value={link}
                onChange={(e) => {
                  setLink(e.target.value);
                  setError(null);
                }}
                placeholder="https://example.com"
                className="text-sm"
                autoFocus
                disabled={isLoading}
              />
              {error && (
                <p className="text-dusty-rose-500 dark:text-dusty-rose-400 text-xs mt-2">
                  {error}
                </p>
              )}
            </div>
          </div>
          <button
            type="submit"
            disabled={isLoading || !link.trim()}
            className="w-full px-3 py-1.5 bg-sage-500 hover:bg-sage-600 text-white text-sm rounded transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoading ? 'Shortening...' : 'Shorten Link'}
          </button>
        </form>
      ) : (
        <ShortenResult link={link} shortenedLink={shortenedLink} onReset={resetForm} />
      )}
    </div>
  );
};

export default ShortenLink;
