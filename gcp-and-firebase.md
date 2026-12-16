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
| Cloud Function | `api`, 2. gen., Node.js 22, `europe-west1`, maks. 1 instans |
| Function-URL | `https://europe-west1-husvenn-d4276.cloudfunctions.net/api` |
| Firebase Hosting | `https://husvenn-d4276.web.app` |
| Google-innlogging | Aktivert |
| E-post/passord | Må aktiveres for barnekontoer |
| Vertex AI / Gemini | Aktivert for oppgaveillustrasjoner; runtime har `roles/aiplatform.user` |

Firestore, Storage og Functions bruker europeiske regioner. Bildegenerering
bruker Vertex AIs globale endepunkt og kan behandles utenfor Europa. Firestore
og Storage kan ikke flyttes uten å opprette nye ressurser og migrere data.

## Kontroller oppsettet i konsollen

Logg inn på [Firebase Console](https://console.firebase.google.com/) og åpne
`husvenn-d4276`.

1. **Project Overview → Project settings**: bekreft prosjekt-ID-en og at
   webappen bruker Firebase-prosjektet `husvenn-d4276`.
2. **Authentication → Sign-in method**: bekreft at Google og Email/Password er aktivert.
   Under **Settings → Authorized domains** skal `husvenn-d4276.web.app`,
   `husvenn-d4276.firebaseapp.com` og `localhost` være tillatt for lokal
   utvikling. Ikke legg til vilkårlige domener.
3. **Firestore Database → Data**: bekreft `(default)` i `europe-west1`.
   Appens familieinformasjon lagres under `families/{Firebase UID}`.
4. **Storage**: bekreft bucket `husvenn-d4276.firebasestorage.app`. Den skal
   være privat med uniform bucket-level access og public access prevention.
5. **Functions**: bekreft at `api` er aktiv i `europe-west1`, med
   runtime-servicekontoen angitt nedenfor og maks. 1 instans.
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

Nødvendige runtime-tilganger (kontroller/oppdater dem i IAM før deploy):

- Prosjektnivå: `Cloud Datastore User` (`roles/datastore.user`) for Firestore
  og `Firebase Authentication Admin` (`roles/firebaseauth.admin`) for
  verifisering, opprettelse av barnekontoer og tilbakekalling av refresh tokens.
  Den tidligere Viewer-tilgangen er ikke nok til å opprette og logge ut barn.
- Kun på runtime-tjenestekontoen selv: `Service Account Token Creator`
  (`roles/iam.serviceAccountTokenCreator`) til runtime-kontoen, slik at Firebase
  Admin kan signere egendefinerte innloggingstoken for QR-innlogging. IAM
  Service Account Credentials API må være aktivert. Ikke gi rollen på prosjektnivå.
- For pushvarsler: `Firebase Cloud Messaging API Admin`
  (`roles/firebasecloudmessaging.admin`) til runtime-kontoen, og aktivert
  Firebase Cloud Messaging API. Meldinger i appen fungerer også uten denne tilgangen.
- Kun på Storage-bucketen: `Storage Object Admin`
  (`roles/storage.objectAdmin`) for private fullføringsbilder og illustrasjoner.
- Prosjektnivå: `Vertex AI User` (`roles/aiplatform.user`) for
  Gemini-bildegenerering. Funksjonen begrenser dette til maks. 20 bilder per
  familie per UTC-døgn, 160 per UTC-måned og 3 i et rullerende minutt.
- Deployeren `tysseng@gmail.com` har `Service Account User` på App Engine
  standardtjenestekonto og `Service Usage Consumer` på prosjektet for å kunne
  deploye. Ikke gi bredere prosjektroller enn nødvendig.

Gi runtime-kontoen signeringstilgang til seg selv:

```sh
gcloud iam service-accounts add-iam-policy-binding \
  husvenn-runtime@husvenn-d4276.iam.gserviceaccount.com \
  --project=husvenn-d4276 \
  --member=serviceAccount:husvenn-runtime@husvenn-d4276.iam.gserviceaccount.com \
  --role=roles/iam.serviceAccountTokenCreator
```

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
VITE_FIREBASE_MESSAGING_SENDER_ID=<web-appens messagingSenderId>
VITE_FIREBASE_VAPID_KEY=<offentlig web push-nøkkel>
```

Firebase Web API-nøkkelen og app-ID-en er klientkonfigurasjon, ikke
tjenestekontohemmeligheter. Ikke legg private nøkler eller passord i
`VITE_*`-variabler; de bygges inn i nettleserappen.

For push oppretter eller henter du et web push-sertifikat under **Project
settings → Cloud Messaging → Web configuration** i Firebase Console. Bruk bare
den offentlige nøkkelen som `VITE_FIREBASE_VAPID_KEY`, aldri den private. Aktiver
Firebase Cloud Messaging API og gi runtime-kontoen rollen over. Barnet må deretter
velge **Varsler** og tillate varsler på hver enhet. På iOS/iPadOS 16.4 eller nyere
må appen åpnes fra Hjem-skjermen. Varsler utenfor appen leveres etter beste evne;
utbetalingsmeldingen lagres separat og vises ved neste innlogging til barnet
lukker den.

Backendens faktiske produksjonsfil `backend/functions/.env` skal inneholde
produksjonsdomenene og ressursparametrene. Filen er lokal/ignorert av Git;
`backend/functions/.env.example` viser formatet:

```dotenv
ALLOWED_ORIGINS=http://localhost:5173,https://husvenn-d4276.web.app,https://husvenn-d4276.firebaseapp.com
FUNCTIONS_SERVICE_ACCOUNT=husvenn-runtime@husvenn-d4276.iam.gserviceaccount.com
HUSVENN_STORAGE_BUCKET=husvenn-d4276.firebasestorage.app
```

Firebase Functions reserverer miljøvariabelprefikset `FIREBASE_`; ikke bruk
dette prefikset for egne parametere.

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
`ALLOWED_ORIGINS` til de eksakte produksjonsadressene og
`http://localhost:5173` for lokal utvikling. Ikke legg til andre localhost-porter
eller vilkårlige domener.

## Automatisk deploy fra GitHub

`.github/workflows/ci.yml` bygger på pull requests og deployer automatisk ved
push til `main`, men deploy-jobben forblir inaktiv til engangsoppsettet under er
gjort. Den bruker GitHub OIDC og Workload Identity Federation; det skal ikke
opprettes eller lagres en service-account JSON-nøkkel i GitHub. Pull requests
får ikke `id-token: write`-tilgang.

### 1. Opprett GitHub-deployidentiteten i GCP

Åpne [Google Cloud Shell](https://console.cloud.google.com/?cloudshell=true) med
tilgang til prosjektet `husvenn-d4276`. Kjør:

```sh
PROJECT_ID=husvenn-d4276
PROJECT_NUMBER=262831309332
POOL_ID=github-actions
PROVIDER_ID=github
DEPLOY_SA=github-deploy@husvenn-d4276.iam.gserviceaccount.com

gcloud config set project "$PROJECT_ID"
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com
gcloud iam service-accounts create github-deploy \
  --display-name="GitHub Actions Firebase deploy"
gcloud iam workload-identity-pools create "$POOL_ID" \
  --location=global \
  --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER_ID" \
  --location=global \
  --workload-identity-pool="$POOL_ID" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository == 'tysseng/husvenn' && assertion.ref == 'refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL_ID/attribute.repository/tysseng/husvenn"
```

Gi deploy-tjenestekontoen prosjektroller for funksjon, Hosting og regler:

```sh
for role in \
  roles/cloudfunctions.admin \
  roles/run.admin \
  roles/eventarc.admin \
  roles/cloudbuild.builds.editor \
  roles/artifactregistry.admin \
  roles/serviceusage.serviceUsageConsumer \
  roles/firebasehosting.admin \
  roles/firebaserules.admin \
  roles/firebasestorage.viewer
do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:$DEPLOY_SA" \
    --role="$role"
done
```

Tillat deploy-identiteten å bruke funksjonens runtime-tjenestekonto:

```sh
gcloud iam service-accounts add-iam-policy-binding \
  husvenn-runtime@husvenn-d4276.iam.gserviceaccount.com \
  --project="$PROJECT_ID" \
  --member="serviceAccount:$DEPLOY_SA" \
  --role="roles/iam.serviceAccountUser"
```

Firebase CLI krever i tillegg `ActAs` på App Engine-standardtjenestekontoen
`husvenn-d4276@appspot.gserviceaccount.com`, også når funksjonen bruker
runtime-kontoen ovenfor. Gi den samme, avgrensede rollen på akkurat denne
tjenestekontoen:

```sh
gcloud iam service-accounts add-iam-policy-binding \
  husvenn-d4276@appspot.gserviceaccount.com \
  --project="$PROJECT_ID" \
  --member="serviceAccount:$DEPLOY_SA" \
  --role="roles/iam.serviceAccountUser"
```

Kjør denne IAM-endringen som en prosjektadministrator/Owner, ikke fra GitHub
Actions. En tidligere `Service Account User`-tildeling til deployerens
Google-konto (`tysseng@gmail.com`) eller på `husvenn-runtime` gir ikke GitHub
identiteten `ActAs` på `husvenn-d4276@appspot.gserviceaccount.com`.

Funksjonen bygges av den dedikerte tjenestekontoen
`husvenn-build@husvenn-d4276.iam.gserviceaccount.com`. Den har bare
`roles/logging.logWriter` på prosjektet, `roles/storage.objectViewer` på
`gcf-v2-sources-262831309332-europe-west1` og `roles/artifactregistry.writer`
på `gcf-artifacts` i `europe-west1`. GitHub-deploykontoen har
`roles/iam.serviceAccountUser` på byggkontoen, ikke på Compute
Engine-standardkontoen.

Byggkontoen er satt på den eksisterende funksjonens `buildConfig.serviceAccount`
via Cloud Functions API. Firebase CLI bevarer innstillingen ved oppdatering av
den eksisterende funksjonen, men konfigurerer den ikke selv ved opprettelse:
ved gjenoppretting av en slettet funksjon må byggkontoen settes opp igjen før
standardkontoens tilgang fjernes.

Firebase CLI trenger også `storage.buckets.get` på selve Storage-bucketen for å
finne standardbucketen. Dette er satt opp med en egendefinert rolle som bare
inneholder denne rettigheten, avgrenset til appens bucket:

```sh
gcloud iam roles create githubDeployBucketMetadata \
  --project="$PROJECT_ID" \
  --title="GitHub deploy bucket metadata reader" \
  --permissions=storage.buckets.get \
  --stage=GA
gcloud storage buckets add-iam-policy-binding \
  gs://husvenn-d4276.firebasestorage.app \
  --member="serviceAccount:$DEPLOY_SA" \
  --role="projects/$PROJECT_ID/roles/githubDeployBucketMetadata"
```

Disse kommandoene trengs bare hvis rollen og tildelingen ikke allerede finnes.
Det kan ta litt tid før en ny rolle kan tildeles.

Deploykontoen har ikke direkte IAM-tilgang til å lese eller endre familiens
Firestore-data eller Storage-objekter. Den kan likevel deploye kode som kjører
som runtime-kontoen og har `Service Account User` på App Engine-standardkontoen,
som har prosjektrollen `Editor`. Deployidentiteten må derfor fortsatt behandles
som sensitiv tilgang. Begrens
leverandøren til dette repoet og `main`; ikke fjern
`--attribute-condition` eller utvid den til pull requests.

### 2. Legg Firebase web API-nøkkelen i GitHub

I GitHub åpner du repoet `tysseng/husvenn` → **Settings → Secrets and variables
→ Actions → Variables → New repository variable**. Opprett:

| Name | Value |
|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` fra Firebase Console → **Project settings → General → Your apps → web app** |
| `VITE_FIREBASE_VAPID_KEY` | Offentlig web push-nøkkel fra **Project settings → Cloud Messaging** |

Dette er offentlig web-app-konfigurasjon som bygges inn i nettleseren, ikke en
hemmelighet. Ikke legg en service-account-nøkkel eller annen privat legitimasjon
i GitHub Variables eller Secrets.

### 3. Test og bruk deploy

Etter at workflow-filen og eventuelle ventende endringer er pushet til `main`,
åpner du GitHub → **Actions → Build and deploy**. `build` må lykkes før `deploy`
starter. Deploy-jobben publiserer frontend til Hosting og funksjonen pluss
Firestore-/Storage-regler til prosjektet. Senere push til `main` gjør det samme.
Pull request kjører bare byggesjekken, ikke produksjonsdeploy.

Hvis første deploy stopper på IAM-permission, les den eksplisitte manglende
rollen i Actions-loggen og gi bare den rollen til `github-deploy` etter å ha
kontrollert at den hører til deploy-operasjonen. Ikke bruk `Owner` eller
`Editor` som snarvei.

## Sikkerhetsmodell og funksjonsbegrensninger

- Firebase ID-token verifiseres på hvert API-kall, inkludert kontroll av
  tilbakekalte token. Foreldre-API-et avviser `role: child`; barnekontoer får
  bare tilgang til sitt barns data og egne registreringer.
- Foreldre logger inn med Google og oppretter barnets e-post-/passordkonto fra
  **Brukere**-fanen. Firebase Web SDK bruker lokal persistens og refresh tokens
  uten fast utløpstid; foreldre kan tilbakekalle dem for alle enheter fra
  **Barnekontoer**.
- Appen krever Firebase-innlogging og tilgjengelig backend; det finnes ingen
  lokal demomodus. Første innlogging oppretter foreldrekontoen automatisk.
- Familie-state lagres på backend per innlogget Firebase UID. Firestore-regler
  blokkerer klientskriving og -lesing.
- Fullføringsbilder lagres privat. Storage-reglene nekter direkte klienttilgang;
  appen henter bildet gjennom et autentisert API-kall.
- Oppgaveillustrasjoner krever en gyldig, tilbakekallingssjekket Firebase-ID-token
  for en forelder. Serveren håndhever i tillegg atomiske grenser på 20
  genereringer per familie per UTC-døgn, 160 per UTC-måned og 3 i et rullerende
  minutt, også på tvers av samtidige forespørsler og funksjonsinstanser.
- AI-genererte oppgaveillustrasjoner bruker nedlastingslenker med bearer-token.
  Ikke bruk personnavn, adresser eller annen sensitiv informasjon i
  bildeprompten. Prompten sendes til Vertex AI ved bildegenerering.
- Hvis API eller IAM-tilgang mangler, viser appen feilen og oppgaven kan fortsatt
  lagres uten nytt bilde. Vanlige emoji-illustrasjoner krever ikke Vertex AI.

## Kostnader og kvoter

Prosjektet bruker Blaze, så forbruk over gratiskvoter kan faktureres. Vanlig
familiebruk forventes å være lav, men det er ingen garanti for null kostnad.
Cloud Functions, Firestore, Hosting, Storage, nettverkstrafikk, bygg og
eventuell Gemini-bruk kan medføre kostnader. Storage i Europa og utgående trafikk
kan koste selv om databasen er liten.
Se [Vertex AI-priser](https://cloud.google.com/vertex-ai/generative-ai/pricing)
for gjeldende modellpriser; grensen på 160 bilder begrenser antall forespørsler,
ikke en fast kostnad i kroner.

Sett et budsjett og varsler i **Google Cloud Console → Billing → Budgets &
alerts**. Et budsjett varsler, men stopper ikke automatisk forbruk. Følg med på
Billing reports etter første bruk og regelmessig. Maks. 1 funksjonsinstans
begrenser samtidighet, men er ikke en kostnadsgrense. Artifact Registry har en
oppryddingspolicy som fjerner containerbilder etter én dag; ikke slett repository
eller funksjonsressurser manuelt for å forsøke å styre regningen.

Gemini 3.1 Flash-Lite Image brukes til oppgaveillustrasjoner via det globale
endepunktet. Vertex AI API må være aktivert og
runtime-tjenestekontoen ha `roles/aiplatform.user`; bildegenerering er en betalt
funksjon. For å aktivere dette på nytt i et prosjekt:

```sh
gcloud services enable aiplatform.googleapis.com --project=husvenn-d4276
gcloud projects add-iam-policy-binding husvenn-d4276 \
  --member=serviceAccount:husvenn-runtime@husvenn-d4276.iam.gserviceaccount.com \
  --role=roles/aiplatform.user
```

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
