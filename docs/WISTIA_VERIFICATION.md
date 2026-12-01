# Verifica Wistia Free — 1 dicembre 2026

**Issue:** https://github.com/CzekUns/matrimonio/issues/4
**Verdetto:** fattibile sulla carta per hosting, **bloccato** prima di usare video reali: test account Free e privacy mancanti.

## Fatti confermati da documenti ufficiali
- Wistia Free: **25 GB storage, 200 GB bandwidth mensile, 1 utente amministrativo**, player con marchio Wistia.
- Free: quando lo storage è pieno non si possono aggiungere file. La banda mensile esaurita blocca il player dopo breve tolleranza fino al reset.
- Le API Wistia hanno limite generale di 600 chiamate/min per account; i file video serviti non contano come chiamate API.
- Browser Uploader supporta token con scope upload e token temporanei; API risponde dopo l'upload ma il video rimane queued/processing finché diventa ready. Occorre salvare hashed_id e verificarne lo stato.
- API reads/uploads non consumano crediti AI Free (3.000 una tantum per operazioni AI).
- Domain restrictions applica controlli su referrer a livello di intero account, non delle sessioni personali.
- Video Playback Protection è riservato al piano Enterprise. Password video esiste nel Free, ma una password condivisa non è ACL personale degli invitati.
- Piano Wistia Developer è distinto dal Free ordinario: il sito espone una fee piattaforma di **$25/mese** e prezzi a consumo. NON scegliere Developer per un obiettivo zero costi senza conferma.

## Fonte ufficiali
- Pricing Free + Enterprise: https://wistia.com/pricing
- Storage: https://support.wistia.com/en/articles/13944217-understanding-storage-limits
- Bandwidth: https://support.wistia.com/en/articles/8264552-account-usage-and-bandwidth
- AI credits: https://support.wistia.com/en/articles/17340859-understanding-wistia-credits
- Uploader, expiring token, ready e token scope: https://docs.wistia.com/docs/uploader
- API rate limits: https://docs.wistia.com/docs/making-api-requests
- Domain restriction: https://support.wistia.com/en/articles/9691672-domain-restrictions
- Privacy expiring tokens: https://support.wistia.com/en/articles/8931683-developer-resources-and-apis
- Developer: https://wistia.com/pricing/developer-plan
- Account endpoint: https://docs.wistia.com/reference/getaccountdetails

## Decisione di privacy
**Privacy del feed:** tutte le pagine del social e catalogo dei post sono visibili solo agli invitati che hanno riscattato QR. Wistia applica dominio autorizzato per embed, ma un utente potrebbe estrarre URL/rendizioni e ridistribuirle. Accettabile solo se il proprietario approva il compromesso.

**Privacy rigorosa dei file:** nessun esterno deve poter vedere un video nemmeno con URL copiato. La restrizione dominio Wistia Free da sola non garantisce questo requisito. Se questa è la condizione, Wistia Free non va considerato provider finale senza meccanismo diverso di streaming autenticato.

## Test da eseguire su account FREE reale
1. Creare un account Wistia **Free standard**, non Developer e senza piani a pagamento. Controllare storage/banda nelle impostazioni.
2. In Account Settings > API, verificare disponibilità dei token Upload e Data Read su Free.
3. Verificare API GET Account via lo script di diagnostica della repo senza stampare il token.
4. Creare folder matrimonio-test; ottenere token upload temporaneo associato a folder/progetto usando segreto soltanto server.
5. Con un video di TEST senza persone (5–10 secondi), verificare upload browser da Android e iPhone, salvare hashed_id, attendere status ready.
6. Incorporare video nel sito HTTPS; configurare allowlist esatta del dominio e referrer-policy compatibile.
7. Testare playback su dispositivo invitato e browser anonimo sullo stesso dominio, embed su dominio estraneo, copia di pagina/video media URLs in una finestra anonima esterna.
8. Leggere consumo reale storage e banda; cancellare il video fittizio di prova.
9. Registrare risultati come screenshot/log senza segreti su questa pagina e issue #4.

## Simulazioni illustrative, NON benchmark
- 200 ospiti × 3 clip × 8 MB = **4,8 GB** video sorgenti leggeri.
- 4.000 riproduzioni complete × 8 MB = **32 GB teorici** prima delle variazioni di encoding, thumbnail e player.
- Rate limit API 600/min non dimostra che 200 player simultanei siano stati collaudati.

## Limiti attuali
Nessun account Wistia è connesso alla repo o all'assistente. Nessun caricamento reale, token Free o playback privacy test sono stati eseguiti. Le API documentate non garantiscono automaticamente la loro disponibilità su uno specifico account gratuito.

## Criterio GO / NO GO
**GO** solo dopo: API upload su Free funzionante, player pronto su smartphone, quote confermate e livello privacy esplicitamente accettato.
**NO GO** se upload richiede pagamento o se gli URL dei media devono essere rigorosamente inaccessibili fuori dalla PWA. In quest'ultimo caso serve streaming autenticato su storage controllato.
