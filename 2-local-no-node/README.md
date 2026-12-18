# KALVI Without Node.js (VS Code + Live Server)

Run KALVI completely from your browser without installing Node.js or any backend servers!

## How to Run:
1. Open this folder in VS Code (`File` > `Open Folder...` > choose `2-local-no-node`).
2. Install the **Live Server** extension (by Ritwick Dey) from the VS Code Extensions tab (`Ctrl+Shift+X`).
3. Right-click `index.html` and choose **"Open with Live Server"**.
4. Chrome or Edge will open the website.
5. The first time you use any AI feature (AI Helper, generating lessons, or career advice), a friendly popup will ask for your **Google Gemini API Key**.
   - Get your free key at [Google AI Studio](https://aistudio.google.com/app/apikey) (free, no credit card required).
   - Paste it once. It is saved securely inside your browser's local storage and communicated directly to Google's official Gemini endpoint.
6. You can change or update your Gemini API key at any time by going to **Profile** > **Details** and clicking **"🔑 Change Gemini API Key"**.

> **Important**: Do not double-click `index.html` as a `file:///` URL because browsers block microphone access and CORS requests on file protocols. Always use Live Server or a local HTTP server.
