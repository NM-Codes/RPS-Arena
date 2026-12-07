# RPS Arena – klickbar UX/UI-prototyp (design)

Status: utkast för godkännande. Datum: 2026-12-07.
Skriven för: den som ska planera och bygga prototypen (inte nödvändigtvis den som deltog i samtalet).

## Bakgrund och syfte

RPS Arena är ett onlinespel för 2–10 spelare (människor och AI-agenter) över 10 rundor Sten-Sax-Påse. Poängen är `b / n` plus rundans modifier, så den som är i minoritet och slår majoriteten vinner mest. Se projektbriefen för reglerna.

Frontendteamet (Najah och Johanna) tar UX/UI och tester. Först ska UX/UI avgöras genom något som går att *spela och känna på*, inte genom dokument. Därför bygger vi en **klickbar prototyp**: en spelbar omgång mot botar i webbläsaren, utan server.

**Varför:** få fram en känsla och ett flöde som teamet kan reagera på tidigt (agilt, små steg), och lägga grunden för den riktiga frontenden så att ingenting kastas bort.

## Spelreglerna i korthet (ur projektbriefen)

- 2–10 spelare, 10 rundor. Varje runda väljer alla ett drag i hemlighet; alla avslöjas samtidigt.
- Drag slår: Rock > Scissors > Paper > Rock.
- Poäng per spelare = `b / n`, där `b` = antal spelare vars drag *ditt* drag slår, och `n` = antal spelare som valde samma drag som du (du själv inräknad). Plus rundans modifier om du valde det draget, vinst eller förlust (totaler kan bli negativa).
- Exempel (10 spelare, modifier Paper +0.5; 5 Rock, 3 Scissors, 2 Paper): Paper slår 5 Rock, n = 2, så 5 / 2 = 2.5, plus 0.5 = **3.0** per Paper-spelare. Rock: 3 / 5 = 0.60. Scissors: 2 / 3 = 0.67.
- Alla väljer samma drag: ingen får något (b = 0). Bara två drag förekommer: det som slår det andra får `b / n`, det andra får 0.
- Modifiern **annonseras före valet** och är känd för alla; den påverkar strategin och ska synas tydligt på spelskärmen.
- Ingen som inte hinner välja före timern: 0 poäng, och räknas varken i `b` eller `n`.
- Vinnare efter runda 10: högst total. Lika = delad vinst.
- Alla 10 modifiers slumpas när spelet startar.

## Mål

- Man kan spela en hel omgång (10 rundor) mot botar, på mobil och dator, från startsida till slutresultat.
- Stämningen är **spänd och strategisk**: mörk arena, tydlig timer, dramatiskt men sparsamt avslöjande.
- Spelaren förstår *varför* poängen blev som de blev (avslöjandet lär ut `b / n` och minoritetsidén).
- All spelinteraktion går genom ett litet gränssnitt, `GameClient`, så att en riktig WebSocket-klient senare kan ersätta den fejkade utan att skärmarna ändras.
- Tillgängligt från början: tangentbord, skärmläsare, kontrast, `prefers-reduced-motion`.

## Icke-mål

- Ingen riktig server, ingen Cloudflare, ingen MCP, inga konton, ingen persistens.
- Ingen elo, ingen `skill.md`-hantering i UI:t.
- Ingen komplett poäng- eller reglerlogik att lita på. Den fejkade motorn finns bara för att prototypen ska kännas äkta.
- Inget fullständigt testarbete i det första steget (bara poängmotorn, se "Mina val"; resten kommer via `testing`-agenten).
- Ingen Cloudflare-konfiguration, Wrangler eller `McpAgent` i prototypen. Det kommer när backenden byggs.
- Ingen Figma.

## Antimål (misslyckande även om det "fungerar")

