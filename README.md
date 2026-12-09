This is a Next.js project backed by Firebase.

Configurazione ambiente minima:

- NEXT_PUBLIC_SITE_URL: URL pubblico canonico del sito, usato nelle email per generare i link alle schede veicolo.
- SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM: configurazione SMTP per le email transazionali.
- In alternativa a SMTP puoi usare GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN per l'invio via Gmail API.
- FIREBASE_ADMIN_CLIENT_EMAIL e FIREBASE_ADMIN_PRIVATE_KEY: credenziali Admin SDK per le route server che leggono Firestore lato server.

Esempio rapido:

```env
NEXT_PUBLIC_SITE_URL=https://autotrade.hubmobility.it
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=hubcatalogo.notifiche@gmail.com
SMTP_PASS=mftefxbedzauytwh
SMTP_FROM=AUTOTRADE <no-reply@example.com>
FIREBASE_ADMIN_CLIENT_EMAIL=firebase-adminsdk-xxxxx@your-project.iam.gserviceaccount.com
FIREBASE_ADMIN_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

Se vuoi mantenere il progetto su Firebase App Hosting o Vercel, imposta queste variabili nell'ambiente di deploy oltre che in locale.

## Contratti di acquisto usato

Il salvataggio, l'anteprima e l'eliminazione dei contratti richiedono credenziali Firebase Admin per il progetto dell'applicazione, con accesso a Firestore e al bucket Storage. Configurare `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL` e `FIREBASE_ADMIN_PRIVATE_KEY` nell'ambiente del server; non inserirle nei file versionati o in chat. Prima di impostare `PURCHASE_ARCHIVE_PROTECTION_READY=true` sul server, distribuire e verificare la protezione del proxy su tutte le installazioni che possono accedere al bucket. La stampa salva una bozza senza firme manoscritte nella cartella VETTURE ACQUISTATE e sostituisce il precedente documento per la stessa targa.

Per verificare l'autenticazione con account fittizi senza accedere al progetto reale, eseguire `firebase emulators:exec --config scripts\used-vehicle-purchase-emulator.json --project demo-used-vehicle-purchase --only auth "node scripts\test-used-vehicle-purchase-auth-emulator.mjs"`. Il test usa l'emulatore Auth e sostituisce Firestore e Storage con dati in memoria: non verifica le regole o i permessi del progetto distribuito.

## SEO e deploy Vercel

- Il dominio canonico SEO e `https://autotrade.hubmobility.it`, definito in `src/lib/site.ts`. `NEXT_PUBLIC_SITE_URL` deve usare lo stesso dominio per i link nelle email.
- Il catalogo pubblico e nella homepage, nella sezione `/#catalogo`. Il redirect permanente esistente da `/auto` resta invariato: non aggiungere questa URL di redirect alla sitemap.
- Homepage, catalogo e schede usano i dati server esistenti e mantengono i successivi aggiornamenti Firebase lato client. Il rendering visivo non e modificato.
- `/sitemap.xml` viene generata a ogni richiesta e include solo vetture con `stato = In vendita` e `adminOnly = false`. Non scrive al database. In caso di errore di lettura restituisce un errore server, non una sitemap apparentemente riuscita ma incompleta.
- Le schede vendute o non in vendita restano accessibili secondo il comportamento esistente, ma hanno `noindex` e non sono nella sitemap. Vetture inesistenti, riservate o trasferite restituiscono 404; non vengono reindirizzate alla homepage.
- Non sono introdotte nuove variabili: per una lettura server affidabile su Vercel sono raccomandate `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL` e `FIREBASE_ADMIN_PRIVATE_KEY`. Il fallback pubblico Firebase gia presente resta disponibile e dipende dalle regole e dagli indici esistenti. Non inserire credenziali nei file versionati o in chat.
- Prima del deploy eseguire `npm run typecheck` e `npm run build`: la configurazione esistente ignora gli errori TypeScript durante la sola build.
- Dopo il deploy controllare HTTP 200 su `/`, `/sitemap.xml`, `/robots.txt` e su una scheda presente nella sitemap; verificare canonical, metadata, HTML senza JavaScript e JSON-LD. Controllare anche il refresh diretto di una scheda e il 404 di una URL inesistente.
- In Search Console mantenere `/sitemap.xml`, usare Ispezione URL e Test URL pubblicato sulle schede. Sitemap e metadata corretti non garantiscono indicizzazione o tempi di scansione; non promettere risultati o posizionamento.

## Scadenza degli annunci

I nuovi veicoli mostrano sulla foto un conto alla rovescia di 30 giorni dalla prima volta in cui vengono messi in vendita. Alla scadenza compare «Annuncio scaduto», senza rimuovere o modificare l'annuncio. Il ritorno in vendita dopo un altro stato non riavvia il conteggio; gli annunci precedenti all'attivazione non sono interessati.

## Prezzi e recensioni

Se entrambi i prezzi sono presenti, il prezzo commerciante non può superare quello pubblico. È possibile lasciare il prezzo pubblico vuoto; i veicoli già inconsistenti possono essere modificati senza cambiare i prezzi, ma ogni modifica dei prezzi deve rispettare il controllo. Per applicare il vincolo anche alle scritture dirette occorre distribuire le regole Firestore aggiornate.

Le recensioni vengono aggiornate dalle fonti disponibili con una cache di un'ora. Se Google Places non è disponibile, la pagina usa l'archivio Google pubblicato su AutoSupermarket, quando disponibile; in caso di errore le fonti non disponibili vengono segnalate nei log e non vengono presentati conteggi fissi come aggiornati.