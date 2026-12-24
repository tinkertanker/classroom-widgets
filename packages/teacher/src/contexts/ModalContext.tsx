import React, { createContext, useContext, useState, useCallback, useMemo, useId, ReactNode, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';

interface ModalOptions {
  title: string;
  content: ReactNode;
  onClose?: () => void;
  className?: string;
  noPadding?: boolean;
}

interface ModalContextType {
  showModal: (options: ModalOptions) => void;
  hideModal: () => void;
}

const ModalContext = createContext<ModalContextType | undefined>(undefined);

export const useModal = () => {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error('useModal must be used within a ModalProvider');
  }
  return context;
};

export const ModalProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [modalOptions, setModalOptions] = useState<ModalOptions | null>(null);
  const modalContentRef = useRef<HTMLDivElement>(null);
  const modalTitleId = useId();
  // The open modal's options, read at call time: modal content keeps the
  // hideModal it was rendered with, from before these options were shown.
  const openOptionsRef = useRef<ModalOptions | null>(null);
  const clearOptionsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showModal = useCallback((options: ModalOptions) => {
    // A modal opened just after another closed must not be cleared by the
    // closing modal's delayed cleanup.
    if (clearOptionsTimerRef.current !== null) {
      clearTimeout(clearOptionsTimerRef.current);
      clearOptionsTimerRef.current = null;
    }
    openOptionsRef.current = options;
    setModalOptions(options);
    setIsOpen(true);
  }, []);

  const hideModal = useCallback(() => {
    const closingOptions = openOptionsRef.current;
    openOptionsRef.current = null;
    setIsOpen(false);
    // Clear modal options after animation
    if (clearOptionsTimerRef.current !== null) clearTimeout(clearOptionsTimerRef.current);
    clearOptionsTimerRef.current = setTimeout(() => {
      clearOptionsTimerRef.current = null;
      setModalOptions(null);
    }, 200);
    // Last, so an onClose that opens another modal is not undone above
    closingOptions?.onClose?.();
  }, []);

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      hideModal();
    }
  };

  // Global click handler to close modal when clicking outside
  useEffect(() => {
    const handleGlobalClick = (event: MouseEvent) => {
      // Nested shared dialogs portal to document.body, including their backdrop.
      // Let that dialog handle the event instead of dismissing its parent.
      if (event.target instanceof Element && event.target.closest('[data-modal-dialog]')) {
        return;
      }
      if (isOpen && modalContentRef.current && !modalContentRef.current.contains(event.target as Node)) {
        hideModal();
      }
    };

    if (isOpen) {
      // Use capture phase to catch clicks before they're stopped
      document.addEventListener('mousedown', handleGlobalClick, true);
      return () => document.removeEventListener('mousedown', handleGlobalClick, true);
    }
  }, [isOpen, hideModal]);

  useEffect(() => {
    document.documentElement.classList.toggle('modal-open', isOpen);

    return () => {
      document.documentElement.classList.remove('modal-open');
    };
  }, [isOpen]);

  const contextValue = useMemo(
    () => ({ showModal, hideModal }),
    [showModal, hideModal]
  );

  return (
    <ModalContext.Provider value={contextValue}>
      {children}
      {isOpen && modalOptions && ReactDOM.createPortal(
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[1100]"
          onClick={handleOverlayClick}
        >
          <div
            ref={modalContentRef}
            role="dialog"
            data-dashboard-interactive="true"
            aria-modal="true"
            aria-labelledby={modalTitleId}
            className={modalOptions.className || "bg-soft-white dark:bg-warm-gray-800 rounded-lg shadow-xl max-w-2xl max-h-[70vh] overflow-auto"}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center px-6 py-4 border-b border-warm-gray-200 dark:border-warm-gray-700">
              <h2 id={modalTitleId} className="text-xl font-semibold text-warm-gray-800 dark:text-warm-gray-100">
                {modalOptions.title}
              </h2>
              <button
                type="button"
                onClick={hideModal}
                aria-label="Close dialog"
                className="text-warm-gray-500 hover:text-warm-gray-700 dark:text-warm-gray-400 dark:hover:text-warm-gray-200 text-2xl leading-none"
              >
                ×
              </button>
            </div>
            <div className={modalOptions.noPadding ? '' : 'p-6'}>
              {modalOptions.content}
            </div>
          </div>
        </div>,
        document.body
      )}
    </ModalContext.Provider>
  );
};
