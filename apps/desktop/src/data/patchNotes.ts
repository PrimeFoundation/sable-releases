/**
 * Patch Notes — Sable's permanent, human-readable record of meaningful changes.
 * Newest first. Plain language; technical detail belongs behind a disclosure. This
 * is a curated history, not an activity log or a notification feed.
 */

export interface Release {
  version: string;
  date: string; // ISO date
  title: string;
  summary: string;
  New?: string[];
  Improved?: string[];
  Fixed?: string[];
  KnownIssues?: string[];
}

export const RELEASES: Release[] = [
  {
    version: "0.3.1",
    date: "2026-08-12",
    title: "Perception, a new voice, and a calmer workspace",
    summary:
      "Sable can now hear the room socially, see when you allow it, speaks in a warmer neural voice, and the interface has been rebuilt to feel like a focused workspace.",
    New: [
      "Socially-aware hearing: Sable can tell speech from noise, keep talking through a keyboard clack, and say a light “Bless you” after a sneeze — without cutting herself off.",
      "Eyes (optional, private): raise your hand and she pauses; a head shake and she offers to correct herself. A true hard-off releases the camera completely, with an always-visible indicator.",
      "Ask her to look: “what am I holding,” “read this label” — she takes one look and answers, then lets the camera go.",
      "A new, more natural neural voice, with separate voices for Sable and Aeon.",
      "Pick your microphone, camera, and audio output; switch audio by voice (“switch to external audio”).",
    ],
    Improved: [
      "Conversations feel more like talking to someone — less corporate phrasing, replies paced in natural clauses.",
      "The sidebar, Chats, and settings were reorganized so active work comes first and telemetry stays out of the way.",
    ],
    Fixed: [
      "Aeon’s mind on large knowledge stores now rebuilds correctly (links and understandings grow again, not just hypotheses).",
    ],
  },
  {
    version: "0.2.16",
    date: "2026-08-12",
    title: "Working across time, and warmer conversation",
    summary: "Sable can carry an intention across time, and sounds more like herself.",
    New: [
      "Ask Sable to do something later or on a schedule — “every Sunday, review the project” — and she reasons about what changed when it’s due, not just replays the request.",
      "Quiet monitoring: some tasks can run without pinging you unless something matters.",
    ],
    Improved: ["A steadier, warmer conversational voice that holds up whichever model is thinking."],
  },
  {
    version: "0.2.15",
    date: "2026-08-12",
    title: "Healthier memory on large knowledge stores",
    summary: "A fix for growing knowledge bases so Sable’s understanding keeps developing.",
    Fixed: ["Large vaults could stall while re-indexing; memory now rebuilds in the background reliably."],
  },
];
