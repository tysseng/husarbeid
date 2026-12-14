# GCP og Firebase for Husvenn

Denne guiden beskriver produksjonsoppsettet for én familie i Firebase-prosjektet
`husvenn-d4276`. Oppsettet er allerede opprettet og deployet; delen **Kontroller
oppsettet i konsollen** er derfor en sjekkliste, ikke en instruks om å opprette
ressursene på nytt.

## Produksjonsressurser

| Ressurs | Verdi/status |
|---|---|
| Firebase/GCP-prosjekt | `husvenn-d4276` |
| Fakturering | Aktiv Blaze-konto; belastningskontoen er åpen |
| Firestore | Native mode, `(default)`, `europe-west1` |
| Cloud Storage | `husvenn-d4276.firebasestorage.app`, `europe-west1`, privat |
| Cloud Function | `api`, 2. gen., Node.js 22, `europe-west1`, maks. 5 instanser |
| Function-URL | `https://europe-west1-husvenn-d4276.cloudfunctions.net/api` |
| Firebase Hosting | `https://husvenn-d4276.web.app` |
| Google-innlogging | Aktivert |
| Vertex AI / Imagen | Ikke aktivert; AI-bildegenerering er dermed ikke tilgjengelig ennå |

Bruk europeiske regioner konsekvent. Firestore og Storage kan ikke flyttes til en
annen region etter opprettelse uten å opprette nye ressurser og migrere data.

## Kontroller oppsettet i konsollen

