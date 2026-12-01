// =================== ТРАНСФОТОГРАФ — публічний сайт ===================
const app = $('#app');
$('#year').textContent = new Date().getFullYear();

// ---------- шаблони ----------
function photoCard(p) {
  const title = p.vehicle_number
    ? `${typeIcon(p.vehicle_type)} ${esc(p.vehicle_number)}`
    : (p.vehicle_note ? esc(p.vehicle_note) : 'Без прив’язки');
  return `<a class="card" href="#/photo/${p.id}">
    <div class="card-img"><img loading="lazy" src="${photoUrl(p.path, true)}" alt="">
      ${p.rating ? `<span class="badge ${p.rating > 0 ? 'pos' : 'neg'}">${p.rating > 0 ? '+' : ''}${p.rating}</span>` : ''}
      ${p.status && p.status !== 'approved' ? `<span class="badge st-${p.status}">${p.status === 'pending' ? 'на перевірці' : 'відхилено'}</span>` : ''}
    </div>
    <div class="card-body">
      <b>${title}</b>
      <span>${esc(p.city_name || '')}${p.model_name ? ' · ' + esc(p.model_name) : ''}</span>
      <small>${esc(p.username)} · ${fmtDate(p.approved_at || p.created_at)}${p.comments_count ? ` · 💬 ${p.comments_count}` : ''}</small>
    </div>
  </a>`;
}
const grid = (list, empty = 'Фотографій поки немає') =>
  list?.length ? `<div class="grid">${list.map(photoCard).join('')}</div>` : `<p class="muted">${empty}</p>`;

const vehicleStatus = s => `<span class="vst vst-${s}">${STATUSES[s] || s}</span>`;

function needConfig() {
  app.innerHTML = `<div class="box warn"><h2>Сайт ще не підключено до бази</h2>
    <p>Відкрийте файл <code>config.js</code> і вставте Project URL та anon key із Supabase
    (Project Settings → API). Потім запустіть <code>setup.sql</code> у SQL Editor.</p></div>`;
}

// ---------- шапка ----------
function renderTopUser() {
  const n = $('#topUser');
  if (Auth.user) {
    n.innerHTML = `
      <a href="#/upload" class="btn sm">＋ Фото</a>
      <a href="#/me">👤 ${esc(Auth.profile?.username || 'Профіль')}</a>
      ${Auth.isStaff ? '<a href="admin.html">Адмінка</a>' : ''}
      <a href="#" id="logout">Вийти</a>`;
    $('#logout').onclick = async e => { e.preventDefault(); await sb.auth.signOut(); };
  } else {
    n.innerHTML = `<a href="#/login">Увійти</a><a href="#/register" class="btn sm">Реєстрація</a>`;
  }
}

$('#topSearch').onsubmit = e => {
  e.preventDefault();
  const q = e.target.q.value.trim();
  if (q) location.hash = '#/find/' + encodeURIComponent(q);
};
$('#burger').onclick = () => $('#side').classList.toggle('open');

// ---------- сторінки ----------
async function viewHome() {
  const [pop, recent, cities] = await Promise.all([
    sb.rpc('popular_photos', { lim: 8 }),
    sb.from('photo_feed').select('*').eq('status', 'approved').order('approved_at', { ascending: false }).limit(16),
    sb.from('city_stats').select('*').order('country_sort').order('sort').order('name')
  ]);
  app.innerHTML = `
    <section class="hero">
      <h1>Міський електротранспорт — база даних і фотогалерея</h1>
      <p>Трамваї, тролейбуси, метро й електробуси: бортові номери, моделі, депо та фотографії від авторів.</p>
    </section>
    ${pop.data?.length ? `<h2>🔥 Найпопулярніші за добу</h2>${grid(pop.data)}` : ''}
    <h2>Нові фотографії <a class="more" href="#/new">усі →</a></h2>
    ${grid(recent.data)}
    <h2>Перейти до міста</h2>
    ${citiesList(cities.data)}`;
}

function citiesList(list) {
  if (!list?.length) return '<p class="muted">Міст поки немає</p>';
  const byCountry = {};
  list.forEach(c => (byCountry[c.country_name] ??= { flag: c.flag, items: [] }).items.push(c));
  return Object.entries(byCountry).map(([name, g]) => `
    <div class="country"><h3>${esc(g.flag || '')} ${esc(name)}</h3>
      <div class="city-list">${g.items.map(c => `
        <a href="#/city/${c.id}" class="${c.photos ? '' : 'dim'}">${esc(c.name)}
          ${c.new_today ? `<sup class="new">+${c.new_today}</sup>` : ''}</a>`).join('')}
      </div></div>`).join('');
}

async function viewCities() {
  const { data } = await sb.from('city_stats').select('*').order('country_sort').order('sort').order('name');
  app.innerHTML = `<h1>Міста та системи</h1>${citiesList(data)}`;
}

