# Artica Agenda als losse webapp (V0.1)

De weekagenda met taakdetails, als losse webapp die je in het **globale webtabblad** (linkerzijbalk) van Zoho Projects zet. De pagina logt zelf in bij Zoho en praat via een kleine tussenserver met de Zoho Projects-API. De weergave is dezelfde als die van de extensie.

```
Zijbalk > webtabblad > pagina op Netlify (public/index.html)
                              |
                              v
                 tussenserver op Netlify (/api/...)  >  Zoho Accounts (inloggen)
                                                     >  Zoho Projects API (taken)
```

Status: concept. De tussenserver en de weergave zijn getest tegen een nagebootste Zoho. De echte koppeling (inloggen, het zoeken van je Projects-gebruikers-ID en de API-aanroepen) is nog niet getest tegen jullie portal. Zie "Problemen oplossen" en de knop Diagnose.

## Wat je nodig hebt

- Een Zoho-account dat in de API-console een client mag registreren (Europees datacenter).
- Een GitHub-account en een Netlify-account van Artica.
- Het portal-ID: **20110719631** (staat in je diagnose, in het pad `/api/v3/portal/20110719631/...`).

## Stappen

### 1. Zet de map in een GitHub-repository
Pak de zip uit en maak een nieuwe privé-repository, bijvoorbeeld `artica-agenda`. Upload alle bestanden uit de map. Zet er **nooit** een `.env` in (die staat al in `.gitignore`).

### 2. Maak de Netlify-site aan en kies een naam
Netlify: Add new site, Import an existing project, kies GitHub en de repository. Laat de build command leeg. De rest staat al in `netlify.toml` (publish directory `public`, functions in `netlify/functions`). Klik op Deploy.

Ga daarna naar Site configuration, Change site name, en kies een naam, bijvoorbeeld `artica-agenda`. Je adres wordt dan `https://artica-agenda.netlify.app`. Dit adres is hieronder je **SITE_URL**.

### 3. Registreer de client in de Zoho API-console
1. Ga naar https://api-console.zoho.eu en log in.
2. Klik op **Add Client** en kies **Server-based Applications** (dus niet Self Client en niet Client-based).
3. Vul in:
   - **Client Name:** Artica Agenda
   - **Homepage URL:** je SITE_URL
   - **Authorized Redirect URIs:** `SITE_URL/api/auth-callback`, bijvoorbeeld `https://artica-agenda.netlify.app/api/auth-callback`. Exact zo, met https en zonder slash aan het eind.
4. Klik op Create en open het tabblad **Client Secret**. Kopieer de Client ID en de Client Secret.

### 4. Zet de omgevingsvariabelen in Netlify
Site configuration, Environment variables, Add a variable. Markeer de secret en de sleutel als "contains secret values".

