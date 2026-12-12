# Roadmap: Transit Lab UI

> Status 2026-12-06: plan. ML-vettingen ([transit-ml-roadmap.md](transit-ml-roadmap.md)) är klar
> till och med fas 4, och varje kandidat har ett kalibrerat planetbetyg. Gränssnittet visar det
> bara på kandidatkorten. Den här planen gör Transit Lab lättare att utforska: intressanta
> kandidater lyfts fram, stjärnkartan blir en ingång, graferna går att zooma och datan går att
> exportera.
>
> Allt berör **ExoPlanetService**: CLI:t som skriver resultaten (`src/ExoplanetHunter.Transit*`)
> och webben (`web/`). Inget kostar något i Azure: resultaten räknas fortfarande i GitHub Actions
> och serveras som statiska JSON-filer.

## Utgångsläge

| Del | I dag | Brist |
|---|---|---|
| Lista (`/transit`) | Tabell: stjärna, hittade/kända planeter, antal kandidater, sektorer | Inga betyg, ingen sortering eller filtrering, inget som lyfter fram en intressant signal |
| Stjärnsida (`/transit/:id`) | Ljuskurva, periodogram, kandidatkort med vikt kurva och betyg | Graferna går inte att zooma. Ljuskurvan har 30-minutersintervall (~1 100 punkter) och den vikta kurvan 200 punkter, så en transit på 2 h syns som 4 punkter |
| Stjärnkarta (`/`) | 3D-karta över katalogens stjärnor (`StarMap`), sökning, filter för beboeliga zoner | Visar inte vilka stjärnor som har Transit Lab-resultat |
| Export | Ingen i gränssnittet. `/api/v2/Transits/{id}` ger rå JSON | Ingen CSV, inget sätt att få med sig en graf eller en efemeris |
| Data (`index.json`) | Antal kandidater och hittade planeter per stjärna | Inga betyg, inga koordinater utöver katalogens |

## Designval

- **"Intressant" definieras en gång, i CLI:t**, och sparas i resultatet. Då visar listan, kartan
  och stjärnsidan samma sak, och regeln går att ändra utan att röra webben. Förslag: en omatchad
  signal (inte en känd planet, inte en sekundärförmörkelse) med betyg på 0,7 eller mer och minst
  3 rena transiter. 0,7 är gränsen där kortet redan säger "liknar en planet".
- **Indexet får det listan och kartan behöver**: högsta betyg bland omatchade signaler, antal
  intressanta kandidater, och stjärnans RA, Dec och avstånd från TIC. Med koordinaterna i indexet
  kan kartan visa stjärnor som inte finns i katalogen, vilket behövs när fas 5 lägger till öppna
  TOI-kandidater.
- **Zoom kräver data med högre upplösning.** Varje kandidat får utsnitt runt sina transiter med
  10-minutersintervall (±3 varaktigheter, högst 20 transiter per kandidat), ungefär 5–15 kB extra
  per stjärna. Ljuskurvan i sin helhet behåller 30-minutersintervallen.
- **Diagramkomponenten (`Chart.tsx`) byggs ut i stället för att bytas ut.** Den är liten (220
  rader SVG), har redan hårkors och verktygstips, och ett diagrambibliotek skulle bli större än
  hela Transit Lab-koden. Zoom och panorering är några hundra rader.
- **Export görs i webbläsaren** från den JSON som redan är hämtad, utan nya API-anrop. I
  Android-appen (Capacitor) laddar en `<a download>` inte ner filer, så där används
  `@capacitor/filesystem` och `@capacitor/share`.
- **Nya texter på engelska och svenska.** Övriga 14 språk faller tillbaka på engelska tills de
  översätts.

## Fas 1: Intressanta kandidater

**CLI och data**

- [x] `TransitCandidateResult.Interesting` (bool) enligt definitionen ovan, beräknad i
      `TransitAnalyzer` (`TransitAnalysisOptions.InterestingScore = 0.7`).
      `TransitAnalyzer.Version = 7`, så nästa körning räknar om allt.
- [x] `TransitIndexEntry`: `topUnmatchedScore`, `interestingCandidates`, `vettingModel`, och
      `candidateList` med en kort sammanfattning av varje kandidat (`TransitIndexEntry.From`).
      Kandidatlistan ligger i `index.json` i stället för i en egen fil: refresh-tjänsten i API:t
      hämtar bara indexet och stjärnfilerna, så en ny fil skulle kräva ändringar i API:t och en
      deploy. Med ~140 kandidater blir indexet ~30 kB; i ML-fas 5 (tusentals TOI-kandidater)
      får den brytas ut