async function viewCity(id) {
  const [{ data: city }, { data: vehicles }, { data: photos }, { data: depots }] = await Promise.all([
    sb.from('city_stats').select('*').eq('id', id).maybeSingle(),
    sb.from('vehicles').select('*, models(name, manufacturer), depots(name), photos(count)').eq('city_id', id).order('number'),
    sb.from('photo_feed').select('*').eq('city_id', id).eq('status', 'approved').order('approved_at', { ascending: false }).limit(12),
    sb.from('depots').select('*').eq('city_id', id).order('name')
  ]);
  if (!city) return notFound();
  const types = [...new Set((vehicles || []).map(v => v.type))];
  const sorted = list => list.sort((a, b) => (parseInt(a.number) || 0) - (parseInt(b.number) || 0) || a.number.localeCompare(b.number));
  app.innerHTML = `
    <p class="crumbs"><a href="#/cities">Міста</a> › ${esc(city.country_name)}</p>
    <h1>${esc(city.name)}</h1>
    <p class="muted">ТС у базі: ${city.vehicles} · фотографій: ${city.photos}</p>
    ${depots?.length ? `<p><b>Депо:</b> ${depots.map(d => `${typeIcon(d.type)} ${esc(d.name)}`).join(', ')}</p>` : ''}
    ${types.length ? `<div class="tabs">${types.map((t, i) => `<button data-t="${t}" class="${i ? '' : 'on'}">${typeIcon(t)} ${typeName(t)}</button>`).join('')}</div>` : ''}
    ${types.map((t, i) => `
      <div class="tabpane" data-t="${t}" ${i ? 'hidden' : ''}>
        <table class="tbl"><thead><tr><th>Борт. №</th><th>Модель</th><th>Депо</th><th>Побудований</th><th>Стан</th><th>Фото</th></tr></thead><tbody>
        ${sorted(vehicles.filter(v => v.type === t)).map(v => `<tr class="row-${v.status}">
          <td><a href="#/vehicle/${v.id}"><b>${esc(v.number)}</b></a></td>
          <td>${v.models ? esc(v.models.name) : '—'}</td>
          <td>${esc(v.depots?.name || '')}</td>
          <td>${esc(v.built || '')}</td>
          <td>${vehicleStatus(v.status)}</td>
          <td>${v.photos?.[0]?.count || ''}</td></tr>`).join('')}
        </tbody></table></div>`).join('')}
    <h2>Останні фото</h2>${grid(photos)}`;
  $$('.tabs button').forEach(b => b.onclick = () => {
    $$('.tabs button').forEach(x => x.classList.toggle('on', x === b));
    $$('.tabpane').forEach(p => p.hidden = p.dataset.t !== b.dataset.t);
  });
}

async function viewVehicle(id) {
  const [{ data: v }, { data: photos }] = await Promise.all([
    sb.from('vehicles').select('*, models(id, name, manufacturer), depots(name), cities(id, name, countries(name))').eq('id', id).maybeSingle(),
    sb.from('photo_feed').select('*').eq('vehicle_id', id).eq('status', 'approved').order('taken_on', { ascending: false, nullsFirst: false })
  ]);
  if (!v) return notFound();
  app.innerHTML = `
    <p class="crumbs"><a href="#/city/${v.cities.id}">${esc(v.cities.name)}</a> › ${typeName(v.type)}</p>
    <h1>${typeIcon(v.type)} ${typeName(v.type)} № ${esc(v.number)}</h1>
    <table class="info">
      <tr><th>Місто</th><td><a href="#/city/${v.cities.id}">${esc(v.cities.name)}</a>, ${esc(v.cities.countries?.name || '')}</td></tr>
      <tr><th>Модель</th><td>${v.models ? `<a href="#/model/${v.models.id}">${esc(v.models.manufacturer ? v.models.manufacturer + ' ' : '')}${esc(v.models.name)}</a>` : '—'}</td></tr>
      ${v.depots ? `<tr><th>Депо</th><td>${esc(v.depots.name)}</td></tr>` : ''}
      ${v.factory_number ? `<tr><th>Заводський №</th><td>${esc(v.factory_number)}</td></tr>` : ''}
      ${v.built ? `<tr><th>Побудований</th><td>${esc(v.built)}</td></tr>` : ''}
      <tr><th>Стан</th><td>${vehicleStatus(v.status)}</td></tr>
      ${v.notes ? `<tr><th>Примітки</th><td>${esc(v.notes).replace(/\n/g, '<br>')}</td></tr>` : ''}
    </table>
    <h2>Фотографії (${photos?.length || 0})</h2>${grid(photos)}
    <p><a class="btn" href="#/upload?vehicle=${v.id}">＋ Додати фото цього ТС</a></p>`;
}

