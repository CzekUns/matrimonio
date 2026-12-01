#!/usr/bin/env node
/**
 * Diagnostica READ-ONLY sull'account Wistia Free.
 *
 * Non stampa token, non carica video, non modifica impostazioni.
 * Per Windows PowerShell:
 *   $env:WISTIA_API_TOKEN="..."; node scripts/check-wistia.mjs
 * Per bash:
 *   WISTIA_API_TOKEN="..." node scripts/check-wistia.mjs
 *
 * NON inserire il token nel repository o in screenshot/log pubblici.
 */
const token=process.env.WISTIA_API_TOKEN?.trim();
if(!token){
  console.error("WISTIA_API_TOKEN non presente. Leggere docs/WISTIA_VERIFICATION.md");
  process.exitCode=2;
} else {
  try {
    const response=await fetch("https://api.wistia.com/modern/account",{
      headers:{"Authorization":"Bearer "+token,
        "X-Wistia-API-Version":"2026-09","Accept":"application/json"},
      signal:AbortSignal.timeout(15000)
    });
    if(!response.ok){
      console.error("Wistia GET account:",response.status);
      if(response.status===401)console.error("Token assente, scaduto o non valido.");
      if(response.status===403)console.error("Token riconosciuto ma accesso API non consentito sul piano/ruolo.");
      process.exitCode=1;
    } else {
      const body=await response.json();
      const account=body?.data?.attributes||body?.data||body;
      console.log("Wistia API GET account: OK (HTTP 200)");
      console.log("Account accessibile:",Boolean(account));
      console.log("Questo prova SOLO accesso API read-only. Non conferma Uploader Free o privacy.");
      console.log("Prossimo test: token upload a breve durata e video fittizio, issue #4.");
    }
  } catch(error) {
    console.error("Errore di rete o timeout:",error?.name||"errore sconosciuto");
    process.exitCode=1;
  }
}