- [x] Veckosammanfattningen listar intressanta kandidater överst, med länk till kortet på sajten

**Webb**

- [x] Listan: kolumn för högsta betyg med samma stapel som på kortet, sortering på varje kolumn,
      sökning på stjärnnamn, filter "bara intressanta", flikar Stjärnor / Alla kandidater
- [x] Märke ("Intressant", guldton `--interesting`) på raden och på kandidatkortet, med en
      förklaring vad det betyder och inte betyder
- [x] Ny vy `/transit/candidates`: alla kandidater från alla stjärnor i en tabell (stjärna,
      period, djup, varaktighet, SNR, rena transiter, betyg, identitet), sorterbar och filtrerbar
      på status och "bara intressanta". Länkar går till kortet (`/transit/:id#candidate-n`)
- [x] Stjärnsidan: snabbnavigering till varje kandidat (period, betyg, ★ för intressanta) och
      ankare per kort. Korten sorteras **inte** om: numreringen och färgerna hör ihop med
      markeringarna i ljuskurvan och periodogrammet
- [x] Statustexten för `found-at-harmonic` säger "multipel eller bråkdel" (matchningen gäller
      2–5 och 1/2–1/5 sedan version 5); bara engelska och svenska är uppdaterade
- [ ] Veckokörning med version 7, och deploy av webben

**Klart när:** en besökare hittar de högst betygsatta omatchade signalerna med ett klick från
startsidan, och listan sorterar på betyg.

## Fas 2: Zoombara grafer

**CLI och data**

- [x] `TransitCandidateResult.Transits` (`TransitCutouts`): utsnitt runt varje transit från den
      detrendade 10-minuterskurvan, ±3 varaktigheter (minst ±0,1 d), högst 20 transiter, med
      transitens tid, nummer från den första (för udda och jämna) och om den är ren.
      `CleanTransits.Evaluate` ger flaggan per transit med samma gränser som räkningen.
      `TransitAnalyzer.Version = 8`

**Webb (`Chart.tsx`)**

- [x] Zoom på x-axeln; y-axeln skalas om till de synliga punkterna. Dra med musen markerar ett
      intervall att zooma till, Shift + dra panorerar. Ctrl/⌘ + scroll och nyp på styrplattan
      zoomar runt pekaren; ett vanligt scroll rullar sidan som förut. På pekskärm zoomar nyp med
      två fingrar och ett finger panorerar när grafen är inzoomad (annars rullar sidan).
      Dubbelklick återställer
- [x] Knappar (←, →, +, −, Visa allt) i en rad ovanför ritytan, så att de aldrig täcker data.
      Tangentbord när grafen har fokus: + och − zoomar, pilarna flyttar, Escape visar allt
- [x] Ljuskurvan: klick på en transitmarkering zoomar till transiten (±3 varaktigheter, minst
      ±6 h)
- [x] Periodogrammet zoomar på den logaritmiska axeln (zoomen räknas i log-enheter)

**Webb (stjärnsidan)**

- [x] Kandidatkortet får "Transit för transit" (hopfälld): en liten graf per transit på samma
      ljusskala, med transitens varaktighet skuggad och ej rena transiter bleka och streckade.
      Klick visar transiten stort med alla punkter
- [x] Udda och jämna transiter ovanpå varandra, som punkter och som median i intervall, med
      förklaring (en förmörkelsedubbelstjärna vid dubbla perioden ger två djup)
- [ ] Veckokörning med version 8 och deploy av webben

**Klart när:** man kan zooma in på en enskild transit och se dess punkter, på dator och mobil.

## Fas 3: Export

- [x] Knappen "Exportera" på stjärnsidan:
  - CSV: ljuskurva (tid, flöde), vikt kurva per kandidat, periodogram, kandidattabell
  - JSON: hela resultatet, som `/api/v2/Transits/{id}`
- [x] Kandidattabellen i fas 1 exporteras som CSV med de filter som är valda
- [x] Graf som PNG eller SVG från diagrammets meny (SVG:n finns redan, PNG via canvas), och
      grafens data som CSV
- [x] "Kopiera efemeris": period, epok (BTJD och BJD), varaktighet, djup, som text att klistra
      in i andra verktyg
