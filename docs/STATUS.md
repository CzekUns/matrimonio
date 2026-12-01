# Checkpoint di progetto

Data baseline: 18 novembre 2026. Repo: CzekUns/matrimonio. Branch principale: main.

| Funzione | Stato reale |
|---|---|
| Landing/PWA visuale basic | Worker pubblicato e endpoint HTTP raggiungibile da GitHub Actions; test shell da rifinire |
| Demo UI feed, navigazione, avvisi | Implementati, dati solo in memoria |
| Acquisizione foto, video <=60s, audio | Codice browser scritto; nessuna prova su smartphone reale |
| Anteprima / pubblicazione | Demo locale attiva; live si abilita automaticamente solo dopo setup Google Drive, senza pubblicare video di durata non verificata |
| Manifest + cache shell | Codice implementato, test installabilità da fare |
| API Cloudflare D1 | Worker versione 1 pubblicata con binding D1; /api/health risponde 200 dall'esterno |
| Codici monouso + sessioni HttpOnly | INVITE_PEPPER configurato in Cloudflare e 1 codice di prova organizzatore creato in D1; login live sul telefono da verificare |
| Generatore locale inviti | Script scritto; dati reali non generati |
| Feed persistente media | Endpoint e streaming autenticato Drive implementati nel codice, senza contenuti finché OAuth Drive non è configurato |
| Google Drive originali | Pipeline OAuth server-side + upload resumable implementata e distribuita, ma nessuna credenziale OAuth/cartella configurata: salvataggio disabilitato |
| Wistia streaming video | NON collegato, privacy da valutare |
| Foto nel feed | Foto via proxy Drive autenticato implementate, da collaudare con OAuth reale; thumbnail/audio live non implementati |
| Avvisi organizer/helper | API scritta, push NON implementata |
| Notifiche push | NON implementate |
| Simulazione 200 invitati | NON eseguita |

## CI baseline verificata — 18 novembre 2026
GitHub Actions ha completato con esito SUCCESS il workflow di controllo sintattico e test mock API:
https://github.com/CzekUns/matrimonio/actions/runs/44411942244

Copertura eseguita: sintassi del frontend, worker e script generatore; smoke test health, database mancante, riscatto QR monouso e permessi guest (DB simulato). Non equivale a test di deploy reale, Google Drive, Wistia o smartphone.

## Wistia: verifica documentale del 1 dicembre 2026
- Documentato su [docs/WISTIA_VERIFICATION.md](WISTIA_VERIFICATION.md) e issue #4 il quadro ufficiale Free: 25 GB storage, 200 GB bandwidth/mese, API upload/lettura non consumano credits AI, 600 richieste API/minuto.
- Creato script read-only [scripts/check-wistia.mjs](../scripts/check-wistia.mjs) per provare l'accesso a un account Free con un token privato. **Non eseguito su account reale** (non collegato).
- **BLOCCANTE:** la restrizione per dominio Wistia non applica ACL per utente autenticato; Advanced Video Playback Protection è Enterprise. Da decidere il livello di riservatezza richiesto, e da collaudare un video fittizio prima del GO.
- Nessun token/API Wistia/streaming/upload remoto verificato. Conservare stato "NON collegato".

