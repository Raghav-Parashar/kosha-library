import type { CSSProperties } from "react";

// Every screen is a room of the library (docs/DESIGN.md §4). The header, type and
// status colours never change; surface, paper, ink and accent belong to the room.

export type RoomGroup = "members" | "librarians" | "phone" | "later";

export interface Room {
  id: string;
  group: RoomGroup;
  name: string;
  hindi: string;
  world: string;
  mood: string;
  bg: string;
  paper: string;
  ink: string;
  accent: string;
}

export const ROOMS = [
  {
    id: "landing",
    group: "members",
    name: "Landing",
    hindi: "मुखपृष्ठ",
    world: "The closed book",
    mood: "Ceremonial, inviting",
    bg: "#E9DFCC",
    paper: "#123F3D",
    ink: "#F3EBDD",
    accent: "#B8913A",
  },
  {
    id: "home",
    group: "members",
    name: "Home",
    hindi: "आज",
    world: "The reading room",
    mood: "Daylight under a skylight",
    bg: "#EFE6D4",
    paper: "#FBF7EE",
    ink: "#1C1A17",
    accent: "#F2A33A",
  },
  {
    id: "search",
    group: "members",
    name: "Search and Ask Kosha",
    hindi: "पूछिए",
    world: "The enquiry desk",
    mood: "Warm oak, quiet help",
    bg: "#3A2A1C",
    paper: "#F7EEDB",
    ink: "#1C1A17",
    accent: "#B8913A",
  },
  {
    id: "book",
    group: "members",
    name: "Book page",
    hindi: "पुस्तक",
    world: "The open book",
    mood: "A spread on the table",
    bg: "#D9CDB6",
    paper: "#FBF7EE",
    ink: "#1C1A17",
    accent: "#123F3D",
  },
  {
    id: "myshelf",
    group: "members",
    name: "My shelf",
    hindi: "मेरी अलमारी",
    world: "Card pockets",
    mood: "Tactile, personal",
    bg: "#E7DCC6",
    paper: "#C9A779",
    ink: "#3B2A14",
    accent: "#8E2F2A",
  },
  {
    id: "collections",
    group: "members",
    name: "Collections",
    hindi: "संग्रह",
    world: "The display table",
    mood: "Curated, gallery-like",
    bg: "#1F3B2F",
    paper: "#F3EBDD",
    ink: "#F3EBDD",
    accent: "#B8913A",
  },
  {
    id: "privacy",
    group: "members",
    name: "Privacy centre",
    hindi: "गोपनीयता",
    world: "The vault",
    mood: "Calm, secure, plain-spoken",
    bg: "#2B3438",
    paper: "#E9ECEA",
    ink: "#1D2427",
    accent: "#7FB7A4",
  },
  {
    id: "command",
    group: "librarians",
    name: "Command centre",
    hindi: "नियंत्रण",
    world: "The circulation office",
    mood: "Brass and oak, at a glance",
    bg: "#2B2017",
    paper: "#F1E6D0",
    ink: "#1C1A17",
    accent: "#F2A33A",
  },
  {
    id: "circulation",
    group: "librarians",
    name: "Circulation desk",
    hindi: "लेन-देन",
    world: "The counter",
    mood: "Fast, decisive",
    bg: "#123F3D",
    paper: "#FBF7EE",
    ink: "#1C1A17",
    accent: "#F2A33A",
  },
  {
    id: "drafts",
    group: "librarians",
    name: "Catalogue drafts",
    hindi: "सूचीकरण",
    world: "The catalogue room",
    mood: "Careful, archival",
    bg: "#4A3423",
    paper: "#FBF6E6",
    ink: "#1C1A17",
    accent: "#8E2F2A",
  },
  {
    id: "members",
    group: "librarians",
    name: "Members",
    hindi: "सदस्य",
    world: "The register",
    mood: "Leather-bound, respectful",
    bg: "#5A1F1D",
    paper: "#F3EAD7",
    ink: "#1C1A17",
    accent: "#B8913A",
  },
  {
    id: "holds",
    group: "librarians",
    name: "Holds and pickup shelf",
    hindi: "आरक्षण",
    world: "The pickup shelf",
    mood: "Orderly, bright",
    bg: "#E8DCC4",
    paper: "#FBF7EE",
    ink: "#1C1A17",
    accent: "#F2A33A",
  },
  {
    id: "fines",
    group: "librarians",
    name: "Fines",
    hindi: "जुर्माना",
    world: "The receipt book",
    mood: "Fair, transparent",
    bg: "#2E2A2E",
    paper: "#F7E9EC",
    ink: "#1C1A17",
    accent: "#8E2F2A",
  },
  {
    id: "reports",
    group: "librarians",
    name: "Reports and buy-next",
    hindi: "खरीद",
    world: "Acquisitions",
    mood: "Analytical, honest",
    bg: "#1E2A3A",
    paper: "#F2EEE3",
    ink: "#1C1A17",
    accent: "#F2A33A",
  },
  {
    id: "policies",
    group: "librarians",
    name: "Policies and calendar",
    hindi: "नियम",
    world: "The notice board",
    mood: "Plain rules, pinned up",
    bg: "#B98A5A",
    paper: "#FBF7EE",
    ink: "#1C1A17",
    accent: "#8E2F2A",
  },
  {
    id: "p-scan",
    group: "phone",
    name: "Scan to catalogue",
    hindi: "स्कैन",
    world: "In the stacks",
    mood: "Quick, handheld",
    bg: "#141210",
    paper: "#FBF6E6",
    ink: "#1C1A17",
    accent: "#F2A33A",
  },
  {
    id: "p-desk",
    group: "phone",
    name: "Desk checkout",
    hindi: "जारी करें",
    world: "The counter, pocket size",
    mood: "Two taps",
    bg: "#123F3D",
    paper: "#FBF7EE",
    ink: "#1C1A17",
    accent: "#F2A33A",
  },
  {
    id: "p-shelf",
    group: "phone",
    name: "My shelf",
    hindi: "मेरी अलमारी",
    world: "Card pockets",
    mood: "Personal",
    bg: "#E7DCC6",
    paper: "#C9A779",
    ink: "#3B2A14",
    accent: "#8E2F2A",
  },
  {
    id: "p-ask",
    group: "phone",
    name: "Ask Kosha",
    hindi: "पूछिए",
    world: "The enquiry desk, pocket size",
    mood: "Conversational",
    bg: "#EFE6D4",
    paper: "#FBF7EE",
    ink: "#1C1A17",
    accent: "#123F3D",
  },
  {
    id: "walk",
    group: "later",
    name: "Walk the shelves",
    hindi: "गलियारा",
    world: "The stacks",
    mood: "Exploratory",
    bg: "#1B1712",
    paper: "#E9DFC9",
    ink: "#F3EBDD",
    accent: "#F2A33A",
  },
] as const satisfies readonly Room[];

