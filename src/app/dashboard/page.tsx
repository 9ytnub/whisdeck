import type { Metadata } from "next";
import { Dashboard } from "../../components/Dashboard.tsx";

export const metadata: Metadata = { title: "Whisdeck server", robots: { index: false } };

export default function Page() { return <Dashboard />; }
