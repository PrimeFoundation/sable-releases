/** The Sable insignia — an angular diamond framing layered upward chevrons. */
export function SableMark({ size = 28 }: { size?: number }) {
  const id = `sg${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FF6A5F" />
          <stop offset="1" stopColor="#C61E14" />
        </linearGradient>
      </defs>
      {/* outer diamond */}
      <path
        d="M50 3 L97 50 L50 97 L3 50 Z"
        fill="none"
        stroke={`url(#${id})`}
        strokeWidth="4"
        strokeLinejoin="round"
      />
      {/* layered upward chevrons */}
      <path d="M50 24 L76 60 L64 60 L50 40 L36 60 L24 60 Z" fill={`url(#${id})`} />
      <path d="M50 47 L69 74 L31 74 Z" fill={`url(#${id})`} opacity="0.5" />
    </svg>
  );
}

type IconName =
  | "plus"
  | "home"
  | "sessions"
  | "memory"
  | "tasks"
  | "agents"
  | "tools"
  | "skills"
  | "system"
  | "terminal"
  | "search"
  | "mic"
  | "send"
  | "analyze"
  | "research"
  | "plan"
  | "create"
  | "execute"
  | "notes"
  | "bell"
  | "eye"
  | "eyeoff";

const P: Record<IconName, JSX.Element> = {
  plus: <path d="M12 5v14M5 12h14" />,
  home: <path d="M4 11l8-7 8 7M6 10v9h12v-9" />,
  sessions: <path d="M4 6h16M4 12h16M4 18h10" />,
  memory: (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
    </>
  ),
  tasks: <path d="M4 6l2 2 3-3M4 13l2 2 3-3M4 20l2 2 3-3M13 6h7M13 13h7M13 20h7" />,
  agents: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1" />
      <rect x="13" y="4" width="7" height="7" rx="1" />
      <rect x="4" y="13" width="7" height="7" rx="1" />
      <rect x="13" y="13" width="7" height="7" rx="1" />
    </>
  ),
  tools: <path d="M14.5 6.5a3.5 3.5 0 00-4.8 4.6L4 17l3 3 5.9-5.7a3.5 3.5 0 004.6-4.8l-2.5 2.5-2-2 2.5-2.5z" />,
  terminal: <path d="M3 5h18v14H3zM6 9l3 3-3 3M13 15h4" />,
  skills: <path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5zM19 14l1 2.5L22.5 18 20 19l-1 2.5L18 19l-2.5-1L18 16.5 19 14z" />,
  system: (
    <>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  mic: <path d="M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3zM6 11a6 6 0 0012 0M12 17v4" />,
  send: <path d="M12 20V5M6 11l6-6 6 6" />,
  analyze: <path d="M4 19V5M4 19h16M8 15l3-4 3 3 4-6" />,
  research: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  plan: <path d="M5 4h14v16H5zM9 4v16M5 9h4M5 14h4" />,
  create: <path d="M12 5v14M5 12h14" />,
  execute: <path d="M7 5l11 7-11 7z" />,
  notes: <path d="M6 3h9l3 3v15H6zM14 3v4h4M9 12h6M9 16h6" />,
  bell: <path d="M6 9a6 6 0 0112 0c0 5 2 6 2 6H4s2-1 2-6M10.5 20a1.6 1.6 0 003 0" />,
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  eyeoff: <path d="M2 12s3.5-7 10-7c2 0 3.7.6 5.2 1.5M22 12s-3.5 7-10 7c-2 0-3.7-.6-5.2-1.5M9.5 9.5a3 3 0 004.2 4.2M3 3l18 18" />,
};

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {P[name]}
    </svg>
  );
}

export type { IconName };