async function viewPhoto(id) {
  const { data: p } = await sb.from('photo_feed').select('*').eq('id', id).maybeSingle();
  if (!p) return notFound();
  if (p.status === 'approved') sb.rpc('add_view', { pid: +id });
  const [{ data: comments }, myVote, { data: same }] = await Promise.all([
    sb.from('comments').select('*, profiles(username)').eq('photo_id', id).order('created_at'),
    Auth.user ? sb.from('photo_votes').select('value').eq('photo_id', id).eq('user_id', Auth.user.id).maybeSingle() : { data: null },
    p.vehicle_id ? sb.from('photo_feed').select('*').eq('vehicle_id', p.vehicle_id).eq('status', 'approved').neq('id', id).limit(8) : { data: [] }
  ]);
  const mine = Auth.user?.id === p.user_id;
  const vote = myVote.data?.value || 0;
  app.innerHTML = `
    ${p.status === 'pending' ? '<div class="box warn">Фото очікує перевірки модератором. Його бачите лише ви та модератори.</div>' : ''}
    ${p.status === 'rejected' ? `<div class="box err">Фото відхилено${p.reject_reason ? ': ' + esc(p.reject_reason) : ''}</div>` : ''}
    <p class="crumbs">${p.city_name ? `<a href="#/city/${p.city_id}">${esc(p.city_name)}</a>` : ''}
      ${p.vehicle_id ? ` › <a href="#/vehicle/${p.vehicle_id}">${typeName(p.vehicle_type)} № ${esc(p.vehicle_number)}</a>` : ''}</p>
    <figure class="big"><a href="${photoUrl(p.path)}" target="_blank"><img src="${photoUrl(p.path)}" alt=""></a></figure>
    <div class="photo-meta">
      <div>
        <h1>${p.vehicle_number ? `${typeIcon(p.vehicle_type)} ${typeName(p.vehicle_type)} № ${esc(p.vehicle_number)}` : esc(p.vehicle_note || 'Фотографія')}</h1>
        ${p.model_name ? `<p><a href="#/model/${p.model_id}">${esc(p.model_name)}</a></p>` : ''}
        ${p.description ? `<p class="desc">${esc(p.description).replace(/\n/g, '<br>')}</p>` : ''}
        <table class="info">
          ${p.place ? `<tr><th>Місце</th><td>${esc(p.place)}</td></tr>` : ''}
          ${p.taken_on ? `<tr><th>Дата зйомки</th><td>${fmtDate(p.taken_on)}</td></tr>` : ''}
          <tr><th>Автор</th><td><a href="#/user/${p.user_id}">${esc(p.username)}</a></td></tr>
          <tr><th>Опубліковано</th><td>${fmtDate(p.approved_at || p.created_at, true)}</td></tr>
          <tr><th>Переглядів</th><td>${p.views + (p.status === 'approved' ? 1 : 0)}</td></tr>
        </table>
      </div>
      <div class="vote">
        <button id="vUp" class="${vote === 1 ? 'on' : ''}" ${mine || !Auth.user ? 'disabled' : ''} title="Подобається">▲</button>
        <b id="vSum" class="${p.rating > 0 ? 'pos' : p.rating < 0 ? 'neg' : ''}">${p.rating > 0 ? '+' : ''}${p.rating}</b>
        <button id="vDown" class="${vote === -1 ? 'on' : ''}" ${mine || !Auth.user ? 'disabled' : ''} title="Не подобається">▼</button>
        ${!Auth.user ? '<small><a href="#/login">Увійдіть</a>, щоб голосувати</small>' : ''}
      </div>
    </div>
    ${mine && p.status !== 'approved' ? '<p><button class="btn danger" id="delPhoto">Видалити фото</button></p>' : ''}

    <h2>Коментарі (${comments?.length || 0})</h2>
    <div class="comments">${(comments || []).map(c => `
      <div class="comment"><div class="c-head"><a href="#/user/${c.user_id}"><b>${esc(c.profiles?.username)}</b></a>
        <small>${fmtDate(c.created_at, true)}</small>
        ${Auth.user && (Auth.user.id === c.user_id || Auth.isStaff) ? `<button class="link del-c" data-id="${c.id}">видалити</button>` : ''}</div>
        <div>${esc(c.body).replace(/\n/g, '<br>')}</div></div>`).join('') || '<p class="muted">Коментарів ще немає</p>'}
    </div>
    ${p.status === 'approved' ? (Auth.user ? `
      <form id="cForm" class="c-form"><textarea name="body" rows="3" maxlength="3000" placeholder="Ваш коментар…" required></textarea>
      <button class="btn">Надіслати</button></form>` : '<p><a href="#/login">Увійдіть</a>, щоб коментувати</p>') : ''}
    ${same?.length ? `<h2>Інші фото цього ТС</h2>${grid(same)}` : ''}`;

  const doVote = async val => {
    const newVal = vote === val ? 0 : val;
    const r = newVal === 0
      ? await sb.from('photo_votes').delete().eq('photo_id', id).eq('user_id', Auth.user.id)
      : await sb.from('photo_votes').upsert({ photo_id: +id, user_id: Auth.user.id, value: newVal, created_at: new Date().toISOString() });
    if (r.error) return toast(errText(r.error), true);
    viewPhoto(id);
  };
  if ($('#vUp')) { $('#vUp').onclick = () => doVote(1); $('#vDown').onclick = () => doVote(-1); }

  if ($('#cForm')) $('#cForm').onsubmit = async e => {
    e.preventDefault();
    const body = e.target.body.value.trim();
    if (!body) return;
    const { error } = await sb.from('comments').insert({ photo_id: +id, user_id: Auth.user.id, body });
    if (error) return toast(errText(error), true);
    viewPhoto(id);
  };
  $$('.del-c').forEach(b => b.onclick = async () => {
    if (!confirm('Видалити коментар?')) return;
    const { error } = await sb.from('comments').delete().eq('id', b.dataset.id);
    if (error) return toast(errText(error), true);
    viewPhoto(id);
  });
  if ($('#delPhoto')) $('#delPhoto').onclick = async () => {
    if (!confirm('Видалити це фото?')) return;
    await sb.storage.from('photos').remove([p.path + '.jpg', p.path + '_s.jpg']);
    const { error } = await sb.from('photos').delete().eq('id', id);
    if (error) return toast(errText(error), true);
    toast('Фото видалено'); location.hash = '#/me';
  };
}

