import type { Metadata } from "next";
import { Dashboard } from "../../components/Dashboard.tsx";

export const metadata: Metadata = { title: "Network Deck server", robots: { index: false } };

export default function Page() { return <Dashboard />; }
