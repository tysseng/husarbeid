# Husvenn

En mobilvennlig husarbeid-app for familier. Frontend og Firebase-backend ligger i hver sin mappe (`frontend/` og `backend/`). Appen kan installeres på iPhone/iPad fra Safari og krever Firebase-innlogging og backend.

Appen ligger på [husvenn-d4276.web.app](https://husvenn-d4276.web.app/).
[GitHub Pages](https://tysseng.github.io/husvenn/) videresender dit.

## Funksjoner

- Barn registrerer oppgaver og ser opptjening for gjeldende periode.
- Foreldre legger til barn og oppgaver, velger frist, belønning og gjentakelse (daglig, ukentlig, annenhver uke eller hver fjerde uke), ser aktivitet, markerer utbetaling og starter ny periode.
- Når oppgaver markeres som utbetalt, får barnet en melding i appen som blir stående til den lukkes. Barnet kan også slå på pushvarsler på hver enhet med **Varsler**. Push krever støtte i nettleseren, tillatelse og Firebase-oppsettet nedenfor; meldingen i appen fungerer uavhengig av push.
- Oppgaver kan begrenses til bestemte ukedager. Ukentlig repeterende oppgaver får også en fristdag; foreldrene kan velge om barnet bare kan registrere oppgaven på selve fristdagen. Daglige oppgaver har en ny periode hver kalenderdag, også når de bare er tilgjengelige enkelte ukedager.
- Basisoppgaver kan sjekkes av daglig. Foreldre ser grønn status når alle dagens basisoppgaver er fullført, og kan fjerne en oppgave for én dag eller alle dager.
- Tre fargetemaer, store berøringsmål og responsivt grensesnitt.
- Foreldre logger inn med Google, og hvert barn har en egen e-post-/passordkonto. Barnas lokale Firebase-økt bruker refresh tokens og varer til en forelder logger dem ut fra foreldrevisningen.
- Innlogging med Firebase gir familiespesifikk skylagring. Oppgaver kan få AI-genererte illustrasjoner via Gemini på Vertex AI.
- Familievisningene henter oppdaterte oppgaver, godkjenninger og saldo hvert 60. sekund mens appen er synlig, når appen får fokus igjen og når nettforbindelsen kommer tilbake. Lokale endringer lagres etter 500 ms; bakgrunnsoppdateringer venter til endringene er lagret.
- Appen henter appfilene uten hurtigbuffer ved hver oppstart og laster hele appen på nytt etter minst 15 minutter i bakgrunnen eller når nettleseren gjenoppretter en gammel side. Automatisk omlasting venter på nettforbindelse og at lokale endringer er lagret.
- Firebase Hosting, Firestore, Storage og Cloud Functions-oppsett finnes i repoet. GitHub Actions bygger frontend og backend ved push og pull request.

## Lokal utvikling

Krev Node.js 22 eller nyere.

```sh
npm ci
npm run dev --workspace frontend
```

Konfigurer Firebase-variablene i `frontend/.env.local` før du åpner adressen Vite viser, vanligvis `http://localhost:5173`. Lokalt domene må være tillatt i Firebase Authentication og backendens `ALLOWED_ORIGINS`. Appen har ingen demomodus. Bygg begge deler med `npm run build`.
Test frontend med `npm test --workspace frontend` og backend med `npm test --workspace backend/functions`.

## Kom i gang med familien

1. Åpne `https://husvenn-d4276.web.app` og velg **Logg inn med Google**. Logg inn med foreldrekontoen du vil bruke. Første innlogging oppretter Firebase-brukeren automatisk.
2. I **Brukere**-fanen velger du **Legg til barn**, skriver inn navn, barnets e-post og et startpassord. Barnet kan logge inn med e-post og passord, eller forelderen kan vise en QR-kode fra **Barnekontoer** som barnet skanner med kameraet, eller kopiere innloggingslenken og åpne den på barnets enhet. Koden og lenken kan brukes én gang og utløper etter fem minutter. Eksisterende barneprofiler uten konto kan kobles til med **Opprett konto** under **Barnekontoer**. Her kan du også redigere barnets profilnavn, figur og farge.
3. Foreldre kan velge **Logg ut** under **Barnekontoer** i **Brukere**-fanen for å tilbakekalle barnets refresh tokens på alle enheter og ugyldiggjøre en aktiv QR-kode. Barnets lokale økt har ingen fast utløpstid, men kan tilbakekalles av foreldre eller Firebase.

Barnekontoer er knyttet til familien som opprettet dem; barnekontoen kan bare se barnets egne oppgaver og registreringer. Foreldre bruker Google-kontoen sin for familieadministrasjon. Fra **Brukere**-fanen kan én forelder opprette en invitasjonskode under **Inviter forelder**. Den andre forelderen logger inn med Google, velger **Jeg har en kode** og skriver inn koden. Koden kan brukes én gang og utløper etter sju dager; kontoen som blir med må ikke ha familiedata fra før. Tidligere lokale demodata importeres ikke automatisk.

## Firebase og Cloud Functions

Produksjonsoppsettet for `husvenn-d4276`, inkludert konsollsjekkliste,
tilgangsroller, deploy og kostnadsvarsler, er dokumentert i
[gcp-and-firebase.md](gcp-and-firebase.md). Vertex AI brukes til
oppgaveillustrasjoner og er begrenset til 20 bilder per familie per UTC-døgn,
160 per UTC-måned og 3 per rullerende minutt. Etter engangsoppsett av GitHub
Workload Identity Federation og `VITE_FIREBASE_API_KEY`-repository-variabel
beskrevet der, deployer en vellykket push til `main` Hosting, Cloud Functions
og Firestore-/Storage-reglene automatisk.

1. Opprett et Firebase-prosjekt på [Firebase Console](https://console.firebase.google.com/), velg en europeisk region, og oppgrader til Blaze-planen. Cloud Functions og Vertex AI krever fakturering.
2. Installer Firebase CLI og logg inn: `npm install -g firebase-tools && firebase login`.
3. Kopier `.firebaserc.example` til `.firebaserc` og sett prosjekt-ID. Opprett en web-app i Firebase Console; aktiver Google og **Email/Password** som innloggingsleverandører, og legg til appens domene og `localhost` under **Authentication → Settings → Authorized domains** for lokal utvikling.
4. Aktiver Cloud Firestore og Cloud Storage. Firebase Admin SDK skriver data via funksjonen; `backend/firestore.rules` og `backend/storage.rules` blokkerer direkte klienttilgang. Deploy begge regelsettene.
5. Kopier `frontend/.env.example` til `frontend/.env.local`, og fyll inn API-nøkkel, Auth-domene, prosjekt-ID, app-ID og Functions-URL. Frontendens `VITE_API_URL` skal ende på `/api`-funksjonens URL, for eksempel `https://europe-west1-PROSJEKT.cloudfunctions.net/api`.
6. Kopier `backend/functions/.env.example` til `backend/functions/.env`. Sett `ALLOWED_ORIGINS` til kommaseparerte, eksakte nettadresser for lokal utvikling og produksjonsdomenet.
7. Aktiver **Vertex AI API** for AI-bilder. Opprett en egen runtime-servicekonto for funksjonen, gi den bare nødvendige roller for Firestore, Firebase Authentication, Storage og Vertex AI (`roles/aiplatform.user`), og sett `FUNCTIONS_SERVICE_ACCOUNT` og `HUSVENN_STORAGE_BUCKET` i `backend/functions/.env`. For QR-innlogging trenger runtime-kontoen også `roles/iam.serviceAccountTokenCreator` på seg selv og aktivert IAM Service Account Credentials API; se [oppsettguiden](gcp-and-firebase.md). Bruk bucket-navnet som vises i Firebase Console. Ikke bruk service account-nøkler. Serveren krever innlogging og begrenser bildegenerering til 20 per familie per UTC-døgn, 160 per UTC-måned og 3 per rullerende minutt.
8. Bygg og deploy backend og regelsett med `npm run deploy --workspace backend/functions`. Fra repo-roten deployes frontend med `npm run build --workspace frontend && firebase deploy --only hosting`.
9. Kopier Hosting-domenet inn i `ALLOWED_ORIGINS` og Auth **Authorized domains**, og bygg/deploy backend på nytt etter endring. Konfigurer frontendens `VITE_API_URL` til den deployede `api`-funksjonen; bygg frontend på nytt etter miljøendringer.

Backend-API-et verifiserer Firebase ID-token og tokenets tilbakekallingsstatus på state- og bildekall. Barnekontoer får serverstyrte `role`, `familyUid` og `childId`-claims; de kan bare lese sitt eget barns data og registrere egne oppgaver. Familie-state lagres i `families/{firebaseUid}`. Foreldre kan opprette barnekontoer og tilbakekalle barnets refresh tokens. Runtime-servicekontoen trenger Firebase Authentication Admin-tilgang for disse handlingene. Fullføringsbilder lagres privat og leveres bare via autentisert API. `/api/health` er en enkel helsesjekk. Emulatorer kan startes fra backend-katalogen med `npm run serve --workspace backend/functions` etter lokal Firebase-konfigurasjon.

For push: Aktiver Firebase Cloud Messaging API, opprett eller hent web push-nøkkelparet under Firebase Console → **Project settings → Cloud Messaging**, og sett den offentlige nøkkelen som `VITE_FIREBASE_VAPID_KEY` samt prosjektets sender-ID som `VITE_FIREBASE_MESSAGING_SENDER_ID` ved bygging. Gi funksjonens runtime-konto `roles/firebasecloudmessaging.admin`. GitHub Actions bruker repository-variabelen `VITE_FIREBASE_VAPID_KEY`. Se [oppsettguiden](gcp-and-firebase.md) for detaljer. Push er best effort; uåpnede utbetalingsmeldinger lagres i Firestore og vises neste gang barnet åpner appen, også uten push-tillatelse. Utbetalinger fra før denne funksjonen ble tatt i bruk oppretter ikke meldinger.

## Installer på iPhone eller iPad

Åpne den deployede HTTPS-adressen i Safari, trykk **Del → Legg til på Hjem-skjerm**. PWA-manifestet åpner Husvenn i app-lignende visning. For push på iPhone/iPad kreves iOS/iPadOS 16.4 eller nyere; åpne appen fra Hjem-skjermen, logg inn som barnet og velg **Varsler**. AI-bilder og skylagring krever nettforbindelse.

## AI-bilder

Brukeren kan generere og forhåndsvise en illustrasjon før oppgaven lagres, eller lage et nytt bilde ved redigering. Backend sender den redigerbare prompten til Gemini 3.1 Flash-Lite Image via Vertex AIs globale endepunkt og lagrer bildet i Firebase Storage. Prompten kan behandles utenfor Europa. Dersom bildegenerering feiler, vises feilen og oppgaven kan fortsatt lagres uten nytt bilde. AI-genererte illustrasjoner bruker bearer-lenker, så ikke legg personopplysninger i prompten. En gyldig Firebase-innlogging kreves. Serveren tillater maks. 20 bildegenereringer per familie per UTC-døgn, 160 per UTC-kalendermåned og 3 i et rullerende minutt. Se [Vertex AI-priser](https://cloud.google.com/vertex-ai/generative-ai/pricing) for gjeldende bildekostnader.

Når en forelder fjerner en oppgave, arkiveres oppgaven slik at historikken beholdes, og illustrasjonen slettes fra Storage dersom ingen aktive oppgaver bruker den. Mislykket sletting rapporteres og forsøkes igjen neste gang en forelder lagrer en endring.

Telleren ligger i Firestore i `imageGenerationQuotas/{familyUid}`. Dagstelleren nullstilles automatisk ved ny UTC-dag, og månedstelleren ved ny UTC-måned. For å nullstille begge manuelt: Firebase Console → **Firestore Database → Data** → `imageGenerationQuotas` → dokumentet med familiens ID (`familyUid`); sett `dailyCount` og `monthlyCount` til `0`, og oppdater `date` (`YYYY-MM-DD`) og `month` (`YYYY-MM`) til dagens UTC-dato/måned. La `requestTimestamps` stå urørt for å beholde minuttbegrensningen.
