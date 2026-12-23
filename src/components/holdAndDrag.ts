"use client";
import { useCallback, useLayoutEffect, useRef } from "react";

/** How long a finger rests on a row before selecting starts, in milliseconds. */
const HOLD = 450;
/** A finger that moves further than this first is scrolling, in pixels. */
const STILL = 10;
/** Closer than this to the top or bottom of the visible list, in pixels, the list scrolls by itself. */
const EDGE = 48;
/** Pixels per millisecond, reached when the finger is most of the way to the end of the screen. */
const FASTEST = 1.5;

type Handlers = { hold: (row: number) => void; reach: (row: number) => void };

/**
 * Hold a row to select it, then drag without lifting to select more, as in a phone's photo gallery.
 * Returns the ref for the list. Rows are its children, in order, each with a .row-main.
 * A list that draws only part of its rows says in data-first which one its first child is.
 */
export function useHoldAndDrag(handlers: Handlers) {
  const latest = useRef(handlers);
  useLayoutEffect(() => { latest.current = handlers; });

  return useCallback((list: HTMLUListElement) => {
    const page = list.closest("main")!;
    let timer: ReturnType<typeof setTimeout> | undefined, frame = 0, before = 0, rest = 0;
    let finger = { x: 0, y: 0 }, start = finger, first: Element | null = null, last = -1;
    let held = false, dragging = false, settled = true, touched: EventTarget | null = null;
    /** Starts the hold that is waiting for its time to pass. Null when none is. */
    let begin: (() => void) | null = null, downAt = 0;
    const giveUp = () => { clearTimeout(timer); begin = null; };

    /** The part of the list that can be seen: the pinned header covers the start of it and the action bar the end. */
    function view() {
      const box = page.getBoundingClientRect(), bar = page.querySelector(".bulk")?.getBoundingClientRect(), head = page.querySelector(".pinned")?.getBoundingClientRect();
      return { top: Math.max(box.top, head?.bottom ?? 0), bottom: Math.min(box.bottom, bar?.top ?? Infinity) };
    }
    const skipped = () => Number(list.dataset.first ?? 0);
    function rowAt(y: number) {
      let a = 0, b = list.children.length - 1;
      while (a < b) { const middle = (a + b) >> 1; if (list.children[middle]!.getBoundingClientRect().bottom > y) b = middle; else a = middle + 1; }
      return a + skipped();
    }
    /** Scrolls by whole screen pixels and keeps the remainder, so slow scrolling does not stall. */
    function glide(by: number) {
      rest += by;
      const step = Math.trunc(rest * devicePixelRatio) / devicePixelRatio, was = page.scrollTop;
      rest -= step;
      if (step) page.scrollTop = was + step;
      return page.scrollTop !== was;
    }
    function reach({ top, bottom }: { top: number; bottom: number }) {
      const row = rowAt(Math.min(Math.max(finger.y, top + 1), bottom - 1));
      if (row !== last) latest.current.reach(last = row);
    }
    /** Runs once a frame while the finger is down, also when it rests at the edge and only the list moves. */
    function follow(now: number) {
      if (!held && settled) return;
      frame = requestAnimationFrame(follow);
      const passed = Math.min(now - before, 50), seen = view();
      before = now;
      if (!settled) {
        // The action bar has just appeared, maybe over the held row. Bring that row back into sight first.
        if (!page.querySelector(".bulk")) return;
        const covered = first!.getBoundingClientRect().bottom + 8 - seen.bottom;
        if (covered > 0 && glide(Math.max(1, covered * (1 - Math.exp(-passed / 50))))) return;
        settled = true;
      }
      if (!held || !dragging) return;
      reach(seen);
      // Counted from where the hold began, so that holding a row near the edge does not set the list off.
      const low = Math.max(seen.bottom - EDGE, start.y), high = Math.min(seen.top + EDGE, start.y);
      const speed = (past: number, room: number) => Math.min(1, past / Math.max(EDGE * .75, room * .75)) ** 2 * FASTEST;
      if (finger.y > low) glide(speed(finger.y - low, innerHeight - low) * passed);
      else if (finger.y < high) glide(-speed(high - finger.y, high) * passed);
    }

    function release() {
      touched?.removeEventListener("touchmove", onMove as EventListener);
      touched?.removeEventListener("touchend", onEnd as EventListener); touched?.removeEventListener("touchcancel", onEnd as EventListener);
      touched = null;
    }
    function onStart(e: TouchEvent) {
      giveUp();
      if (held) return;
      release();
      settled = true;
      const row = (e.target as Element).closest(".row-main")?.parentElement;
      if (!row || e.touches.length > 1) return;
      start = finger = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
      // A long drag takes the touched row out of the page. Its touch events then no longer reach the list, only the row itself.
      touched = e.target!;
      touched.addEventListener("touchmove", onMove as EventListener, { passive: false });
      touched.addEventListener("touchend", onEnd as EventListener); touched.addEventListener("touchcancel", onEnd as EventListener);
      downAt = e.timeStamp;
      begin = () => {
        giveUp();
        const child = [...list.children].indexOf(row), index = child + skipped();
        if (child < 0) return;
        held = true; dragging = settled = false; first = row; last = index; rest = 0; before = performance.now();
        navigator.vibrate?.(15);
        latest.current.hold(index);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(follow);
      };
      timer = setTimeout(begin, HOLD);
    }
    function onMove(e: TouchEvent) {
      finger = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
      const moved = Math.hypot(finger.x - start.x, finger.y - start.y) > STILL;
      if (!held) { if (moved) giveUp(); return; }
      // From here the finger selects. Without this the browser would scroll the page with it.
      if (e.cancelable) e.preventDefault();
      dragging ||= moved;
    }
    function onEnd(e: TouchEvent) {
      // While the page is busy, touches reach it late and all at once. What counts is how long the finger was down, not when the page heard of it.
      if (e.type === "touchend" && e.timeStamp - downAt >= HOLD) begin?.();
      giveUp();
      release();
      if (!held) return;
      // Lifting the finger after a hold is not a tap.
      if (e.cancelable) e.preventDefault();
      if (dragging && settled) reach(view());
      held = false;
    }
    const onScroll = () => { if (!held) giveUp(); };
    const onMenu = (e: Event) => { if ((e as PointerEvent).pointerType !== "mouse" && (e.target as Element).closest(".row-main")) e.preventDefault(); };

    // Added by hand because React listens to touchmove in a way that cannot stop the page from scrolling.
    list.addEventListener("touchstart", onStart, { passive: true });
    list.addEventListener("touchmove", onMove, { passive: false });
    list.addEventListener("touchend", onEnd);
    list.addEventListener("touchcancel", onEnd);
    list.addEventListener("contextmenu", onMenu);
    page.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      giveUp(); cancelAnimationFrame(frame); release();
      list.removeEventListener("touchstart", onStart); list.removeEventListener("touchmove", onMove);
      list.removeEventListener("touchend", onEnd); list.removeEventListener("touchcancel", onEnd);
      list.removeEventListener("contextmenu", onMenu); page.removeEventListener("scroll", onScroll);
    };
  }, []);
}
