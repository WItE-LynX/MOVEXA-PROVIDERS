// 4K HDHub provider for MOVEXA — MIT License
// Site: https://4khdhub.fans (redirects to 4khdhub.lol / rotating mirrors)
//
// Implements getInfo, getHome, getHomePage, popular, search, getDetail,
// getEpisodes and getVideoSources. Download buttons on content pages wrap a
// HubCloud/HubDrive link in an obfuscated redirect page; the resolver below
// decodes the redirect chain and extracts direct HubCloud file URLs.

var HH_BASE = 'https://4khdhub.fans';
var HH_ALT_BASES = ['https://4khdhub.lol', 'https://4khdhub.com'];
var HH_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
var _hhBase = HH_BASE;

function _hhBases() {
  var out = [_hhBase];
  var all = [HH_BASE].concat(HH_ALT_BASES);
  for (var i = 0; i < all.length; i++) {
    if (out.indexOf(all[i]) === -1) out.push(all[i]);
  }
  return out;
}

function _hhGet(path, referer, timeoutMs) {
  var bases = _hhBases();
  var index = 0;
  var lastError = null;
  function attempt() {
    if (index >= bases.length) {
      return Promise.reject(lastError || new Error('4K HDHub: request failed'));
    }
    var base = bases[index++];
    var url = /^https?:\/\//i.test(path) ? path : base + path;
    var headers = {
      'User-Agent': HH_UA,
      'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9'
    };
    if (referer) headers['Referer'] = referer;
    return fetch(url, { headers: headers, timeoutMs: timeoutMs || 15000 }).then(function (res) {
      if (!res.ok) throw new Error('4K HDHub: HTTP ' + res.status);
      return res.body || '';
    }).catch(function (err) {
      lastError = err;
      if (index >= bases.length) throw err;
      return attempt();
    });
  }
  return attempt();
}

function _hhGetAbs(url, referer, timeoutMs) {
  var headers = {
    'User-Agent': HH_UA,
    'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
  };
  if (referer) headers['Referer'] = referer;
  return fetch(url, { headers: headers, timeoutMs: timeoutMs || 15000, followRedirects: true }).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.body || '';
  });
}

function _hhAttr(tag, name) {
  var m = new RegExp(name + '\\s*=\\s*["\']([^"\']*)["\']', 'i').exec(tag || '');
  return m ? m[1] : '';
}

function _hhStripTags(html) {
  return htmlText(html || '');
}

