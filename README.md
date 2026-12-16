# Husvenn

En mobilvennlig husarbeid-app for familier. Frontend og Firebase-backend ligger i hver sin mappe (`frontend/` og `backend/`). Appen kan installeres på iPhone/iPad fra Safari og krever Google-innlogging og backend.

## Funksjoner

- Barn registrerer oppgaver og ser opptjening for gjeldende periode.
- Foreldre legger til barn og oppgaver, velger frist, belønning og gjentakelse (ukentlig, annenhver uke eller hver fjerde uke), ser aktivitet, markerer utbetaling og starter ny periode.
- Repeterende oppgaver får en fristdag; foreldrene kan velge om barnet bare kan registrere oppgaven på selve fristdagen.
- Basisoppgaver kan sjekkes av daglig. Foreldre ser grønn status når alle dagens basisoppgaver er fullført, og kan fjerne en oppgave for én dag eller alle dager.
- Tre fargetemaer, store berøringsmål og responsivt grensesnitt.
- Innlogging med Google/Firebase gir familiespesifikk skylagring. Nye oppgaver kan få AI-genererte illustrasjoner via Vertex AI Imagen.
- Firebase Hosting, Firestore, Storage og Cloud Functions-oppsett finnes i repoet. GitHub Actions bygger frontend og backend ved push og pull request.

## Lokal utvikling

Krev Node.js 22 eller nyere.

```sh
npm ci
npm run dev --workspace frontend
```

Konfigurer Firebase-variablene i `frontend/.env.local` før du åpner adressen Vite viser, vanligvis `http://localhost:5173`. Lokalt domene må være tillatt i Firebase Authentication og backendens `ALLOWED_ORIGINS`. Appen har ingen demomodus. Bygg begge deler med `npm run build`.

## Kom i gang med familien

1. Åpne `https://husvenn-d4276.web.app` og velg **Logg inn med Google**. Logg inn med foreldrekontoen du vil bruke. Første innlogging oppretter Firebase-brukeren automatisk; det trengs ingen manuell brukeropprettelse.
2. I **Forelder**-visningen velger du **Legg til barn**, skriver inn navnet og bekrefter. Gjenta for hvert barn.
3. Velg **Barn** for å bytte til barnevisningen. På andre enheter må du logge inn med samme foreldrekonto for å se samme familie.

Barna er profiler, ikke egne innlogginger. Alle som bruker den innloggede kontoen kan bytte til foreldrevisningen og endre data. Hver Google-konto har sin egen familie; det finnes foreløpig ingen delt familie mellom separate foreldrekontoer. Tidligere lokale demodata importeres ikke automatisk.

## Firebase og Cloud Functions

Produksjonsoppsettet for `husvenn-d4276`, inkludert konsollsjekkliste,
tilgangsroller, deploy og kostnadsvarsler, er dokumentert i
[gcp-and-firebase.md](gcp-and-firebase.md). Vertex AI er valgfritt og er ikke
aktivert i det nåværende produksjonsoppsettet. Etter engangsoppsett av GitHub
Workload Identity Federation og `VITE_FIREBASE_API_KEY`-repository-variabel
beskrevet der, deployer en vellykket push til `main` Hosting, Cloud Functions
og Firestore-/Storage-reglene automatisk.

1. Opprett et Firebase-prosjekt på [Firebase Console](https://console.firebase.google.com/), velg en europeisk region, og oppgrader til Blaze-planen. Cloud Functions og Vertex AI krever fakturering.
2. Installer Firebase CLI og logg inn: `npm install -g firebase-tools && firebase login`.
3. Kopier `.firebaserc.example` til `.firebaserc` og sett prosjekt-ID. Opprett en web-app i Firebase Console; aktiver Google som innloggingsleverandør og legg til appens domene under **Authentication → Settings → Authorized domains**.
4. Aktiver Cloud Firestore og Cloud Storage. Firebase Admin SDK skriver data via funksjonen; `backend/firestore.rules` og `backend/storage.rules` blokkerer direkte klienttilgang. Deploy begge regelsettene.
5. Kopier `frontend/.env.example` til `frontend/.env.local`, og fyll inn API-nøkkel, Auth-domene, prosjekt-ID, app-ID og Functions-URL. Frontendens `VITE_API_URL` skal ende på `/api`-funksjonens URL, for eksempel `https://europe-west1-PROSJEKT.cloudfunctions.net/api`.
6. Kopier `backend/functions/.env.example` til `backend/functions/.env`. Sett `ALLOWED_ORIGINS` til kommaseparerte, eksakte nettadresser for lokal utvikling og produksjonsdomenet. Sett `VERTEX_AI_LOCATION` til en region som støtter Imagen.
7. Aktiver **Vertex AI API** hvis AI-bilder skal brukes. Opprett en egen runtime-servicekonto for funksjonen, gi den bare nødvendige roller for Firestore, Firebase Authentication, Storage og eventuelt Vertex AI, og sett `FUNCTIONS_SERVICE_ACCOUNT` og `HUSVENN_STORAGE_BUCKET` i `backend/functions/.env`. Bruk bucket-navnet som vises i Firebase Console. Ikke bruk service account-nøkler. Bildemodellen bruker betalt Vertex AI; hver opprettet oppgave ber om én illustrasjon.
8. Bygg og deploy backend og regelsett med `npm run deploy --workspace backend/functions`. Fra repo-roten deployes frontend med `npm run build --workspace frontend && firebase deploy --only hosting`.
9. Kopier Hosting-domenet inn i `ALLOWED_ORIGINS` og Auth **Authorized domains**, og bygg/deploy backend på nytt etter endring. Konfigurer frontendens `VITE_API_URL` til den deployede `api`-funksjonen; bygg frontend på nytt etter miljøendringer.

Backend-API-et verifiserer Firebase ID-token på state- og bildekall og avviser kontoer med `role: child`; foreldre-API-et er derfor bare tilgjengelig for foreldrekontoen. Familie-state lagres i `families/{firebaseUid}`. Barnemodus i appen er en visning, ikke en separat sikkerhetsgrense eller egen barneinnlogging. Fullføringsbilder lagres privat og leveres bare via autentisert API. `/api/health` er en enkel helsesjekk. Emulatorer kan startes fra backend-katalogen med `npm run serve --workspace backend/functions` etter lokal Firebase-konfigurasjon.


## Installer på iPhone eller iPad

Åpne den deployede HTTPS-adressen i Safari, trykk **Del → Legg til på Hjem-skjerm**. PWA-manifestet åpner Husvenn i app-lignende visning. AI-bilder og skylagring krever nettforbindelse.

## AI-bilder

Backend ber Vertex AI Imagen om en enkel, kvadratisk illustrasjon uten tekst, lagrer bildet i Firebase Storage og legger en nedlastingslenke på oppgaven. Oppgaven lagres selv om bildegenerering feiler; feilen vises i appen. Bruk en Vertex AI-region og modell som er tilgjengelig for Google Cloud-prosjektet. AI-genererte illustrasjoner bruker bearer-lenker, så ikke legg personopplysninger i oppgavetittel eller beskrivelse; teksten sendes også til Vertex AI.
