// AniKoto provider for MOVEXA — MIT License
// Site: https://anikototv.to (mirrors: anikototv.bz, anikoto.cz)
//
// Contract (see README.md):
//   getInfo() -> { name, lang, baseUrl, logo, type, version }
//   getHome(opts) -> [{ id, title, items: [{ title, url, cover, type }] }]
//   getHomePage(rowId, page, opts) -> [{ title, url, cover, type }]
//   popular(opts) -> [{ title, url, cover, type }]
//   search(query, page, opts) -> [{ title, url, cover, type }]
//   getDetail(url, opts) -> { title, url, cover, description, episodes: [...] }
//   getEpisodes(url, opts) -> [...]
//   getVideoSources(episodeData, fast) -> { sources: [...], subtitles: [...] }

var AK_BASE = 'https://anikototv.to';
var AK_ALT_BASES = ['https://anikototv.bz', 'https://anikoto.cz'];
var AK_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
var AK_HEADERS = {
  'User-Agent': AK_UA,
  'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9'
};

var _akBase = AK_BASE;

function _akBaseList() {
  var out = [_akBase];
  var all = [AK_BASE].concat(AK_ALT_BASES);
  for (var i = 0; i < all.length; i++) {
    if (out.indexOf(all[i]) === -1) out.push(all[i]);
  }
  return out;
}

function _akHeaders(extra) {
  var out = {};
  for (var k in AK_HEADERS) out[k] = AK_HEADERS[k];
  if (extra) for (var e in extra) out[e] = extra[e];
  return out;
}

function _akGet(path, extraHeaders, timeoutMs) {
  var bases = _akBaseList();
  var index = 0;
  var lastError = null;
  function attempt() {
    if (index >= bases.length) {
      return Promise.reject(lastError || new Error('AniKoto: request failed'));
    }
    var base = bases[index++];
    var url = /^https?:\/\//i.test(path) ? path : base + path;
    return fetch(url, {
      headers: _akHeaders(extraHeaders),
      timeoutMs: timeoutMs || 12000
    }).then(function (res) {
      if (!res.ok) throw new Error('AniKoto: HTTP ' + res.status);
      return res.body || '';
    }).catch(function (err) {
      lastError = err;
      if (index >= bases.length) throw err;
      return attempt();
    });
  }
  return attempt();
}

function _akJson(path, extraHeaders, timeoutMs) {
  return _akGet(path, extraHeaders, timeoutMs).then(function (body) {
    try { return JSON.parse(body || 'null'); }
    catch (e) { throw new Error('AniKoto: bad JSON response'); }
  });
}

function _akXhrHeaders(referer) {
  return {
    'X-Requested-With': 'XMLHttpRequest',
    'Referer': referer || (_akBase + '/home'),
    'Accept': 'application/json, text/javascript, */*; q=0.01'
  };
}

function _akAttr(tag, name) {
  var m = new RegExp(name + '\\s*=\\s*["\']([^"\']*)["\']', 'i').exec(tag || '');
  return m ? m[1] : '';
}

function _akWatchUrl(href, base) {
  if (!href) return '';
  var clean = String(href).replace(/&amp;/g, '&').trim();
  if (!clean || clean === '#') return '';
  var abs = absUrl(clean, base || _akBase);
  abs = abs.split('#')[0];
  return abs;
}

