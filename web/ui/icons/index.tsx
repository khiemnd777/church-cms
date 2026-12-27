import type { SVGProps } from "react";

const paths = {
  home: (
    <>
      <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="7" r="4" />
      <path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1" />
      <path d="M16 3.1a4 4 0 0 1 0 7.8M22 21v-1a5 5 0 0 0-3.5-4.8" />
    </>
  ),
  house: (
    <>
      <path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
      <path d="M9 21v-6h6v6" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  table: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M3 15h18M9 3v18" />
    </>
  ),
  check: (
    <>
      <path d="m9 11 3 3L22 4" />
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </>
  ),
  drop: (
    <>
      <path d="M12 2.7S6 9 6 14a6 6 0 0 0 12 0c0-5-6-11.3-6-11.3z" />
    </>
  ),
  book: (
    <>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" />
      <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
      <path d="M12 6v7M9.5 8.5h5" />
    </>
  ),
  heart: (
    <>
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" />
    </>
  ),
  wallet: (
    <>
      <path d="M20 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15v13H5a2 2 0 0 1-2-2V5" />
      <path d="M16 13.5h.01" />
    </>
  ),
  file: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M8 13h8M8 17h5" />
    </>
  ),
  shield: (
    <>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </>
  ),
  cross: (
    <>
      <path d="M12 2v20M5.5 8h13" />
    </>
  ),
  qr: (
    <>
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
      <path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  x: (
    <>
      <path d="M18 6 6 18M6 6l12 12" />
    </>
  ),
  chart: (
    <>
      <path d="M3 3v18h18M8 16v-4M13 16V8M18 16v-7" />
    </>
  ),
  pray: (
    <>
      <path d="M12 3v8M12 11l-4 9M12 11l4 9M7 7l5 4 5-4" />
    </>
  ),
  cal: (
    <>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </>
  ),
  print: (
    <>
      <path d="M6 9V2h12v7" />
      <rect x="6" y="14" width="12" height="8" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
    </>
  ),
  scan: (
    <>
      <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10" />
    </>
  ),
  tick: (
    <>
      <path d="M20 6 9 17l-5-5" />
    </>
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" />
    </>
  ),
  stamp: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15" />
    </>
  ),
  pencil: <path d="M4 16.5 16.5 4 20 7.5 7.5 20H4v-3.5ZM14.5 6l3.5 3.5" />,
  upload: <path d="M12 17V3m-5 5 5-5 5 5M4 16v5h16v-5" />,
  download: <path d="M12 3v14m-5-5 5 5 5-5M4 16v5h16v-5" />,
  grip: <path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" />,
  up: <path d="M12 20V4m-6 6 6-6 6 6" />,
  undo: <path d="M8 6l-5 5 5 5m-5-5h11a5 5 0 0 1 0 10h-2" />,
  cellAlert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4.5m0 3.2h.01" />
    </>
  ),
  down: <path d="M12 4v16m-6-6 6 6 6-6" />,
} as const;
export type IconName = keyof typeof paths | "menu" | "logout" | "back" | "arrow" | "close";
export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
  if (name === "back" || name === "arrow")
    return (
      <span className="ui-arrow" aria-hidden="true">
        {name === "back" ? "←" : "→"}
      </span>
    );
  const aliases = { close: "x" } as const;
  const key = name in aliases ? aliases[name as keyof typeof aliases] : name;
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true" {...props}>
      {key === "menu" ? (
        <path d="M3 6h18M3 12h18M3 18h18" />
      ) : key === "logout" ? (
        <path d="M9 4H3v16h6M14 8l4 4-4 4M8 12h13" />
      ) : (
        paths[key as keyof typeof paths]
      )}
    </svg>
  );
}
