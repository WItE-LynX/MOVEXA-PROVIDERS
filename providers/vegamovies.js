// VegaMovies provider for MOVEXA — MIT License
// Site: rotating domains (vegamovies.navy, vegamovies4u.co.in, vegamovies.mq)
//
// Implements getInfo, getHome, getHomePage, popular, search, getDetail,
// getEpisodes and getVideoSources. VegaMovies runs DLE with a Typesense search
// proxy; content pages expose HubCloud / VCloud / GDFlix / NexDrive links
// wrapped in redirect pages. Resolution below follows those wrappers to a
// direct file/stream URL where possible and falls back to returning the
// innermost embed URL unchanged.

var VG_BASE = 'https://vegamovies.navy';
var VG_ALT_BASES = ['https://vegamovies4u.co.in', 'https://vegamovies.mq', 'https://vegamovies.com'];
var VG_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
var _vgBase = VG_BASE;

function _vgBases() {
  var out = [_vgBase];
  var all = [VG_BASE].concat(VG_ALT_BASES);
  for (var i = 0; i < all.length; i++) {
    if (out.indexOf(all[i]) === -1) out.push(all[i]);
  }
  return out;
}

function _vgHeaders(extra) {
  var out = {
    'User-Agent': VG_UA,
    'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
  };
  if (extra) for (var k in extra) out[k] = extra[k];
  return out;
}

function _vgTryBases(buildUrl, parse, extraHeaders, timeoutMs, label) {
  var bases = _vgBases();
  var index = 0;
  var lastError = null;
  function attempt() {
    if (index >= bases.length) {
      return Promise.reject(lastError || new Error('VegaMovies: ' + (label || 'request') + ' failed'));
    }
    var base = bases[index++];
    var url = buildUrl(base);
    return fetch(url, {
      headers: _vgHeaders(extraHeaders),
      timeoutMs: timeoutMs || 15000
    }).then(function (res) {
      if (!res.ok) throw new Error('VegaMovies: HTTP ' + res.status);
      var parsed = parse(res.body || '', base, res);
      if (parsed == null || (Array.isArray(parsed) && !parsed.length)) {
        throw new Error('VegaMovies: empty response');
      }
      _vgBase = base;
      return parsed;
    }).catch(function (err) {
      lastError = err;
      if (index >= bases.length) throw err;
      return attempt();
    });
  }
  return attempt();
}

function _vgGet(path, referer, timeoutMs) {
  return _vgTryBases(function (base) {
    return /^https?:\/\//i.test(path) ? path : base + path;
  }, function (body) { return body; }, referer ? { 'Referer': referer } : null, timeoutMs, 'page');
}

function _vgGetAbs(url, referer, timeoutMs) {
  var headers = _vgHeaders(referer ? { 'Referer': referer } : null);
  return fetch(url, { headers: headers, timeoutMs: timeoutMs || 15000, followRedirects: true })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return { body: res.body || '', url: res.url || url };
    });
}

function _vgAttr(tag, name) {
  var m = new RegExp(name + '\\s*=\\s*["\']([^"\']*)["\']', 'i').exec(tag || '');
  return m ? m[1] : '';
}

function _vgStrip(html) {
  return htmlText(html || '');
}