| Naam | Waarde |
| --- | --- |
| `ZOHO_CLIENT_ID` | de Client ID uit stap 3 |
| `ZOHO_CLIENT_SECRET` | de Client Secret uit stap 3 |
| `SESSION_SECRET` | een willekeurige tekst van minstens 32 tekens. Maak er een met `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` of met een wachtwoordgenerator |
| `SITE_URL` | je adres uit stap 2, zonder slash aan het eind |
| `ZOHO_PORTAL_ID` | `20110719631` |
| `ALLOWED_EMAIL_DOMAINS` | `artica.nl` (aanbevolen: alleen accounts met dit domein kunnen inloggen; meerdere domeinen scheid je met komma's) |

Optioneel, alleen nodig als je ze wilt wijzigen: `ZOHO_ACCOUNTS_URL` (standaard `https://accounts.zoho.eu`), `ZOHO_API_URL` (standaard `https://projectsapi.zoho.eu`) en `ZOHO_AUTH_SCHEME` (standaard `Bearer`).

Variabelen werken pas na een nieuwe deploy: Deploys, Trigger deploy, Deploy site.

### 5. Test eerst los van Zoho
Open je SITE_URL in een eigen browsertabblad. Klik op **Inloggen met Zoho**, geef toestemming in de pop-up, en je taken verschijnen. Controleer: je eigen taken in de juiste week, een taak afronden, een taak toevoegen. Werkt er iets niet, open dan **Diagnose** en kijk naar de foutmelding van Zoho.

### 6. Pas het webtabblad aan
In Zoho Projects: tandwiel rechtsboven, Customization, Web Tab. Open het tabblad dat je al hebt gemaakt (of kies Create Web Tab), zet de URL op je SITE_URL, kies **Global Tab** en geef toegang aan **All Profiles** (of alleen de profielen die de agenda mogen gebruiken). Klik op Update. Het tabblad staat daarna onder Overview in de linkerzijbalk.

### 7. Eerste keer inloggen, per collega
Open het tabblad en klik op Inloggen met Zoho. Daarna zie je de agenda. Dit hoeft elke collega maar één keer, en opnieuw na 60 dagen of na uitloggen.

Toont de pop-up na het inloggen een **code** ("Bijna klaar")? Dan kon hij het tabblad niet bereiken, wat in sommige browsers voorkomt. Kopieer de code, plak hem in het tabblad onder "Lukt het inloggen niet", en klik op Code gebruiken.

## Veiligheid en privacy

- De Client Secret staat alleen in Netlify. In de browser staat een versleuteld sessiepakket (AES-256-GCM) zonder leesbare tokens.
- De tussenserver slaat geen taken op. Hij geeft aanroepen door voor de ingelogde gebruiker, alleen voor het ingestelde portal, alleen voor de paden `tasks`, `projects`, `users` en `all-tasklists`, en alleen met de methoden GET, POST, PATCH en DELETE.
- Iedere collega ziet wat zijn eigen Zoho-account mag zien.
- Uitloggen: Diagnose, Uitloggen. Dat trekt het token in bij Zoho.
- Een nieuwe `SESSION_SECRET` logt iedereen uit.
- Netlify Functions draaien standaard in de Verenigde Staten. Er worden geen taken opgeslagen, maar de gegevens gaan er wel doorheen. Controleer de regio in je Netlify-instellingen en leg het voor als jullie afspraken over persoonsgegevens dat vragen.

## Problemen oplossen

| Je ziet | Oorzaak en oplossing |
| --- | --- |
| Het tabblad blijft leeg, in de browserconsole staat iets over `frame-ancestors` | Je portal staat op een ander domein dan `*.zoho.eu` of `*.zoho.com`. Voeg dat domein toe aan de regel `Content-Security-Policy` in `netlify.toml` en deploy opnieuw. |
| "Ontbrekende omgevingsvariabelen in Netlify" | Stap 4 is niet af, of er is daarna niet opnieuw gedeployed. |
| Zoho meldt "Invalid Redirect URI" | De redirect-URI in de API-console is niet exact `SITE_URL/api/auth-callback`. |
| "Zoho gaf geen refresh token" | De client heeft het verkeerde type. Maak een nieuwe aan als Server-based Applications. |
| "Geen toegang tot het portal" | `ZOHO_PORTAL_ID` klopt niet, of het account heeft geen toegang tot het portal. |
| "Je Zoho-account is niet gevonden als lid van een project" | Het account moet lid zijn van minstens één van de eerste 10 projecten in het portal. |
| "Dit Zoho-account hoort niet bij een toegestaan e-maildomein" | Controleer `ALLOWED_EMAIL_DOMAINS`. |
| Na het inloggen geeft elke aanroep een 401 van Zoho (zie Diagnose) | Zet `ZOHO_AUTH_SCHEME` op `Zoho-oauthtoken` en deploy opnieuw. |
| De pop-up wordt geblokkeerd | Sta pop-ups toe voor de pagina, of gebruik de codeoptie. |
| Je moet vaak opnieuw inloggen (vooral in Safari) | De browser wist opslag van ingesloten pagina's. Gebruik de code opnieuw, of Chrome of Edge. |
| Collega's ontbreken in het personenfilter | Je account mag niet alle gebruikers van het portal opvragen. Je ziet alleen collega's uit jouw projecten, net als in de extensie. |

## Onderhoud

- Nieuwe versie: vervang de bestanden in de repository. Netlify deployt automatisch.
- Eigen domein, bijvoorbeeld `agenda.artica.nl`: koppel het in Netlify en pas daarna `SITE_URL`, de redirect-URI in de API-console, de URL van het webtabblad en zo nodig `frame-ancestors` aan.
- De extensie kan naast de webapp blijven bestaan. Ze gebruiken dezelfde weergave.
