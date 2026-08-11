import { useEffect, useRef } from "react";
import { Icon } from "./icons";

interface Props {
  value: string;
  onValue: (v: string) => void;
  onSubmit: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  /** Capture the screen to send with the next message (vision). */
  onCaptureScreen?: () => void;
  /** Capture a camera frame to send with the next message (vision). */
  onCaptureCamera?: () => void;
  screenAttached?: boolean;
  onClearScreen?: () => void;
}

export function Composer({
  value,
  onValue,
  onSubmit,
  disabled,
  placeholder = "Message Sable…",
  autoFocus,
  onCaptureScreen,
  onCaptureCamera,
  screenAttached,
  onClearScreen,
}: Props) {
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) ta.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  const submit = () => {
    const t = value.trim();
    if (!t || disabled) return;
    onSubmit(t);
  };

  return (
    <div className="composer">
      <textarea
        ref={ta}
        rows={1}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <div className="composer-tools">
        {onCaptureScreen && (
          <button
            className={`cbtn${screenAttached ? " on" : ""}`}
            title={screenAttached ? "Screenshot attached — click to remove" : "Attach a screenshot for Sable to see"}
            onClick={() => (screenAttached ? onClearScreen?.() : onCaptureScreen())}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <rect x="1.5" y="2.5" width="13" height="9" rx="1" />
              <path d="M5 14h6M8 11.5V14" />
            </svg>
          </button>
        )}
        {onCaptureCamera && !screenAttached && (
          <button className="cbtn" title="Capture a camera frame for Sable to see" onClick={() => onCaptureCamera()}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M2 4.5h2l1-1.5h6l1 1.5h2v8H2z" />
              <circle cx="8" cy="8.5" r="2.5" />
            </svg>
          </button>
        )}
        <button className="cbtn go" title="Send" onClick={submit} disabled={disabled || !value.trim()}>
          <Icon name="send" />
        </button>
      </div>
    </div>
  );
}
