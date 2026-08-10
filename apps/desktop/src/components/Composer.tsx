import { useEffect, useRef } from "react";
import { Icon } from "./icons";

interface Props {
  value: string;
  onValue: (v: string) => void;
  onSubmit: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  voiceMode?: boolean;
  voiceAvailable?: boolean;
  onToggleVoice?: () => void;
}

export function Composer({
  value,
  onValue,
  onSubmit,
  disabled,
  placeholder = "Message Sable…",
  autoFocus,
  voiceMode,
  voiceAvailable,
  onToggleVoice,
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
        <button
          className={`cbtn${voiceMode ? " rec" : ""}`}
          title={
            voiceAvailable
              ? voiceMode
                ? "Voice mode on — click to turn off"
                : "Turn on hands-free voice mode"
              : "Voice unavailable here"
          }
          disabled={!voiceAvailable}
          onClick={() => onToggleVoice?.()}
        >
          <Icon name="mic" />
        </button>
        <button className="cbtn go" title="Send" onClick={submit} disabled={disabled || !value.trim()}>
          <Icon name="send" />
        </button>
      </div>
    </div>
  );
}
