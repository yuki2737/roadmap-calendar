# roadmap-calendar (Mindmap Calendar)

## What this is
Self-use web app to manage “phases / habits / TODOs” with a calendar + roadmap UI.

## Run locally
```bash
npm run dev -- --port 5173
```
Then open `http://localhost:5173/`.

## Firebase setup (Firestore)
This app uses:
- Firebase Auth: Anonymous sign-in
- Firestore: `users/{uid}/items/{itemId}`

### 1) Create `.env.local`
Copy `.env.example` to `.env.local` and fill in the values from Firebase Console.

Required env vars:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

### 2) Firestore Security Rules
Use `firestore.rules.example` as a starting point.

Rule intent:
Only the signed-in anonymous user can read/write their own `users/{uid}/items/*`.

