"use client";

import { useRouter } from "next/navigation";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { bookHref } from "@/components/book/href";
import { MOTION } from "@/design/motion";
import { askItem, matchRooms, type PaletteItem, step } from "./palette";

type Edition = {
  id: string;
  workId: string;
  title: string;
  authorLine: string;
  availability: { available: number; copies: number };
};

/**
 * The command drawer (DESIGN.md §6): ⌘K or Ctrl+K in any room. Type to jump to a room, open a book or
 * take the words to the enquiry desk. A native modal dialog, so focus stays in and Esc closes it.
 */
export function CommandPalette({ staff = false }: { staff?: boolean }) {
  const router = useRouter();
  const opener = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const uid = useId();
  const [query, setQuery] = useState("");
  const [books, setBooks] = useState<PaletteItem[]>([]);
  const [at, setAt] = useState(0);

  useEffect(() => {
    const el = dialog.current;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey)) return;
      if (e.altKey || e.shiftKey) return;
      e.preventDefault();
      // A book open over the room makes the room inert, and this drawer with it.
      if (opener.current?.closest("[inert]")) return;
      if (el?.open) el.close();
      else el?.showModal();
    };
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
      // Next keeps the room we leave in the page, hidden: its drawer must not stay open there.
      el?.close();
    };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setBooks([]);
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/v1/search?${new URLSearchParams({ q, limit: "5" })}`,
          { signal: abort.signal },
        );
        if (!res.ok) return;
        const { items } = (await res.json()) as { items: Edition[] };
        setBooks(
          items.map((e) => ({
            id: e.id,
            group: "Books",
            label: e.title,
            detail: `${e.authorLine} · ${
              e.availability.available > 0 ? "on shelf" : "all out"
            }`,
            href: bookHref(e.workId),
          })),
        );
      } catch {
        // Offline or superseded: rooms and the enquiry desk still work.
      }
    }, MOTION.enquiry.searchDebounce);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query]);

  const items = [...matchRooms(query, staff), ...books, ...askItem(query)];
  const active = Math.min(at, items.length - 1);

  function go(item: PaletteItem | undefined) {
    if (!item) return;
    dialog.current?.close();
    router.push(item.href);
  }

  function move(to: number) {
    setAt(to);
    list.current
      ?.querySelectorAll('[role="option"]')
      [to]?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(step(active, e.key === "ArrowDown" ? 1 : -1, items.length));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      go(items[active]);
    }
  }

  return (
    <>
      <button
        ref={opener}
        type="button"
        className="palette-open"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={() => dialog.current?.showModal()}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.5" />
          <path d="m13 13 4.5 4.5" />
        </svg>
        <span className="sr-only">Find a room or a book</span>
        <kbd>Ctrl K</kbd>
      </button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the click only dismisses; Esc does the same. */}
      <dialog
        ref={dialog}
        className="palette"
        aria-label="Find a room or a book"
        onClose={() => {
          setQuery("");
          setAt(0);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="palette-drawer">
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls={`${uid}-list`}
            aria-activedescendant={active >= 0 ? `${uid}-${active}` : undefined}
            aria-label="A room, a title or an author"
            autoComplete="off"
            placeholder="A room, a title or an author"
            maxLength={200}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAt(0);
            }}
            onKeyDown={onKeyDown}
          />
          <div
            ref={list}
            id={`${uid}-list`}
            role="listbox"
            aria-label="Results"
            className="palette-list"
          >
            {items.map((item, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: arrows and Enter work from the input.
              <div
                key={`${item.group}-${item.id}`}
                id={`${uid}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === active}
                className="palette-card"
                data-book={item.group === "Books" || undefined}
                data-first={item.group !== items[i - 1]?.group || undefined}
                onClick={() => go(item)}
                onPointerMove={() => setAt(i)}
              >
                <span className="palette-label">{item.label}</span>
                <span className="palette-detail">
                  {item.detail ?? item.group}
                </span>
              </div>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
