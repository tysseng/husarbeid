# Husvenn

En mobilvennlig husarbeid-app for familier. Frontend og Firebase-backend ligger i hver sin mappe (`frontend/` og `backend/`). Appen kan installeres på iPhone/iPad fra Safari og fungerer i demomodus uten backend.

## Funksjoner

- Barn registrerer oppgaver og ser opptjening for gjeldende periode.
- Foreldre legger til barn og oppgaver, velger frist, belønning og gjentakelse (ukentlig, annenhver uke eller hver fjerde uke), ser aktivitet, markerer utbetaling og starter ny periode.
- Repeterende oppgaver får en fristdag; foreldrene kan velge om barnet bare kan registrere oppgaven på selve fristdagen.
- Basisoppgaver kan sjekkes av daglig. Foreldre ser grønn status når alle dagens basisoppgaver er fullført, og kan fjerne en oppgave for én dag eller alle dager.
- Tre fargetemaer, store berøringsmål og responsivt grensesnitt.
- Demomodus med eksempelbarn og oppgaver; rolle velges i toppmenyen. Data lagres lokalt i nettleseren.
- Innlogging med Google/Firebase aktiverer familiespesifikk skylagring. Nye oppgaver får AI-genererte illustrasjoner via Vertex AI Imagen.
- Firebase Hosting, Firestore og Cloud Functions-oppsett finnes i repoet. GitHub Actions bygger frontend og backend ved push og pull request.

## Lokal utvikling

Krev Node.js 22 eller nyere.

```sh
npm ci
npm run dev --workspace frontend
```

Åpne adressen Vite viser, vanligvis `http://localhost:5173`. Uten Firebase-miljøvariabler kjører appen som lokal demo. Bygg begge deler med `npm run build`.

## Firebase og Cloud Functions

1. Opprett et Firebase-prosjekt på [Firebase Console](https://console.firebase.google.com/), velg en europeisk region, og oppgrader til Blaze-planen. Cloud Functions og Vertex AI krever fakturering.
2. Installer Firebase CLI og logg inn: `npm install -g firebase-tools && firebase login`.
3. Kopier `.firebaserc.example` til `.firebaserc` og sett prosjekt-ID. Opprett en web-app i Firebase Console; aktiver Google som innloggingsleverandør og legg til appens domene under **Authentication → Settings → Authorized domains**.
4. Aktiver Cloud Firestore og Cloud Storage. Firebase Admin SDK skriver data via funksjonen; `backend/firestore.rules` blokkerer direkte klienttilgang til familieregisteret.
5. Kopier `frontend/.env.example` til `frontend/.env.local`, og fyll inn API-nøkkel, Auth-domene, prosjekt-ID, app-ID og Functions-URL. Frontendens `VITE_API_URL` skal ende på `/api`-funksjonens URL, for eksempel `https://europe-west1-PROSJEKT.cloudfunctions.net/api`.
6. Kopier `backend/functions/.env.example` til `backend/functions/.env`. Sett `ALLOWED_ORIGINS` til kommaseparerte, eksakte nettadresser for lokal utvikling og produksjonsdomenet. Sett `VERTEX_AI_LOCATION` til en region som støtter Imagen.
7. Aktiver **Vertex AI API** og sørg for at Cloud Functions sin runtime-servicekonto har **Vertex AI User** og **Storage Object Admin**. Bildemodellen bruker betalt Vertex AI; hver opprettet oppgave i innlogget modus ber om én illustrasjon. Demoen bruker emoji-illustrasjoner og kaller ikke bildegenerering.
8. Bygg og deploy backend med `npm run deploy --workspace backend/functions`. Fra repo-roten deployes frontend med `npm run build --workspace frontend && firebase deploy --only hosting`. Deploy Firestore-reglene med `firebase deploy --only firestore:rules --config backend/firebase.json`.
9. Kopier Hosting-domenet inn i `ALLOWED_ORIGINS` og Auth **Authorized domains**, og bygg/deploy backend på nytt etter endring. Konfigurer frontendens `VITE_API_URL` til den deployede `api`-funksjonen; bygg frontend på nytt etter miljøendringer.

Backend-API-et verifiserer Firebase ID-token på alle state- og bildekall. Familie-state lagres i `families/{firebaseUid}`; en innlogget konto får kun tilgang til sitt eget dokument. `/api/health` er en enkel helsesjekk. Emulatorer kan startes fra backend-katalogen med `npm run serve --workspace backend/functions` etter lokal Firebase-konfigurasjon.

## Installer på iPhone eller iPad

Åpne den deployede HTTPS-adressen i Safari, trykk **Del → Legg til på Hjem-skjerm**. PWA-manifestet åpner Husvenn i app-lignende visning. AI-bilder og skylagring krever nettforbindelse.

## AI-bilder

Backend ber Vertex AI Imagen om en enkel, kvadratisk illustrasjon uten tekst, lagrer bildet i Firebase Storage og legger en nedlastingslenke på oppgaven. Oppgaven lagres selv om bildegenerering feiler; feilen vises i appen. Bruk en Vertex AI-region og modell som er tilgjengelig for Google Cloud-prosjektet.
