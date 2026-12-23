"use client";
import { useCallback, useState } from "react";

/** Rows kept ready above and below the screen, so a quick swipe does not run into blank space. */
const SPARE = 30;
/** The rows are swapped this many at a time, not on every scrolled pixel. */
const STEP = 10;

/**
 * Lets a list of any length scroll as one while only the rows near the screen are drawn.
 * The ref goes on the list, whose children must all have the same height. Space is left for the rest.
 */
export function useRowsInSight(count: number) {
  const [sight, setSight] = useState({ at: 0, size: SPARE, height: 0 });
  const ref = useCallback((list: HTMLUListElement) => {
    const page = list.closest("main")!;
    const look = () => {
      const height = list.firstElementChild?.getBoundingClientRect().height;
      if (!height) return;
      const above = (page.getBoundingClientRect().top - list.getBoundingClientRect().top) / height;
      const at = Math.max(0, Math.floor(above / STEP) * STEP - SPARE), size = Math.ceil(page.clientHeight / height) + 2 * SPARE + STEP;
      setSight((was) => (was.at === at && was.size === size && was.height === height ? was : { at, size, height }));
    };
    const resized = new ResizeObserver(look);
    resized.observe(page); resized.observe(list);
    page.addEventListener("scroll", look, { passive: true });
    return () => { resized.disconnect(); page.removeEventListener("scroll", look); };
  }, []);
  const first = Math.min(sight.at, Math.max(0, count - sight.size)), end = Math.min(count, first + sight.size);
  return { ref, first, end, space: { paddingTop: `calc(.35rem + ${first * sight.height}px)`, paddingBottom: `calc(.35rem + ${(count - end) * sight.height}px)` } };
}