async function viewModels(type) {
  const { data } = await sb.from('models').select('*, vehicles(count)').eq('type', type).order('manufacturer').order('name');
  app.innerHTML = `<h1>${typeIcon(type)} ${typeName(type)} — моделі</h1>
    <div class="tabs">${Object.entries(TYPES).filter(([k]) => k !== 'other').map(([k, t]) =>
      `<a href="#/models/${k}" class="${k === type ? 'on' : ''}">${t.icon} ${t.name}</a>`).join('')}</div>
    ${data?.length ? `<table class="tbl"><thead><tr><th>Виробник</th><th>Модель</th><th>Роки випуску</th><th>ТС у базі</th></tr></thead><tbody>
    ${data.map(m => `<tr><td>${esc(m.manufacturer || '')}</td><td><a href="#/model/${m.id}"><b>${esc(m.name)}</b></a></td>
      <td>${esc(m.years || '')}</td><td>${m.vehicles?.[0]?.count || 0}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">Моделей цього типу ще немає</p>'}`;
}

async function viewModel(id) {
  const [{ data: m }, { data: vs }, { data: photos }] = await Promise.all([
    sb.from('models').select('*').eq('id', id).maybeSingle(),
    sb.from('vehicles').select('*, cities(name), photos(count)').eq('model_id', id).order('city_id').order('number'),
    sb.from('photo_feed').select('*').eq('model_id', id).eq('status', 'approved').order('approved_at', { ascending: false }).limit(12)
  ]);
  if (!m) return notFound();
  app.innerHTML = `<p class="crumbs"><a href="#/models/${m.type}">${typeName(m.type)}</a></p>
    <h1>${esc(m.manufacturer ? m.manufacturer + ' ' : '')}${esc(m.name)}</h1>
    ${m.years ? `<p class="muted">Роки випуску: ${esc(m.years)}</p>` : ''}
    <h2>ТС цієї моделі (${vs?.length || 0})</h2>
    ${vs?.length ? `<table class="tbl"><thead><tr><th>Місто</th><th>Борт. №</th><th>Побудований</th><th>Стан</th><th>Фото</th></tr></thead><tbody>
    ${vs.map(v => `<tr><td><a href="#/city/${v.city_id}">${esc(v.cities?.name)}</a></td><td><a href="#/vehicle/${v.id}"><b>${esc(v.number)}</b></a></td>
      <td>${esc(v.built || '')}</td><td>${vehicleStatus(v.status)}</td><td>${v.photos?.[0]?.count || ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Немає</p>'}
    <h2>Фото</h2>${grid(photos)}`;
}

const PAGE = 24;
async function viewNew(page = 1) {
  const from = (page - 1) * PAGE;
  const { data, count } = await sb.from('photo_feed').select('*', { count: 'exact' })
    .eq('status', 'approved').order('approved_at', { ascending: false }).range(from, from + PAGE - 1);
  const pages = Math.max(1, Math.ceil((count || 0) / PAGE));
  app.innerHTML = `<h1>Нові фотографії</h1>${grid(data)}${pager(page, pages, '#/new/')}`;
}
function pager(page, pages, base) {
  if (pages < 2) return '';
  let h = '<div class="pager">';
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 2) h += `<a href="${base}${i}" class="${i === page ? 'on' : ''}">${i}</a>`;
    else if (Math.abs(i - page) === 3) h += '<span>…</span>';
  }
  return h + '</div>';
}

async function viewPopular() {
  const { data } = await sb.rpc('popular_photos', { lim: 48 });
  app.innerHTML = `<h1>🔥 Популярні за добу</h1>${grid(data, 'За останню добу ще ніхто не голосував')}`;
}

async function viewComments() {
  const { data } = await sb.from('comments').select('*, profiles(username), photos(id, path)').order('created_at', { ascending: false }).limit(50);
  app.innerHTML = `<h1>Останні коментарі</h1><div class="comments">${(data || []).map(c => `
    <div class="comment with-thumb">
      ${c.photos ? `<a href="#/photo/${c.photos.id}"><img src="${photoUrl(c.photos.path, true)}" alt=""></a>` : ''}
      <div><div class="c-head"><a href="#/user/${c.user_id}"><b>${esc(c.profiles?.username)}</b></a> <small>${fmtDate(c.created_at, true)}</small></div>
      <div>${esc(c.body).replace(/\n/g, '<br>')}</div></div></div>`).join('') || '<p class="muted">Поки порожньо</p>'}</div>`;
}

async function viewSearch() {
  const { data: cities } = await sb.from('cities').select('id, name').order('name');
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  app.innerHTML = `<h1>Пошук транспортних засобів</h1>
    <form id="sForm" class="form inline">
      <label>Бортовий № <input name="number" value="${esc(qs.get('number') || '')}"></label>
      <label>Місто <select name="city"><option value="">— будь-яке —</option>
        ${(cities || []).map(c => `<option value="${c.id}" ${qs.get('city') == c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label>Тип <select name="type"><option value="">— будь-який —</option>
        ${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${qs.get('type') === k ? 'selected' : ''}>${t.name}</option>`).join('')}</select></label>
      <label>Стан <select name="status"><option value="">— будь-який —</option>
        ${Object.entries(STATUSES).map(([k, t]) => `<option value="${k}" ${qs.get('status') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <button class="btn">Шукати</button>
    </form><div id="sRes"></div>`;
  $('#sForm').onsubmit = e => {
    e.preventDefault();
    const p = new URLSearchParams([...new FormData(e.target)].filter(([, v]) => v));
    location.hash = '#/search?' + p;
  };
  if (![...qs.keys()].length) return;
  let q = sb.from('vehicles').select('*, cities(name), models(name), photos(count)').order('number').limit(300);
  if (qs.get('number')) q = q.ilike('number', `%${qs.get('number')}%`);
  if (qs.get('city')) q = q.eq('city_id', qs.get('city'));
  if (qs.get('type')) q = q.eq('type', qs.get('type'));
  if (qs.get('status')) q = q.eq('status', qs.get('status'));
  const { data } = await q;
  $('#sRes').innerHTML = vehiclesTable(data);
}
function vehiclesTable(data) {
  return data?.length ? `<table class="tbl"><thead><tr><th>Місто</th><th>Тип</th><th>Борт. №</th><th>Модель</th><th>Стан</th><th>Фото</th></tr></thead><tbody>
    ${data.map(v => `<tr><td>${esc(v.cities?.name)}</td><td>${typeIcon(v.type)} ${typeName(v.type)}</td>
      <td><a href="#/vehicle/${v.id}"><b>${esc(v.number)}</b></a></td><td>${esc(v.models?.name || '')}</td>
      <td>${vehicleStatus(v.status)}</td><td>${v.photos?.[0]?.count || ''}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">Нічого не знайдено</p>';
}

async function viewFind(q) {
  const like = `%${q.replace(/[%_,()]/g, ' ')}%`;
  const [{ data: cities }, { data: models }, { data: vehicles }] = await Promise.all([
    sb.from('cities').select('id, name').ilike('name', like).limit(20),
    sb.from('models').select('id, name, manufacturer, type').or(`name.ilike.${like},manufacturer.ilike.${like}`).limit(20),
    sb.from('vehicles').select('*, cities(name), models(name), photos(count)').ilike('number', like).limit(100)
  ]);
  app.innerHTML = `<h1>Пошук: «${esc(q)}»</h1>
    ${cities?.length ? `<h2>Міста</h2><div class="city-list">${cities.map(c => `<a href="#/city/${c.id}">${esc(c.name)}</a>`).join('')}</div>` : ''}
    ${models?.length ? `<h2>Моделі</h2><div class="city-list">${models.map(m => `<a href="#/model/${m.id}">${typeIcon(m.type)} ${esc(m.manufacturer || '')} ${esc(m.name)}</a>`).join('')}</div>` : ''}
    <h2>Транспортні засоби</h2>${vehiclesTable(vehicles)}`;
}

async function viewAuthors() {
  const { data } = await sb.from('profiles').select('id, username, city, created_at, photos(count)').limit(500);
  const list = (data || []).map(u => ({ ...u, n: u.photos?.[0]?.count || 0 })).filter(u => u.n).sort((a, b) => b.n - a.n);
  app.innerHTML = `<h1>Автори</h1>${list.length ? `<table class="tbl"><thead><tr><th>#</th><th>Автор</th><th>Місто</th><th>Фото</th></tr></thead><tbody>
    ${list.map((u, i) => `<tr><td>${i + 1}</td><td><a href="#/user/${u.id}">${esc(u.username)}</a></td><td>${esc(u.city || '')}</td><td>${u.n}</td></tr>`).join('')}
    </tbody></table>` : '<p class="muted">Ще ніхто не опублікував фото</p>'}`;
}

async function viewUser(id) {
  const [{ data: u }, { data: photos }] = await Promise.all([
    sb.from('profiles').select('*').eq('id', id).maybeSingle(),
    sb.from('photo_feed').select('*').eq('user_id', id).eq('status', 'approved').order('approved_at', { ascending: false }).limit(60)
  ]);
  if (!u) return notFound();
  app.innerHTML = `<h1>👤 ${esc(u.username)}</h1>
    <p class="muted">${u.role !== 'user' ? `<span class="role">${ROLES[u.role]}</span> · ` : ''}${u.city ? esc(u.city) + ' · ' : ''}на сайті з ${fmtDate(u.created_at)}</p>
    ${u.about ? `<p>${esc(u.about)}</p>` : ''}
    <h2>Фотографії (${photos?.length || 0})</h2>${grid(photos)}`;
}

// ---------- обліковий запис (підтвердження кодом з email) ----------
const CODE_INPUT = `<input name="code" required inputmode="numeric" autocomplete="one-time-code"
  pattern="[0-9]{6,10}" maxlength="10" placeholder="••••••" class="code-input">`;

// Форма введення коду з листа. type: 'signup' (реєстрація) або 'email' (вхід кодом)
function viewCode(email, type = 'signup') {
  app.innerHTML = `<div class="auth-box"><h1>Підтвердження пошти</h1>
    <p>Ми надіслали код на <b>${esc(email)}</b>. Введіть його нижче.</p>
    <form id="f" class="form">
      <label>Код з листа ${CODE_INPUT}</label>
      <button class="btn">Підтвердити</button>
    </form>
    <p class="muted">Не прийшов лист? Перевірте «Спам» або <button class="link" id="resend">надіслати код ще раз</button></p></div>`;
  $('#f').code.focus();
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.auth.verifyOtp({ email, token: e.target.code.value.trim(), type });
    if (error) return toast(otpErr(error), true);
    toast('Пошту підтверджено!');
    await Auth.load(); renderTopUser(); location.hash = '#/';
  };
  resendBtn(() => type === 'signup'
    ? sb.auth.resend({ type: 'signup', email })
    : sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }));
}

// Кнопка «надіслати ще раз» з таймером 60 с (Supabase не дає слати частіше)
function resendBtn(send) {
  const btn = $('#resend');
  let left = 0, timer;
  const tick = () => {
    btn.disabled = left > 0;
    btn.textContent = left > 0 ? `надіслати ще раз (${left} с)` : 'надіслати код ще раз';
    if (left-- <= 0) clearInterval(timer);
  };
  const start = () => { left = 60; clearInterval(timer); tick(); timer = setInterval(tick, 1000); };
  start();
  btn.onclick = async () => {
    const { error } = await send();
    if (error) return toast(errText(error), true);
    toast('Новий код надіслано'); start();
  };
}

function otpErr(e) {
  const m = e?.message || '';
  if (/expired|invalid|not found/i.test(m)) return 'Невірний або прострочений код';
  return errText(e);
}

function viewLogin() {
  app.innerHTML = `<div class="auth-box"><h1>Вхід</h1>
    <form id="f" class="form">
      <label>Email <input type="email" name="email" required autocomplete="email"></label>
      <label>Пароль <input type="password" name="password" required autocomplete="current-password"></label>
      <button class="btn">Увійти</button>
    </form>
    <p><button class="link" id="byCode">Увійти за кодом з пошти</button></p>
    <p><a href="#/register">Реєстрація</a> · <a href="#/reset">Забули пароль?</a></p></div>`;
  const f = $('#f');
  f.onsubmit = async e => {
    e.preventDefault();
    const email = f.email.value.trim();
    const { error } = await sb.auth.signInWithPassword({ email, password: f.password.value });
    if (error && /Email not confirmed/i.test(error.message)) {
      await sb.auth.resend({ type: 'signup', email });
      toast('Пошту ще не підтверджено — ми надіслали новий код');
      return viewCode(email, 'signup');
    }
    if (error) return toast(errText(error), true);
    location.hash = '#/';
  };
  $('#byCode').onclick = async () => {
    const email = f.email.value.trim();
    if (!f.email.checkValidity() || !email) return toast('Спочатку введіть email', true);
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) return toast(/not found|Signups not allowed/i.test(error.message) ? 'Акаунта з таким email немає' : errText(error), true);
    viewCode(email, 'email');
  };
}

function viewRegister() {
  app.innerHTML = `<div class="auth-box"><h1>Реєстрація</h1>
    <form id="f" class="form">
      <label>Нікнейм <input name="username" required minlength="3" maxlength="30" pattern="[A-Za-zА-Яа-яІіЇїЄєҐґ0-9_\\-. ]+"></label>
      <label>Email <input type="email" name="email" required autocomplete="email"></label>
      <label>Пароль <input type="password" name="password" required minlength="6" autocomplete="new-password"></label>
      <label class="check"><input type="checkbox" required> Я погоджуюсь із <a href="#/rules" target="_blank">правилами сайту</a></label>
      <button class="btn">Зареєструватися</button>
    </form></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    const username = f.username.value.trim();
    const email = f.email.value.trim();
    const { data: taken } = await sb.from('profiles').select('id').eq('username', username).maybeSingle();
    if (taken) return toast('Цей нікнейм уже зайнятий', true);
    const { data, error } = await sb.auth.signUp({ email, password: f.password.value, options: { data: { username } } });
    if (error) return toast(errText(error), true);
    if (data.session) { location.hash = '#/'; return; }
    viewCode(email, 'signup');
  };
}

function viewReset() {
  app.innerHTML = `<div class="auth-box"><h1>Відновлення пароля</h1>
    <form id="f" class="form"><label>Email <input type="email" name="email" required autocomplete="email"></label>
    <button class="btn">Надіслати код</button></form></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const email = e.target.email.value.trim();
    const { error } = await sb.auth.resetPasswordForEmail(email);
    if (error) return toast(errText(error), true);
    viewResetCode(email);
  };
}

function viewResetCode(email) {
  app.innerHTML = `<div class="auth-box"><h1>Новий пароль</h1>
    <p>Якщо акаунт з <b>${esc(email)}</b> існує, ми надіслали на нього код.</p>
    <form id="f" class="form">
      <label>Код з листа ${CODE_INPUT}</label>
      <label>Новий пароль <input type="password" name="p" minlength="6" required autocomplete="new-password"></label>
      <button class="btn">Змінити пароль</button>
    </form>
    <p class="muted">Не прийшов лист? <button class="link" id="resend">надіслати код ще раз</button></p></div>`;
  $('#f').code.focus();
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.auth.verifyOtp({ email, token: f.code.value.trim(), type: 'recovery' });
    if (error) return toast(otpErr(error), true);
    const r = await sb.auth.updateUser({ password: f.p.value });
    if (r.error) return toast(errText(r.error), true);
    toast('Пароль змінено, ви увійшли');
    await Auth.load(); renderTopUser(); location.hash = '#/';
  };
  resendBtn(() => sb.auth.resetPasswordForEmail(email));
}

async function viewMe() {
  if (!Auth.user) return (location.hash = '#/login');
  const { data: photos } = await sb.from('photo_feed').select('*').eq('user_id', Auth.user.id).order('created_at', { ascending: false });
  const p = Auth.profile || {};
  const cnt = s => (photos || []).filter(x => x.status === s).length;
  app.innerHTML = `<h1>Мій профіль</h1>
    <p class="muted">${esc(Auth.user.email)} · ${ROLES[p.role] || ''} · <a href="#/user/${Auth.user.id}">публічна сторінка</a></p>
    <form id="pf" class="form">
      <label>Нікнейм <input name="username" value="${esc(p.username)}" required minlength="3" maxlength="30"></label>
      <label>Місто <input name="city" value="${esc(p.city || '')}"></label>
      <label>Про себе <textarea name="about" rows="3">${esc(p.about || '')}</textarea></label>
      <button class="btn">Зберегти</button>
    </form>
    <h2>Мої фото</h2>
    <p class="muted">Опубліковано: ${cnt('approved')} · на перевірці: ${cnt('pending')} · відхилено: ${cnt('rejected')}</p>
    ${grid(photos, 'Ви ще не завантажували фото')}
    <details class="danger-zone"><summary>Видалити акаунт</summary>
      <p>Буде видалено акаунт, усі ваші фото, голоси та коментарі. Цю дію не можна скасувати.</p>
      <button class="btn danger" id="delAcc">Видалити мій акаунт назавжди</button></details>`;
  $('#pf').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.from('profiles').update({
      username: f.username.value.trim(), city: f.city.value.trim() || null, about: f.about.value.trim() || null
    }).eq('id', Auth.user.id);
    if (error) return toast(errText(error), true);
    await Auth.load(); renderTopUser(); toast('Збережено');
  };
  $('#delAcc').onclick = async () => {
    if (prompt('Щоб підтвердити, введіть свій нікнейм:') !== p.username) return toast('Нікнейм не збігається', true);
    const paths = (photos || []).flatMap(x => [x.path + '.jpg', x.path + '_s.jpg']);
    if (paths.length) await sb.storage.from('photos').remove(paths);
    const { error } = await sb.rpc('delete_my_account');
    if (error) return toast(errText(error), true);
    await sb.auth.signOut(); toast('Акаунт видалено'); location.hash = '#/';
  };
}

async function viewUpload() {
  if (!Auth.user) {
    app.innerHTML = '<div class="box">Щоб додати фото, <a href="#/login">увійдіть</a> або <a href="#/register">зареєструйтеся</a>.</div>';
    return;
  }
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let pre = null;
  if (qs.get('vehicle')) pre = (await sb.from('vehicles').select('id, city_id, type').eq('id', qs.get('vehicle')).maybeSingle()).data;
  const { data: cities } = await sb.from('cities').select('id, name, countries(name)').order('name');
  app.innerHTML = `<h1>Додати фотографію</h1>
    <p class="muted">Після завантаження фото перевірить модератор. Ознайомтесь із <a href="#/rules">правилами</a>.</p>
    <form id="uf" class="form upload">
      <label class="drop" id="drop"><input type="file" name="file" accept="image/jpeg,image/png,image/webp" required hidden>
        <span id="dropTxt">📷 Натисніть або перетягніть фото сюди</span><img id="prev" hidden alt=""></label>
      <div class="cols">
        <label>Місто <select name="city" required><option value="">— оберіть —</option>
          ${(cities || []).map(c => `<option value="${c.id}" ${pre?.city_id === c.id ? 'selected' : ''}>${esc(c.name)} (${esc(c.countries?.name || '')})</option>`).join('')}</select></label>
        <label>Вид транспорту <select name="type" required>
          ${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${(pre?.type || 'trolleybus') === k ? 'selected' : ''}>${t.icon} ${t.name}</option>`).join('')}</select></label>
      </div>
      <label>Транспортний засіб <select name="vehicle"><option value="">— оберіть місто —</option></select></label>
      <label id="noteWrap" hidden>Номер і модель (якщо ТС немає в списку) <input name="note" placeholder="напр. 3012, Еталон Т12110"></label>
      <div class="cols">
        <label>Місце зйомки <input name="place" placeholder="вул. Хрещатик, маршрут 18"></label>
        <label>Дата зйомки <input type="date" name="taken" max="${new Date().toISOString().slice(0, 10)}"></label>
      </div>
      <label>Опис <textarea name="desc" rows="3" maxlength="2000"></textarea></label>
      <button class="btn" id="upBtn">Завантажити</button>
    </form>`;
  const f = $('#uf');
  const fileInput = f.file;
  const showPreview = file => {
    if (!file) return;
    $('#prev').src = URL.createObjectURL(file); $('#prev').hidden = false; $('#dropTxt').hidden = true;
  };
  fileInput.onchange = () => showPreview(fileInput.files[0]);
  const drop = $('#drop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => {
    e.preventDefault(); drop.classList.remove('over');
    if (e.dataTransfer.files[0]) { fileInput.files = e.dataTransfer.files; showPreview(e.dataTransfer.files[0]); }
  };

  const loadVehicles = async () => {
    const sel = f.vehicle;
    if (!f.city.value) { sel.innerHTML = '<option value="">— оберіть місто —</option>'; $('#noteWrap').hidden = true; return; }
    const { data } = await sb.from('vehicles').select('id, number, models(name)').eq('city_id', f.city.value).eq('type', f.type.value).order('number');
    sel.innerHTML = `<option value="">— немає в списку / не знаю —</option>` +
      (data || []).map(v => `<option value="${v.id}" ${pre?.id === v.id ? 'selected' : ''}>${esc(v.number)}${v.models ? ' — ' + esc(v.models.name) : ''}</option>`).join('');
    $('#noteWrap').hidden = !!sel.value;
  };
  f.city.onchange = loadVehicles; f.type.onchange = loadVehicles;
  f.vehicle.onchange = () => $('#noteWrap').hidden = !!f.vehicle.value;
  loadVehicles();

  f.onsubmit = async e => {
    e.preventDefault();
    const file = fileInput.files[0];
    if (!file) return toast('Оберіть фото', true);
    if (!f.vehicle.value && !f.note.value.trim()) return toast('Оберіть ТС зі списку або вкажіть його номер', true);
    const btn = $('#upBtn'); btn.disabled = true; btn.textContent = 'Завантаження…';
    try {
      const { big, small } = await prepareImages(file);
      const path = `${Auth.user.id}/${uuid()}`;
      const st = sb.storage.from('photos');
      let r = await st.upload(path + '.jpg', big, { contentType: 'image/jpeg' });
      if (r.error) throw r.error;
      r = await st.upload(path + '_s.jpg', small, { contentType: 'image/jpeg' });
      if (r.error) throw r.error;
      const { data, error } = await sb.from('photos').insert({
        user_id: Auth.user.id, path, city_id: +f.city.value,
        vehicle_id: f.vehicle.value ? +f.vehicle.value : null,
        vehicle_note: f.vehicle.value ? null : (TYPES[f.type.value].name + ' ' + f.note.value.trim()),
        place: f.place.value.trim() || null, taken_on: f.taken.value || null, description: f.desc.value.trim() || null
      }).select('id').single();
      if (error) { await st.remove([path + '.jpg', path + '_s.jpg']); throw error; }
      toast('Фото надіслано на перевірку!');
      location.hash = '#/photo/' + data.id;
    } catch (err) {
      toast(errText(err), true);
      btn.disabled = false; btn.textContent = 'Завантажити';
    }
  };
}

function viewRules() {
  app.innerHTML = `<h1>Правила сайту</h1><div class="box rules">
    <h3>Фотографії</h3>
    <ol>
      <li>Публікуйте лише власні фото. Чужі знімки без дозволу автора заборонені.</li>
      <li>На фото має бути чітко видно транспортний засіб. Мінімальний розмір — 800 px по довшій стороні.</li>
      <li>Без водяних знаків на пів кадру, рамок, колажів і сильної обробки.</li>
      <li>Вказуйте місто, бортовий номер і, по можливості, місце та дату зйомки.</li>
      <li>Не публікуйте фото, на яких видно об’єкти, зйомка яких заборонена законом, або розташування сил оборони.</li>
      <li>Модератор може відхилити фото з поясненням причини.</li>
    </ol>
    <h3>Коментарі</h3>
    <ol>
      <li>Поважайте інших учасників: без образ, спаму та політичних суперечок.</li>
      <li>Модератори можуть видаляти коментарі, що порушують правила.</li>
    </ol></div>`;
}

function notFound() { app.innerHTML = '<div class="box"><h1>Сторінку не знайдено</h1><p><a href="#/">На головну</a></p></div>'; }

// ---------- маршрутизатор ----------
const routes = [
  [/^$/, viewHome],
  [/^cities$/, viewCities],
  [/^city\/(\d+)$/, viewCity],
  [/^vehicle\/(\d+)$/, viewVehicle],
  [/^photo\/(\d+)$/, viewPhoto],
  [/^models\/(\w+)$/, viewModels],
  [/^model\/(\d+)$/, viewModel],
  [/^new(?:\/(\d+))?$/, p => viewNew(+p || 1)],
  [/^popular$/, viewPopular],
  [/^comments$/, viewComments],
  [/^search$/, viewSearch],
  [/^find\/(.+)$/, q => viewFind(decodeURIComponent(q))],
  [/^authors$/, viewAuthors],
  [/^user\/([\w-]+)$/, viewUser],
  [/^login$/, viewLogin],
  [/^register$/, viewRegister],
  [/^reset$/, viewReset],
  [/^me$/, viewMe],
  [/^upload$/, viewUpload],
  [/^rules$/, viewRules]
];

async function router() {
  const h = location.hash;
  // посилання з листів Supabase (#access_token=…) обробляє сама бібліотека
  if (/access_token=|error_description=/.test(h)) return;
  const path = h.replace(/^#\/?/, '').split('?')[0];
  $('#side').classList.remove('open');
  if (!configOk()) return needConfig();
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) {
      app.innerHTML = '<div class="loading">Завантаження…</div>';
      try { await fn(...m.slice(1)); }
      catch (e) { console.error(e); app.innerHTML = `<div class="box err">Помилка: ${esc(errText(e))}</div>`; }
      window.scrollTo(0, 0);
      return;
    }
  }
  notFound();
}

window.addEventListener('hashchange', router);

(async () => {
  if (!configOk()) { renderTopUser(); return needConfig(); }
  // (setTimeout — щоб не викликати Supabase всередині колбеку, інакше можливе зависання)
  sb.auth.onAuthStateChange(event => setTimeout(async () => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
      const before = Auth.user?.id;
      await Auth.load(); renderTopUser();
      if (/access_token=/.test(location.hash)) location.hash = '#/';
      else if (before !== Auth.user?.id) router();
    }
  }, 0));
  await Auth.load();
  renderTopUser();
  router();
})();
