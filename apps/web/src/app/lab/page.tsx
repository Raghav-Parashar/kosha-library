import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import { AvailabilityLabel } from "@/components/books/AvailabilityLabel";
import { KoshaLockup, KoshaMark } from "@/components/brand/KoshaMark";
import { ROOMS } from "@/design/rooms";
import { AskDemo, DateSlipDemo, ShelfDemo } from "./components-demo";
import { MarkStage, RuledSlip } from "./parts";

export const metadata: Metadata = {
  title: "Lab · foundations",
  robots: { index: false },
};

const TOKENS = [
  ["--vellum", "#F3EBDD", "page ground"],
  ["--sheet", "#FBF7EE", "raised paper"],
  ["--ink", "#1C1A17", "text"],
  ["--ink-2", "#5C554B", "secondary text"],
  ["--cloth-teal", "#123F3D", "bookcloth, primary"],
  ["--cloth-madder", "#8E2F2A", "overdue, stamps"],
  ["--gilt", "#B8913A", "foil, decorative only"],
  ["--marigold", "#F2A33A", "ready and action"],
  ["--on-shelf", "#2F6B4F", "status: on shelf"],
  ["--waitlist", "#B7781B", "status: waitlist"],
  ["--endpaper-blue", "#2C4A7A", "slip rules, marbling"],
  ["--oak", "#6B4A2E", "librarian surfaces"],
  ["--night-ink", "#15130F", "dark ground"],
  ["--night-paper", "#EDE3D0", "dark text"],
] as const;

const CLOTHS = [
  "#123F3D",
  "#8E2F2A",
  "#2c5a85",
  "#3e6b3a",
  "#4b3d74",
  "#b9781b",
];

function Section({
  id,
  label,
  hindi,
  title,
  children,
}: {
  id: string;
  label: string;
  hindi: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="mx-auto max-w-[1320px] px-[max(5vw,16px)] py-[clamp(46px,6vw,100px)]"
    >
      <div className="mb-3 flex items-baseline gap-2.5 font-mono text-[13px] text-ink-2">
        {label}
        <b lang="hi" className="font-normal text-[18px] text-ink">
          {hindi}
        </b>
        <span
          aria-hidden="true"
          className="h-0.5 w-[46px] self-center bg-gilt"
        />
      </div>
      <h2 className="mb-6 text-[clamp(36px,5vw,60px)]">{title}</h2>
      {children}
    </section>
  );
}

