# DevDeck

A free, open-source, browser-local developer workspace. The Toolbox includes ten utilities for JSON, JWTs, Base64, regex, cron, timestamps, URLs, UUIDs, hashes, and diffs.

## Run locally

Use Node 26 LTS and pnpm 12.5.1. Node 24 LTS is also supported for deployment hosts.

```sh
pnpm install
pnpm dev
```

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` before submitting changes.

## Deploy

Set `NUXT_SITE_URL` to the public origin for canonical URLs and sitemap links.

- Cloudflare Pages uses `pnpm build:pages` and the `dist` output from Nitro. Enable the `nodejs_compat` compatibility flag in Pages.
- Cloudflare Workers uses `pnpm build:workers` to generate the Worker bundle.
- Vercel uses `pnpm build:vercel` and emits Build Output API files.
- Netlify uses `pnpm build:netlify` to generate the site and server bundle.

Nuxt application code lives in `app/`, shared validation in `shared/`, and tests in `tests/`.

## Privacy

DevDeck stores workspace settings and Toolbox inputs locally in IndexedDB. JWT verification secrets are kept in memory for the current session. The theme uses a tab-scoped session value to apply the saved preference before the first paint on reload. Backups are exported to a file by the browser. Toolbox processing runs in the browser. DevDeck has no analytics or tracking.

## Notes

Open `/notes` to organize folders and write rich notes. Right-click an item for actions, or use F2 to rename and Delete to move it to Trash. Drag entries to move or reorder them. Use Ctrl/Cmd+Alt+N to create a note and Ctrl/Cmd+K to open saved notes from anywhere in the workspace. Type `/` on an empty line to insert a block or `[[` to link another note.

Notes and image blobs stay in IndexedDB. A local recovery draft protects recent edits while autosave runs. If another tab changed the same note, copy the pending draft before reloading. Settings can remove images unused by saved notes, Trash, and recovery drafts. The existing workspace backup does not include Notes.

Editor preferences control the maximum dimensions and compression quality for large PNG, JPEG, and WebP images. GIF and SVG files retain their original animation or vector data. Each stored image is limited to 20 MiB.

## Optional Google Drive sync

### Persistent Google sign-in

The Google button in the workspace header connects Drive when persistent login is configured. The first connection still asks before merging local data. Later visits restore the connection from an encrypted, HTTP-only cookie for up to 30 days after the last successful refresh. Google can expire or revoke authorization earlier. External Google OAuth projects in Testing expire Drive refresh tokens after seven days. Signing out clears the connection and keeps local workspace data. This app keeps a browser workspace linked to one Google account until its local data is cleared.

Add both callback URLs to the OAuth web client's **Authorized redirect URIs**.

- `http://localhost:3000/api/drive-auth/callback`
- `https://devdeck-workspace.pages.dev/api/drive-auth/callback`

For local development, set `NUXT_GOOGLE_DRIVE_CLIENT_SECRET` and `NUXT_GOOGLE_DRIVE_SESSION_KEY` in the ignored `.env` file, alongside `NUXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID`. Use a fresh OAuth client secret and a randomly generated session key of at least 32 characters. For Cloudflare Pages, configure `GOOGLE_DRIVE_CLIENT_SECRET` and `GOOGLE_DRIVE_SESSION_KEY` as encrypted production bindings. Supply `NUXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID` to the build and deploy the Nitro Pages output. Use a separate session key for each environment.

Without the server credentials, DevDeck continues to use the browser-only connection described below. Active workspaces check Drive about every 15 seconds. Saved changes also trigger a debounced sync. Automatic sync pauses while certain editable forms are open and resumes when safe.

### Browser-only connection

Sync uses the connected user's personal Drive app-data folder and the narrow `drive.appdata` permission. DevDeck sends files directly from the browser to Google. IndexedDB stays available offline. The short-lived browser authorization stays in session storage so refreshing the same tab keeps the connection. Connect the same Google account on each device. Reconnect after closing the tab or when Google authorization expires.

1. In Google Cloud Console, enable the Google Drive API and configure the OAuth consent screen. Add your accounts as test users while the app is in testing.
2. Create an OAuth client of type **Web application** and add your exact Cloudflare site origin and any local development origin to **Authorized JavaScript origins**. For local development with Nuxt on port 3000, add `http://localhost:3000`.
3. Set `NUXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID` to the public OAuth client ID before building the site for Cloudflare. The browser token flow uses no client secret. Leave the variable empty to disable Drive sync.
4. Open **Settings → Google Drive sync**, set up Google sign-in, connect the intended account, and confirm the first merge. Use **Sync now** to sync immediately. DevDeck also checks periodically while open and resumes after reconnecting to the network. Automatic pulls wait while Settings, Toolbox, API Playground, or Mock API forms are open so they do not replace an active form.

Sync includes notes and Trash state, images, mock project definitions and rows, saved API request metadata, Toolbox preferences and saved regex patterns, and general preferences. Saved API requests retain their name, method, folder, and HTTP origin on another device. Full URLs, query values, request headers and bodies, auth values, environment values, request history, raw Toolbox inputs, proxy URLs, and public-mock management tokens stay device-local. Workspace notes and mock values are uploaded as entered, so use care with secrets in free text.

Edits are journaled in Drive. Concurrent note edits are preserved as conflict copies. Settings also offers a downloadable JSON file of competing versions and a local export of syncable records and images. The export is separate from the existing Settings backup. Journals and uploaded images consume Drive space, including previous versions. Disconnecting stops the current session and keeps local and Drive copies. To remove remote data, use Google Drive's connected-app controls. Clearing browser workspace data disconnects the session and clears the local workspace only.

For the two-browser test with mocked Google endpoints, build with a dummy OAuth client ID, set `DEVDECK_DRIVE_TEST=1`, and run `pnpm exec playwright test tests/e2e/drive-sync.pw.ts`.

## API Playground

Requests, folders, environments, and history are stored in IndexedDB. Sending a request contacts the destination directly. Postman exports and Settings backups may include credentials. The default share link includes the destination origin and field names. Opt in to include the full request.

### Proxy

The built-in proxy is disabled by default and requires Node 24 or 26 so it can pin a validated DNS result to the outbound connection. To enable it on a Node deployment, set `NUXT_PROXY_ENABLED=true` at runtime and `NUXT_PUBLIC_PROXY_AVAILABLE=true` at build time. Cloudflare can use a custom proxy configured in Settings. The custom endpoint accepts a JSON envelope with `url`, `method`, `headers` as name/value pairs, and optional text `body`. It returns `status`, `statusText`, `headers`, `text`, and `bytes`.

The built-in endpoint rejects private and special-use addresses, unsupported ports and schemes, and requests from other browser origins. It pins DNS, never follows redirects, filters forwarding and connection headers, enforces request and response size limits, and stops outbound work after eight seconds. It rate-limits each instance and does not log bodies or headers. The origin check restricts browser callers. Protect the route with your host's access control before enabling it on a public shared deployment.

## Mock API

Open `/mock` on localhost or HTTPS. Create a project, define resources, and generate data. Each resource has an auto-incrementing ID and can reference another resource. The seed, selected Faker locale, and schema determine the generated records. **Regenerate** advances the seed. **Reset data** removes REST edits and regenerates from the current seed.

Use the explorer or the same-origin API Playground. Routes under `/mock/<project>/<resource>` support GET and POST. Add `/<id>` for GET, PUT, PATCH, or DELETE. Writes update IndexedDB. Deleting a referenced record returns 422 until references are removed.

| Query                                                           | Purpose                                                                    |
| --------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `_page=1&_limit=10`                                             | Paginate. Responses include `X-Total-Count` and pagination `Link` headers. |
| `_sort=id&_order=desc`                                          | Sort by a schema field.                                                    |
| `field=value`, `field_like=value`, `field_gte=1`, `field_lte=5` | Filter by exact match, substring, or range.                                |
| `q=search`                                                      | Search across record values.                                               |
| `_embed=posts`, `_expand=users`                                 | Include referring records or expand a reference.                           |

Export resource CSV, resource or combined JSON, json-server `db.json`, OpenAPI 3.1, or a project definition. Paste or select a JSON file containing an array of records or a `db.json` object to infer a definition. Sample values are used for inference. They are not copied into the generated dataset.

The production PWA and MSW share one root service worker. The wrapper dispatches only same-origin mock API fetches to MSW so the PWA can keep caching pages and assets. In development, the wrapper runs on its own because the PWA worker is inactive. Open the explorer or send a local request from the Playground to activate interception in that tab. Terminal cURL and external websites cannot access browser-local mocks.

Local mocks work without a backend. Project data is local to the browser origin.

Run the local smoke test after a production build with `pnpm exec playwright test`. Install Chromium with `pnpm exec playwright install chromium` or set `DEVDECK_PLAYWRIGHT_CHANNEL=chrome` to use an installed Chrome.

### Optional public mock hosting

Public links use `/m/<id>/<resource>` and `/m/<id>/<resource>/<record-id>`. GET uses the same seeded generation, filters, sorting, search, pagination, embed, and expand logic as local mocks. POST creates a simulated ID (201), PUT or PATCH returns a simulated result (200), and DELETE returns 204 for an existing record. Public writes discard their body and do not change later reads. Local delay, error, and offline controls apply to local endpoints.

Publishing sends the schema, settings, and seed without the locally generated rows or local REST edits. Remove private values from schema labels, enum values, formats, and settings before publishing. The URL is publicly accessible with CORS. KV stores the definition, expiry time, and management-token hash. The token is saved in the original browser and excluded from general backups. Unpublish deletes the KV key. Read results can remain visible briefly in regions with cached KV values. An explicit expiry check rejects expired definitions even if KV cleanup is delayed.

| Limit                | Setting                                                                       |
| -------------------- | ----------------------------------------------------------------------------- |
| Definition upload    | 32 KiB including the JSON envelope. The stored value also fits within 32 KiB. |
| Generation           | 500 records per resource and 12,000 generated fields total.                   |
| Expiry               | Seven days by default, configurable from one to 30 days.                      |
| Publish              | Five accepted attempts per IP per UTC day.                                    |
| Public data requests | 60 per IP per minute, including simulated writes.                             |

Workers KV stores mock definitions with an absolute expiry. A SQLite-backed Durable Object atomically enforces fixed-window limits from Cloudflare’s connecting IP header. It uses a daily keyed hash as the object identifier, stores counters, and clears those counters after the window. DevDeck stores no raw addresses and does not log request contents. The example configuration keeps Worker observability disabled. Worker CPU and request quotas still apply on the free plan.

#### Cloudflare Workers setup

1. Sign in to Wrangler and run `pnpm dlx wrangler kv namespace create devdeck-public-mocks`.
2. Copy `wrangler.mock.example.jsonc` to `wrangler.mock.local.jsonc`. Set the Worker name and replace the placeholder KV namespace ID. Keep the SQLite migration and named bindings.
3. Set `NUXT_SITE_URL` to the Worker’s public origin and build with `pnpm build:workers`. Deploy with `pnpm dlx wrangler deploy --config wrangler.mock.local.jsonc`.
4. Generate a random secret of at least 32 characters and enter it when prompted by `pnpm dlx wrangler secret put MOCK_IP_KEY --config wrangler.mock.local.jsonc`. Keep the secret out of source control. The publication controls appear when KV, the limiter, and the secret are available.

The static Cloudflare Pages deployment can use local mocks. Public hosting uses the optional Workers build and its bindings.

#### Local public-hosting test

For a local test, use a development copy of the Wrangler config with a synthetic 32-character hexadecimal KV namespace ID and supply a generated test-only `MOCK_IP_KEY` through `.dev.vars`. Set `NUXT_SITE_URL=http://127.0.0.1:4182`, build with `pnpm build:workers`, and run `pnpm dlx wrangler dev --local --config wrangler.mock.local.jsonc --port 4182`. Set `DEVDECK_MOCK_TEST_URL=http://127.0.0.1:4182` and run `pnpm exec playwright test`. Use fresh local Wrangler state to avoid hitting the publish quota during repeated tests.
