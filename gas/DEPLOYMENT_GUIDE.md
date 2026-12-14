# Boli — Easy 2-File Google Apps Script Setup

You only need **2 files** from `/gas/` to launch the entire app on Google Apps Script (`script.google.com`):
1. `/gas/Code.gs` — All backend logic (Google Sheets database, numbering, Drive PDFs, Email).
2. `/gas/Index.html` — The complete React web app UI in one file.

*(Optional: `/gas/appsscript.json` sets timezone to `Indian/Maldives`.)*

---

## Step-by-Step Setup (Takes ~2 Minutes)

1. **Open Apps Script**
   Go to [script.google.com](https://script.google.com) and click **New project**.

2. **Paste `Code.gs`**
   - You will see an open file named **`Code.gs`** containing `function myFunction() {}`.
   - Select everything inside it, delete it, and paste the full contents of **`/gas/Code.gs`**.
   - Press **Ctrl+S** (Windows) or **Cmd+S** (Mac) to save.

3. **Create & Paste `Index.html`**
   - On the left sidebar next to **Files**, click **+** → **HTML**.
   - Type **`Index`** (with a capital **`I`**, no `.html`) and press Enter.
   - Select everything inside `Index.html`, delete it, and paste the full contents of **`/gas/Index.html`**.
   - Press **Ctrl+S** (or **Cmd+S**) to save.

4. **Deploy as a Web App**
   - Top-right corner: click **Deploy → New deployment**.
   - Click the gear icon next to **Select type** → choose **Web app**.
   - Set **Execute as:** **`Me`**
   - Set **Who has access:** **`Anyone`**
   - Click **Deploy**.
   - Click **Authorize access** → choose your Google account → click **Advanced → Go to Untitled project (unsafe) → Allow**.
   - Copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`) and open it!

The first time you open the Web App URL, it automatically creates **Boli - Invoice & Estimate DB** in your Google Drive with all 11 sheets and default settings.

---

## Updating Later
- If you ever get **`Script function not found: doGet`**, make sure you pressed **Ctrl+S / Cmd+S** on `Code.gs` and then went to **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**.
- To rebuild `/gas/Index.html` after changing React source files in `src/`, run:
  ```bash
  npm run build:gas
  ```