export default function LabPage() {
  return (
    <main>
      <header className="sticky top-0 z-50 border-line border-b bg-vellum/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1320px] items-center gap-4 px-[max(5vw,16px)] py-2">
          <KoshaLockup markSize={34} sub="Lab" />
          <nav className="ml-auto hidden gap-1 text-[14px] sm:flex">
            {[
              "tokens",
              "type",
              "mark",
              "textures",
              "shelf",
              "slips",
              "ask",
              "rooms",
            ].map((s) => (
              <a
                key={s}
                href={`#${s}`}
                className="rounded-md px-2.5 py-1.5 text-ink-2 no-underline hover:text-ink"
              >
                {s}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <Section id="tokens" label="tokens" hindi="रंग" title="Bookcloth and gilt">
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,200px),1fr))] gap-3">
          {TOKENS.map(([name, hex, use]) => (
            <li
              key={name}
              className="overflow-hidden rounded-[12px] border border-line bg-sheet"
            >
              <div className="h-20" style={{ background: hex }} />
              <div className="px-3 py-2">
                <div className="font-mono text-[13px] text-ink">{name}</div>
                <div className="font-mono text-[12px]">{hex}</div>
                <div className="text-[14px]">{use}</div>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        id="type"
        label="type"
        hindi="अक्षर"
        title="Caslon for the book, Hanken for the desk"
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="font-display text-[clamp(44px,6vw,78px)] leading-none text-ink">
              Good evening, Aisha
            </p>
            <p className="mt-2 font-mono text-[12px]">
              Libre Caslon Display · headings, the mark
            </p>
          </div>
          <div>
            <p className="font-voice text-[26px] italic leading-[1.4] text-ink">
              The Wild Robot is the best fit. It’s tender and sad in places, and
              written for ages 8 to 12.
            </p>
            <p className="mt-2 font-mono text-[12px]">
              Libre Caslon Text italic · the librarian’s voice
            </p>
          </div>
          <div>
            <p className="text-[17px] text-ink">
              1 hold ready on the pickup shelf. 2 books due this week. Renew
              both, or ask Kosha for something new.
            </p>
            <p className="mt-2 font-mono text-[12px]">
              Hanken Grotesk · interface
            </p>
          </div>
          <div>
            <p className="font-mono text-[15px] text-ink">
              823.912 NAR · ISBN 9780143414926 · ACC-24817
            </p>
            <p className="mt-2 font-mono text-[12px]">
              IBM Plex Mono · call numbers, ISBN, accession, stamps
            </p>
          </div>
          <div>
            <p lang="hi" className="text-[30px] text-ink">
              कोश · शब्दकोश · पूछिए · मेरी अलमारी
            </p>
            <p className="mt-2 font-mono text-[12px]">
              Noto Serif Devanagari · Hindi
            </p>
          </div>
        </div>
      </Section>

      <Section
        id="mark"
        label="the mark"
        hindi="चिह्न"
        title="A K made of a shelf and an open book"
      >
        <MarkStage />
        <div className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,230px),1fr))] gap-3.5">
          <Variant
            caption="primary · vellum"
            className="border border-line bg-vellum"
          >
            <KoshaLockup markSize={56} />
          </Variant>
          <Variant
            caption="gilt on bookcloth · covers, cards"
            className="cloth"
            dark
          >
            <KoshaLockup variant="gilt" markSize={56} />
          </Variant>
          <Variant
            caption="one colour · stamps, receipts, print"
            className="border border-line bg-[#fffdf7]"
          >
            <span className="inline-flex -rotate-[4deg] items-center gap-3 rounded-[10px] border-[3px] border-madder px-3.5 py-1.5 mix-blend-multiply">
              <KoshaMark variant="mono" size={46} />
              <span className="font-display text-[38px] text-madder">
                Kosha
              </span>
            </span>
          </Variant>
          <Variant
            caption="app icon · 96 / 64 / 32 / 16"
            className="bg-[#1C1A17]"
            dark
          >
            <span className="flex items-center gap-3.5">
              {[96, 64, 32, 16].map((s) => (
                <span
                  key={s}
                  className="cloth grid place-items-center"
                  style={{ width: s, height: s, borderRadius: s * 0.24 }}
                >
                  <KoshaMark variant="gilt" size={s * 0.78} />
                </span>
              ))}
            </span>
          </Variant>
        </div>
      </Section>

      <Section
        id="textures"
        label="textures"
        hindi="बनावट"
        title="Made of what a library is made of"
      >
        <div className="grid gap-4 lg:grid-cols-3">
          <figure className="m-0">
            <div className="flex h-[250px] items-end gap-1.5 rounded-[12px] bg-vellum-2 p-4">
              {CLOTHS.map((c, i) => (
                <span
                  key={c}
                  className="cloth block rounded-t-[3px] rounded-b-[1px] shadow-[inset_4px_0_6px_-2px_rgba(0,0,0,.35)]"
                  style={
                    {
                      "--c": c,
                      width: 34,
                      height: 150 + ((i * 37) % 70),
                    } as CSSProperties
                  }
                />
              ))}
            </div>
            <figcaption className="mt-2 text-[14px]">
              Bookcloth: two 1px weaves and soft light, any colour
            </figcaption>
          </figure>
          <figure className="m-0">
            <div className="cloth grid h-[250px] place-items-center rounded-[12px]">
              <span className="gilt font-display text-[72px]">Gilt</span>
            </div>
            <figcaption className="mt-2 text-[14px]">
              Gilt follows your cursor across the page
            </figcaption>
          </figure>
          <figure className="m-0">
            <div className="relative h-[250px] overflow-hidden rounded-[12px] bg-gradient-to-b from-[#fbf5e9] to-[#e9dcc3]">
              <div className="skylight" />
              <p className="absolute bottom-4 left-4 font-display text-[28px] text-ink">
                The reading room
              </p>
            </div>
            <figcaption className="mt-2 text-[14px]">
              Skylight shafts drift slowly; nothing else moves
            </figcaption>
          </figure>
          <figure className="m-0">
            <div className="grid h-[250px] place-items-center rounded-[12px] bg-vellum-2">
              <RuledSlip
                pitch={24}
                ruleColor="rgba(44,74,122,.25)"
                className="w-[220px] border border-ink/15 bg-[#fffdf7] px-3.5 py-1.5 font-mono text-[13px] leading-6 text-ink shadow-[0_10px_18px_-10px_rgba(0,0,0,.4)]"
              >
                <div data-first className="font-semibold tracking-[.06em]">
                  DATE DUE
                </div>
                <div>
                  <span className="stamp text-[12px] leading-[18px]">
                    12 NOV
                  </span>
                </div>
                <div>
                  <span
                    className="stamp text-[12px] leading-[18px]"
                    style={{ "--stamp-rotate": "2deg" } as CSSProperties}
                  >
                    26 NOV
                  </span>
                </div>
                <div>
                  <span
                    className="stamp text-[12px] leading-[18px]"
                    style={{ "--stamp-rotate": "-2deg" } as CSSProperties}
                  >
                    10 DEC
                  </span>
                </div>
                <div>&nbsp;</div>
                <div>&nbsp;</div>
              </RuledSlip>
            </div>
            <figcaption className="mt-2 text-[14px]">
              Date-due slip: every stamp lands on a line
            </figcaption>
          </figure>
          <figure className="m-0">
            <div className="grid h-[250px] place-items-center rounded-[12px] bg-vellum-2">
              <RuledSlip
                pitch={22}
                ruleColor="rgba(44,74,122,.2)"
                head
                className="h-[150px] w-[250px] bg-[#fbf6e6] px-3.5 py-1.5 font-mono text-[12px] leading-[22px] text-ink shadow-[0_10px_18px_-10px_rgba(0,0,0,.4)]"
              >
                <div data-first className="flex justify-between">
                  <span>823.912</span>
                  <span>NAR</span>
                </div>
                <div>&nbsp;</div>
                <div>Narayan, R. K.</div>
                <div>The Guide.</div>
                <div>
                  <span className="check">Indic fiction</span>
                </div>
              </RuledSlip>
            </div>
            <figcaption className="mt-2 text-[14px]">
              Catalogue card: red head line, AI fields tagged check
            </figcaption>
          </figure>
          <figure className="m-0">
            <div className="flex h-[250px] flex-col justify-center gap-4 rounded-[12px] bg-sheet p-6">
              <span className="ai-mark self-start">
                AI · answers from the catalogue only
              </span>
              <span className="stamp self-start text-[16px]">
                HOLD PLACED · 09 DEC
              </span>
              <span className="inline-flex items-center gap-2 self-start rounded-[4px] border-[1.5px] border-on-shelf px-2.5 py-1 font-mono text-[13px] font-semibold text-on-shelf">
                <i className="size-2 rounded-full bg-current" /> 2 on shelf ·
                J-PB
              </span>
              <span className="inline-flex items-center gap-2 self-start rounded-[4px] border-[1.5px] border-waitlist px-2.5 py-1 font-mono text-[13px] font-semibold text-waitlist">
                <i className="size-2 rounded-full bg-current" /> 3 waiting · ~9
                days
              </span>
            </div>
            <figcaption className="mt-2 text-[14px]">
              AI mark, stamp and status: never colour alone
            </figcaption>
          </figure>
        </div>
      </Section>

      <Section
        id="shelf"
        label="the shelf"
        hindi="अलमारी"
        title="Books are objects, not posters"
      >
        <p className="mb-6 max-w-[66ch]">
          Every result is a spine: bookcloth colour, gilt bands, a call-number
          label and a status dot, named in words when you pull the book forward.
          Hover or tab to a book; scroll the page fast and the row leans like
          books on a moving trolley.
        </p>
        <ShelfDemo />
        <div className="mt-6 flex flex-wrap gap-2.5">
          <AvailabilityLabel availability="on-shelf">
            2 on shelf · J-PB
          </AvailabilityLabel>
          <AvailabilityLabel availability="waitlist">
            3 waiting · ~9 days
          </AvailabilityLabel>
          <AvailabilityLabel availability="overdue">
            overdue · due 10 Dec
          </AvailabilityLabel>
          <AvailabilityLabel availability="not-held">
            not held · suggest a purchase
          </AvailabilityLabel>
        </div>
      </Section>

      <Section
        id="slips"
        label="date slips"
        hindi="पर्ची"
        title="Every stamp lands on a line"
      >
        <p className="mb-6 max-w-[66ch]">
          Each loan carries a date-due slip. Renewing stamps a new date under
          the last one; the ruled grid follows the text at any size.
        </p>
        <DateSlipDemo />
      </Section>

      <Section
        id="ask"
        label="ask kosha"
        hindi="पूछिए"
        title="The AI proposes, you stamp"
      >
        <p className="mb-6 max-w-[66ch]">
          The librarian answers from the catalogue only, always marked as AI.
          Anything it suggests arrives as a hold slip that only you can stamp.
        </p>
        <div className="max-w-[620px]">
          <AskDemo />
        </div>
      </Section>

      <Section
        id="rooms"
        label="rooms"
        hindi="कक्ष"
        title="Every screen is a room of the library"
      >
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
          {ROOMS.map((r) => (
            <li
              key={r.id}
              className="overflow-hidden rounded-[10px] border border-line bg-sheet"
            >
              <div className="relative h-[66px]" style={{ background: r.bg }}>
                <i
                  className="absolute bottom-[9px] left-3 h-[44%] w-[46%] shadow-[0_8px_14px_-8px_rgba(0,0,0,.6)]"
                  style={{ background: r.paper }}
                />
                <i
                  className="absolute top-3 right-3 size-3.5 rounded-full"
                  style={{ background: r.accent }}
                />
              </div>
              <div className="px-2.5 py-1.5">
                <div className="text-[13px] font-medium text-ink">{r.name}</div>
                <div className="text-[12px]">{r.world}</div>
              </div>
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}

function Variant({
  caption,
  className,
  dark,
  children,
}: {
  caption: string;
  className: string;
  dark?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`relative grid min-h-[170px] place-items-center overflow-hidden rounded-[14px] p-5 ${className}`}
    >
      {children}
      <span
        className={`absolute bottom-2.5 left-3 font-mono text-[12px] ${dark ? "text-[#cfd8d3]" : "text-ink-2"}`}
      >
        {caption}
      </span>
    </div>
  );
}
