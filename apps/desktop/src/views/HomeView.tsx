import { CoreHud } from "../components/CoreHud";
import { useVisualState } from "../state/useVisualState";

interface Props {
  speaking?: boolean;
  voiceMode?: boolean;
  voiceError?: string;
}

/**
 * Home is Sable's pure voice HUD — just the cinematic insignia, reflecting her real
 * state. No greeting banner (Sable greets aloud when voice activates) and no chat
 * box (text conversation lives in its own tab). This screen is Sable, and Sable only.
 */
export function HomeView({ speaking, voiceMode, voiceError }: Props) {
  const { visualState, activities } = useVisualState({ speaking: !!speaking, listening: !!voiceMode });

  return (
    <div className="home-hud">
      <CoreHud visualState={visualState} activities={activities} />
      {voiceError && <div className="home-hud-voiceerr">Voice: {voiceError}</div>}
    </div>
  );
}