function _hhParseCards(html) {
  var text = String(html || '');
  var out = [];
  var seen = {};
  var re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(text)) !== null) {
    var open = m[1] || '';
    var cls = _hhAttr(open, 'class');
    if (cls.indexOf('movie-card') === -1) continue;
    var href = _hhAttr(open, 'href');
    if (!href || href === '#') continue;
    var url = absUrl(href, _hhBase);
    // Skip category/tag/genre pages that occasionally share the card class.
    if (/\/(category|tag|genre|page)\//i.test(url)) continue;
    if (seen[url]) continue;
    var inner = m[2] || '';
    var titleMatch = /<[^>]*class=["'][^"']*movie-card-title[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(inner);
    var title = titleMatch ? _hhStripTags(titleMatch[1]) : '';
    if (!title) title = _hhAttr(open, 'aria-label').replace(/\s+details$/i, '');
    if (!title) {
      var imgM = /<img\b[^>]*>/i.exec(inner);
      if (imgM) title = _hhAttr(imgM[0], 'alt');
    }
    title = _hhStripTags(title);
    if (!title) continue;
    var img = /<img\b[^>]*>/i.exec(inner);
    var cover = img ? (_hhAttr(img[0], 'src') || _hhAttr(img[0], 'data-src')) : '';
    if (cover) cover = absUrl(cover, _hhBase);
    var metaMatch = /<[^>]*class=["'][^"']*movie-card-meta[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(inner);
    var meta = metaMatch ? _hhStripTags(metaMatch[1]) : '';
    var yearMatch = /((?:19|20)\d{2})/.exec(meta + ' ' + title);
    seen[url] = true;
    out.push({
      title: title,
      url: url,
      cover: cover,
      year: yearMatch ? parseInt(yearMatch[1], 10) : undefined,
      type: /\bseries\b|\bseason\b|\bS\d{2}\b/i.test(meta + ' ' + title) ? 'series' : 'movie'
    });
  }
  return out;
}

function getInfo() {
  return {
    name: '4K HDHub',
    lang: 'en',
    baseUrl: HH_BASE,
    logo: HH_BASE + '/favicon.ico',
    type: 'movie',
    version: '1.0.0'
  };
}

function getHome(opts) {
  return _hhGet('/', null, 15000).then(function (html) {
    var cards = _hhParseCards(html).slice(0, 30);
    var rows = [];
    if (cards.length) rows.push({ id: 'latest', title: 'Latest Releases', items: cards });
    return rows;
  });
}

function getHomePage(rowId, page, opts) {
  var p = Math.max(1, parseInt(page, 10) || 1);
  var path = p > 1 ? '/page/' + p + '/' : '/';
  return _hhGet(path, null, 15000).then(function (html) {
    return _hhParseCards(html).slice(0, 30);
  });
}

function popular(opts) {
  return getHomePage('latest', 1, opts);
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).trim();
  if (!q) return Promise.resolve([]);
  var p = Math.max(1, parseInt(page, 10) || 1);
  var path = '/?s=' + encodeURIComponent(q);
  var req = p > 1
    ? _hhGet('/page/' + p + '/?s=' + encodeURIComponent(q), null, 15000)
        .catch(function () { return _hhGet(path, null, 15000); })
    : _hhGet(path, null, 15000);
  return req.then(function (html) {
    return _hhParseCards(html).slice(0, 40);
  });
}

// ---------------------------------------------------------------------------
// Page parsing (detail + episodes + download anchors)
// ---------------------------------------------------------------------------

function _hhAnchors(html, baseUrl) {
  var text = String(html || '');
  var out = [];
  var re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(text)) !== null) {
    var open = m[1] || '';
    var href = _hhAttr(open, 'href');
    if (!href || href.indexOf('javascript:') === 0 || href === '#') continue;
    var textVal = _hhStripTags(m[2] || '');
    out.push({
      href: absUrl(href.replace(/&amp;/g, '&'), baseUrl || _hhBase),
      text: textVal,
      html: m[0]
    });
  }
  return out;
}

