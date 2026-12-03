import type { ReactNode } from 'react';

/** Simple line icons. They inherit colour from the surrounding text (currentColor). */
function Svg({ size = 20, children }: { size?: number; children: ReactNode }) {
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
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

type IconProps = { size?: number };

export const IconGhost = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M5 21v-10a7 7 0 0 1 14 0v10l-2.8-2-2.8 2-2.8-2-2.8 2-2.8-2z" />
    <circle cx="9.5" cy="11" r="1" fill="currentColor" stroke="none" />
    <circle cx="14.5" cy="11" r="1" fill="currentColor" stroke="none" />
    <path d="M10 14.5q2 1.5 4 0" />
  </Svg>
);

export const IconArrow = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);

export const IconCamera = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
    <circle cx="12" cy="13" r="3.2" />
  </Svg>
);

export const IconUpload = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M12 16V5M7 10l5-5 5 5M5 19h14" />
  </Svg>
);

export const IconCopy = ({ size }: IconProps) => (
  <Svg size={size}>
    <rect x="8" y="8" width="11" height="11" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </Svg>
);

export const IconShare = ({ size }: IconProps) => (
  <Svg size={size}>
    <circle cx="6" cy="12" r="2.2" />
    <circle cx="17.5" cy="6" r="2.2" />
    <circle cx="17.5" cy="18" r="2.2" />
    <path d="M8 11l7.5-4M8 13l7.5 4" />
  </Svg>
);

export const IconCalendar = ({ size }: IconProps) => (
  <Svg size={size}>
    <rect x="4" y="5" width="16" height="15" rx="2.5" />
    <path d="M4 10h16M8 3v4M16 3v4" />
  </Svg>
);

export const IconMic = ({ size }: IconProps) => (
  <Svg size={size}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6" />
  </Svg>
);

export const IconStop = ({ size }: IconProps) => (
  <Svg size={size}>
    <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" />
  </Svg>
);

export const IconDownload = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M12 4v11M7 10l5 5 5-5M5 19h14" />
  </Svg>
);
