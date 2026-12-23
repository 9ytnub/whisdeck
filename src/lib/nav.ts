"use client";
import { useSearchParams } from "next/navigation";
import type { ChannelId } from "./deck.ts";

export const VIEWS = ["today", "people", "sort", "network", "ask", "settings"] as const;
export type View = (typeof VIEWS)[number];
/** id is a contact id, or "new" for the add form. log opens the conversation box on that channel. */
type Place = { view: View; id?: string | null; log?: ChannelId };

const url = ({ view, id, log }: Place) => `?${new URLSearchParams({ view, ...(id ? { id } : {}), ...(log ? { log } : {}) })}`;

export function useNav() {
  const params = useSearchParams();
  const view = VIEWS.find((v) => v === params.get("view")) ?? "today";
  const id = params.get("id");
  return {
    view, id, log: params.get("log") as ChannelId | null,
    show: (to: View) => window.history.pushState(null, "", url({ view: to })),
    openCard(cardId: string, log?: ChannelId) {
      const to = url({ view, id: cardId, log });
      // Moving from card to card replaces, so Back always returns to the list.
      if (id) window.history.replaceState({ fromList: window.history.state?.fromList }, "", to);
      else window.history.pushState({ fromList: true }, "", to);
    },
    closeCard() {
      if (window.history.state?.fromList) window.history.back();
      else window.history.replaceState(null, "", url({ view }));
    },
  };
}
export type Nav = ReturnType<typeof useNav>;