// Every /watch/<slug> link on a page becomes one card. Handles both the home
// cards (anchor wraps poster + title) and the filter grid (poster anchor with
// img[alt] + sibling title anchor).
function _akCardsFromHtml(html, base) {
  var text = String(html || '');
  var re = /<a\b[^>]*href=["']([^"']*\/watch\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  var order = [];
  var byUrl = {};
  var m;
  while ((m = re.exec(text)) !== null) {
    var href = m[1];
    var inner = m[2] || '';
    var abs = _akWatchUrl(href, base);
    if (!abs || !/\/watch\//i.test(abs)) continue;
    // Strip /ep-N or query so every episode anchor maps to the series page.
    var series = abs.replace(/\/ep-\d+\/?$/i, '').replace(/\/+$/, '');
    var img = /<img\b[^>]*>/i.exec(inner);
    var cover = '';
    if (img) {
      cover = _akAttr(img[0], 'data-src') || _akAttr(img[0], 'data-lazy-src') ||
        _akAttr(img[0], 'src');
      if (cover) cover = absUrl(cover, abs);
    }
    var title = htmlText(inner);
    if (!title) title = _akAttr(inner, 'alt') || _akAttr(inner, 'title');
    if (!title && img) title = _akAttr(img[0], 'alt');
    title = htmlText(title || '');
    // Some poster anchors have only an image sibling; the title anchor follows.
    var entry = byUrl[series];
    if (!entry) {
      entry = { title: '', url: series, cover: '', type: 'anime' };
      byUrl[series] = entry;
      order.push(series);
    }
    if (title && (!entry.title || entry.title.length < title.length)) {
      entry.title = title;
    }
    if (cover && !entry.cover) entry.cover = cover;
  }
  var out = [];
  for (var i = 0; i < order.length; i++) {
    var card = byUrl[order[i]];
    if (!card.title) {
      var slug = card.url.split('/watch/')[1] || '';
      slug = slug.split('/')[0].split('?')[0];
      if (!slug) continue;
      card.title = slug.replace(/-[a-z0-9]{4,6}$/i, '').replace(/-/g, ' ');
      card.title = card.title.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    }
    if (/^(home|watch|filter|genre|search)$/i.test(card.title)) continue;
    out.push(card);
  }
  return out;
}

function _akSectionsFromHome(html, base) {
  var text = String(html || '');
  var sections = [];
  var re = /<section\b[^>]*class=["'][^"']*top-table[^"']*["'][^>]*>([\s\S]*?)<\/section>/gi;
  var m;
  while ((m = re.exec(text)) !== null) {
    var block = m[1] || '';
    var openTag = m[0].slice(0, m[0].indexOf('>') + 1);
    var name = _akAttr(openTag, 'data-name');
    var titleMatch = /<a\b[^>]*class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(block);
    var title = titleMatch ? htmlText(titleMatch[1]) : '';
    if (!title) title = name.replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    if (!title) continue;
    var items = _akCardsFromHtml(block, base).slice(0, 30);
    if (!items.length) continue;
    sections.push({ id: name || title.toLowerCase().replace(/\s+/g, '-'), title: title, items: items });
  }
  if (!sections.length) {
    var cards = _akCardsFromHtml(text, base).slice(0, 30);
    if (cards.length) sections.push({ id: 'home', title: 'Latest', items: cards });
  }
  return sections;
}

function getInfo() {
  return {
    name: 'AniKoto',
    lang: 'en',
    baseUrl: AK_BASE,
    logo: AK_BASE + '/favicon.ico',
    type: 'anime',
    version: '1.0.0'
  };
}

function getHome(opts) {
  return _akGet('/home', null, 12000).then(function (html) {
    var sections = _akSectionsFromHome(html, _akBase);
    if (!sections.length) {
      return _akGet('/', null, 12000).then(function (landing) {
        return _akSectionsFromHome(landing, _akBase);
      });
    }
    return sections;
  });
}

function getHomePage(rowId, page, opts) {
  var p = Math.max(1, parseInt(page, 10) || 1);
  var id = String(rowId || 'home');
  var path = '/home';
  if (id === 'new-release') path = '/new-release';
  else if (id === 'new-added') path = '/status/currently-airing';
  else if (id === 'completed') path = '/status/finished-airing';
  else if (id.charAt(0) === '/') path = id;
  if (p > 1) path += (path.indexOf('?') === -1 ? '?' : '&') + 'page=' + p;
  return _akGet(path, null, 12000).then(function (html) {
    return _akCardsFromHtml(html, _akBase).slice(0, 30);
  });
}

function popular(opts) {
  opts = opts || {};
  return _akGet('/home', null, 12000).then(function (html) {
    var sections = _akSectionsFromHome(html, _akBase);
    if (sections.length && sections[0].items.length) return sections[0].items;
    return _akCardsFromHtml(html, _akBase).slice(0, 30);
  });
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).trim();
  if (!q) return Promise.resolve([]);
  var p = Math.max(1, parseInt(page, 10) || 1);
  var path = '/filter?keyword=' + encodeURIComponent(q) + (p > 1 ? '&page=' + p : '');
  return _akGet(path, null, 12000).then(function (html) {
    var cards = _akCardsFromHtml(html, _akBase);
    // Prefer the main grid when present so header/sidebar links are skipped.
    var listStart = html.indexOf('id="list-items"');
    if (listStart >= 0) {
      var scoped = _akCardsFromHtml(html.slice(listStart), _akBase);
      if (scoped.length) cards = scoped;
    }
    var seen = {};
    var out = [];
    for (var i = 0; i < cards.length; i++) {
      if (seen[cards[i].url]) continue;
      seen[cards[i].url] = true;
      out.push(cards[i]);
    }
    return out.slice(0, 40);
  });
}

function _akEpisodesFromId(animeId, referer) {
  var aid = String(animeId || '').trim();
  if (!aid) return Promise.resolve([]);
  var path = '/ajax/episode/list/' + encodeURIComponent(aid) + '?style=grid&vrf=';
  return _akJson(path, _akXhrHeaders(referer), 12000).then(function (j) {
    var html = (j && (j.result || j.html || j.data)) || '';
    if (typeof html !== 'string') html = '';
    var out = [];
    var re = /<a\b[^>]*data-num=["']([^"']+)["'][^>]*>/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var tag = m[0];
      var token = _akAttr(tag, 'data-ids');
      if (!token) continue;
      var num = m[1];
      var slug = _akAttr(tag, 'data-slug') || num;
      var sub = _akAttr(tag, 'data-sub') === '1';
      var dub = _akAttr(tag, 'data-dub') === '1';
      out.push({
        num: num,
        numValue: parseFloat(num) || (out.length + 1),
        slug: slug,
        token: token,
        sub: sub,
        dub: dub
      });
    }
    out.sort(function (a, b) { return a.numValue - b.numValue; });
    return out;
  });
}

function _akEpisodeData(seriesUrl, animeId, ep) {
  return 'ak://episode?series=' + encodeURIComponent(seriesUrl) +
    '&aid=' + encodeURIComponent(animeId) +
    '&num=' + encodeURIComponent(ep.num) +
    '&slug=' + encodeURIComponent(ep.slug) +
    '&token=' + encodeURIComponent(ep.token) +
    '&sub=' + (ep.sub ? '1' : '0') +
    '&dub=' + (ep.dub ? '1' : '0');
}

function _akParseEpisodeData(data) {
  var s = String(data || '');
  var out = { series: '', aid: '', num: '', slug: '', token: '', sub: false, dub: false };
  var qIndex = s.indexOf('?');
  var query = qIndex >= 0 ? s.slice(qIndex + 1) : s;
  var parts = query.split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    var key = kv[0];
    var value = '';
    try { value = decodeURIComponent((kv.slice(1).join('=') || '').replace(/\+/g, ' ')); }
    catch (e) { value = kv.slice(1).join('='); }
    if (key === 'series') out.series = value;
    else if (key === 'aid') out.aid = value;
    else if (key === 'num') out.num = value;
    else if (key === 'slug') out.slug = value;
    else if (key === 'token') out.token = value;
    else if (key === 'sub') out.sub = value === '1';
    else if (key === 'dub') out.dub = value === '1';
  }
  out.series = _akWatchUrl(out.series, _akBase).replace(/\/ep-\d+\/?$/i, '');
  return out;
}