- [x] Länkar till ExoFOP och MAST för stjärnan (TIC-id finns i resultatet)
- [x] Android: export via `@capacitor/filesystem` och delningsdialogen (byggd, inte provad på
      en telefon)
- [x] CSV-filerna får en rubrikrad med källa, modell, analysversion och datum, så att en
      exporterad fil går att spåra
- [ ] Deploy av webben, och exporten provad i Android-appen

**Klart när:** allt som visas i en graf går att ladda ner som CSV, och det fungerar i appen.

## Fas 4: Stjärnkartan i Transit Lab

**CLI och data**

- [x] `TransitIndexEntry`: RA, Dec och avstånd, så att stjärnor utanför katalogen kan placeras.
      För katalogens stjärnor hämtas de ur `catalog.json.gz`, som CLI:t redan läser, när indexet
      byggs om varje körning: inga nya anrop och ingen omanalys. (Planen var `pscomppars` i
      `TicLookup`, men katalogen har samma värden.) Webben placerar en stjärna som saknas i
      katalogen med indexets position
- [ ] För TOI-kandidaterna i ML-fas 5: `ra`, `dec` och `st_dist` i frågan mot `toi`-tabellen i
      `ToiClient` (de stjärnorna finns inte i katalogen)

**Webb**

- [x] Stjärnkartan: lagret "Transit Lab" (filter i sidopanelen) markerar stjärnor med resultat.
      Stjärnor med intressanta kandidater får en egen färg och en pulserande ring. Klick öppnar
      Transit Lab-sidan direkt
- [x] `/transit` får kartan som alternativ till listan (växla mellan "Karta" och "Lista"), med
      samma filter. Kartan återanvänder `StarMap` med en ny prop för markerade stjärnor och deras
      färg
- [x] Stjärnsidan i Transit Lab: knappen "Visa på kartan" flyger dit på kartan
      (`/?layer=transit&focus=<starId>`)
- [x] Systemvyn (`/star/:id`) visar redan om Transit Lab har en analys; den får också högsta
      betyget
- [x] Prestanda: kartan ritar redan alla stjärnor som en enda instansierad mesh (ett anrop till
      grafikkortet), så tusentals TOI-stjärnor till kostar lite. Lagret lägger till två små
      meshar: de markerade stjärnorna ovanpå och ringarna runt de intressanta
- [ ] Deploy av webben

**Klart när:** från startsidans karta syns vilka stjärnor Transit Lab har sökt igenom, och vilka
som har intressanta kandidater.

## Fas 5: Helhet och finish

- [x] Gemensam layout för Transit Lab-sidorna: rubrik, flikar (Stjärnor, Karta, Alla kandidater,
      Om); kartan har en egen adress, `/transit/map`
- [x] Sidan "Om Transit Lab": hur sökningen och betyget fungerar, begränsningar, länk till
      metodbeskrivningen, och utfallet från ML-roadmapen (ROC-AUC, precision, Brier, kalibrering)
- [x] Djuplänkar: zoomläge (`lc`, `pg`), vald transit (`transit`) och filtren i listorna (`q`,
      `status`, `interesting`) i URL:en, och knappen Kopiera länk
- [x] Laddningstillstånd och tomma tillstånd (laddar, fel med Försök igen, inga träffar),
      kontrollerat i smal vy; sajten har bara mörkt tema
- [x] Översättning av de nya texterna till övriga 14 språk
- [ ] Web-deploy

## Ordning och beroenden

```
Fas 1 (intressanta kandidater) ─┬─→ Fas 4 (karta: behöver betygen i indexet)
                                └─→ ML fas 5 (alla TOI-kandidater: behöver kandidatvyn)
Fas 2 (zoom) ─→ Fas 3 (export: exporterar det graferna visar, inklusive utsnitten)
Fas 5 (finish) sist
```

Fas 1 först: den är minst, ger mest och lägger grunden för kartan. Fas 2 och 3 är oberoende av
fas 1 och kan göras parallellt. Fas 4 blir mer värdefull efter ML-roadmapens fas 5, när
kandidaterna inte längre bara finns kring kända planetsystem. Bara 0 av 11 omatchade signaler
ligger i dag på 0,5 eller mer, så "intressant" kommer att vara tomt bland dagens 94 stjärnor tills
TOI-kandidaterna är med.

Varje fas kräver en deploy av webben (Kudu zip). Ändringar i resultatfilerna når sajten utan
deploy via `TransitRefreshService`, men nya fält syns först när webben som läser dem är deployad.
