# Foto e video — pipeline Drive predisposta (1 dicembre 2026)

## Stato di attivazione
**Il codice è stato implementato e distribuito sul Worker; il salvataggio remoto NON è attivo fino al collegamento OAuth di Google Drive.** L'app disabilita automaticamente la pubblicazione live quando mancano credenziali valide. I test automatizzati mock NON provano un upload su Drive reale.

### Architettura implementata
1. Ospite con QR riscattato, cookie HttpOnly valido, cattura foto JPEG oppure video WebM/MP4 **solo dentro la PWA**; nessun selettore della galleria.
2. Schermata di anteprima; avvio `POST /api/uploads/init` con tipo, MIME, byte, durata dichiarata e didascalia.
3. D1 crea `posts` in stato `pending` e record `upload_jobs` con metadati; niente file BLOB nel database.
4. App invia il Blob a `POST /api/uploads/:id/content`; il Worker verifica autenticazione, proprietario, MIME, dimensione effettiva e firma iniziale.
5. Il Worker usa **OAuth refresh token custodito nei secrets Cloudflare** per iniziare una sessione di upload resumable Google Drive, poi inviare il file come stream/Blob HTTPS server-to-Drive. La sessione Google non esce dal server.
6. Dopo un ID Drive e una dimensione confermati, la **foto** passa a `published`.
7. Il **video** rimane `processing` finché `POST /api/uploads/:id/finalize` non legge dai metadati Drive `videoMediaMetadata.durationMillis` e verifica **<= 60000 ms**. Se il valore manca, non pubblica; se supera 60 s passa a `failed`. Il browser ritenta la verifica all'apertura del feed.
8. Il feed mostra solo `published` e usa `/api/media/:id`, che autentica ogni lettura e trasmette i byte da Drive privato al browser. Per i video consente richieste Range compatibili.
9. I link Google Drive originali e i token OAuth **non vengono mai inviati ai client**. Wistia è ancora escluso finché non termina la valutazione della privacy. Video nel feed: originale da Drive protetto dal cookie, non ancora versione low-res ottimizzata.

### Limiti applicati
- JPEG fino a 12 MiB; WebM/MP4 fino a 25 MiB. Si controllano anche byte effettivi e firma iniziale.
- Registrazione lato app fermata poco prima di 60 s; dato client dichiarato controllato ma NON considerato sufficiente per la pubblicazione di video. Serve durata verificata lato Drive.
- Didascalia fino a 280 caratteri. Massimo 5 upload recenti `pending/processing` per utente nell'ultima ora. Gli errori di trasferimento passano a `failed` per permettere un nuovo tentativo.
- Nessun tipo di file scelto dalla galleria e nessun endpoint per caricare URL remoti.
- Foto/video serviti con `Cache-Control: private, no-store`, solo dietro sessione.
- MediaRecorder su iPhone/Android necessita collaudo con registrazioni reali di prova.

## Endpoint
| Metodo | Endpoint | Risultato |
|---|---|---|
| GET | `/api/uploads/capabilities` | Stato effettivo delle funzionalità per un invitato con login |
| POST | `/api/uploads/init` | Crea record `pending` e id random, solo se Drive è configurato |
| POST | `/api/uploads/:id/content` | Upload dei byte al Worker, poi all'archivio privato Drive |
| POST | `/api/uploads/:id/finalize` | Convalida la durata del video e pubblica solo se <=60 s |
| GET | `/api/uploads/mine` | Elenco propri video in `processing` da riconciliare |
| GET | `/api/uploads/:id/status` | Stato per proprietario e organizzatori |
| GET | `/api/media/:id` | Proxy media autenticato (anche HTTP Range), solo se `published` |
| GET | `/api/feed` | Post pubblicati, con URL media same-origin senza link Drive |

## Collegamento Google Drive necessario (amministratore)
**Non basta avere Google Drive collegato a ChatGPT**: il Worker usa un'integrazione OAuth server-side distinta. Non inviare refresh token, client secret o codici autorizzazione in chat/GitHub.

1. Accedi con il Google proprietario dei 100 GB a https://console.cloud.google.com/.
2. Crea un progetto Google Cloud dedicato al matrimonio, abilita **Google Drive API** e configura la schermata OAuth. La verifica/pubblicazione dell'app OAuth, il periodo di validità dei refresh token e le quote dipendono dallo stato configurato in Google Cloud; per prove iniziali limitarsi al proprietario come utente di test.
3. Crea un client OAuth per accesso server autorizzato (o script locale con redirect URI supportato) e ottieni un refresh token con scope minimo **https://www.googleapis.com/auth/drive.file**. Verifica che il token resti valido nel tempo; l'app in modalità test può richiedere nuove autorizzazioni.
4. Crea via **Drive API, con lo stesso OAuth client** una cartella privata, ad esempio `Matrimonio - Originali`, di modo che `drive.file` abbia accesso alla cartella di destinazione. Annota l'ID cartella, non attivare pubblicazione tramite link.
5. Configura su **Cloudflare Worker matrimonio-social** i seguenti **secrets** (mai in repository): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `DRIVE_FOLDER_ID`. Con Wrangler usare `npx wrangler secret put <NOME>` con input interattivo, selezionando l'account Cloudflare matrimonio.
6. Prima di caricare contenuti reali, esegui una prova fittizia di foto e video dal telefono, conferma che il file compaia nella cartella privata, che la foto compaia nel feed dopo refresh, che un video <=60 s diventi `published`, che l'accesso senza login a `/api/media/:id` dia 401, e che il file non sia pubblico sul Drive.
7. Registra esito e dimensioni effettive degli upload; il proxy Drive e la verifica metadata non sono stati collaudati con un account reale. Non attivare l'evento prima dei test su 200 invitati.

## Vincoli e prossime attività
- Il Worker verifica sempre la dimensione effettiva dei byte, anche se il browser non espone l'header Content-Length. L'upload Worker -> Drive è una sessione **resumable lato Google**, ma il frontend **non riprende dal byte interrotto**. Se la connessione dell'invitato cade, dovrà reinviare il file; aggiungere progress bar, controllo errori e resume per uso reale.
- Se Drive non produce `videoMediaMetadata.durationMillis` per un formato, il video resta correttamente in `processing`. Occorre implementare un verificatore affidabile alternativo prima di usare quel formato per l'evento.
- Versione originale Drive streammata dietro Worker non è una distribuzione video low-res ottimizzata. Effettuare test quote e latenza con 200 invitati; valutare Wistia solo dopo un test di link estratti fuori dal social e decisione esplicita sul livello di privacy.
- Considerare thumbnail ottimizzate, paginazione, rimozione, cleanup degli upload incompleti, strumenti per moderazione e gestione quota Drive.
- Validazione attuale dei file basata su MIME, dimensione e magic bytes: non è una scansione antivirus né una verifica completa del contenuto. Ridurre rischi con limiti, quota upload e validazioni ulteriori.
- Non attivare R2 o piani a pagamento senza consenso.

## File aggiornati
- `worker/src/media.js` — API foto/video e Google Drive OAuth
- `worker/src/index.js` — routing autenticato + feed
- `worker/migrations/0002_media_upload_jobs.sql`, `worker/schema.sql`
- `public/app.js` — salvataggio condizionale e messaggi reali
- `public/sw.js` — aggiornamenti PWA
- `tests/media.test.mjs` — test mock su foto/video/autorizzazioni

**Fonti ufficiali:** [Drive resumable uploads](https://developers.google.com/workspace/drive/api/guides/manage-uploads), [Drive file metadata](https://developers.google.com/workspace/drive/api/reference/rest/v3/files), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