Logg inn på [Firebase Console](https://console.firebase.google.com/) og åpne
`husvenn-d4276`.

1. **Project Overview → Project settings**: bekreft prosjekt-ID-en og at
   webappen bruker Firebase-prosjektet `husvenn-d4276`.
2. **Authentication → Sign-in method**: bekreft at Google er aktivert.
   Under **Settings → Authorized domains** skal `husvenn-d4276.web.app` og
   `husvenn-d4276.firebaseapp.com` være tillatt. Ikke legg til vilkårlige
   domener.
3. **Firestore Database → Data**: bekreft `(default)` i `europe-west1`.
   Appens familieinformasjon lagres under `families/{Firebase UID}`.
4. **Storage**: bekreft bucket `husvenn-d4276.firebasestorage.app`. Den skal
   være privat med uniform bucket-level access og public access prevention.
5. **Functions**: bekreft at `api` er aktiv i `europe-west1`, med
   runtime-servicekontoen angitt nedenfor og maks. 5 instanser.
6. **Hosting**: bekreft at siste versjon vises på `husvenn-d4276.web.app`.
7. **Google Cloud Console → Billing**: bekreft at prosjektet fortsatt er koblet
   til en åpen faktureringskonto.

Ikke opprett en ekstra Firestore-database eller Storage-bucket hvis disse allerede
finnes. Feil regionvalg for database eller bucket kan ikke enkelt reverseres.

## IAM og tjenestekonto

Funksjonen kjører som
`husvenn-runtime@husvenn-d4276.iam.gserviceaccount.com`. Den bruker Application
Default Credentials; det skal ikke opprettes eller lastes ned en
tjenestekontonøkkel.

Tilgang som er satt opp:

- Prosjektnivå: `Cloud Datastore User` (`roles/datastore.user`) for Firestore
  og `Firebase Authentication Viewer` (`roles/firebaseauth.viewer`) for
  verifisering av ID-token.
- Kun på Storage-bucketen: `Storage Object Admin`
  (`roles/storage.objectAdmin`) for private fullføringsbilder og illustrasjoner.
- Deployeren `tysseng@gmail.com` har `Service Account User` på App Engine
  standardtjenestekonto og `Service Usage Consumer` på prosjektet for å kunne
  deploye. Ikke gi bredere prosjektroller enn nødvendig.

Storage- og Firestore-reglene blokkerer direkte klienttilgang. Backend bruker
Firebase Admin SDK etter autentisering. Regler og API-kontroller er begge
nødvendige: ikke gjør bucket eller Firestore offentlige for å løse
tilgangsproblemer.

## Lokal prosjektkonfigurasjon

Krev Node.js 22. Installer avhengigheter fra repo-roten:

```sh
npm ci
npm install -g firebase-tools
firebase login
```

Sett Firebase CLI til riktig konto. Ved deploy fra backend-arbeidsområdet har
kontoen måttet velges der separat:

```sh
cd backend/functions
firebase login:use tysseng@gmail.com
cd ../..
```

Opprett lokal `.firebaserc` i repo-roten (filen er ignorert av Git):

```json
{
  "projects": {
    "default": "husvenn-d4276"
  }
}
```

Opprett `frontend/.env.local` fra `frontend/.env.example`. Hent verdiene fra
Firebase Console → **Project settings → General → Your apps → Web app → SDK
setup and configuration**:

```dotenv
VITE_API_URL=https://europe-west1-husvenn-d4276.cloudfunctions.net/api
VITE_FIREBASE_API_KEY=<web-appens apiKey>
VITE_FIREBASE_AUTH_DOMAIN=husvenn-d4276.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=husvenn-d4276
VITE_FIREBASE_APP_ID=<web-appens appId>
```

Firebase Web API-nøkkelen og app-ID-en er klientkonfigurasjon, ikke
tjenestekontohemmeligheter. Ikke legg private nøkler eller passord i
`VITE_*`-variabler; de bygges inn i nettleserappen.

Backendens faktiske produksjonsfil `backend/functions/.env` skal inneholde
produksjonsdomenene og ressursparametrene. Filen er lokal/ignorert av Git;
`backend/functions/.env.example` viser formatet:

```dotenv
ALLOWED_ORIGINS=https://husvenn-d4276.web.app,https://husvenn-d4276.firebaseapp.com
VERTEX_AI_LOCATION=europe-west4
FUNCTIONS_SERVICE_ACCOUNT=husvenn-runtime@husvenn-d4276.iam.gserviceaccount.com
HUSVENN_STORAGE_BUCKET=husvenn-d4276.firebasestorage.app
```

`VERTEX_AI_LOCATION` er bare relevant når Imagen er aktivert. Firebase Functions
reserverer miljøvariabelprefikset `FIREBASE_`; ikke bruk dette prefikset for egne
parametere.

## Deploy

Deploy fra repo-roten etter at lokale konfigurasjonsfiler er satt opp:

```sh
npm run build
npm run deploy --workspace backend/functions
firebase deploy --only hosting --project husvenn-d4276
```

Backend-kommandoen bygger funksjonen og deployer Cloud Function, Firestore-regler
og Storage-regler. Frontend bygges fra `frontend`-arbeidsområdet som del av
repoets npm-workspace-oppsett; dersom Hosting-konfigurasjonen peker på
`frontend/dist`, bygg først med:

```sh
npm run build --workspace frontend
firebase deploy --only hosting --project husvenn-d4276
```

Etter endring i `.env.local` må frontend bygges på nytt og Hosting deployes.
Etter endring av `backend/functions/.env` må funksjonen deployes på nytt. Hold
`ALLOWED_ORIGINS` til eksakte produksjonsadresser; localhost skal bare legges til
midlertidig for lokal utvikling.

## Sikkerhetsmodell og funksjonsbegrensninger

- Google ID-token verifiseres på hvert API-kall, inkludert kontroll av tilbakekalte
  token. Kontoer med `role: child` avvises av foreldre-API-et.
- «Barnemodus» i appen er bare en visning, ikke en separat konto eller
  sikkerhetsgrense. Ikke bruk den som tilgangskontroll mellom barn og foreldre.
- Familie-state lagres på backend per innlogget Firebase UID. Firestore-regler
  blokkerer klientskriving og -lesing.
- Fullføringsbilder lagres privat. Storage-reglene nekter direkte klienttilgang;
  appen henter bildet gjennom et autentisert API-kall.
- AI-genererte oppgaveillustrasjoner bruker nedlastingslenker med bearer-token.
  Ikke bruk personnavn, adresser eller annen sensitiv informasjon i
  oppgavetittel/-beskrivelse. Hvis Imagen aktiveres, sendes teksten til Vertex AI.
- Vertex AI er foreløpig ikke aktivert eller gitt IAM-tilgang. AI-bildekall vil
  feile, men oppgaven skal fortsatt lagres og appen viser feilen. Vanlige
  emoji-illustrasjoner krever ikke Vertex AI.

## Kostnader og kvoter

Prosjektet bruker Blaze, så forbruk over gratiskvoter kan faktureres. Vanlig
familiebruk forventes å være lav, men det er ingen garanti for null kostnad.
Cloud Functions, Firestore, Hosting, Storage, nettverkstrafikk, bygg og
eventuell Imagen-bruk kan medføre kostnader. Storage i Europa og utgående trafikk
kan koste selv om databasen er liten.

Sett et budsjett og varsler i **Google Cloud Console → Billing → Budgets &
alerts**. Et budsjett varsler, men stopper ikke automatisk forbruk. Følg med på
Billing reports etter første bruk og regelmessig. Maks. 5 funksjonsinstanser
begrenser samtidighet, men er ikke en kostnadsgrense. Artifact Registry har en
oppryddingspolicy som fjerner containerbilder etter én dag; ikke slett repository
eller funksjonsressurser manuelt for å forsøke å styre regningen.

Hold Imagen avslått inntil den faktisk trengs. Når den aktiveres, må
Vertex AI API være aktivert og runtime-tjenestekontoen få bare nødvendig
Vertex AI-tilgang; bildegenerering er en betalt funksjon.

## Røyketest etter deploy

```sh
curl -i https://husvenn-d4276.web.app/
curl -i https://europe-west1-husvenn-d4276.cloudfunctions.net/api/api/health
curl -i https://europe-west1-husvenn-d4276.cloudfunctions.net/api/api/state
```

Forvent henholdsvis HTTP 200, HTTP 200 med `{"status":"ok"}` og HTTP 401 uten
innlogging. Test Google-innlogging, lesing/lagring av familie-state og
opplasting/henting av et fullføringsbilde i nettleseren. Ikke test skrivekall med
ekte familiedata før du er logget inn i riktig familie.