// Splits the episodes tab into season blocks without relying on a DOM parser.
function _hhSeasonBlocks(html) {
  var text = String(html || '');
  var styleEnd = text.lastIndexOf('</style>');
  if (styleEnd > 0) text = text.slice(styleEnd);
  var starts = [];
  var re = /<div\b[^>]*class=["'][^"']*season-item[^"']*episode-item[^"']*["'][^>]*>/gi;
  var m;
  while ((m = re.exec(text)) !== null) starts.push(m.index);
  var blocks = [];
  for (var i = 0; i < starts.length; i++) {
    var end = i + 1 < starts.length ? starts[i + 1] : text.length;
    blocks.push(text.slice(starts[i], end));
  }
  return blocks;
}

function _hhSeasonOf(block) {
  var numMatch = /class=["'][^"']*episode-number[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(block);
  var raw = numMatch ? _hhStripTags(numMatch[1]) : '';
  var m = /S(\d{1,2})/i.exec(raw) || /Season\s*(\d{1,2})/i.exec(raw);
  if (m) return parseInt(m[1], 10);
  var titleMatch = /class=["'][^"']*episode-title[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(block);
  var title = titleMatch ? _hhStripTags(titleMatch[1]) : '';
  m = /S(\d{1,2})/i.exec(title) || /Season\s*(\d{1,2})/i.exec(title);
  return m ? parseInt(m[1], 10) : 1;
}

// Episode download items inside one season block. Each item may cover a single
// episode (badge "Episode-10" / title S01E10) or a whole-season pack.
function _hhEpisodeItems(block) {
  var starts = [];
  var re = /<div\b[^>]*class=["'][^"']*episode-download-item[^"']*["'][^>]*>/gi;
  var m;
  while ((m = re.exec(block)) !== null) starts.push(m.index);
  var items = [];
  for (var i = 0; i < starts.length; i++) {
    var end = i + 1 < starts.length ? starts[i + 1] : block.length;
    var chunk = block.slice(starts[i], end);
    var badge = /Episode[\s-]*(\d{1,4})/i.exec(chunk);
    var code = /S(\d{1,2})E(\d{1,4})/i.exec(chunk);
    var num = null;
    if (badge) num = parseInt(badge[1], 10);
    else if (code) num = parseInt(code[2], 10);
    items.push({ number: num, html: chunk });
  }
  return items;
}

function _hhParseMedia(html, pageUrl) {
  var titleMatch = /<h1\b[^>]*class=["'][^"']*page-title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (!titleMatch) titleMatch = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  var rawTitle = titleMatch ? _hhStripTags(titleMatch[1]) : '';
  var yearMatch = /\((\d{4})\)\s*$/.exec(rawTitle) || /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(rawTitle);
  var title = rawTitle.replace(/\s*\((\d{4})\)\s*$/, '').trim();
  if (!title) {
    var og = /<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html);
    title = og ? _hhStripTags(og[1]) : '4K HDHub';
  }
  var cover = '';
  var ogImg = /<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html);
  if (ogImg) cover = ogImg[1];
  if (!cover) {
    var poster = /<img\b[^>]*class=["'][^"']*(?:poster|movie-poster)[^"']*["'][^>]*>/i.exec(html);
    if (poster) cover = _hhAttr(poster[0], 'src') || _hhAttr(poster[0], 'data-src');
  }
  if (cover) cover = absUrl(cover, pageUrl);
  var desc = '';
  var descMeta = /<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i.exec(html);
  if (descMeta) desc = _hhStripTags(descMeta[1]);
  if (!desc) {
    var tagline = /<p\b[^>]*class=["'][^"']*movie-tagline[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(html);
    if (tagline) desc = _hhStripTags(tagline[1]);
  }
  var blocks = _hhSeasonBlocks(html);
  var episodes = [];
  if (blocks.length) {
    for (var i = 0; i < blocks.length; i++) {
      var season = _hhSeasonOf(blocks[i]);
      var items = _hhEpisodeItems(blocks[i]);
      var added = 0;
      for (var j = 0; j < items.length; j++) {
        var epNo = items[j].number;
        if (epNo == null) continue;
        added++;
        episodes.push({
          title: 'S' + _hhPad(season) + 'E' + _hhPad(epNo),
          number: epNo,
          season: season,
          url: _hhEpisodeData(pageUrl, 's=' + season + '&e=' + epNo)
        });
      }
      if (!added) {
        episodes.push({
          title: 'Season ' + season + ' Complete',
          number: season,
          season: season,
          url: _hhEpisodeData(pageUrl, 's=' + season + '&pack=1')
        });
      }
    }
    episodes.sort(function (a, b) {
      if (a.season !== b.season) return a.season - b.season;
      return a.number - b.number;
    });
  } else {
    // Movie pages: one playable entry backed by the page's download items.
    episodes.push({
      title: 'Movie',
      number: 1,
      url: _hhEpisodeData(pageUrl, 'movie=1')
    });
  }
  return {
    title: title,
    url: pageUrl,
    cover: cover,
    description: desc,
    year: yearMatch ? parseInt(yearMatch[1], 10) : undefined,
    type: blocks.length ? 'series' : 'movie',
    episodes: episodes
  };
}

function _hhPad(n) {
  return (n < 10 ? '0' : '') + n;
}

function getDetail(url, opts) {
  var pageUrl = absUrl(String(url || ''), _hhBase);
  if (!/^https?:\/\//i.test(pageUrl)) return Promise.reject(new Error('4K HDHub: invalid title URL'));
  return _hhGetAbs(pageUrl, _hhBase + '/', 18000).then(function (html) {
    return _hhParseMedia(html, pageUrl);
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (media) { return media.episodes; });
}

// ---------------------------------------------------------------------------
// Redirect / HubCloud resolution
// ---------------------------------------------------------------------------

function _hhB64Text(input) {
  var s = String(input || '').replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  var bytes = base64ToBytes(s);
  var out = '';
  for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

function _hhRot13(input) {
  var out = '';
  var s = String(input || '');
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 65 && c <= 90) out += String.fromCharCode(65 + ((c - 65 + 13) % 26));
    else if (c >= 97 && c <= 122) out += String.fromCharCode(97 + ((c - 97 + 13) % 26));
    else out += s.charAt(i);
  }
  return out;
}

// Decodes the layered redirect page:
//   atob(atob(payload)) -> rot13 -> atob -> JSON { o: atob(destination) }
function _hhDecodeWrapper(html) {
  var text = String(html || '');
  var m = /['"]o['"]\s*,\s*['"]([A-Za-z0-9+/=_-]{16,})['"]/.exec(text);
  if (!m) return '';
  try {
    var step1 = _hhB64Text(m[1]);
    var step2 = _hhB64Text(step1);
    var step3 = _hhRot13(step2);
    var json = _hhB64Text(step3);
    var obj = JSON.parse(json);
    var o = obj && (obj.o || obj.url || obj.link);
    if (!o) return '';
    var dest = _hhB64Text(o);
    return /^https?:\/\//i.test(dest) ? dest.trim() : '';
  } catch (e) {
    return '';
  }
}

function _hhLooksDirect(url) {
  return /\.(mkv|mp4|m3u8|webm|avi|mov|zip|rar|7z)(\?|#|$)/i.test(String(url || '')) ||
    /(workers\.dev|pixeldrain\.com\/api\/file|gpdl\.|hubcdn|r2\.dev|cloudflarestorage\.com)/i.test(String(url || ''));
}

function _hhCleanUrl(url) {
  return String(url || '').trim().replace(/&amp;/g, '&').replace(/ /g, '%20');
}

function _hhQualityFrom(text, fallback) {
  var s = String(text || '');
  if (/2160p|\b4K\b|UHD/i.test(s)) return '2160p';
  if (/1080p/i.test(s)) return '1080p';
  if (/720p/i.test(s)) return '720p';
  if (/480p/i.test(s)) return '480p';
  return fallback || 'Auto';
}

function _hhIsJunkLink(href, text) {
  var h = String(href || '').toLowerCase();
  var t = String(text || '').toLowerCase();
  if (!/^https?:\/\//i.test(h)) return true;
  if (/(google\.com|telegram|t\.me\/|tinyurl|winexch|a-ads|one\.one\.one\.one|snvhost|hubcloud\.fans\/?$|hubcloud\.mov\/drive\/admin|hubcloud\.mov\/?$|\/login|\/register)/i.test(h)) return true;
  if (/(how to download|watch online|tutorial|join|login|register|advertise)/i.test(t)) return true;
  return false;
}

function _hhResolveTarget(target, referer, qualityHint, depth) {
  var url = _hhCleanUrl(target);
  var host = (url.match(/^https?:\/\/([^\/]+)/i) || [])[1] || '';
  host = host.toLowerCase();
  if (/hubcloud\./i.test(host) || /hubcloud\.php/i.test(url)) {
    return _hhHubCloud(url, referer, qualityHint);
  }
  if (_hhLooksDirect(url) && /pixeldrain\.com\/u\//i.test(url)) {
    var id = url.split('/u/')[1].split(/[?#]/)[0];
    url = 'https://pixeldrain.com/api/file/' + id + '?download';
    return Promise.resolve([{ url: url, quality: qualityHint || 'Auto', name: 'Pixeldrain', headers: { 'User-Agent': HH_UA } }]);
  }
  if (_hhLooksDirect(url)) {
    var isHls = /\.m3u8(\?|#|$)/i.test(url);
    return Promise.resolve([{
      url: url,
      quality: qualityHint || _hhQualityFrom(url, 'Auto'),
      name: '4K HDHub',
      isM3u8: isHls,
      type: isHls ? 'hls' : 'mp4',
      headers: { 'User-Agent': HH_UA, 'Referer': referer || HH_BASE + '/' }
    }]);
  }
  if ((depth || 0) > 2) return Promise.resolve([]);
  return _hhGetAbs(url, referer || HH_BASE + '/', 12000).then(function (html) {
    var decoded = _hhDecodeWrapper(html);
    if (decoded) return _hhResolveTarget(decoded, url, qualityHint, (depth || 0) + 1);
    // HubDrive pages list HubCloud buttons; follow the first usable one.
    var anchors = _hhAnchors(html, url);
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      if (_hhIsJunkLink(a.href, a.text)) continue;
      if (/hubcloud|hubdrive|greenmotors|gadgetsweb/i.test(a.href) || /hubcloud/i.test(a.text)) {
        return _hhResolveTarget(a.href, url, qualityHint, (depth || 0) + 1);
      }
    }
    return [];
  }).catch(function () { return []; });
}

function _hhHubCloud(url, referer, qualityHint) {
  return _hhGetAbs(url, referer || HH_BASE + '/', 12000).then(function (page1) {
    var next = '';
    var dl = /<a\b[^>]*id=["']download["'][^>]*>/i.exec(page1);
    if (dl) next = _hhAttr(dl[0], 'href');
    if (!next) {
      var varUrl = /var\s+url\s*=\s*['"]([^'"]+)['"]/i.exec(page1);
      if (varUrl) next = varUrl[1];
    }
    if (!next) {
      var hub = /href=["'](https?:\/\/[^"']*hubcloud\.php[^"']+)["']/i.exec(page1);
      if (hub) next = hub[1];
    }
    var nextAbs = next ? _hhCleanUrl(absUrl(next, url)) : '';
    if (!nextAbs || nextAbs === url) {
      // The page may already list the server buttons.
      return _hhCollectHubButtons(page1, url, qualityHint);
    }
    return _hhGetAbs(nextAbs, url, 12000).then(function (page2) {
      var out = _hhCollectHubButtons(page2, nextAbs, qualityHint);
      if (out.length) return out;
      return _hhCollectHubButtons(page1, url, qualityHint);
    }).catch(function () {
      return _hhCollectHubButtons(page1, url, qualityHint);
    });
  }).catch(function () { return []; });
}

function _hhCollectHubButtons(html, pageUrl, qualityHint) {
  var out = [];
  var seen = {};
  var anchors = _hhAnchors(html, pageUrl);
  var extraQuality = _hhQualityFrom(html, qualityHint);
  for (var i = 0; i < anchors.length; i++) {
    var a = anchors[i];
    if (_hhIsJunkLink(a.href, a.text) && !_hhLooksDirect(a.href)) continue;
    var href = _hhCleanUrl(a.href);
    var cls = (/(<a\b[^>]*>)/i.exec(a.html) || [''])[0];
    var isButton = /btn-success|btn-primary|btn-lg|download/i.test(cls);
    var isMedia = _hhLooksDirect(href);
    var labelWanted = /(fsl|pixel|download file|s3 server|buzz|mega|gdrive|direct|click here to download)/i.test(a.text);
    if (!isMedia && !isButton && !labelWanted) {
      // Some mirrors emit bare anchors without classes; keep known file hosts.
      if (!/(gamerxyt|fsl|gpdl|hubcdn|r2\.dev|workers\.dev|pixeldrain|cloudflarestorage)/i.test(href)) continue;
    }
    if (/pixeldrain\.com\/u\//i.test(href)) {
      var pid = href.split('/u/')[1].split(/[?#]/)[0];
      href = 'https://pixeldrain.com/api/file/' + pid + '?download';
    }
    // Skip intermediate gamerxyt pages unless the URL itself is the final file.
    if (/gamerxyt\.com\/hubcloud\.php/i.test(href)) continue;
    if (!_hhLooksDirect(href)) {
      // Accept FSL/S3 hosts that stream without a file extension.
      if (!/(fsl\.|fslv2|gpdl\.|hubcdn|r2\.dev|workers\.dev|pixeldrain)/i.test(href)) continue;
    }
    if (seen[href]) continue;
    seen[href] = true;
    var isHls = /\.m3u8(\?|#|$)/i.test(href);
    var qText = (a.text + ' ' + href + ' ' + (a.html || ''));
    out.push({
      url: href,
      quality: _hhQualityFrom(qText, extraQuality),
      name: 'HubCloud',
      source: 'HubCloud',
      isM3u8: isHls,
      type: isHls ? 'hls' : 'mp4',
      headers: {
        'User-Agent': HH_UA,
        'Referer': pageUrl || (HH_BASE + '/')
      }
    });
    if (out.length >= 6) break;
  }
  // Fallback: inline JSON or script holding a direct media URL.
  if (!out.length) {
    var m = /https?:\\?\/\\?\/[^"'\s<>]+?\.(?:m3u8|mp4|mkv)(?:\?[^"'\s<>]*)?/i.exec(html || '');
    if (m) {
      var direct = m[0].replace(/\\\//g, '/');
      out.push({
        url: direct,
        quality: _hhQualityFrom(direct, qualityHint || 'Auto'),
        name: 'HubCloud',
        isM3u8: /\.m3u8/i.test(direct),
        headers: { 'User-Agent': HH_UA, 'Referer': pageUrl || (HH_BASE + '/') }
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// getVideoSources
// ---------------------------------------------------------------------------

function _hhParseEpisodeData(data) {
  var s = String(data || '').trim();
  var out = { pageUrl: '', season: 0, episode: 0, pack: false, movie: false };
  var q = s.indexOf('?');
  var pagePart = q >= 0 ? s.slice(q + 1) : '';
  // Actual shape: 4k://<encoded page URL>?s=..&e=.. (the '?' belongs to the data
  // URI itself, so split the encoded page URL at the first '#' marker below).
  var raw = s.indexOf('4k://') === 0 ? s.slice(5) : s;
  var hash = raw.indexOf('#');
  if (hash >= 0) {
    try { out.pageUrl = decodeURIComponent(raw.slice(0, hash)); } catch (e) { out.pageUrl = raw.slice(0, hash); }
    pagePart = raw.slice(hash + 1);
  } else {
    var qm = raw.indexOf('?');
    if (qm >= 0) {
      try { out.pageUrl = decodeURIComponent(raw.slice(0, qm)); } catch (e) { out.pageUrl = raw.slice(0, qm); }
      pagePart = raw.slice(qm + 1);
    } else {
      try { out.pageUrl = decodeURIComponent(raw); } catch (e) { out.pageUrl = raw; }
      pagePart = '';
    }
  }
  var parts = pagePart.split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0] === 's') out.season = parseInt(kv[1], 10) || 0;
    else if (kv[0] === 'e') out.episode = parseInt(kv[1], 10) || 0;
    else if (kv[0] === 'pack') out.pack = kv[1] === '1';
    else if (kv[0] === 'movie') out.movie = kv[1] === '1';
  }
  return out;
}

// The host accepts an opaque episode string. We store it as
// `4k://<encoded page URL>#s=1&e=2` so the '?' inside query values never
// collides with the wrapper's own separator.
function _hhEpisodeData(pageUrl, params) {
  return '4k://' + encodeURIComponent(pageUrl) + '#' + params;
}

function _hhSelectDownloadAnchors(html, info) {
  var text = String(html || '');
  var styleEnd = text.lastIndexOf('</style>');
  if (styleEnd > 0) text = text.slice(styleEnd);
  var chunks = [];
  if (info.movie || (!info.season && !info.episode)) {
    var re = /<div\b[^>]*class=["'][^"']*download-item[^"']*["'][^>]*>/gi;
    var starts = [];
    var m;
    while ((m = re.exec(text)) !== null) starts.push(m.index);
    for (var i = 0; i < starts.length; i++) {
      var end = i + 1 < starts.length ? starts[i + 1] : text.length;
      chunks.push(text.slice(starts[i], end));
    }
  } else {
    var blocks = _hhSeasonBlocks(text);
    for (var b = 0; b < blocks.length; b++) {
      if (_hhSeasonOf(blocks[b]) !== info.season) continue;
      var items = _hhEpisodeItems(blocks[b]);
      var matched = 0;
      if (!info.pack && info.episode > 0) {
        for (var j = 0; j < items.length; j++) {
          if (items[j].number === info.episode) {
            chunks.push(items[j].html);
            matched++;
          }
        }
      }
      if (!matched) chunks.push(blocks[b]);
    }
  }
  // Collect download anchors: prefer anchors pointing at wrappers/file hosts.
  var out = [];
  var seen = {};
  for (var c = 0; c < chunks.length; c++) {
    var chunk = chunks[c];
    var quality = _hhQualityFrom(chunk, 'Auto');
    var anchors = _hhAnchors(chunk, info.pageUrl || _hhBase);
    for (var a = 0; a < anchors.length; a++) {
      var anchor = anchors[a];
      var href = _hhCleanUrl(anchor.href);
      if (!/^https?:\/\//i.test(href)) continue;
      if (seen[href]) continue;
      var host = (href.match(/^https?:\/\/([^\/]+)/i) || [])[1] || '';
      host = host.toLowerCase();
      var wantedHost = /(greenmotors|gadgetsweb|hubcloud|hubdrive|nexdrive|gdflix|vgmlinks|pixeldrain|fsl|gamerxyt)/i.test(host);
      var wantedText = /(download|hubcloud|hubdrive|fsl|pixel|server)/i.test(anchor.text);
      var isDirect = _hhLooksDirect(href);
      if (!wantedHost && !wantedText && !isDirect) continue;
      if (host.indexOf('4khdhub') >= 0 || host.indexOf('hdhub4u') >= 0) continue;
      if (/(telegram|t\.me|twitter|facebook|instagram|whatsapp)/i.test(host)) continue;
      seen[href] = true;
      out.push({ href: href, text: anchor.text, quality: quality });
    }
  }
  return out;
}

function getVideoSources(data, fast) {
  var info = _hhParseEpisodeData(data);
  if (!info.pageUrl || !/^https?:\/\//i.test(info.pageUrl)) {
    return Promise.reject(new Error('4K HDHub: invalid episode data'));
  }
  var pageUrl = info.pageUrl;
  return _hhGetAbs(pageUrl, _hhBase + '/', 18000).then(function (html) {
    var links = _hhSelectDownloadAnchors(html, info);
    if (!links.length) throw new Error('4K HDHub: no download links on page');
    var picked = links.slice(0, 6);
    return Promise.all(picked.map(function (link) {
      return _hhResolveTarget(link.href, pageUrl, link.quality, 0)
        .catch(function () { return []; });
    })).then(function (groups) {
      var out = [];
      var seen = {};
      for (var i = 0; i < groups.length; i++) {
        var group = groups[i] || [];
        for (var j = 0; j < group.length; j++) {
          var src = group[j];
          if (!src || !src.url || seen[src.url]) continue;
          seen[src.url] = true;
          out.push(src);
        }
      }
      if (!out.length) throw new Error('4K HDHub: no playable links resolved');
      return { sources: out, subtitles: [] };
    });
  });
}
