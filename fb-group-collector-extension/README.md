# Akari Labs — FB Group Leads Collector (Chrome MV3 Extension)

Collects Facebook Group membership question answers across all **7 Akari Labs job boards** (`PMHNP Hiring`, `NP Hiring`, `ABA Jobs Hub`, `CRNA Jobs Hub`, `PA Jobs Hub`, `SLP Jobs Hub`, and `Therapist Jobs Hub`) into the central Supabase Master Table hosted in `Akari-Labs` (`akarilabs.net`).

## Features
- **Auto-capture on Approve & Approve All:** Intercepts clicks in the capture phase before Facebook removes the member request card, saving the full Q&A + structured fields automatically.
- **Manual Scan & Auto-Scroll:** Shadow-DOM floating bar on Facebook Group Member Requests pages to scan all visible requests or auto-scroll through long queues.
- **Per-Group Question Mapping:** Map each group's unique questions to exact master-table columns (`newsletter_email`, `phone`, `location`, `member_type`, `job_seeker_category`, `employer_category`, `employer_email`, `employer_company`, etc.) directly on Facebook or in `/admin/fb-leads`.
- **Offline-First Queue:** Captured leads persist in `chrome.storage.local` and auto-retry every 2 minutes if the backend is offline or unconfigured, with local CSV export as a failsafe.

## Build & Load in Chrome

```bash
npm install
npm run build
```

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select `Akari-Labs/fb-group-collector-extension/dist`.
4. Click the extension icon → **Settings**:
   - **Backend URL:** `https://akarilabs.net` (or `http://localhost:3000` for local testing)
   - **Admin API Secret:** your `FB_LEADS_ADMIN_SECRET`
   - Click **Save & Test Connection**.
5. Open any Facebook Group → **Member requests** page and start collecting!
