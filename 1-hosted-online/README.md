# KALVI: Host Online for Everyone (Render / Cloud / Local Node)

## Quick Local Run
1. Copy `.env.example` to `.env`:
   ```bash
   copy .env.example .env
   ```
2. Open `.env` and add your Gemini API key:
   ```env
   GEMINI_API_KEY=AIzaSy...
   ```
   Get a free key at [Google AI Studio](https://aistudio.google.com/app/apikey).
3. Start the server:
   ```bash
   npm start
   ```
4. Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Deploy Online with Render

### A. Put the code on GitHub
1. Create a free account at [https://github.com](https://github.com) and click **New repository** (e.g. `kalvi`).
2. Upload the files from this folder (`server.js`, `package.json`, `render.yaml`, `README.md`, and the `public` folder).
   > **Note:** Do NOT upload your `.env` file to GitHub!

### B. Publish with Render
1. Create a free account at [https://render.com](https://render.com) and connect your GitHub account.
2. Click **New +** > **Blueprint** > select your `kalvi` repository > click **Apply**.
   *(Alternatively: New + > Web Service > Runtime: Node, Build command empty, Start command: `node server.js`)*.
3. In Environment Variables, set:
   - **`GEMINI_API_KEY`**: Paste your Google Gemini API key from [Google AI Studio](https://aistudio.google.com/app/apikey).
4. Wait for the status to show **"Live"**. Render provides your public URL (e.g., `https://kalvi-xxxx.onrender.com`). Share that address with learners!

### C. Rate Limits and Cache Protection
- The server has built-in protections:
  - **`LIMIT_PER_MIN`**: Max AI requests per visitor per minute (default: 15).
  - **`LIMIT_PER_DAY`**: Max AI requests per visitor per day (default: 150).
  - **`DAILY_CAP`**: Daily maximum AI requests across all visitors (default: 4000).
- **Shared Answer Cache**: Standard lessons and chapter syllabus requests are cached on the server in SHA-256 hash memory for 7 days. If 100 students study the same lesson, only 1 AI call is made!

### D. Verify Deployment
- Visit `https://YOUR-RENDER-URL/healthz`. It will return:
  ```json
  {"ok":true,"provider":"gemini","model":"gemini-3.1-flash-lite"}
  ```
