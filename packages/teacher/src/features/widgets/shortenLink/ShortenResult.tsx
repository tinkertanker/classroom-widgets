import React from 'react';
import QRCode from 'react-qr-code';
import { useTemporaryState } from '@shared/hooks/useTemporaryState';

interface ShortenResultProps {
  link: string;
  shortenedLink: string;
  onReset: () => void;
  // The desktop panel scrolls the result above a pinned reset button
  scrollable?: boolean;
}

/** The original URL, QR code and copyable shortened link, with a reset button */
export const ShortenResult: React.FC<ShortenResultProps> = ({ link, shortenedLink, onReset, scrollable = false }) => {
  // The link the last successful copy wrote, so a slow copy of an older link
  // cannot tick the one now shown.
  const { value: copiedLink, setTemporaryValue: showCopied } = useTemporaryState<string | null>(null, 2000);
  const copied = copiedLink !== null && copiedLink === shortenedLink;

  const copyToClipboard = () => {
    // Show the tick only once the copy worked; a refused write leaves the copy icon.
    const link = shortenedLink;
    navigator.clipboard.writeText(link).then(() => showCopied(link), () => {});
  };

  return (
    <div className={scrollable ? 'flex flex-col flex-1 min-h-0' : 'flex flex-col h-full'}>
      <div className={scrollable ? 'flex-1 min-h-0 overflow-y-auto space-y-4 pb-3' : 'flex-1 flex flex-col items-center justify-center space-y-4'}>
        <div className="text-center space-y-2">
          <p className="text-sm text-warm-gray-600 dark:text-warm-gray-400">
            Original URL:
          </p>
          <p className="text-xs text-warm-gray-500 dark:text-warm-gray-500 break-all px-2">
            {link}
          </p>
        </div>

        <div className={scrollable ? 'bg-white p-3 rounded-lg shadow-inner w-fit mx-auto' : 'bg-white p-3 rounded-lg shadow-inner'}>
          <QRCode
            value={shortenedLink}
            size={150}
            fgColor="#1f2937"
            bgColor="#ffffff"
          />
        </div>

        <div className="text-center space-y-2">
          <p className="text-sm font-medium text-warm-gray-700 dark:text-warm-gray-300">
            Shortened Link:
          </p>
          <div className="flex items-center gap-2 justify-center">
            <a
              href={shortenedLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sage-600 dark:text-sage-400 hover:text-sage-700 dark:hover:text-sage-300 text-sm"
            >
              {shortenedLink}
            </a>
            <button
              type="button"
              onClick={copyToClipboard}
              className="p-1 text-warm-gray-500 hover:text-warm-gray-700 dark:text-warm-gray-400 dark:hover:text-warm-gray-200"
              title={copied ? 'Copied' : 'Copy to clipboard'}
            >
              {copied ? (
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onReset}
        className={`${scrollable ? 'shrink-0 ' : ''}w-full px-3 py-1.5 bg-sage-500 hover:bg-sage-600 text-white text-sm rounded transition-colors duration-200`}
      >
        Shorten Another Link
      </button>
    </div>
  );
};
