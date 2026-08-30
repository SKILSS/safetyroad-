// app.js — UrbanRoads Mobile (SVG map + reports + i18n + AI-check simulation)
// Uses d3 for SVG geo rendering. All data stored in localStorage for MVP.

(function () {
  "use strict";

  // Utilities
  const $ = (s, ctx = document) => ctx.querySelector(s);
  const $all = (s, ctx = document) => Array.from(ctx.querySelectorAll(s));
  const uid = () => `r_${Date.now()}_${Math.floor(Math.random()*1000)}`;
  const safeParse = (str, fallback) => { try { const v = JSON.parse(str); return v === null ? fallback : v; } catch (e) { return fallback; } };
  const fmtDate = (iso) => iso ? new Date(iso).toLocaleString() : '';

  // I18n dictionary
  const DICT = {
    en: {
      appTitle: "UrbanRoads",
      appSub: "Kazan & Russia",
      map: "Map",
      report: "Report",
      support: "Support",
      settings: "Settings",
      submitSuccess: "Report submitted successfully",
      verifyAI: "Verify with AI",
      verifyRunning: "Verifying...",
      verifyPassed: "AI check: likely valid",
      verifyFailed: "AI check: unable to verify",
      useLocation: "Use my location",
      pickOnMap: "Pick on map",
      searchPlaceholder: "Search region or address",
      reportsList: "Reports"
    },
    ru: {
      appTitle: "UrbanRoads",
      appSub: "Казань и Россия",
      map: "Карта",
      report: "Отчет",
      support: "Поддержка",
      settings: "Настройки",
      submitSuccess: "Отчет отправлен",
      verifyAI: "Проверить ИИ",
      verifyRunning: "Проверка...",
      verifyPassed: "ИИ: скорее всего подтверждено",
      verifyFailed: "ИИ: не удалось подтвердить",
      useLocation: "Моя геопозиция",
      pickOnMap: "Выбрать на карте",
      searchPlaceholder: "Поиск региона или адреса",
      reportsList: "Отчёты"
    }
  };

  // Config from window.APP_CONFIG (config.example.js)
  const CFG = window.APP_CONFIG || {};
  const DEFAULT_LANG = CFG.DEFAULT_LANGUAGE || 'ru';
  const GEOJSON_URL = CFG.GEOJSON_URL || 'regions.geojson';
  const FEEDS = Array.isArray(CFG.FEEDS) ? CFG.FEEDS : [];
  const POLL_INTERVAL_MS = Number(CFG.POLL_INTERVAL_MS) || 30000;
  const REMOVE_ON_RESOLVED = CFG.REMOVE_ON_RESOLVED !== false;

  // Elements
  const pages = {
    map: $('#page-map'),
    report: $('#page-report'),
    support: $('#page-support'),
    settings: $('#page-settings')
  };
  const navItems = $all('.nav-item');
  const btnSettings = $('#btn-settings');
  const langSelect = $('#lang-select');
  const toggleDark = $('#toggle-dark');
  const toggleRemember = $('#toggle-remember');

  // Map variables
  const mapContainer = document.getElementById('map-container');
  let width = Math.max(600, mapContainer.clientWidth);
  let height = Math.max(400, mapContainer.clientHeight);
  const svg = d3.select(mapContainer).append('svg').attr('width','100%').attr('height','100%').attr('viewBox', `0 0 ${width} ${height}`);
  const g = svg.append('g');
  const markersGroup = g.append('g').attr('class','markers');

  const tooltip = d3.select('body').append('div').attr('class', 'tooltip').style('display', 'none');

  let projection = d3.geoMercator().center([100,62]).scale((width)*1.1).translate([width/2, height/2]);
  const path = d3.geoPath().projection(projection);

  let regionsGeo = null;
  let remoteReports = loadReportsFromStorage(); // map id->report
  let pickMode = false;
  let onPickCallback = null;

  // Initial language & UI init
  const lang = localStorage.getItem('urban_lang') || DEFAULT_LANG;
  setLanguage(lang);
  langSelect.value = lang;
  langSelect.addEventListener('change', () => { setLanguage(langSelect.value); saveSettings(); });
  // dark mode
  const dark = safeParse(localStorage.getItem('urban_settings'), { darkMode:false }).darkMode;
  toggleDark.checked = !!dark; applyTheme(dark);
  toggleDark.addEventListener('change', () => { applyTheme(toggleDark.checked); saveSettings(); });
  toggleRemember.checked = safeParse(localStorage.getItem('urban_settings'), { rememberMap:true }).rememberMap;
  toggleRemember.addEventListener('change', saveSettings);

  // Nav handlers
  navItems.forEach(btn => {
    btn.addEventListener('click', () => {
      navItems.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.dataset.target;
      showPage(target);
    });
  });
  btnSettings.addEventListener('click', () => showPage('page-settings'));

  // Load GeoJSON and render
  fetch(GEOJSON_URL).then(r => r.json()).then(data => {
    regionsGeo = data;
    renderRegions();
    buildRegionList();
  }).catch(err => {
    console.error('Failed to load regions geojson', err);
    mapContainer.innerHTML = '<div style="padding:12px">Failed to load map data.</div>';
  });

  // Feed polling (simplified)
  FEEDS.forEach(url => pollFeed(url));
  setInterval(() => FEEDS.forEach(url => pollFeed(url)), POLL_INTERVAL_MS);

  // UI wiring: report form
  const reportForm = $('#report-form');
  const photoInput = $('#photo');
  const photoPreview = $('#photo-preview');
  const photoImg = $('#photo-img');
  const coordsEl = $('#coords');
  const btnGeolocate = $('#btn-geolocate');
  const btnPick = $('#btn-pick');
  const btnAi = $('#btn-ai-check');
  const aiResult = $('#ai-result');
  const searchInput = $('#map-search');
  const reportListEl = $('#report-list');
  const mapCount = $('#map-count');

  photoInput.addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) { photoPreview.hidden=true; return; }
    const reader = new FileReader();
    reader.onload = () => { photoImg.src = reader.result; photoPreview.hidden=false; };
    reader.readAsDataURL(f);
  });

  btnGeolocate.addEventListener('click', () => {
    if (!navigator.geolocation) { showFormMessage(t('Geolocation not supported'), 'error'); return; }
    showFormMessage(t('Locating...'), 'info');
    navigator.geolocation.getCurrentPosition(pos => {
      coordsEl.textContent = `Lat: ${pos.coords.latitude.toFixed(6)}, Lon: ${pos.coords.longitude.toFixed(6)}`;
      $('#address').value = `Lat ${pos.coords.latitude.toFixed(6)}, Lon ${pos.coords.longitude.toFixed(6)}`;
      showFormMessage(t('Location added'), 'success');
    }, err => { showFormMessage('Failed to get location: ' + err.message, 'error'); }, { timeout:10000 });
  });

  btnPick.addEventListener('click', () => {
    if (!regionsGeo) { showFormMessage('Map not ready', 'error'); return; }
    pickMode = true;
    showFormMessage(t('Click on map to pick location'), 'info');
    onPickCallback = (coords) => {
      coordsEl.textContent = `Lat: ${coords.latitude.toFixed(6)}, Lon: ${coords.longitude.toFixed(6)}`;
      $('#address').value = `Lat ${coords.latitude.toFixed(6)}, Lon ${coords.longitude.toFixed(6)}`;
      pickMode = false;
      onPickCallback = null;
      showFormMessage(t('Location selected'), 'success');
    };
  });

  btnAi.addEventListener('click', () => {
    aiResult.textContent = t('verifyRunning');
    aiResult.style.color = 'var(--muted)';
    // Simulate AI: small image analysis + randomness
    setTimeout(() => {
      const ok = Math.random() > 0.3;
      aiResult.textContent = ok ? t('verifyPassed') : t('verifyFailed');
      aiResult.style.color = ok ? 'var(--success)' : 'var(--danger)';
    }, 1200);
  });

  reportForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const category = $('#category').value;
    const severity = $('#severity').value;
    const address = $('#address').value.trim();
    const description = $('#description').value.trim();
    if (!category || !severity || !description) {
      showFormMessage('Please fill required fields', 'error'); return;
    }
    const photoFile = photoInput.files && photoInput.files[0];
    if (photoFile) {
      const reader = new FileReader();
      reader.onload = () => { finalizeSubmit(reader.result); };
      reader.readAsDataURL(photoFile);
    } else {
      finalizeSubmit(null);
    }

    function finalizeSubmit(photoDataUrl) {
      // get coords from coordsEl if present
      const coordsText = coordsEl.textContent;
      let lat = null, lon = null;
      if (coordsText.includes('Lat:')) {
        try {
          const parts = coordsText.replace('Lat:','').replace('Lon:','').split(',');
          lat = parseFloat(parts[0].trim());
          lon = parseFloat(parts[1].trim());
        } catch (e) {}
      }
      if (lat === null || Number.isNaN(lat)) {
        // fallback: centre of Russia
        lat = 55.7887; lon = 49.1221;
      }
      const r = {
        id: uid(),
        category, severity: Number(severity), address, description,
        latitude: lat, longitude: lon, status: 'Reported',
        createdAt: new Date().toISOString(), photo: photoDataUrl
      };
      saveLocalReport(r);
      showFormMessage(t('submitSuccess'), 'success');
      reportForm.reset();
      photoPreview.hidden = true;
      coordsEl.textContent = 'Lat: —, Lon: —';
      aiResult.textContent = '';
      renderMarkers();
      renderReportList();
      // switch to map
      document.querySelector('[data-target="page-map"]').click();
    }
  });

  // Map interaction: clicking map picks coords if pickMode
  svg.on('click', (event) => {
    const [mx,my] = d3.pointer(event);
    // invert projection (approx): use projection.invert if available
    const inv = projection.invert ? projection.invert([mx, my]) : null;
    if (pickMode && onPickCallback && inv) {
      onPickCallback({ latitude: inv[1], longitude: inv[0] });
    }
  });

  // Render functions
  function renderRegions() {
    if (!regionsGeo) return;
    width = Math.max(600, mapContainer.clientWidth);
    height = Math.max(400, mapContainer.clientHeight);
    svg.attr('viewBox', `0 0 ${width} ${height}`);
    projection = d3.geoMercator().center([100,62]).scale((width)*1.1).translate([width/2, height/2]);
    // regions
    const features = g.selectAll('.region').data(regionsGeo.features, d => d.properties.id || d.properties.name);
    const enter = features.enter().append('path').attr('class','region')
      .attr('d', path)
      .attr('fill', '#f3f6fb')
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 1.2)
      .style('cursor', 'pointer')
      .on('mouseover', (event, d) => { d3.select(event.currentTarget).attr('fill','#e8f0ff'); showTooltip(event, d.properties.name); })
      .on('mousemove', (event) => moveTooltip(event))
      .on('mouseout', () => hideTooltip())
      .on('click', (event, d) => { zoomToFeature(d); openRegionInfo(d); });
    features.merge(enter).transition().duration(200).attr('d', path);
    features.exit().remove();
    renderMarkers();
    renderReportList();
  }

  function project(pt) {
    if (!pt || typeof pt[0] !== 'number') return [ -9999, -9999];
    return projection([pt[0], pt[1]]);
  }

  function renderMarkers() {
    const reports = Object.values(loadLocalReports()); // use local storage-backed
    const data = reports.filter(r => r.status !== 'Resolved');
    mapCount.textContent = `${data.length} ${t('reportsList')}`;
    const circles = markersGroup.selectAll('circle.report').data(data, d => d.id);
    circles.enter().append('circle').attr('class','report')
      .attr('cx', d => projection([d.longitude, d.latitude])[0])
      .attr('cy', d => projection([d.longitude, d.latitude])[1])
      .attr('r', 0)
      .attr('fill', d => colorBySeverity(d.severity))
      .attr('stroke','#333').attr('stroke-width',0.6)
      .on('mouseover', (event,d) => { showTooltip(event, `<strong>${escapeHtml(d.category)}</strong><br/>${escapeHtml(d.address||'')}`); })
      .on('mousemove', (event) => moveTooltip(event))
      .on('mouseout', () => hideTooltip())
      .on('click', (event,d) => openReportInfo(d))
      .transition().duration(200).attr('r',6);
    circles.transition().duration(200).attr('cx', d => projection([d.longitude, d.latitude])[0]).attr('cy', d => projection([d.longitude, d.latitude])[1]).attr('fill', d => colorBySeverity(d.severity));
    circles.exit().transition().duration(200).attr('r',0).remove();
  }

  // Reports list on side
  function renderReportList() {
    const reports = Object.values(loadLocalReports()).sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
    reportListEl.innerHTML = '';
    if (!reports.length) {
      const li = document.createElement('li'); li.className='report-item'; li.textContent = 'No reports'; reportListEl.appendChild(li); return;
    }
    reports.forEach(r => {
      const li = document.createElement('li'); li.className='report-item';
      li.innerHTML = `<div class="meta"><div class="title">${escapeHtml(r.category)} <small class="addr">— ${escapeHtml(r.address||'')}</small></div><div class="addr">${escapeHtml(r.description||'')}</div></div><div class="time">${(new Date(r.createdAt)).toLocaleDateString()}</div>`;
      li.addEventListener('click', () => {
        // center by moving transform
        const p = projection([r.longitude, r.latitude]);
        // naive center: translate so point is centered
        const tx = width/2 - p[0];
        const ty = height/2 - p[1];
        g.transition().duration(300).attr('transform', `translate(${tx},${ty}) scale(1)`);
      });
      reportListEl.appendChild(li);
    });
  }

  // Open info for region/report
  function openRegionInfo(d) {
    $('#info-title').textContent = d.properties.name;
    $('#info-body').innerHTML = `<p>Demo region</p><p>Reports: ${countReportsInFeature(d)}</p>`;
    $('#info').classList.remove('hidden');
  }
  function openReportInfo(r) {
    $('#info-title').textContent = r.category;
    $('#info-body').innerHTML = `<p>${escapeHtml(r.description)}</p><p>Status: ${escapeHtml(r.status)}</p><p>${fmtDate(r.createdAt)}</p>`;
    $('#info').classList.remove('hidden');
  }
  $('#info-close').addEventListener('click', () => $('#info').classList.add('hidden'));

  // Zoom & transform helpers
  function zoomToFeature(feature) {
    const b = path.bounds(feature);
    const dx = b[1][0] - b[0][0];
    const dy = b[1][1] - b[0][1];
    const x = (b[0][0] + b[1][0]) / 2;
    const y = (b[0][1] + b[1][1]) / 2;
    const scale = Math.max(1, Math.min(8, 0.9 / Math.max(dx/width, dy/height)));
    const translate = [width/2 - scale * x, height/2 - scale * y];
    g.transition().duration(700).attr('transform', `translate(${translate[0]},${translate[1]}) scale(${scale})`);
  }

  // Tooltip helpers
  function showTooltip(event, html) { tooltip.style('display','block').html(html); moveTooltip(event); }
  function moveTooltip(event) { tooltip.style('left', (event.pageX+12)+'px').style('top', (event.pageY+12)+'px'); }
  function hideTooltip() { tooltip.style('display','none').html(''); }

  // Poll feed
  async function pollFeed(url) {
    try {
      const r = await fetch(url,{cache:'no-store'});
      if (!r.ok) throw new Error('feed http ' + r.status);
      const data = await r.json();
      if (!Array.isArray(data.reports)) return;
      let updated=false;
      for (const rep of data.reports) {
        if (!rep.sourceId) continue;
        const storage = loadRemoteReportsFromStorage();
        const existing = storage[rep.sourceId];
        if (!existing && rep.status !== 'Resolved') {
          storage[rep.sourceId] = rep; updated = true;
        } else if (existing && rep.status === 'Resolved') {
          if (REMOVE_ON_RESOLVED) { delete storage[rep.sourceId]; updated=true; }
          else { storage[rep.sourceId] = Object.assign(existing, rep); updated = true; }
        } else if (existing && rep.updatedAt && new Date(rep.updatedAt) > new Date(existing.updatedAt || 0)) {
          storage[rep.sourceId] = Object.assign(existing, rep); updated = true;
        }
        localStorage.setItem('urban_remote_reports_v1', JSON.stringify(storage));
      }
      if (updated) { renderMarkers(); renderReportList(); }
    } catch (e) {
      // ignore
      console.warn('feed poll failed', e);
    }
  }

  // Storage helpers
  function loadLocalReports() {
    return safeParse(localStorage.getItem('urban_local_reports_v1'), {});
  }
  function saveLocalReport(r) {
    const s = loadLocalReports(); s[r.id] = r; localStorage.setItem('urban_local_reports_v1', JSON.stringify(s));
  }
  function loadReportsFromStorage() {
    // merge local + remote
    const local = loadLocalReports();
    const remote = loadRemoteReportsFromStorage();
    // prefer remote entries (if same coords?)
    const merged = Object.assign({}, remote);
    Object.keys(local).forEach(k => merged[k] = local[k]);
    return merged;
  }
  function loadRemoteReportsFromStorage() {
    return safeParse(localStorage.getItem('urban_remote_reports_v1'), {});
  }

  // small helpers
  function colorBySeverity(s) {
    switch (Number(s)) {
      case 1: return '#16a34a';
      case 2: return '#65a30d';
      case 3: return '#f59e0b';
      case 4: return '#fb923c';
      case 5: return '#ef4444';
      default: return '#2563eb';
    }
  }
  function countReportsInFeature(feature) {
    const all = Object.values(loadReportsFromStorage());
    let count=0;
    all.forEach(r => { if (d3.geoContains(feature, [r.longitude, r.latitude])) count++; });
    return count;
  }
  function escapeHtml(s) { if (!s) return ''; return String(s).replace(/[&<>"'`]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','`':'&#96;'}[c])); }

  // UI helpers
  function showPage(idOrName) {
    // idOrName may be 'page-map' or 'page-report' etc.
    const pagesAll = $all('.page');
    pagesAll.forEach(p => { p.classList.remove('active'); p.setAttribute('aria-hidden','true'); });
    const el = document.getElementById(idOrName) || (idOrName === 'map' && pages.map);
    if (typeof el === 'object' && el !== null && el.classList) {
      el.classList.add('active'); el.setAttribute('aria-hidden','false');
    } else if (pages[idOrName]) {
      pages[idOrName].classList.add('active'); pages[idOrName].setAttribute('aria-hidden','false');
    }
  }

  function showFormMessage(text, type = 'info') {
    const el = $('#form-message');
    el.hidden = false; el.textContent = text;
    el.style.color = type === 'error' ? 'var(--danger)' : type === 'success' ? 'var(--success)' : 'var(--muted)';
    setTimeout(() => { el.hidden = true; }, 4000);
  }

  // Language and settings
  function setLanguage(lang) {
    localStorage.setItem('urban_lang', lang);
    const dict = DICT[lang] || DICT.ru;
    // translate main pieces
    $('#app-title').textContent = dict.appTitle;
    $('#app-sub').textContent = dict.appSub;
    navItems.forEach(n => {
      const text = n.querySelector('span');
      if (!text) return;
      const id = n.id === 'nav-map' ? 'map' : n.id === 'nav-report' ? 'report' : 'support';
      text.textContent = dict[id] || text.textContent;
    });
    $('#report-title').textContent = dict.report;
    $('#btn-ai-check').textContent = dict.verifyAI;
    $('#btn-geolocate').textContent = dict.useLocation;
    $('#btn-pick').textContent = dict.pickOnMap;
    $('#map-search').placeholder = dict.searchPlaceholder;
    $('#list-title').textContent = dict.reportsList;
  }

  function applyTheme(dark) {
    if (dark) document.body.classList.add('dark'); else document.body.classList.remove('dark');
  }

  function saveSettings() {
    const s = { darkMode: !!toggleDark.checked, rememberMap: !!toggleRemember.checked };
    localStorage.setItem('urban_settings', JSON.stringify(s));
  }

  // small helpers used earlier
  function t(key) {
    const langNow = localStorage.getItem('urban_lang') || DEFAULT_LANG;
    return (DICT[langNow] && DICT[langNow][key]) || key;
  }

  // initial renders and bindings
  renderReportList();
  renderMarkers();

  // build region list function
  function buildRegionList() {
    const el = $('#region-list');
    if (!regionsGeo) return;
    el.innerHTML = '';
    regionsGeo.features.forEach(f => {
      const li = document.createElement('li'); li.className = 'region-item';
      li.textContent = f.properties.name;
      li.addEventListener('click', () => { zoomToFeature(f); openRegionInfo(f); });
      el.appendChild(li);
    });
  }

})();