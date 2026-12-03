"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ConfirmModal } from "@/components/shared/confirm-modal";
import {
  SuccessModal,
  type SuccessKind,
} from "@/components/shared/success-modal";
import { AppModal } from "@/components/shared/app-modal";
import { FeedbackToast, type ToastOptions } from "@/components/shared/feedback-toast";
import { Button, type ButtonProps } from "@/components/ui/button";

type ConfirmOptions = {
  action: string;
  description?: string;
  title: string;
  variant?: ButtonProps["variant"];
};

type SuccessOptions = {
  actionLabel?: string;
  autoCloseMs?: number | false;
  kind?: SuccessKind;
  note?: string;
  title: string;
};

type ErrorOptions = {
  actionLabel?: string;
  description?: string;
  onRetry?: () => void;
  title: string;
};

type FeedbackContextValue = {
  toast: (options: ToastOptions) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  error: (options: ErrorOptions) => void;
  success: (options: SuccessOptions) => void;
};

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const [successState, setSuccessState] = useState<SuccessOptions | null>(null);
  const [errorState, setErrorState] = useState<ErrorOptions | null>(null);
  const confirmResolver = useRef<((value: boolean) => void) | null>(null);
  const [toasts, setToasts] = useState<Array<ToastOptions & { id: number }>>([]);
  const nextToast = useRef(0);
  useEffect(() => {
    const clear = () => { setToasts([]); setErrorState(null); setSuccessState(null); confirmResolver.current?.(false); setConfirmState(null); };
    window.addEventListener("mundoria:personal-data-cleared", clear);
    return () => window.removeEventListener("mundoria:personal-data-cleared", clear);
  }, []);
  const toast = useCallback((options: ToastOptions) => {
    const id = ++nextToast.current;
    setToasts((current) => [...current.slice(-2), { ...options, id }]);
  }, []);

  const settleConfirm = useCallback((value: boolean) => {
    confirmResolver.current?.(value);
    confirmResolver.current = null;
    setConfirmState(null);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      confirmResolver.current?.(false);
      confirmResolver.current = resolve;
      setConfirmState(options);
    });
  }, []);

  const success = useCallback((options: SuccessOptions) => {
    setSuccessState(options);
  }, []);

  const error = useCallback((options: ErrorOptions) => {
    setErrorState(options);
  }, []);

  const value = useMemo(
    () => ({ confirm, success, error, toast }),
    [confirm, success, error, toast],
  );

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div aria-label="Updates" className="pointer-events-none fixed inset-x-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-[300] mx-auto flex max-w-md flex-col gap-2 sm:left-auto sm:right-6 sm:bottom-6 sm:w-[min(26rem,calc(100vw-3rem))]">
        {toasts.map((item) => <div className="pointer-events-auto" key={item.id}><FeedbackToast {...item} onClose={() => setToasts((current) => current.filter((entry) => entry.id !== item.id))} onError={() => error({ title: "Couldn’t undo that change", description: "Check your connection and try Undo again." })} /></div>)}
      </div>

      {confirmState ? (
        <ConfirmModal
          action={confirmState.action}
          description={confirmState.description}
          onCancel={() => settleConfirm(false)}
          onConfirm={() => settleConfirm(true)}
          title={confirmState.title}
          variant={confirmState.variant}
        />
      ) : null}

      {successState ? (
        <SuccessModal
          actionLabel={successState.actionLabel}
          autoCloseMs={successState.autoCloseMs}
          kind={successState.kind}
          note={successState.note}
          onClose={() => setSuccessState(null)}
          title={successState.title}
        />
      ) : null}

      {errorState ? (
        <AppModal
          accent="peach"
          description={errorState.description}
          onClose={() => setErrorState(null)}
          title={errorState.title}
        >
          <div className="mt-6 flex justify-end">
            <Button
              className="min-h-11 w-full bg-[#ffc79f] font-semibold text-[#221f50] hover:bg-[#ffd4b8] sm:w-auto"
              onClick={() => {
                const retry = errorState.onRetry;
                setErrorState(null);
                retry?.();
              }}
            >
              {errorState.actionLabel ??
                (errorState.onRetry ? "Try again" : "Close")}
            </Button>
          </div>
        </AppModal>
      ) : null}
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  const context = useContext(FeedbackContext);
  if (!context) {
    throw new Error("useFeedback must be used within FeedbackProvider");
  }
  return context;
}
