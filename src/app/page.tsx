import { Suspense } from "react";
import { App } from "../components/App.tsx";

export default function Page() {
  return <Suspense fallback={<p className="boot">Opening your deck…</p>}><App /></Suspense>;
}
