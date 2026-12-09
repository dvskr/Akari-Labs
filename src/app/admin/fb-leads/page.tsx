import type { Metadata } from "next";
import FbLeadsDashboard from "./FbLeadsDashboard";
import "./admin.css";

export const metadata: Metadata = {
  title: "FB Group Leads Master Table · Akari Labs",
  description: "Internal master leads table across all 7 Akari Labs job boards.",
  robots: { index: false, follow: false },
};

export default function FbLeadsAdminPage() {
  return <FbLeadsDashboard />;
}