function getEpisodes(url, opts) {
  var pageUrl = _akWatchUrl(url, _akBase);
  if (!pageUrl) return Promise.resolve([]);
  return _akGet(pageUrl, null, 12000).then(function (html) {
    var mainTag = /<[^>]*id=["']watch-main["'][^>]*>/i.exec(html);
    var animeId = mainTag ? _akAttr(mainTag[0], 'data-id') : '';
    if (!animeId) {
      var any = /data-id=["'](\d+)["']/.exec(html);
      animeId = any ? any[1] : '';
    }
    if (!animeId) throw new Error('AniKoto: anime id not found');
    return _akEpisodesFromId(animeId, pageUrl).then(function (eps) {
      var out = [];
      for (var i = 0; i < eps.length; i++) {
        out.push({
          title: 'Episode ' + eps[i].num,
          number: eps[i].numValue,
          url: _akEpisodeData(pageUrl, animeId, eps[i]),
          dub: eps[i].dub ? 'sub,dub' : 'sub'
        });
      }
      return out;
    });
  });
}

function getDetail(url, opts) {
  var pageUrl = _akWatchUrl(url, _akBase);
  if (!pageUrl) return Promise.reject(new Error('AniKoto: invalid title URL'));
  return _akGet(pageUrl, null, 12000).then(function (html) {
    var mainTag = /<[^>]*id=["']watch-main["'][^>]*>/i.exec(html);
    var animeId = mainTag ? _akAttr(mainTag[0], 'data-id') : '';
    if (!animeId) {
      var any = /data-id=["'](\d+)["']/.exec(html);
      animeId = any ? any[1] : '';
    }
    var h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
    var title = h1 ? htmlText(h1[1]) : '';
    if (!title) {
      var og = /<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html);
      if (!og) og = /<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:title["']/i.exec(html);
      title = og ? htmlText(og[1]) : '';
    }
    title = title.replace(/\s*[-|]\s*(AniKoto|Watch Anime.*)$/i, '').trim();
    var cover = '';
    var ogImg = /<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html);
    if (ogImg) cover = ogImg[1];
    if (!cover) {
      var poster = /<div\b[^>]*class=["'][^"']*poster[^"']*["'][^>]*>[\s\S]{0,300}?<img\b[^>]*>/i.exec(html);
      if (poster) cover = _akAttr(poster[0].slice(poster[0].lastIndexOf('<img')), 'src');
    }
    if (cover) cover = absUrl(cover, pageUrl);
    var descMatch = /<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i.exec(html);
    var description = descMatch ? htmlText(descMatch[1]) : '';
    if (!description) {
      var syn = /<div\b[^>]*class=["'][^"']*(?:synopsis|description|desc)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(html);
      if (syn) description = htmlText(syn[1]);
    }
    var yearMatch = /\((\d{4})\)/.exec(title) || /(?:Released|Year)[^0-9]{0,20}((?:19|20)\d{2})/i.exec(html);
    var episodes = [];
    var epsPromise = animeId ? _akEpisodesFromId(animeId, pageUrl).then(function (eps) {
      for (var i = 0; i < eps.length; i++) {
        episodes.push({
          title: 'Episode ' + eps[i].num,
          number: eps[i].numValue,
          url: _akEpisodeData(pageUrl, animeId, eps[i]),
          dub: eps[i].dub ? 'sub,dub' : 'sub'
        });
      }
      return episodes;
    }).catch(function () { return episodes; }) : Promise.resolve(episodes);
    return epsPromise.then(function () {
      return {
        title: title || 'AniKoto Anime',
        url: pageUrl,
        cover: cover,
        description: description,
        year: yearMatch ? parseInt(yearMatch[1], 10) : undefined,
        type: 'anime',
        episodes: episodes
      };
    });
  });
}

// Parses server-list HTML into [{ linkId, type }]. The site groups servers in
// sub/dub blocks, but some mirrors flatten the list, so type falls back to an
// inference from the nearest block label.
function _akParseServers(html) {
  var text = String(html || '');
  var out = [];
  var seen = {};
  var re = /<(li|a|button|div|span)\b([^>]*data-link-id=["'][^"']+["'][^>]*)>/gi;
  var m;
  while ((m = re.exec(text)) !== null) {
    var attrs = m[2] || '';
    var linkId = _akAttr(attrs, 'data-link-id');
    if (!linkId || seen[linkId]) continue;
    var open = m[0];
    var type = _akAttr(open, 'data-type').toLowerCase();
    // Some builds put data-type on a child/anchor instead of the li.
    var tail = text.slice(re.lastIndex, re.lastIndex + 300);
    if (!type) {
      var childType = /data-type=["'](sub|dub|raw)["']/i.exec(tail);
      if (childType) type = childType[1].toLowerCase();
    }
    if (!type) {
      var blockStart = text.lastIndexOf('ps_-block', m.index);
      var label = '';
      if (blockStart >= 0) label = text.slice(blockStart, blockStart + 300);
      if (/dub/i.test(label) && !/sub/i.test(label)) type = 'dub';
      else if (/sub/i.test(label)) type = 'sub';
    }
    var nameMatch = new RegExp('data-link-id=["\']' + linkId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\'][^>]*>([\\s\\S]{0,120}?)<').exec(text);
    var name = nameMatch ? htmlText(nameMatch[1]) : '';
    seen[linkId] = true;
    out.push({ linkId: linkId, type: type || '', name: name || 'Server' });
  }
  return out;
}

function _akSourcesFromPayload(payload, embedUrl, mode) {
  var sources = [];
  var subtitles = [];
  if (!payload || typeof payload !== 'object') return { sources: sources, subtitles: subtitles };
  var seen = {};
  function addSource(item, fallbackQuality) {
    if (!item) return;
    var u = '';
    var label = fallbackQuality || '';
    if (typeof item === 'string') u = item;
    else if (typeof item === 'object') {
      u = item.file || item.url || item.src || item.link || item.playlist || '';
      label = item.label || item.quality || item.resolution || item.resolutionStr || label;
    }
    u = String(u || '').trim();
    if (!/^https?:\/\//i.test(u) || seen[u]) return;
    seen[u] = true;
    var isHls = /\.m3u8(\?|#|$)/i.test(u) || (item && typeof item === 'object' && item.type === 'hls');
    sources.push({
      url: u,
      quality: label || 'Auto',
      isM3u8: isHls,
      name: 'AniKoto',
      type: isHls ? 'hls' : 'mp4',
      headers: { 'Referer': embedUrl || _akBase + '/', 'User-Agent': AK_UA }
    });
  }
  var rawSources = payload.sources != null ? payload.sources : (payload.source != null ? payload.source : payload);
  if (Array.isArray(rawSources)) {
    for (var i = 0; i < rawSources.length; i++) addSource(rawSources[i], 'Auto');
  } else if (typeof rawSources === 'string') {
    addSource(rawSources, 'Auto');
  } else if (rawSources && typeof rawSources === 'object') {
    if (Array.isArray(rawSources.sources)) {
      for (var j = 0; j < rawSources.sources.length; j++) addSource(rawSources.sources[j], 'Auto');
    } else {
      addSource(rawSources, 'Auto');
    }
  }
  var rawTracks = payload.tracks || payload.subtitles || payload.captions || (payload.source && payload.source.tracks) || [];
  if (Array.isArray(rawTracks)) {
    for (var k = 0; k < rawTracks.length; k++) {
      var tr = rawTracks[k];
      if (!tr) continue;
      var u = typeof tr === 'string' ? tr : (tr.file || tr.url || tr.src || tr.link || '');
      if (!u || !/^https?:\/\//i.test(String(u))) continue;
      subtitles.push({
        url: String(u),
        lang: (tr && (tr.label || tr.lang || tr.srclang || tr.language)) || 'Subtitles'
      });
    }
  }
  // Some embed responses hide a direct HLS URL inside inline script JSON.
  if (!sources.length && payload.raw) {
    var text = String(payload.raw);
    var m = /"(?:file|url|src)"\s*:\s*"(https?:\\?\/\\?\/[^"]+?\.m3u8[^"]*)"/i.exec(text);
    if (m) addSource(m[1].replace(/\\\//g, '/'), 'Auto');
  }
  return { sources: sources, subtitles: subtitles };
}

function _akResolveEmbed(embedUrl, mode) {
  var originMatch = /^(https?:\/\/[^\/]+)/i.exec(embedUrl);
  var origin = originMatch ? originMatch[1] : _akBase;
  return _akGet(embedUrl, { 'Referer': _akBase + '/' }, 12000).then(function (html) {
    var idMatch = /data-id=["'](\d+)["']/i.exec(html);
    if (!idMatch) {
      // Try inline sources on the embed page itself.
      var inline = _akSourcesFromPayload({ raw: html }, embedUrl, mode);
      if (inline.sources.length) return inline;
      throw new Error('AniKoto: embed id missing');
    }
    var id = idMatch[1];
    var endpoints = [
      origin + '/stream/getSources?id=' + encodeURIComponent(id) + '&type=' + encodeURIComponent(mode),
      origin + '/stream/getSourcesNew?id=' + encodeURIComponent(id) + '&type=' + encodeURIComponent(mode),
      origin + '/stream/getSourcesNew?id=' + encodeURIComponent(id)
    ];
    var index = 0;
    function tryNext(lastErr) {
      if (index >= endpoints.length) {
        var inline = _akSourcesFromPayload({ raw: html }, embedUrl, mode);
        if (inline.sources.length) return inline;
        return Promise.reject(lastErr || new Error('AniKoto: embed returned no sources'));
      }
      var endpoint = endpoints[index++];
      return fetch(endpoint, {
        headers: {
          'Referer': embedUrl,
          'Origin': origin,
          'X-Requested-With': 'XMLHttpRequest',
          'Accept': 'application/json, text/plain, */*',
          'User-Agent': AK_UA
        },
        timeoutMs: 10000
      }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var j;
        try { j = JSON.parse(res.body || 'null'); }
        catch (e) { throw new Error('bad JSON'); }
        var parsed = _akSourcesFromPayload(j, embedUrl, mode);
        if (!parsed.sources.length) throw new Error('empty sources');
        return parsed;
      }).catch(function (err) {
        return tryNext(err);
      });
    }
    return tryNext(null);
  }).catch(function (err) {
    return { sources: [], subtitles: [], error: String(err && err.message || err) };
  });
}

function _akResolveFromServer(linkId, mode, referer) {
  return _akJson('/ajax/server?get=' + encodeURIComponent(linkId), _akXhrHeaders(referer), 10000)
    .then(function (j) {
      var result = j && j.result;
      var url = '';
      if (typeof result === 'string') url = result;
      else if (result && typeof result === 'object') url = result.url || result.link || result.file || result.iframe || '';
      if (!url) throw new Error('AniKoto: server returned no URL');
      url = absUrl(String(url).trim(), _akBase);
      if (/\.(m3u8|mp4|webm)(\?|#|$)/i.test(url)) {
        return {
          sources: [{
            url: url,
            quality: 'Auto',
            isM3u8: /\.m3u8(\?|#|$)/i.test(url),
            name: 'AniKoto',
            headers: { 'Referer': referer || _akBase + '/', 'User-Agent': AK_UA }
          }],
          subtitles: []
        };
      }
      return _akResolveEmbed(url, mode);
    });
}

function getVideoSources(data, fast) {
  var ep = _akParseEpisodeData(data);
  var referer = ep.series || (_akBase + '/home');
  if (!ep.token) {
    return Promise.reject(new Error('AniKoto: episode token is missing'));
  }
  var mode = ep.dub && !ep.sub ? 'dub' : 'sub';
  var serverListPath = '/ajax/server/list?servers=' + encodeURIComponent(ep.token);
  return _akJson(serverListPath, _akXhrHeaders(referer), 12000).then(function (j) {
    var html = (j && (j.result || j.html || j.data)) || '';
    if (typeof html !== 'string') html = '';
    var servers = _akParseServers(html);
    if (!servers.length) throw new Error('AniKoto: no servers available');
    // Sub servers first; fall back to any group when sub is unavailable.
    var ordered = [];
    for (var i = 0; i < servers.length; i++) {
      if (servers[i].type === mode) ordered.push(servers[i]);
    }
    for (var j2 = 0; j2 < servers.length; j2++) {
      if (ordered.indexOf(servers[j2]) === -1) ordered.push(servers[j2]);
    }
    var picked = ordered.slice(0, 3);
    return Promise.all(picked.map(function (server) {
      return _akResolveFromServer(server.linkId, mode, referer)
        .catch(function () { return { sources: [], subtitles: [] }; });
    })).then(function (results) {
      var seen = {};
      var sources = [];
      var subSeen = {};
      var subtitles = [];
      for (var r = 0; r < results.length; r++) {
        var part = results[r];
        for (var s = 0; s < part.sources.length; s++) {
          var src = part.sources[s];
          if (!src.url || seen[src.url]) continue;
          seen[src.url] = true;
          sources.push(src);
        }
        for (var t = 0; t < part.subtitles.length; t++) {
          var sub = part.subtitles[t];
          if (!sub.url || subSeen[sub.url]) continue;
          subSeen[sub.url] = true;
          subtitles.push(sub);
        }
      }
      if (!sources.length) throw new Error('AniKoto: no playable sources found');
      return { sources: sources, subtitles: subtitles };
    });
  });
}