## Deploy Cloudflare — 1 dicembre 2026
- Account dedicato: "Ciemmeserramentisrls@gmail.com's Account" (non aggiungere altri progetti).
- Creato D1 **matrimonio-db**, id `0f43b94d-c3d1-48a8-8141-be8a2f0cf737`, primaria in **WEUR**, e applicato lo schema di `worker/schema.sql`: users, invite_codes, sessions, posts, announcements, push_subscriptions.
- Caricato Worker **matrimonio-social** e abilitato `workers.dev`; Cloudflare API conferma deployment attivo al 100%, versione `21470efa-bae2-45dd-960e-2234c5866c02`.
- URL previsto: https://matrimonio-social.ciemmeserramentisrls.workers.dev
- Nel primo deploy i 6 file statici di `public/` sono stati incorporati nel modulo Worker tramite upload API (perché il connettore non consente l'header JWT richiesto dal protocollo di upload asset). **Il codice sorgente resta in GitHub**; i successivi deploy tramite Wrangler useranno `assets.directory`.
- **HTTP verificato via GitHub Actions**: GET /api/health ha restituito 200 con JSON service=matrimonio-api; alcune esecuzioni del controllo frontend sono risultate verdi e il test shell è stato corretto per eliminare falsi errori di pipe. Controllare il [workflow smoke](https://github.com/CzekUns/matrimonio/actions/workflows/smoke-cloudflare.yml) per l'ultima esecuzione. Il browser interno non può aprire l'URL workers.dev, non è un errore dell'hosting.
- Non è stato impostato `INVITE_PEPPER` e non sono stati emessi QR; il frontend consente una demo locale anche con API online.
- Nessun upload Google Drive/Wistia, Web Push o dati reali: la webapp è una preview pubblica, **non** il social privato pronto.


## Test autenticazione e avvisi — 1 dicembre 2026
- Segreto `INVITE_PEPPER` creato come **Worker Secret** Cloudflare, non presente nella repository.
- Creato in D1 un solo utente `Organizzatore Test` con ruolo `organizer` e un codice casuale monouso, **non pubblicato in GitHub**.
- Verificato lato Cloudflare: il codice è inutilizzato, il segreto esiste e la versione Worker aggiornata è distribuita al 100%.
- **Da verificare su browser reale:** primo riscatto codice, cookie HttpOnly persistente, successivo accesso e pubblicazione di un avviso D1.
- Nessun caricamento reale di foto/video/audio: il tasto Pubblica è disabilitato in modalità live, archivi Drive/Wistia ancora non collegati.
- Attenzione: il pepper generato è conservato esclusivamente in Cloudflare (scrittura-only). Per generare in futuro 200 codici col vecchio script locale servirà **pianificare una rotazione del pepper con nuovo seed**, oppure implementare la generazione server-side autenticata usando lo stesso secret; NON tentare di recuperare o divulgare il secret.

## Pipeline foto/video predisposta — 1 dicembre 2026
- Implementati `worker/src/media.js`, autenticazione su ogni endpoint, limite JPEG 12 MiB e WebM/MP4 25 MiB, verifica iniziale MIME/firma, sessione upload resumable server-side Google Drive.
- `upload_jobs` creato in **D1 produzione** (migrazione `worker/migrations/0002_media_upload_jobs.sql`) senza scrivere file multimediali nel database.
- Foto: stato `published` solo dopo conferma Drive; accesso media via `/api/media/:id`, protetto dal cookie e senza URL Drive pubblici.
- Video: stato `processing` finché Google Drive non restituisce `videoMediaMetadata.durationMillis <= 60000`; se manca, **non** si pubblica; se supera 60s, `failed`. Distribuzione protetta via Drive, non ancora low-res Wistia.
- Frontend PWA aggiornato: in demo continua a non salvare; in login live il pulsante Pubblica è abilitato solo se `/api/uploads/capabilities` segnala Drive configurato. Notifiche di upload e riconciliazione video pending.
- Worker `matrimonio-social` **aggiornato in produzione**, versione `9cb87f9f-e631-4aca-b113-7ad32fbca176` al 100%, mantenuto segreto `INVITE_PEPPER` e binding D1.
- Test con mock Drive su GitHub Actions **SUCCESS**: foto, durata video, blocchi senza credenziali, isolamento ospiti. Le prove HTTP esterne con i nuovi endpoint richiedono workflow smoke aggiornato.
- **BLOCCANTE:** non sono stati configurati `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` e `DRIVE_FOLDER_ID`. Nessun upload reale su Google Drive o video su Wistia. L'app **non salva foto/video online** finché non viene collegato Drive.
- Corretto l'upload da smartphone anche senza header Content-Length; un upload fallito passa a failed per consentire nuovi tentativi. GitHub CI con test mock e smoke HTTP degli endpoint media **SUCCESS**: https://github.com/CzekUns/matrimonio/actions/runs/46753373799 e https://github.com/CzekUns/matrimonio/actions/runs/46753373710.
- Guida: [docs/MEDIA_PIPELINE.md](MEDIA_PIPELINE.md). Da testare su smartphone reali prima di usare filmati degli invitati.

## Prossima azione
Pubblicare demo HTTPS su Vercel oppure static assets Cloudflare; iniziare issue #1 e #4. Il sistema non è pronto per un evento reale.

## Come aggiungere checkpoint
Per ogni modifica lasciare data, SHA/PR, elenco file, test eseguiti davvero, risultato, dubbi e dipendenza successiva. Vietato convertire un mock o un codice non eseguito in un risultato dichiarato completato.