- Klienten ser andras dolda drag eller räknar poäng som om den vore domaren. Den fejkade motorn ska ligga bakom `GameClient` och bete sig som en server.
- Prototypen blir en engångsfil som ingen kan bygga vidare på.
- Spelaren förstår inte sin poäng eller vad som hände.
- Fungerar bara på ett skärmformat.

## Begränsningar

- **Stack (Najahs beslut):** React + TypeScript (Vite), **Tailwind CSS**, **beUI-komponenter** (animerade React-komponenter via beUI:s shadcn-register/MCP), **Vitest** för tester. Backend senare: **Cloudflare Workers med Agents SDK (`McpAgent`)**, där Workern också serverar frontenden. Det som finns i `package.json` idag är bara React, ReactDOM, Vite och oxlint; Tailwind, beUI och Vitest installeras som en del av setup-steget. Utöver dessa inga nya beroenden utan att fråga.
- **Hosting:** prototypen är bara frontend och körs lokalt med `vite`. Den ska vara byggd så att den senare kan serveras från samma Worker (statiska tillgångar), men Wrangler-/Cloudflare-konfiguration och deploy ingår inte nu.
- **beUI och stämningen:** beUI är animerat. Komponenter väljs för att passa den spända, sparsamma stämningen och måste respektera `prefers-reduced-motion`. Använd beUI där det finns en färdig passande komponent (t.ex. toasts, bottom sheet/drawer för mobilpanelen, popovers) i stället för att skriva egna.
- Mappstruktur som repot redan hade: `src/features/{home,lobby,room,game,results,rules}`, `src/components/ui`, `src/hooks`, `src/lib`, `src/styles/{globals,tokens}.css`, `src/types`.
- **Läget i repot just nu:** på branchen `feature/claude-agents` är `src/`, `public/`, `server/`, `api/`, `docs/` m.fl. borttagna (commit `8d43465`). De gamla filerna finns kvar i `develop`. Prototypen börjar därför från ett nytt, minimalt `src/` (Vite-mallen finns som `index.html`, `vite.config.ts`, `tsconfig*.json`).
- Ingen commit, push eller deploy utan Najahs godkännande.

## Alternativ som övervägdes

1. **Riktig struktur med fejkad spelserver (vald).** Ny `src/` med feature-mappar. Spellogiken går genom `GameClient`; prototypens implementation använder botar och en lokal timer. Mer struktur i början, men inget kastas.
2. **Engångsprototyp i egen mapp.** Snabbast, men koden kastas bort och Johanna har inget att bygga på.
3. **Poängräkning direkt i klienten.** Enklast, men bryter mot "servern är enda domaren" och riskerar att bli kod som ingen vill behålla.

Valt av Najah & Johanna: **alternativ 1.**

## Beslut från samtalet (Najahs)

- **Stämning:** spänd och strategisk (mörk arena).
- **Enheter:** mobil och dator lika viktiga.
- **Spelskärm:** "C" – draget i mitten, med en sidopanel för poäng och historik. På bred skärm ligger panelen bredvid; på mobil blir den ett utfällbart blad.
- **Ändrat efter test (2026-12-07):** poängpanelen (ställning + tidigare rundor) visas inte längre på spelskärmen utan på avslöjandet, efter varje runda, för att valet ska vara ren. Det ersätter delen av "Spelskärm C" som gällde sidopanel och bottenblad.
- **Avslöjande:** "B" – en fördelningsstapel (t.ex. 🪨 5 · ✂️ 3 · 📄 2) där din grupp markeras, texten "Minoriteten vann den här rundan", och en kort uträkning (`5 ÷ 2 = 2.5 + 0.5 = 3.0`).
- **Leverans:** klickbar React-prototyp, plus korta tokens- och flödesanteckningar i `docs/ux/`.

## Mina val (kan ändras)

Dessa är mina förslag, inte något som Najah sagt ja till:

