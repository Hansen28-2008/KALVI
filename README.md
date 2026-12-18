# KALVI (கல்வி): Complete Package

Bilingual (Tamil / English) learning website for the transgender community: courses, quizzes, certificates with the learner's name, career guidance, and an AI helper powered by **Google Gemini** with text and voice.

## Which folder do I use?
| Folder | Use it when | Needs |
|---|---|---|
| `1-hosted-online/` | You want to put it online for everyone or run with Node.js | Node.js 18+, free Gemini API key, host such as Render or Vercel. Has visitor rate limits and answer cache. Follow `1-hosted-online/README.md` |
| `2-local-no-node/` | You want everything working on your own computer without Node.js | VS Code + "Live Server" extension, free Gemini API key (prompted on first AI use). Follow `2-local-no-node/README.md` |
| `3-single-file-no-ai/` | You want to open it quickly with no setup at all | Any web browser. Skill quizzes, profile, progress, and certificates work completely offline. AI features are disabled |
| `database/` | You want the course and syllabus data as JSON | Readable reference. See `database/SCHEMA.md` |
| `docs/` | Requirements and design reference | Background specifications |

## Getting a Free Gemini API Key (No Credit Card Required)
1. Go to [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Sign in with your standard Google account.
3. Click **"Create API key"**.
4. Copy your key (starts with `AIzaSy...`).
5. Paste it:
   - In `1-hosted-online/.env` as `GEMINI_API_KEY=your_key_here` (for Node server), OR
   - Directly in the browser popup when prompted in `2-local-no-node/`.

## How the Website is Built
- **Zero Frontend Dependencies**: One clean page using HTML5, modern CSS, and vanilla JavaScript (no npm or heavy frameworks needed).
- **Course Content**: Complete syllabus and bilingual (Tamil/English) labels are embedded in `index.html` (reference in `database/`).
- **Privacy First**: Learner details, progress, and certificates are saved locally in the browser (`localStorage`). Nothing about learners is stored on any server.
- **AI Integration**: Powered by Google Gemini (`gemini-3.1-flash-lite` with automatic fallback to `gemini-2.0-flash-lite` or `gemini-1.5-flash`), with structured JSON generation and streaming response support.
- **Voice Features**:
  - Listening (Speech-to-Text): Uses the browser's native Speech Recognition API (Chrome, Edge, Safari) in Tamil (`ta-IN`) and English (`en-IN`).
  - Speaking (Text-to-Speech): Uses device SpeechSynthesis with automatic voice caching and language matching.

## Quick Start (Run Locally with Node.js)
```bash
cd 1-hosted-online
# Copy .env.example to .env and add your GEMINI_API_KEY
copy .env.example .env
# Start the server (Node 18+ required)
npm start
# Open http://localhost:3000 in your browser
```
