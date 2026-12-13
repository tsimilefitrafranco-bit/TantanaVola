# TantanaVola — Torolalana Fametrahana sy Maritrano (Deployment, Onboarding & Architecture)

## 1. Architecture Overview (Client-Owned Decentralized PWA)

- **Centralized PWA Frontend**: Static React + TypeScript + Vite + Tailwind CSS PWA (`dist/`) hosted centrally (GitHub Pages, Netlify, Cloudflare Pages, or Cloud Run).
- **Per-Customer Google Sheets Database**: Each customer owns an independent Google Sheets workbook in their own Google Drive with 12 standardized worksheets (`Mombamomba`, `Kaonty`, `VolaMiditra`, `VolaMivoaka`, `VolaHoraisina`, `Trosa`, `Famerenana`, `Tahiry`, `Tanjona`, `Fampahatsiahivana`, `Tantara`, `Fiarovana`).
- **Per-Customer Google Apps Script Backend**: Each customer deploys `apps-script/Code.gs` under their own Google account as a Web App API.
- **Offline-First Persistence**: All transactions write immediately to isolated IndexedDB (`TantanaVolaDB`, keyed per `customerId`) and queue idempotent sync operations (`opId`) for automatic batch sync when online.

---

## 2. Development & Build Commands

```bash
# Install dependencies
npm install

# Generate PWA PNG icons
node scripts/generate-icons.mjs

# Run unit tests (financial formulas, security, isolation, sync)
npx --yes tsx --test src/lib/finance.test.ts

# Typecheck & build production static PWA bundle
npm run lint
npm run build

# Start development server on port 3000
npm run dev
```

---

## 3. Centralized Hosting Deployment (GitHub Pages / Netlify)

1. Run `npm run build` to produce `dist/`.
2. **Netlify**: Drag-and-drop `dist/` or connect repo with build command `npm run build` and publish directory `dist`.
3. **GitHub Pages**: Publish `dist/` to `gh-pages` branch.
4. When you release a new version of the frontend, all connected customers automatically receive a prompt inside the app to activate the updated Service Worker without touching their IndexedDB customer config or Google Sheets financial data.

---

## 4. Customer Installation & Onboarding Procedure

### A. Customer Self-Installation
1. Open Google Drive and create a new Google Sheet (or let `Code.gs` create one automatically).
2. Open **Extensions -> Apps Script** (or go to `script.google.com` -> New Project).
3. Replace the default code with the contents of `apps-script/Code.gs` (also copyable/downloadable inside the app under **Fandrindrana -> Fanomanana Google Sheets**).
4. Click **Deploy -> New deployment -> Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone** (requests are strictly authenticated inside `Code.gs` using `customerId`, salted SHA-256 PIN hash, rate limiting, and time-limited session tokens).
5. Copy the Web App URL (`https://script.google.com/macros/s/.../exec`).
6. Open the centralized TantanaVola PWA -> **Fandrindrana** -> enter Customer ID, Name, Web App URL, and set a 4–8 digit PIN -> click **Amboary ny tahiry Google Sheets**.
7. Generate and save the personal access link (`?c=...`) or QR code. (Note: personal links contain ONLY the non-secret endpoint and Customer ID—never the PIN.)

### B. Developer-Assisted Installation (For Customers Without a Computer)
1. With explicit customer authorization on their Google account, create the customer's spreadsheet and deploy `apps-script/Code.gs`.
2. Initialize the database via the onboarding wizard with a temporary PIN or let the customer set their PIN directly.
3. Share the customer's personal URL / QR code and walk them through installing the PWA onto their phone's Home Screen.

### C. Portability & Recovery
- The customer owns 100% of their Google Sheet in Google Drive and can inspect, back up, or export CSV/PDF anytime.
- To move devices, scan the personal QR code or open the personal link `?c=...`, enter the PIN, and pull all records from Google Sheets (`Hisintona angona`).
