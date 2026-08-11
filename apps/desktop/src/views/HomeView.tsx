import { useState } from "react";
import { Composer } from "../components/Composer";
import { CoreHud } from "../components/CoreHud";
import { useVisualState } from "../state/useVisualState";

interface Props {
  ownerName: string;
  onSubmit: (text: string) => void;
  speaking?: boolean;
  voiceMode?: boolean;
  voiceError?: string;
}

/**
 * Home IS the Core HUD — Sable's cinematic insignia is the landing screen. The
 * greeting sits above it, a command bar overlays the bottom, and the insignia
 * itself reflects Sable's real state (see useVisualState / CoreHud).
 */
export function HomeView({ ownerName, onSubmit, speaking, voiceMode, voiceError }: Props) {
  const [draft, setDraft] = useState("");
  const hour = new Date().getHours();
  const part = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const { visualState, activities } = useVisualState({ speaking: !!speaking, listening: !!voiceMode });

  return (
    <div className="home-hud">
      <div className="home-hud-greeting">
        Good {part}, <b>{ownerName}</b>.
      </div>

      <CoreHud visualState={visualState} activities={activities} />

      {voiceError && <div className="init-error home-hud-voiceerr">Voice: {voiceError}</div>}

      <div className="home-hud-composer">
        <Composer
          value={draft}
          onValue={setDraft}
          onSubmit={(t) => {
            onSubmit(t);
            setDraft("");
          }}
          autoFocus
          placeholder="Give Sable a command, or ask anything…"
        />
      </div>
    </div>
  );
}
