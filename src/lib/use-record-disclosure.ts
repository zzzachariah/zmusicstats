import { useEffect, useRef, useState } from "react";

export const RECORD_CLOSE_MS = 420;

/** Keep the record mounted until the reverse sweep finishes; reopening cancels it. */
export function useRecordDisclosure<T>() {
  const [value, setValue] = useState<T | null>(null);
  const [closing, setClosing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = (next: T) => {
    clearTimeout(timer.current);
    setClosing(false);
    setValue(next);
  };
  const hide = () => {
    clearTimeout(timer.current);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setClosing(false);
      setValue(null);
      return;
    }
    setClosing(true);
    timer.current = setTimeout(() => { setValue(null); setClosing(false); }, RECORD_CLOSE_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return { value, closing, show, hide, open: value !== null && !closing };
}