function _vgB64Text(input) {
  var s = String(input || '').replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  var bytes = base64ToBytes(s);
  var out = '';
  for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

function _vgRot13(input) {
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

// Reverses the gadgetsweb/greenmotors redirect wrapper:
//   atob(atob(payload)) -> rot13 -> atob -> JSON { o: atob(url) }
// Also understands simpler single/double base64 URL wrappers used by vcloud.
function _vgDecodeScriptPayload(html) {
  var text = String(html || '');
  var m = /['"]o['"]\s*,\s*['"]([A-Za-z0-9+/=_-]{16,})['"]/.exec(text);
  if (m) {
    try {
      var step1 = _vgB64Text(m[1]);
      var step2 = _vgB64Text(step1);
      var step3 = _vgRot13(step2);
      var json = _vgB64Text(step3);
      var obj = JSON.parse(json);
      var o = obj && (obj.o || obj.url || obj.link);
      if (o) {
        var dest = _vgB64Text(o);
        if (/^https?:\/\//i.test(dest)) return dest.trim();
      }
    } catch (e) {}
  }
  // vcloud-style: atob(atob('...'))
  var nested = /atob\s*\(\s*atob\s*\(\s*['"]([A-Za-z0-9+/=_-]{12,})['"]\s*\)\s*\)/.exec(text);
  if (nested) {
    try {
      var a = _vgB64Text(nested[1]);
      var b = _vgB64Text(a);
      if (/^https?:\/\//i.test(b)) return b.trim();
    } catch (e2) {}
  }
  // single atob('...') holding a URL
  var single = /atob\s*\(\s*['"]([A-Za-z0-9+/=_-]{12,})['"]\s*\)/.exec(text);
  if (single) {
    try {
      var u = _vgB64Text(single[1]);
      if (/^https?:\/\//i.test(u)) return u.trim();
    } catch (e3) {}
  }
  var direct = /(?:var|let|const)\s+(?:url|link|redirect)\s*=\s*['"](https?:\/\/[^'"]+)['"]/i.exec(text);
  if (direct) return direct[1].replace(/\\\//g, '/');
  return '';
}

// ---------------------------------------------------------------------------
// Listing / search parsing
// ---------------------------------------------------------------------------

function _vgLooksPostUrl(url) {
  var s = String(url || '');
  if (!/^https?:\/\//i.test(s)) return false;
  if (/\.(js|css|png|jpe?g|webp|gif|svg|ico|xml|json)(\?|#|$)/i.test(s)) return false;
  if (/\/(category|tag|genre|page|search|wp-|feed|author|download|register|login|contact|dmca|privacy|disclaimer|how-to|telegram|request)(\/|\?|$)/i.test(s)) return false;
  if (/[?&](s|do|p)=/i.test(s)) return false;
  return /\/(?:[a-z0-9-]+\/?)$/i.test(s);
}

function _vgParseCards(html, base) {
  var text = String(html || '');
  var out = [];
  var seen = {};
  var re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(text)) !== null) {
    var open = m[1] || '';
    var href = _vgAttr(open, 'href');
    if (!href || href === '#') continue;
    var abs = absUrl(href.replace(/&amp;/g, '&'), base || _vgBase);
    if (!_vgLooksPostUrl(abs)) continue;
    var key = abs.replace(/\/+$/, '');
    var inner = m[2] || '';
    var imgTag = /<img\b[^>]*>/i.exec(inner);
    var cls = _vgAttr(open, 'class');
    var hasImg = !!imgTag;
    var parentCard = /poster|movie|card|thumb|item|box|image/i.test(cls);
    if (!hasImg && !parentCard) {
      // Text-only links inside content (downloads, related titles) are skipped
      // unless wrapped in a card-ish class.
      continue;
    }
    var title = _vgStrip(inner);
    if (!title && imgTag) title = _vgAttr(imgTag[0], 'alt') || _vgAttr(imgTag[0], 'title');
    title = _vgStrip(title || '');
    var cover = '';
    if (imgTag) {
      cover = _vgAttr(imgTag[0], 'data-src') || _vgAttr(imgTag[0], 'data-lazy-src') ||
        _vgAttr(imgTag[0], 'src') || _vgAttr(imgTag[0], 'data-original');
      if (cover) cover = absUrl(cover, base || _vgBase);
      if (cover.indexOf('data:image') === 0) cover = '';
    }
    var year = '';
    var ym = /\((\d{4})\)/.exec(title);
    if (ym) year = ym[1];
    var entry = seen[key];
    if (!entry) {
      entry = { title: '', url: abs, cover: '', year: year || undefined, type: 'movie' };
      seen[key] = entry;
      out.push(entry);
    }
    if (title && (!entry.title || entry.title.length < title.length)) entry.title = title;
    if (cover && !entry.cover) entry.cover = cover;
    if (/season|series|episode/i.test(title) || /-season-\d+|-series-/i.test(abs)) {
      entry.type = 'series';
    }
  }
  // Drop cards without titles unless a cover exists; synthesize from slug.
  var filtered = [];
  for (var i = 0; i < out.length; i++) {
    var card = out[i];
    if (!card.title) {
      if (!card.cover) continue;
      var slug = card.url.replace(/^https?:\/\/[^\/]+\//, '').replace(/\/$/, '').split('/').pop();
      slug = slug.replace(/-/g, ' ');
      card.title = slug.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    }
    filtered.push(card);
  }
  return filtered;
}

function _vgParseTypesense(json) {
  var out = [];
  if (!json || typeof json !== 'object') return out;
  var hits = json.hits || (json.data && json.data.hits) || [];
  if (Array.isArray(hits)) {
    for (var i = 0; i < hits.length; i++) {
      var doc = hits[i] && (hits[i].document || hits[i]);
      if (!doc) continue;
      var permalink = doc.permalink || doc.url || doc.link || '';
      var title = doc.post_title || doc.title || doc.name || '';
      if (!permalink || !title) continue;
      var yearM = /\((\d{4})\)/.exec(title);
      out.push({
        title: String(title),
        url: absUrl(String(permalink), _vgBase),
        cover: doc.poster || doc.image || doc.thumbnail || '',
        year: yearM ? parseInt(yearM[1], 10) : undefined,
        type: /season|series|episode/i.test(title) ? 'series' : 'movie'
      });
    }
  }
  if (!out.length && Array.isArray(json.data)) {
    out = _vgParseTypesense({ hits: json.data });
  }
  if (!out.length && Array.isArray(json.results)) {
    for (var r = 0; r < json.results.length; r++) {
      var part = _vgParseTypesense(json.results[r]);
      for (var j = 0; j < part.length; j++) out.push(part[j]);
    }
  }
  return out;
}

function getInfo() {
  return {
    name: 'VegaMovies',
    lang: 'en',
    baseUrl: VG_BASE,
    logo: VG_BASE + '/favicon.ico',
    type: 'movie',
    version: '1.0.0'
  };
}

function getHome(opts) {
  return _vgGet('/', null, 15000).then(function (html) {
    var cards = _vgParseCards(html, _vgBase).slice(0, 30);
    if (!cards.length) return [];
    return [{ id: 'latest', title: 'Latest Movies & Series', items: cards }];
  });
}

function getHomePage(rowId, page, opts) {
  var p = Math.max(1, parseInt(page, 10) || 1);
  var id = String(rowId || 'latest');
  var basePath = '';
  if (id === 'latest' || id === 'home') basePath = '/';
  else if (id.charAt(0) === '/') basePath = id;
  else basePath = '/' + id.replace(/^\/+/, '') + '/';
  var path = p > 1 ? '/page/' + p + '/' : basePath;
  if (p > 1 && basePath !== '/') path = basePath.replace(/\/$/, '') + '/page/' + p + '/';
  return _vgGet(path, null, 15000).then(function (html) {
    var cards = _vgParseCards(html, _vgBase);
    if (!cards.length && p > 1) {
      return _vgGet('/page/' + p + '/', null, 15000).then(function (html2) {
        return _vgParseCards(html2, _vgBase).slice(0, 30);
      });
    }
    return cards.slice(0, 30);
  });
}

function popular(opts) {
  return getHomePage('latest', 1, opts);
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).trim();
  if (!q) return Promise.resolve([]);
  var p = Math.max(1, parseInt(page, 10) || 1);
  // Primary: Typesense proxy JSON.
  var typesense = _vgTryBases(function (base) {
    return base + '/search.php?q=' + encodeURIComponent(q) + '&page=' + p;
  }, function (body) {
    var j;
    try { j = JSON.parse(body || 'null'); } catch (e) { return null; }
    return _vgParseTypesense(j);
  }, { 'Accept': 'application/json, text/plain, */*' }, 12000, 'search').catch(function () { return null; });
  return typesense.then(function (results) {
    if (results && results.length) return results.slice(0, 40);
    // Fallback: DLE search page.
    var searchPath = '/?do=search&subaction=search&story=' + encodeURIComponent(q) +
      (p > 1 ? '&page=' + p : '');
    return _vgGet(searchPath, null, 15000).then(function (html) {
      var cards = _vgParseCards(html, _vgBase);
      if (cards.length) return cards.slice(0, 40);
      var shortPath = '/search/' + encodeURIComponent(q) + (p > 1 ? '/page/' + p + '/' : '/');
      return _vgGet(shortPath, null, 12000).then(function (html2) {
        return _vgParseCards(html2, _vgBase).slice(0, 40);
      });
    }).catch(function () { return []; });
  });
}

// ---------------------------------------------------------------------------
// Detail / episodes
// ---------------------------------------------------------------------------

function _vgContentSlice(html) {
  var text = String(html || '');
  var startMatch = /<div\b[^>]*class=["'][^"']*(?:entry-content|post-content|article-content|movie-content|content-area|page-content|post-body|single-content)[^"']*["'][^>]*>/i.exec(text);
  if (startMatch) {
    var from = startMatch.index;
    // Cut at the next major footer/related block if we can find one.
    var tail = text.slice(from + startMatch[0].length);
    var endMatch = /<div\b[^>]*class=["'][^"']*(?:related|comments|sidebar|footer|post-nav|navigation)[^"']*["']/i.exec(tail);
    if (endMatch) return tail.slice(0, endMatch.index);
    return tail;
  }
  var bodyMatch = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(text);
  if (bodyMatch) return bodyMatch[1];
  return text;
}

function _vgIsDownloadish(href, text) {
  var h = String(href || '').toLowerCase();
  var t = String(text || '').toLowerCase();
  if (!/^https?:\/\//i.test(h)) return false;
  if (/(google\.com|telegram|t\.me\/|twitter|facebook|whatsapp|instagram|youtube|tinyurl\.com\/.*tutorial|how\s*to\s*download)/i.test(h)) return false;
  if (/(how to download|watch online|join telegram|join our|tutorial|request|report)/i.test(t)) return false;
  if (/(hubcloud|hubdrive|vcloud|gdflix|gdrive|nexdrive|drivebot|vgmlinks|greenmotors|gadgetsweb|pixeldrain|fsl|dropgalaxy|filepress|workers\.dev|googleusercontent|fastdl|katfile|upfiles|filesfly)/i.test(h)) return true;
  if (/\.(mkv|mp4|m3u8|webm|zip|rar|7z)(\?|#|$)/i.test(h)) return true;
  if (/download/i.test(t) && /(720p|1080p|2160p|480p|hdrip|web-dl|webrip|bluray|hevc|x264|x265)/i.test(t)) return true;
  return false;
}

function _vgExtractDownloadLinks(html, pageUrl) {
  var content = _vgContentSlice(html);
  var out = [];
  var seen = {};
  var re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(content)) !== null) {
    var open = m[1] || '';
    var href = _vgAttr(open, 'href');
    if (!href || href.indexOf('javascript:') === 0 || href === '#') continue;
    href = absUrl(href.replace(/&amp;/g, '&').trim(), pageUrl || _vgBase);
    var text = _vgStrip(m[2] || '');
    var cls = _vgAttr(open, 'class');
    if (seen[href]) continue;
    var wantedHost = /(hubcloud|hubdrive|vcloud|gdflix|gdrive|nexdrive|drivebot|vgmlinks|greenmotors|gadgetsweb|pixeldrain|fsl|dropgalaxy|filepress|workers\.dev|googleusercontent|fastdl)/i.test(href);
    var wantedClass = /btn|download|button|dl/i.test(cls);
    var wantedText = /(download|hubcloud|vcloud|gdflix|gdrive|nexdrive|drivebot|vgmlinks|720p|1080p|2160p|480p|4k|hevc)/i.test(text);
    if (!wantedHost && !_vgIsDownloadish(href, text) && !(wantedClass && wantedText)) continue;
    if (/(telegram|t\.me|twitter|facebook|whatsapp|instagram|youtube|google\.com\/search)/i.test(href)) continue;
    seen[href] = true;
    var quality = _vgQualityFrom(text + ' ' + href, 'Auto');
    var season = 0;
    var episode = 0;
    var sm = /\bS(\d{1,2})\s*E(\d{1,4})\b/i.exec(text);
    if (sm) {
      season = parseInt(sm[1], 10);
      episode = parseInt(sm[2], 10);
    } else {
      var em = /\b(?:Episode|Ep\.?)\s*[-:#]?\s*(\d{1,4})\b/i.exec(text);
      if (em) episode = parseInt(em[1], 10);
      var seM = /\bSeason\s*(\d{1,2})\b/i.exec(text);
      if (seM) season = parseInt(seM[1], 10);
    }
    out.push({ href: href, text: text, quality: quality, season: season, episode: episode });
  }
  return out;
}

function _vgPad(n) {
  return (n < 10 ? '0' : '') + n;
}

function _vgParseMedia(html, pageUrl) {
  var title = '';
  var h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1) title = _vgStrip(h1[1]);
  if (!title) {
    var ogT = /<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html) ||
      /<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:title["']/i.exec(html);
    title = ogT ? _vgStrip(ogT[1]) : '';
  }
  title = title.replace(/\s*[-|]\s*(VegaMovies.*)$/i, '').trim();
  var cover = '';
  var ogImg = /<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html);
  if (ogImg) cover = ogImg[1];
  if (!cover) {
    var poster = /<img\b[^>]*class=["'][^"']*(?:poster|wp-post-image|featured|movie)[^"']*["'][^>]*>/i.exec(html);
    if (poster) cover = _vgAttr(poster[0], 'src') || _vgAttr(poster[0], 'data-src');
  }
  if (cover) cover = absUrl(cover, pageUrl);
  var desc = '';
  var descMeta = /<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i.exec(html);
  if (descMeta) desc = _vgStrip(descMeta[1]);
  if (!desc) {
    var content = _vgContentSlice(html);
    var p = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(content);
    if (p) desc = _vgStrip(p[1]);
  }
  var yearM = /\((\d{4})\)/.exec(title) || /(?:Released|Year)[^0-9]{0,20}((?:19|20)\d{2})/i.exec(html);
  var links = _vgExtractDownloadLinks(html, pageUrl);
  var hasEpisodeMarkers = false;
  for (var i = 0; i < links.length; i++) {
    if (links[i].episode > 0 || /season\s*\d+\s*(complete|full)|complete\s*season/i.test(links[i].text)) {
      hasEpisodeMarkers = true;
      break;
    }
  }
  var isSeries = hasEpisodeMarkers || /season\s*\d+|web\s*series|tv\s*series|episode\s*\d+/i.test(title);
  var episodes = [];
  if (hasEpisodeMarkers) {
    // One episode entry per distinct (season, episode) label. Download links
    // are re-collected at resolution time; the episode key is carried in data.
    var seen = {};
    for (var j = 0; j < links.length; j++) {
      var l = links[j];
      var epNo = l.episode;
      if (!epNo) continue;
      var se = l.season || 1;
      var key = se + ':' + epNo;
      if (seen[key]) continue;
      seen[key] = true;
      episodes.push({
        title: 'S' + _vgPad(se) + 'E' + _vgPad(epNo),
        number: epNo,
        season: se,
        url: _vgEpisodeData(pageUrl, se, epNo, false)
      });
    }
    episodes.sort(function (a, b) {
      if (a.season !== b.season) return a.season - b.season;
      return a.number - b.number;
    });
  }
  if (!episodes.length) {
    episodes.push({
      title: isSeries ? 'Full Season / Pack' : 'Full Movie',
      number: 1,
      url: _vgEpisodeData(pageUrl, 0, 0, true)
    });
  }
  return {
    title: title || 'VegaMovies',
    url: pageUrl,
    cover: cover,
    description: desc,
    year: yearM ? parseInt(yearM[1], 10) : undefined,
    type: isSeries ? 'series' : 'movie',
    episodes: episodes
  };
}

function _vgEpisodeData(pageUrl, season, episode, full) {
  return 'vg://' + encodeURIComponent(pageUrl) + '#' +
    's=' + (season || 0) + '&e=' + (episode || 0) + '&full=' + (full ? '1' : '0');
}

function _vgParseEpisodeData(data) {
  var s = String(data || '').trim();
  var out = { pageUrl: '', season: 0, episode: 0, full: false };
  var raw = s.indexOf('vg://') === 0 ? s.slice(5) : s;
  var part = '';
  var hash = raw.indexOf('#');
  if (hash >= 0) {
    part = raw.slice(hash + 1);
    raw = raw.slice(0, hash);
  } else {
    // Tolerate a literal page URL with its own query string.
    if (/^https?%3A/i.test(raw) || /^https?:\/\//i.test(raw)) {
      var qm = raw.indexOf('?');
      if (qm >= 0) {
        part = raw.slice(qm + 1);
        raw = raw.slice(0, qm);
      }
    }
  }
  try { out.pageUrl = decodeURIComponent(raw); } catch (e) { out.pageUrl = raw; }
  var parts = part.split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0] === 's') out.season = parseInt(kv[1], 10) || 0;
    else if (kv[0] === 'e') out.episode = parseInt(kv[1], 10) || 0;
    else if (kv[0] === 'full') out.full = kv[1] === '1';
  }
  return out;
}

function getDetail(url, opts) {
  var raw = String(url || '').trim();
  if (raw.indexOf('vg://') === 0) raw = _vgParseEpisodeData(raw).pageUrl;
  var pageUrl = absUrl(raw, _vgBase);
  if (!/^https?:\/\//i.test(pageUrl)) return Promise.reject(new Error('VegaMovies: invalid title URL'));
  return _vgGetAbs(pageUrl, _vgBase + '/', 18000).then(function (res) {
    return _vgParseMedia(res.body, res.url || pageUrl);
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (media) { return media.episodes; });
}

// ---------------------------------------------------------------------------
// Link resolution
// ---------------------------------------------------------------------------

function _vgCleanUrl(url) {
  return String(url || '').trim().replace(/&amp;/g, '&').replace(/ /g, '%20');
}

function _vgQualityFrom(text, fallback) {
  var s = String(text || '');
  if (/2160p|\b4K\b|UHD/i.test(s)) return '2160p';
  if (/1080p/i.test(s)) return '1080p';
  if (/720p/i.test(s)) return '720p';
  if (/480p/i.test(s)) return '480p';
  return fallback || 'Auto';
}

function _vgLooksDirect(url) {
  return /\.(mkv|mp4|m3u8|webm|avi|mov|zip|rar|7z)(\?|#|$)/i.test(String(url || '')) ||
    /(workers\.dev|pixeldrain\.com\/api\/file|hubcdn|r2\.dev|cloudflarestorage\.com|googleusercontent\.com)/i.test(String(url || ''));
}

function _vgIsJunk(href, text) {
  var h = String(href || '').toLowerCase();
  var t = String(text || '').toLowerCase();
  if (!/^https?:\/\//i.test(h)) return true;
  if (/(google\.com|telegram|t\.me\/|tinyurl|twitter|facebook|whatsapp|instagram|youtube|winexch|a-ads|one\.one\.one\.one)/i.test(h)) return true;
  if (/(how to download|watch online|tutorial|join|login|register|advertise|request)/i.test(t)) return true;
  if (/\/(login|register|admin|wp-login\.php)(\/|\?|$)/i.test(h)) return true;
  return false;
}

function _vgAnchors(html, baseUrl) {
  var text = String(html || '');
  var out = [];
  var re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(text)) !== null) {
    var open = m[1] || '';
    var href = _vgAttr(open, 'href');
    if (!href || href.indexOf('javascript:') === 0 || href === '#') continue;
    href = absUrl(href.replace(/&amp;/g, '&'), baseUrl || _vgBase);
    out.push({ href: href, text: _vgStrip(m[2] || ''), html: m[0], cls: _vgAttr(open, 'class') });
  }
  return out;
}

function _vgDirectSource(url, referer, quality, name) {
  var clean = _vgCleanUrl(url);
  if (/pixeldrain\.com\/u\//i.test(clean)) {
    var pid = clean.split('/u/')[1].split(/[?#]/)[0];
    clean = 'https://pixeldrain.com/api/file/' + pid + '?download';
  }
  var isHls = /\.m3u8(\?|#|$)/i.test(clean);
  return {
    url: clean,
    quality: _vgQualityFrom(clean + ' ' + (quality || ''), quality || 'Auto'),
    name: name || 'VegaMovies',
    source: name || 'VegaMovies',
    isM3u8: isHls,
    type: isHls ? 'hls' : 'mp4',
    headers: { 'User-Agent': VG_UA, 'Referer': referer || (VG_BASE + '/') }
  };
}

// Extracts direct file buttons from a HubCloud/GDFlix/VCloud style page.
function _vgCollectDirectButtons(html, pageUrl, qualityHint) {
  var out = [];
  var seen = {};
  var anchors = _vgAnchors(html, pageUrl);
  var extraQuality = _vgQualityFrom(html, qualityHint);
  for (var i = 0; i < anchors.length; i++) {
    var a = anchors[i];
    var href = _vgCleanUrl(a.href);
    if (_vgIsJunk(href, a.text) && !_vgLooksDirect(href)) continue;
    var isDirect = _vgLooksDirect(href);
    var labelWanted = /(fsl|fslv2|pixel|pixeldrain|download file|s3 server|buzz|mega|gdrive|direct|click here to download|instant|download now)/i.test(a.text);
    var isBtn = /btn|download|button/i.test(a.cls) && /(download|fsl|server|pixel|direct|gdrive|instant)/i.test(a.text + ' ' + a.cls);
    var knownHost = /(gamerxyt\.com\/hubcloud\.php|fsl\.|gpdl\.|hubcdn|r2\.dev|workers\.dev|pixeldrain\.com\/u\/)/i.test(href);
    if (!isDirect && !labelWanted && !isBtn && !knownHost) continue;
    // Prefer resolved targets over intermediate wrapper pages where available.
    if (/gamerxyt\.com\/hubcloud\.php/i.test(href)) continue;
    if (!isDirect && !/(fsl\.|gpdl\.|hubcdn|r2\.dev|workers\.dev|pixeldrain\.com)/i.test(href)) {
      // Some hosts (FSLv2/S3) have no extension; allow when labelled as a server.
      if (!/(fsl|s3 server|pixeldrain|buzzserver|mega|gdrive|direct)/i.test(a.text)) continue;
    }
    if (seen[href]) continue;
    seen[href] = true;
    var src = _vgDirectSource(href, pageUrl, _vgQualityFrom(a.text + ' ' + href, extraQuality), 'HubCloud');
    out.push(src);
    if (out.length >= 6) break;
  }
  if (!out.length) {
    var m = /https?:\\?\/\\?\/[^"'\s<>]+?\.(?:m3u8|mp4|mkv)(?:\?[^"'\s<>]*)?/i.exec(html || '');
    if (m) {
      var direct = m[0].replace(/\\\//g, '/');
      out.push(_vgDirectSource(direct, pageUrl, qualityHint, 'VegaMovies'));
    }
  }
  return out;
}

// Resolves a HubCloud page: first page yields a /download or hubcloud.php link,
// second page holds the server buttons (FSL, S3, PixelServer, BuzzServer...).
function _vgHubCloud(url, referer, qualityHint) {
  return _vgGetAbs(url, referer || (VG_BASE + '/'), 12000).then(function (res1) {
    var page1 = res1.body;
    var currentUrl = res1.url || url;
    var next = '';
    // Direct server buttons may already be on the first page.
    var firstButtons = _vgCollectDirectButtons(page1, currentUrl, qualityHint);
    var dl = /<a\b[^>]*id=["']download["'][^>]*>/i.exec(page1);
    if (dl) next = _vgAttr(dl[0], 'href');
    if (!next) {
      var varUrl = /var\s+url\s*=\s*['"]([^'"]+)['"]/i.exec(page1);
      if (varUrl) next = varUrl[1];
    }
    if (!next) {
      var hub = /href=["'](https?:\/\/[^"']*(?:hubcloud\.php|\/download\/[^"']+))["']/i.exec(page1);
      if (hub) next = hub[1];
    }
    var nextAbs = next ? _vgCleanUrl(absUrl(next, currentUrl)) : '';
    if (!nextAbs || nextAbs === currentUrl) {
      if (firstButtons.length) return firstButtons;
      // Follow a likely "Download" button when no id/var url was present.
      var anchors = _vgAnchors(page1, currentUrl);
      for (var i = 0; i < anchors.length; i++) {
        var a = anchors[i];
        if (_vgIsJunk(a.href, a.text)) continue;
        if (/^download$/i.test(a.text) || /btn/i.test(a.cls) && /(hubcloud|download)/i.test(a.href + ' ' + a.text)) {
          if (/hubcloud\.(mov|fans|store|lat|ink|club|cc|site|online|live|space|website|tech|life|world|xyz|top|pro|vip)\/(drive|drive#|admin|$)/i.test(a.href)) continue;
          nextAbs = a.href;
          break;
        }
      }
    }
    if (!nextAbs || nextAbs === currentUrl) return firstButtons;
    return _vgGetAbs(nextAbs, currentUrl, 12000).then(function (res2) {
      var buttons = _vgCollectDirectButtons(res2.body, res2.url || nextAbs, qualityHint);
      if (buttons.length) return buttons;
      return firstButtons;
    }).catch(function () { return firstButtons; });
  }).catch(function () { return []; });
}

// Resolves VCloud / VGMLinks pages. They often embed a double-atob URL token
// that points to a HubCloud page or a direct stream.
function _vgVCloud(url, referer, qualityHint, depth) {
  var d = depth || 0;
  return _vgGetAbs(url, referer || (VG_BASE + '/'), 12000).then(function (res) {
    var body = res.body || '';
    var finalUrl = res.url || url;
    var decoded = _vgDecodeScriptPayload(body);
    if (decoded && decoded !== finalUrl && d < 2) {
      if (/hubcloud/i.test(decoded) || /\/drive\//i.test(decoded) || /hubcloud\.php/i.test(decoded)) {
        return _vgHubCloud(decoded, finalUrl, qualityHint);
      }
      if (_vgLooksDirect(decoded)) {
        return [_vgDirectSource(decoded, finalUrl, qualityHint, 'VCloud')];
      }
      return _vgResolveTarget(decoded, finalUrl, qualityHint, d + 1);
    }
    var buttons = _vgCollectDirectButtons(body, finalUrl, qualityHint);
    if (buttons.length) return buttons;
    // Follow the first button-like anchor to another file host page.
    var anchors = _vgAnchors(body, finalUrl);
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      if (_vgIsJunk(a.href, a.text)) continue;
      if (/(hubcloud|gdflix|gdrive|drive\.google|pixeldrain|fsl|workers\.dev|download)/i.test(a.href + ' ' + a.text)) {
        if (/hubcloud/i.test(a.href)) return _vgHubCloud(a.href, finalUrl, qualityHint);
        if (d < 2) return _vgResolveTarget(a.href, finalUrl, qualityHint, d + 1);
      }
    }
    return [];
  }).catch(function () { return []; });
}

// GDFlix / GDrivePress / DriveBot wrappers: page holds a var url / download
// button or a base64 token; follow once to the final host.
function _vgGdflix(url, referer, qualityHint, depth) {
  var d = depth || 0;
  return _vgGetAbs(url, referer || (VG_BASE + '/'), 12000).then(function (res) {
    var body = res.body || '';
    var finalUrl = res.url || url;
    var decoded = _vgDecodeScriptPayload(body);
    if (decoded && decoded !== finalUrl && d < 2) {
      if (/hubcloud/i.test(decoded)) return _vgHubCloud(decoded, finalUrl, qualityHint);
      return _vgResolveTarget(decoded, finalUrl, qualityHint, d + 1);
    }
    var buttons = _vgCollectDirectButtons(body, finalUrl, qualityHint);
    if (buttons.length) return buttons;
    var anchors = _vgAnchors(body, finalUrl);
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      if (_vgIsJunk(a.href, a.text)) continue;
      if (/(hubcloud|workers\.dev|pixeldrain|drive\.google|gdrive|download|instant)/i.test(a.href + ' ' + a.text) && a.href !== finalUrl) {
        if (d < 2) return _vgResolveTarget(a.href, finalUrl, qualityHint, d + 1);
      }
    }
    return [];
  }).catch(function () { return []; });
}

function _vgNexDrive(url, referer, qualityHint, depth) {
  // NexDrive/DirectDL style links often route through greenmotors/gadgetsweb
  // redirect wrappers and then to HubDrive / HubCloud.
  var d = depth || 0;
  return _vgGetAbs(url, referer || (VG_BASE + '/'), 12000).then(function (res) {
    var body = res.body || '';
    var finalUrl = res.url || url;
    var decoded = _vgDecodeScriptPayload(body);
    if (decoded && decoded !== finalUrl && d < 3) {
      return _vgResolveTarget(decoded, finalUrl, qualityHint, d + 1);
    }
    // HubDrive page: look for HubCloud buttons.
    var anchors = _vgAnchors(body, finalUrl);
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      if (_vgIsJunk(a.href, a.text)) continue;
      if (/hubcloud/i.test(a.href) || /hubcloud/i.test(a.text)) {
        return _vgHubCloud(a.href, finalUrl, qualityHint);
      }
    }
    var buttons = _vgCollectDirectButtons(body, finalUrl, qualityHint);
    if (buttons.length) return buttons;
    for (var j = 0; j < anchors.length; j++) {
      var b = anchors[j];
      if (_vgIsJunk(b.href, b.text)) continue;
      if (/(hubdrive|gdflix|vcloud|vgmlinks|gadgetsweb|greenmotors|drivebot|nexdrive|download)/i.test(b.href) && b.href !== finalUrl && d < 2) {
        return _vgResolveTarget(b.href, finalUrl, qualityHint, d + 1);
      }
    }
    return [];
  }).catch(function () { return []; });
}

function _vgResolveTarget(target, referer, qualityHint, depth) {
  var url = _vgCleanUrl(target);
  var host = ((url.match(/^https?:\/\/([^\/]+)/i) || [])[1] || '').toLowerCase();
  var d = depth || 0;
  if (!/^https?:\/\//i.test(url)) return Promise.resolve([]);
  if (_vgLooksDirect(url) || /pixeldrain\.com\/u\//i.test(url)) {
    return Promise.resolve([_vgDirectSource(url, referer, qualityHint, 'VegaMovies')]);
  }
  if (/hubcloud\./i.test(host) || /hubcloud\.php/i.test(url)) {
    return _vgHubCloud(url, referer, qualityHint);
  }
  if (/vcloud\.|vgmlinks\.|vcloudzip\.|vcloud\.zip/i.test(host)) {
    return _vgVCloud(url, referer, qualityHint, d);
  }
  if (/gdflix\.|gdflix\.pro|gdflix\.dev|gdlink\.|gdrivepress|drivebot\.|gdtot\./i.test(host)) {
    return _vgGdflix(url, referer, qualityHint, d);
  }
  if (/nexdrive\.|greenmotors\.|gadgetsweb\.|drive\.hubdrive|hubdrive\./i.test(host)) {
    return _vgNexDrive(url, referer, qualityHint, d);
  }
  if (d > 2) return Promise.resolve([]);
  // Generic wrapper page: decode script payloads, collect direct buttons, then
  // try one likely outbound download anchor.
  return _vgGetAbs(url, referer || (VG_BASE + '/'), 12000).then(function (res) {
    var body = res.body || '';
    var finalUrl = res.url || url;
    var decoded = _vgDecodeScriptPayload(body);
    if (decoded && decoded !== finalUrl) {
      return _vgResolveTarget(decoded, finalUrl, qualityHint, d + 1);
    }
    var buttons = _vgCollectDirectButtons(body, finalUrl, qualityHint);
    if (buttons.length) return buttons;
    var anchors = _vgAnchors(body, finalUrl);
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      if (_vgIsJunk(a.href, a.text)) continue;
      if (/(hubcloud|vcloud|gdflix|nexdrive|drivebot|vgmlinks|workers\.dev|pixeldrain|download)/i.test(a.href + ' ' + a.text) && a.href !== finalUrl) {
        return _vgResolveTarget(a.href, finalUrl, qualityHint, d + 1);
      }
    }
    return [];
  }).catch(function () { return []; });
}

function _vgSelectForEpisode(links, info) {
  if (info.full || (!info.season && !info.episode)) return links;
  var matched = [];
  for (var i = 0; i < links.length; i++) {
    var l = links[i];
    if (l.episode === info.episode && (!l.season || l.season === info.season)) matched.push(l);
  }
  if (matched.length) return matched;
  // Some posts tag only the episode number, or only the season pack.
  for (var j = 0; j < links.length; j++) {
    if (links[j].episode === info.episode) matched.push(links[j]);
  }
  if (matched.length) return matched;
  return links;
}

function getVideoSources(data, fast) {
  var info = _vgParseEpisodeData(data);
  if (!info.pageUrl || !/^https?:\/\//i.test(info.pageUrl)) {
    return Promise.reject(new Error('VegaMovies: invalid episode data'));
  }
  return _vgGetAbs(info.pageUrl, _vgBase + '/', 18000).then(function (res) {
    var html = res.body || '';
    var pageUrl = res.url || info.pageUrl;
    var all = _vgExtractDownloadLinks(html, pageUrl);
    if (!all.length) throw new Error('VegaMovies: no download links on page');
    var picked = _vgSelectForEpisode(all, info);
    // Resolve a handful in parallel; keep source order stable.
    var targets = picked.slice(0, 8);
    return Promise.all(targets.map(function (link) {
      return _vgResolveTarget(link.href, pageUrl, link.quality, 0)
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
      if (out.length) return { sources: out, subtitles: [] };
      // Last resort: surface the outermost download links so the user can open
      // them in a browser/WebView instead of failing outright.
      var fallback = [];
      for (var k = 0; k < targets.length; k++) {
        var link = targets[k];
        if (!/^https?:\/\//i.test(link.href)) continue;
        fallback.push({
          url: link.href,
          quality: link.quality || 'Auto',
          name: 'VegaMovies',
          isM3u8: false,
          type: 'embed',
          headers: { 'User-Agent': VG_UA, 'Referer': pageUrl }
        });
      }
      if (!fallback.length) throw new Error('VegaMovies: no playable sources found');
      return { sources: fallback, subtitles: [] };
    });
  });
}