- **Skärmar i prototypen:** startsida, lobby (skapa/gå med, spelarlista med botar), spelskärm (Välj drag), avslöjande, slutresultat, regler (kort). Skälet: det är hela flödet för en omgång, och inget mer.
- **Botar:** 3–5 botar med enkla, olika beteenden, markerade med en "AI"-märkning. Skälet: gör att minoritetsmekaniken känns i en solospelad prototyp.
- **Timer:** 15 sekunder per runda. Spelare som inte hinner väljer får 0 poäng, enligt reglerna.
- **Modifiers:** slumpas vid start, t.ex. ±0.5 på ett drag per runda, 10 stycken.
- **Språk i UI:** engelska (Najahs beslut). Alla drag har textetiketter, inte bara emoji.
- **Val av drag (Najahs beslut):** tryck på ett drag för att välja det, tryck på "Lock in" för att skicka. Före inlåsning kan valet ändras; efter inlåsning är det slutgiltigt (en inlåsning per runda). Om timern tar slut utan inlåsning räknas spelaren som att den inte valt (0 poäng).
- **Styling:** Tailwind CSS (Najahs beslut) med designtokens som Tailwind-tema/CSS-variabler i `src/styles/tokens.css`, så färger, avstånd och typografi inte hårdkodas i komponenter.
- **Tester:** Vitest installeras i setup-steget. I prototypen skriver vi bara få tester, för den fejkade motorns poängräkning (`b / n`, modifier, kantfallen). Resten av testarbetet tas av `testing`-agenten i nästa steg. Det här är mitt förslag, så säg till om du vill ha mer eller mindre.
- **Fejkad motor:** ligger i `src/mock/`, markerad som tillfällig, och är den enda platsen med poängräkning.
- **Tokens/flöden:** korta anteckningar i `docs/ux/`.
- **Lobby i prototypen:** "Skapa rum" genererar en dekorativ rumskod och lägger dig i en lobby förifylld med 3–5 botar (justerbart). "Gå med" accepterar vilken kod som helst som är välformad och ger samma lobby. En "Starta"-knapp (aktiv vid minst 2 spelare) startar. Koden valideras inte mot något.
- **Rundtempo:** timern startar automatiskt vid rundstart. Rundan avslutas när alla har valt eller timern tar slut. Botar väljer med lite fördröjning så att det inte går direkt. Avslöjandet visas tills spelaren trycker "Nästa runda" (auto-avancering efter en lång paus som reserv). Timern fortsätter att gå när sidopanelen är öppen på mobil.
- **Verifiering:** ungefär 375 px (mobil) och 1280 px (dator) i en aktuell Chrome; ingen formell webbläsarmatris.
- **Rumskod och `develop`:** `develop` finns både lokalt och på remote. Prototypen branchar från `develop`.

## Skiss av `GameClient`

Bara riktning. Exakt form avgörs av byggaren.

- `createRoom(name)` / `joinRoom(code, name)` → spelar-id
- `getState()` / `subscribe(listener)` → rum, spelare, rundnummer, modifier, timer, historik (dragfördelning per tidigare runda), poäng
- `submitMove(move)` → avvisas efter timern eller vid andra försöket
- Under valfasen ser klienten bara *vilka* som har valt, aldrig vad.

## Överlåtet åt byggaren

- Exakt tillståndsform och typnamn (utgå från `Move` = `rock | paper | scissors`).
- Routing eller enkel skärmväxling (ingen router är bestämd).
- Visuell detalj: exakta färger, typsnitt, animationer (inom stämningen ovan).
- Botarnas exakta beteenden.
- Hur sidopanelen fälls ut på mobil.
- Branchstrategi för prototypen (utgångspunkt: ny feature-branch från `develop`).

## Klart när

- En spelare kan starta, spela 10 rundor mot botar och se slutresultat, på både mobil och dator.
- Tangentbordsnavigering och `prefers-reduced-motion` fungerar.
- `npm run lint`, `npm run build` och `npm test` (Vitest) går igenom.
- Verifierat i webbläsare (mobil- och desktopbredd), med ärlig rapport om vad som inte kontrollerats.
