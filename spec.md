Vi skal lage en husarbeidapp, der barna har en liste av oppgaver de kan gjøre, og kan registrere når de er gjort.
Listen av oppgaver må hentes fra server, som kjører på GCP, og det skal være enkelt for foreldrene å legge til nye oppgaver.

Hver oppgave har en pris, og barna skal se hvor mye de har tjent i inneværende periode

Foreldrene må ha sin egen app, der de kan legge til oppgaver, se hva barna har gjort og restarte periode/markere oppgavene som utbetalt.

Det må være mulig med flere barn. Bilder som passer til oppgavene må autogenereres med AI.

Foreldre må kunne se og velge barn.

Det hele kan kjøre i nettleser og legges til på telefonnen med snarvei på hjemskjerm.

Det må vises navn på barna.

Det må være mulig å legge frist på oppaver, andre oppgaver kan gjøres uendelig antall ganger (som å tømme søppel)

I tillegg skal det være en egen skjerm med "basisoppgaver" som skal gjøres hver dag - henge opp utedress, sekk, tømme matpakke, sette inn frokostbestikk m.m i oppvaskmaskin. Det må være et default utvalg for ukedager med mulighet for å legge til mer fra foreldreappen. De må huke av for hver oppgave hver dag, og forelde må få opp grønn status for dagens oppgaver pr barn i sin app. Det må være mulig å fjerne basisoppgaver, enten for én dag eller for alle.

I tillegg, før du begynner, lag dette som et repo på github, under brukeren 'tysseng', og sjekk inn og push. Bygg med github actions. Lag dette i typescript og kompiler til noe som kan vises på web.

Det hele på kunne kjøre på både iphone og ipad.

Gjør det mulig å velge tema for stil/farger.

det hele skal ha en moderne stil, alle komponenter skal være lette å bruke med touch, ikke typiske webelementer.

Lag komponentbiblioteker istedenfor å repetere kode.

Lag en demomode som kan gjøres kun på telefon (med klikk på toppen for å velge foreldre/barn) så man kan teste før backend er ute.

Lag en oppskrift for hvordan deploye/sette opp cloud functions og firebase for lagring og henting av oppgaver. Del prosjektet i frontend og backend.
