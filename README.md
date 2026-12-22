<div align="center">

<img src="assets/banner.png" alt="WItE-LynX — MOVEXA-PROVIDERS" width="100%" />

<h1>MOVEXA Providers</h1>

<a href="https://github.com/WItE-LynX/MOVEXA"><img src="https://img.shields.io/badge/MOVEXA-38BDF8?style=for-the-badge&logo=android&logoColor=white&labelColor=0B0D14" alt="MOVEXA" /></a>
<a href="#provider-contract"><img src="https://img.shields.io/badge/Runtime-QuickJS-A78BFA?style=for-the-badge&labelColor=0B0D14" alt="QuickJS runtime" /></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-A78BFA?style=for-the-badge&labelColor=0B0D14" alt="MIT License" /></a>
<a href="index.json"><img src="https://img.shields.io/badge/Manifest-index.json-38BDF8?style=for-the-badge&logo=json&logoColor=white&labelColor=0B0D14" alt="Manifest" /></a>
<a href="https://github.com/WItE-LynX"><img src="https://img.shields.io/badge/By-WItE--LynX-38BDF8?style=for-the-badge&logo=github&logoColor=white&labelColor=0B0D14" alt="WItE-LynX" /></a>

<p>
JavaScript streaming providers for <a href="https://github.com/WItE-LynX/MOVEXA"><b>MOVEXA</b></a>.<br/>
The app ships no providers; it fetches the manifest below, lets you install a provider,<br/>
and runs each script inside its sandboxed QuickJS runtime.
</p>

</div>

- **Manifest:** <https://raw.githubusercontent.com/WItE-LynX/movexa-providers/main/index.json>
- **Runtime:** `movexa-js` (QuickJS via `flutter_js`)
- **License:** [MIT](LICENSE)
- **Attribution:** [ATTRIBUTION.md](ATTRIBUTION.md)

## Providers

| Id | Name | Type | Site |
|---|---|---|---|
| `anikoto` | AniKoto | anime | `https://anikototv.to` |
| `hianime` | HiAnime | anime | `https://hianime.to` |
| `fourkhdhub` | 4K HDHub | movie / series | `https://4khdhub.fans` |
| `vegamovies` | VegaMovies | movie / series | rotating domains |

Each entry in `index.json` has:

```json
{
  "id": "anikoto",
  "name": "AniKoto",
  "lang": "en",
  "type": "anime",
  "version": "1.0.0",
  "description": "Anime streaming — sub & dub",
  "domain": "https://anikototv.to",
  "icon": "icons/anikoto.png",
  "url": "providers/anikoto.js",
  "sha256": "<hex sha256 of providers/anikoto.js>",
  "nsfw": false
}
```

`url` and `icon` are resolved relative to the manifest URL. `sha256` pins the
script bytes; the app refuses to install a provider whose checksum does not
match.

## Provider contract

A provider is a plain script (no imports, no DOM) evaluated inside a wrapper
IIFE. The wrapper supplies `fetch(url, opts)`, `console`, `extractVideo` and
the shared helpers `absUrl`, `htmlText`, `unpackJs`, `base64ToBytes`,
`bytesToHex`, `bytesToB64`, `sha256Hex`, `aesCtrDecrypt`, `setTimeout` and
`clearTimeout`. `fetch` resolves to `{ ok, status, headers, url, body, text(),
json() }` and accepts `{ method, headers, body, timeoutMs, followRedirects }`.

Top-level functions to export:

| Function | Returns |
|---|---|
| `getInfo()` | `{ name, lang, baseUrl, logo, type, version }` |
| `getHome(opts)` | `[{ id, title, items: [{ title, url, cover, type }] }]` |
| `getHomePage(rowId, page, opts)` | `[{ title, url, cover, type }]` (optional for providers without paged rows) |
| `popular(opts)` | `[{ title, url, cover, type }]` |
| `search(query, page, opts)` | `[{ title, url, cover, type }]` |
| `getDetail(url, opts)` | `{ title, url, cover, description, year?, type, episodes: [{ title, number?, season?, url }] }` |
| `getEpisodes(url, opts)` | episode list (same row shape) |
| `getVideoSources(episodeData, fast)` | `{ sources: [{ url, quality, headers?, referer?, isM3u8?, type?, name? }], subtitles: [{ url, lang }] }` |

Every function may return a value or a `Promise`. Episode `url` values are
opaque strings produced by `getDetail`/`getEpisodes` and handed back verbatim
to `getVideoSources`; providers encode any state they need in that string.
`getHome` rows without paging simply omit `getHomePage` (HiAnime does this).

## Adding or updating a provider

1. Add `providers/<id>.js` implementing the contract above.
2. Add a 256×256 PNG icon under `icons/<id>.png`.
3. Add the manifest row to `index.json`.
4. Recompute and paste the hash:

   ```powershell
   Get-FileHash -Algorithm SHA256 providers\<id>.js | ForEach-Object { $_.Hash.ToLower() }
   ```

   ```bash
   sha256sum providers/<id>.js
   ```

5. Bump the provider `version` and manifest `updatedAt`.
6. Test in MOVEXA: **Sources → MOVEXA → refresh/install**, then open the
   provider, search, open a title, and play an episode.

## Notes on site changes

Streaming sites rotate domains and change markup often. Every provider keeps a
list of mirror domains and defensive parsers, and falls back across hosts
where possible. If a site changes its layout, update the provider parser and
bump its version; installed copies are only refreshed when the user updates
or reinstalls the provider.

- **AniKoto:** HTML home/filter pages + AJAX episode/server endpoints, then
  MegaPlay/VidTube-style `getSources` JSON.
- **HiAnime:** JSON API under `/api/v2/hianime` for home/search/detail/
  episodes/servers/sources, with HTML/AJAX fallbacks.
- **4K HDHub:** HTML card grids, season/episode accordions, and the
  HubCloud redirect chain (obfuscated wrapper → HubDrive/HubCloud → direct
  file buttons).
- **VegaMovies:** DLE search plus Typesense JSON search, post-page download
  links, and HubCloud/VCloud/GDFlix/NexDrive wrapper resolution.

## Disclaimer

These providers do not host, mirror, or distribute any media. They query
publicly available pages at the user's request and return links to the MOVEXA
player. MOVEXA and this repository are not affiliated with any of the sites.
Users are responsible for complying with the laws that apply to them.

---

<div align="center">
<sub>Part of the <a href="https://github.com/WItE-LynX"><b>WItE-LynX</b></a> constellation · white Iberian lynx · quiet commits, loud worlds.</sub>
</div>