export type RoomId = (typeof ROOMS)[number]["id"];

const byId = new Map<string, Room>(ROOMS.map((r) => [r.id, r]));

export function getRoom(id: RoomId): Room {
  const room = byId.get(id);
  if (!room) throw new Error(`Unknown room: ${id}`);
  return room;
}

/** Relative luminance-ish (Rec. 601), used to pick text on a room surface. */
export function luma(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    (((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) /
    255
  );
}

/** The palette a room takes on a phone; globals.css swaps it in at phone width. */
export function phoneRoomStyle(id: RoomId): CSSProperties {
  return Object.fromEntries(
    Object.entries(roomStyle(id)).map(([k, v]) => [
      k.replace("--room-", "--phone-"),
      v,
    ]),
  );
}

/** CSS custom properties that put a subtree into a room. */
export function roomStyle(id: RoomId): CSSProperties {
  const r = getRoom(id);
  const dark = luma(r.bg) < 0.5;
  return {
    "--room-bg": r.bg,
    "--room-paper": r.paper,
    "--room-ink": r.ink,
    "--room-accent": r.accent,
    "--room-text": dark ? "#F3EBDD" : "#1C1A17",
    "--room-text-2": dark ? "#D8CFBF" : "#4A443C",
    "--room-line": dark ? "rgba(243,235,221,.16)" : "rgba(0,0,0,.14)",
  } as CSSProperties;
}
