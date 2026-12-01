// =================== ТРАНСФОТОГРАФ — адмін-панель ===================
const adm = $('#adm');
const REF = { countries: [], cities: [], depots: [], models: [] };

async function loadRefs() {
  const [co, ci, de, mo] = await Promise.all([
    sb.from('countries').select('*').order('sort').order('name'),
    sb.from('cities').select('*, countries(name)').order('name'),
    sb.from('depots').select('*, cities(name)').order('name'),
    sb.from('models').select('*').order('type').order('manufacturer').order('name')
  ]);
  REF.countries = co.data || []; REF.cities = ci.data || []; REF.depots = de.data || []; REF.models = mo.data || [];
}

const opt = (list, val, label, cur, empty) =>
  (empty !== undefined ? `<option value="">${empty}</option>` : '') +
  list.map(x => `<option value="${x[val]}" ${String(cur ?? '') === String(x[val]) ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
const typeOpts = cur => Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${t.icon} ${t.name}</option>`).join('');
const modelLabel = m => `${typeIcon(m.type)} ${m.manufacturer ? m.manufacturer + ' ' : ''}${m.name}`;

async function updatePendingCount() {
  const { count } = await sb.from('photos').select('id', { count: 'exact', head: true }).eq('status', 'pending');
  $('#pendCnt').textContent = count || '';
}

// ---------- МОДЕРАЦІЯ ----------
async function tabMod() {
  const { data } = await sb.from('photo_feed').select('*').eq('status', 'pending').order('created_at').limit(30);
  updatePendingCount();
  if (!data?.length) { adm.innerHTML = '<div class="box">🎉 Немає фото на перевірці</div>'; return; }
  adm.innerHTML = `<h1>Фото на перевірці</h1>` + data.map(p => `
    <div class="mod-item" data-id="${p.id}">
      <a href="${photoUrl(p.path)}" target="_blank"><img src="${photoUrl(p.path)}" alt=""></a>
      <div class="mod-form">
        <p><b>${esc(p.username)}</b> · ${fmtDate(p.created_at, true)}</p>
        ${p.vehicle_note ? `<p class="note">Автор вказав: <b>${esc(p.vehicle_note)}</b></p>` : ''}
        ${p.place ? `<p>📍 ${esc(p.place)}</p>` : ''}${p.taken_on ? `<p>📅 ${fmtDate(p.taken_on)}</p>` : ''}
        ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
        <label>Місто <select class="m-city">${opt(REF.cities, 'id', c => c.name, p.city_id, '—')}</select></label>
        <label>ТС <select class="m-veh"></select></label>
        <details class="m-new"><summary>＋ Створити нове ТС</summary>
          <div class="cols">
            <label>Тип <select class="n-type">${typeOpts(guessType(p.vehicle_note) || 'trolleybus')}</select></label>
            <label>Борт. № <input class="n-num" value="${esc(guessNumber(p.vehicle_note))}"></label>
          </div>
          <label>Модель <select class="n-model">${opt(REF.models, 'id', modelLabel, null, '— невідома —')}</select></label>
          <button class="btn sm n-add" type="button">Створити і вибрати</button>
        </details>
        <div class="mod-actions">
          <button class="btn ok m-ok">✔ Опублікувати</button>
          <select class="m-reason">
            <option value="">Причина відхилення…</option>
            <option>Нечітке / розмите фото</option><option>Замалий розмір</option>
            <option>Погана композиція (ТС обрізаний або закритий)</option><option>Чуже фото</option>
            <option>Дублікат</option><option>Заборонений об’єкт зйомки</option><option>Інше</option>
          </select>
          <button class="btn danger m-no">✖ Відхилити</button>
        </div>
      </div>
    </div>`).join('');

  $$('.mod-item').forEach(async item => {
    const id = +item.dataset.id;
    const p = data.find(x => x.id === id);
    const citySel = $('.m-city', item), vehSel = $('.m-veh', item);
    const loadVeh = async (selectId) => {
      if (!citySel.value) { vehSel.innerHTML = '<option value="">— оберіть місто —</option>'; return; }
      const { data: vs } = await sb.from('vehicles').select('id, number, type, models(name)').eq('city_id', citySel.value).order('type').order('number');
      vehSel.innerHTML = '<option value="">— без прив’язки —</option>' + (vs || []).map(v =>
        `<option value="${v.id}" ${String(selectId) === String(v.id) ? 'selected' : ''}>${typeIcon(v.type)} ${esc(v.number)}${v.models ? ' — ' + esc(v.models.name) : ''}</option>`).join('');
      if (!selectId && p.vehicle_note) { // спроба автопідбору за номером
        const num = guessNumber(p.vehicle_note), type = guessType(p.vehicle_note);
        const hit = (vs || []).find(v => v.number === num && (!type || v.type === type));
        if (hit) vehSel.value = hit.id;
      }
    };
    citySel.onchange = () => loadVeh();
    await loadVeh(p.vehicle_id);

    $('.n-add', item).onclick = async () => {
      if (!citySel.value) return toast('Спочатку оберіть місто', true);
      const number = $('.n-num', item).value.trim();
      if (!number) return toast('Вкажіть бортовий номер', true);
      const { data: v, error } = await sb.from('vehicles').insert({
        city_id: +citySel.value, type: $('.n-type', item).value, number,
        model_id: $('.n-model', item).value ? +$('.n-model', item).value : null
      }).select('id').single();
      if (error) return toast(errText(error), true);
      toast('ТС створено'); $('.m-new', item).open = false;
      await loadVeh(v.id);
    };
    $('.m-ok', item).onclick = async () => {
      const { error } = await sb.from('photos').update({
        status: 'approved', city_id: citySel.value ? +citySel.value : null,
        vehicle_id: vehSel.value ? +vehSel.value : null, reject_reason: null,
        approved_at: new Date().toISOString(), approved_by: Auth.user.id
      }).eq('id', id);
      if (error) return toast(errText(error), true);
      toast('Опубліковано'); item.remove(); updatePendingCount();
    };
    $('.m-no', item).onclick = async () => {
      let reason = $('.m-reason', item).value;
      if (!reason || reason === 'Інше') reason = prompt('Причина відхилення:', reason === 'Інше' ? '' : reason) || '';
      if (!reason) return;
      const { error } = await sb.from('photos').update({ status: 'rejected', reject_reason: reason }).eq('id', id);
      if (error) return toast(errText(error), true);
      toast('Відхилено'); item.remove(); updatePendingCount();
    };
  });
}
function guessNumber(note) { return (String(note || '').match(/\b\d{1,5}[А-ЯA-Z]?\b/) || [''])[0]; }
function guessType(note) {
  const n = String(note || '').toLowerCase();
  return Object.keys(TYPES).find(k => n.startsWith(TYPES[k].name.toLowerCase())) || '';
}

// ---------- УНІВЕРСАЛЬНА ТАБЛИЦЯ (довідники) ----------
async function crud(cfg) {
  let q = sb.from(cfg.table).select(cfg.select || '*');
  (cfg.order || ['id']).forEach(o => q = q.order(o));
  if (cfg.filter) q = cfg.filter(q);
  const { data, error } = await q.limit(cfg.limit || 1000);
  if (error) { adm.innerHTML = `<div class="box err">${esc(errText(error))}</div>`; return; }

  adm.innerHTML = `<h1>${cfg.title}</h1>
    ${cfg.toolbar ? cfg.toolbar() : ''}
    <form id="cf" class="form crud-form"><h3 id="cfTitle">Додати</h3>
      <div class="cols">${cfg.fields.map(f => `<label>${f.label}${field(f)}</label>`).join('')}</div>
      <button class="btn">Зберегти</button> <button type="button" class="btn ghost" id="cfReset">Скасувати</button>
    </form>
    <input class="filter" id="flt" placeholder="Фільтр у таблиці…">
    <table class="tbl"><thead><tr>${cfg.cols.map(c => `<th>${c[0]}</th>`).join('')}<th></th></tr></thead>
    <tbody>${data.map(r => `<tr data-id="${r.id}">${cfg.cols.map(c => `<td>${c[1](r)}</td>`).join('')}
      <td class="act"><button class="link e">ред.</button> <button class="link d">вид.</button></td></tr>`).join('')}</tbody></table>
    <p class="muted">Записів: ${data.length}</p>`;
  if (cfg.after) cfg.after();

  const form = $('#cf'); let editId = null;
  const reset = () => { form.reset(); editId = null; $('#cfTitle').textContent = 'Додати'; cfg.fields.forEach(f => f.def != null && (form[f.key].value = f.def)); };
  reset();
  $('#cfReset').onclick = reset;
  $('#flt').oninput = e => {
    const s = e.target.value.toLowerCase();
    $$('tbody tr', adm).forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(s));
  };
  $$('.e', adm).forEach(b => b.onclick = () => {
    const r = data.find(x => String(x.id) === b.closest('tr').dataset.id);
    editId = r.id; $('#cfTitle').textContent = 'Редагувати #' + r.id;
    cfg.fields.forEach(f => form[f.key].value = r[f.key] ?? '');
    form.scrollIntoView({ behavior: 'smooth' });
  });
  $$('.d', adm).forEach(b => b.onclick = async () => {
    if (!confirm('Видалити запис? ' + (cfg.delWarn || ''))) return;
    const { error } = await sb.from(cfg.table).delete().eq('id', b.closest('tr').dataset.id);
    if (error) return toast(errText(error), true);
    toast('Видалено'); await loadRefs(); crud(cfg);
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const row = {};
    cfg.fields.forEach(f => {
      let v = form[f.key].value.trim();
      row[f.key] = v === '' ? null : (f.num ? +v : v);
    });
    const r = editId ? await sb.from(cfg.table).update(row).eq('id', editId) : await sb.from(cfg.table).insert(row);
    if (r.error) return toast(errText(r.error), true);
    toast('Збережено'); await loadRefs(); crud(cfg);
  };
}
function field(f) {
  if (f.type === 'select') return `<select name="${f.key}" ${f.req ? 'required' : ''}>${f.options()}</select>`;
  if (f.type === 'textarea') return `<textarea name="${f.key}" rows="2"></textarea>`;
  return `<input name="${f.key}" ${f.num ? 'type="number"' : ''} ${f.req ? 'required' : ''} placeholder="${f.ph || ''}">`;
}

const T = {
  countries: () => crud({
    table: 'countries', title: 'Країни', order: ['sort', 'name'],
    fields: [
      { key: 'name', label: 'Назва', req: true },
      { key: 'flag', label: 'Прапор (емодзі)', ph: '🇺🇦' },
      { key: 'sort', label: 'Порядок', num: true, def: 100 }
    ],
    cols: [['Прапор', r => esc(r.flag || '')], ['Назва', r => esc(r.name)], ['Порядок', r => r.sort]],
    delWarn: 'Будуть видалені всі міста цієї країни!'
  }),
  cities: () => crud({
    table: 'cities', title: 'Міста', select: '*, countries(name)', order: ['name'],
    fields: [
      { key: 'name', label: 'Назва', req: true },
      { key: 'country_id', label: 'Країна', type: 'select', req: true, num: true, options: () => opt(REF.countries, 'id', c => c.name) },
      { key: 'sort', label: 'Порядок', num: true, def: 100 }
    ],
    cols: [['Назва', r => `<a href="index.html#/city/${r.id}" target="_blank">${esc(r.name)}</a>`], ['Країна', r => esc(r.countries?.name)], ['Порядок', r => r.sort]],
    delWarn: 'Будуть видалені всі ТС і депо цього міста!'
  }),
  depots: () => crud({
    table: 'depots', title: 'Депо', select: '*, cities(name)', order: ['city_id', 'name'],
    fields: [
      { key: 'name', label: 'Назва', req: true, ph: 'Тролейбусне депо №1' },
      { key: 'city_id', label: 'Місто', type: 'select', req: true, num: true, options: () => opt(REF.cities, 'id', c => c.name) },
      { key: 'type', label: 'Вид транспорту', type: 'select', req: true, options: () => typeOpts('trolleybus') }
    ],
    cols: [['Назва', r => esc(r.name)], ['Місто', r => esc(r.cities?.name)], ['Вид', r => typeIcon(r.type) + ' ' + typeName(r.type)]]
  }),
  models: () => crud({
    table: 'models', title: 'Моделі', order: ['type', 'manufacturer', 'name'],
    fields: [
      { key: 'type', label: 'Вид транспорту', type: 'select', req: true, options: () => typeOpts('trolleybus') },
      { key: 'manufacturer', label: 'Виробник', ph: 'Еталон' },
      { key: 'name', label: 'Модель', req: true, ph: 'Т12110' },
      { key: 'years', label: 'Роки випуску', ph: '2010–н.ч.' }
    ],
    cols: [['Вид', r => typeIcon(r.type) + ' ' + typeName(r.type)], ['Виробник', r => esc(r.manufacturer || '')],
      ['Модель', r => `<a href="index.html#/model/${r.id}" target="_blank">${esc(r.name)}</a>`], ['Роки', r => esc(r.years || '')]]
  }),
  vehicles: () => {
    const city = sessionStorage.getItem('admCity') || '';
    return crud({
      table: 'vehicles', title: 'Транспортні засоби', select: '*, cities(name), models(name), depots(name)', order: ['type', 'number'],
      filter: q => city ? q.eq('city_id', city) : q, limit: 2000,
      toolbar: () => `<label class="inline">Місто: <select id="vCity">${opt(REF.cities, 'id', c => c.name, city, '— усі міста —')}</select></label>`,
      after: () => { $('#vCity').onchange = e => { sessionStorage.setItem('admCity', e.target.value); T.vehicles(); }; },
      fields: [
        { key: 'city_id', label: 'Місто', type: 'select', req: true, num: true, options: () => opt(REF.cities, 'id', c => c.name, city), def: city || null },
        { key: 'type', label: 'Вид', type: 'select', req: true, options: () => typeOpts('trolleybus') },
        { key: 'number', label: 'Борт. №', req: true },
        { key: 'model_id', label: 'Модель', type: 'select', num: true, options: () => opt(REF.models, 'id', modelLabel, null, '— невідома —') },
        { key: 'depot_id', label: 'Депо', type: 'select', num: true, options: () => opt(REF.depots.filter(d => !city || String(d.city_id) === city), 'id', d => `${d.name} (${d.cities?.name})`, null, '—') },
        { key: 'factory_number', label: 'Заводський №' },
        { key: 'built', label: 'Побудований', ph: '2019 або 05.2019' },
        { key: 'status', label: 'Стан', type: 'select', req: true, def: 'active', options: () => Object.entries(STATUSES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('') },
        { key: 'notes', label: 'Примітки', type: 'textarea' }
      ],
      cols: [['Місто', r => esc(r.cities?.name)], ['Вид', r => typeIcon(r.type)],
        ['№', r => `<a href="index.html#/vehicle/${r.id}" target="_blank"><b>${esc(r.number)}</b></a>`],
        ['Модель', r => esc(r.models?.name || '')], ['Депо', r => esc(r.depots?.name || '')],
        ['Побуд.', r => esc(r.built || '')], ['Стан', r => STATUSES[r.status]]]
    });
  }
};

// ---------- ФОТО ----------
async function tabPhotos() {
  const { data } = await sb.from('photo_feed').select('*').neq('status', 'pending').order('created_at', { ascending: false }).limit(60);
  adm.innerHTML = `<h1>Останні фото</h1><table class="tbl"><thead><tr><th></th><th>ТС</th><th>Місто</th><th>Автор</th><th>Статус</th><th>Рейтинг</th><th></th></tr></thead><tbody>
    ${(data || []).map(p => `<tr data-id="${p.id}" data-path="${esc(p.path)}">
      <td><a href="index.html#/photo/${p.id}" target="_blank"><img class="mini" src="${photoUrl(p.path, true)}" alt=""></a></td>
      <td>${p.vehicle_number ? typeIcon(p.vehicle_type) + ' ' + esc(p.vehicle_number) : esc(p.vehicle_note || '—')}</td>
      <td>${esc(p.city_name || '')}</td><td>${esc(p.username)}</td>
      <td>${p.status === 'approved' ? '✔ опубл.' : '✖ ' + esc(p.reject_reason || 'відхилено')}</td><td>${p.rating}</td>
      <td class="act"><button class="link back">на перевірку</button> <button class="link del">видалити</button></td></tr>`).join('')}
    </tbody></table>`;
  $$('.back', adm).forEach(b => b.onclick = async () => {
    const { error } = await sb.from('photos').update({ status: 'pending', approved_at: null }).eq('id', b.closest('tr').dataset.id);
    if (error) return toast(errText(error), true);
    toast('Повернуто на перевірку'); tabPhotos();
  });
  $$('.del', adm).forEach(b => b.onclick = async () => {
    if (!confirm('Видалити фото назавжди?')) return;
    const tr = b.closest('tr');
    await sb.storage.from('photos').remove([tr.dataset.path + '.jpg', tr.dataset.path + '_s.jpg']);
    const { error } = await sb.from('photos').delete().eq('id', tr.dataset.id);
    if (error) return toast(errText(error), true);
    tr.remove(); toast('Видалено');
  });
}

// ---------- КОМЕНТАРІ ----------
async function tabComments() {
  const { data } = await sb.from('comments').select('*, profiles(username)').order('created_at', { ascending: false }).limit(100);
  adm.innerHTML = `<h1>Останні коментарі</h1><table class="tbl"><thead><tr><th>Дата</th><th>Автор</th><th>Текст</th><th></th></tr></thead><tbody>
    ${(data || []).map(c => `<tr data-id="${c.id}"><td>${fmtDate(c.created_at, true)}</td><td>${esc(c.profiles?.username)}</td>
      <td><a href="index.html#/photo/${c.photo_id}" target="_blank">${esc(c.body.slice(0, 200))}</a></td>
      <td class="act"><button class="link del">видалити</button></td></tr>`).join('')}</tbody></table>`;
  $$('.del', adm).forEach(b => b.onclick = async () => {
    const tr = b.closest('tr');
    const { error } = await sb.from('comments').delete().eq('id', tr.dataset.id);
    if (error) return toast(errText(error), true);
    tr.remove();
  });
}

// ---------- КОРИСТУВАЧІ (лише адмін) ----------
async function tabUsers() {
  if (!Auth.isAdmin) { adm.innerHTML = '<div class="box err">Лише для адміністратора</div>'; return; }
  const { data } = await sb.from('profiles').select('*, photos(count)').order('created_at', { ascending: false });
  adm.innerHTML = `<h1>Користувачі</h1><input class="filter" id="flt" placeholder="Пошук…">
    <table class="tbl"><thead><tr><th>Нік</th><th>Місто</th><th>Зареєстр.</th><th>Фото</th><th>Роль</th></tr></thead><tbody>
    ${(data || []).map(u => `<tr data-id="${u.id}"><td><a href="index.html#/user/${u.id}" target="_blank">${esc(u.username)}</a></td>
      <td>${esc(u.city || '')}</td><td>${fmtDate(u.created_at)}</td><td>${u.photos?.[0]?.count || 0}</td>
      <td><select class="role" ${u.id === Auth.user.id ? 'disabled' : ''}>${Object.entries(ROLES).map(([k, v]) =>
        `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>`;
  $('#flt').oninput = e => $$('tbody tr', adm).forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
  $$('.role', adm).forEach(s => s.onchange = async () => {
    const { error } = await sb.from('profiles').update({ role: s.value }).eq('id', s.closest('tr').dataset.id);
    if (error) return toast(errText(error), true);
    toast('Роль змінено');
  });
}

// ---------- ВХІД І НАВІГАЦІЯ ----------
function loginForm(msg = '') {
  $('#tabs').hidden = true;
  adm.innerHTML = `<div class="auth-box"><h1>Вхід в адмінку</h1>${msg ? `<div class="box err">${msg}</div>` : ''}
    <form id="lf" class="form"><label>Email <input type="email" name="email" required></label>
    <label>Пароль <input type="password" name="password" required></label><button class="btn">Увійти</button></form></div>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: e.target.email.value.trim(), password: e.target.password.value });
    if (error) return toast(errText(error), true);
    start();
  };
}

const TABS = {
  mod: tabMod, vehicles: T.vehicles, models: T.models, cities: T.cities, depots: T.depots,
  countries: T.countries, photos: tabPhotos, comments: tabComments, users: tabUsers
};
async function route() {
  if (!Auth.isStaff) return;
  const key = location.hash.slice(1) || 'mod';
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + key));
  adm.innerHTML = '<div class="loading">Завантаження…</div>';
  try { await (TABS[key] || tabMod)(); }
  catch (e) { console.error(e); adm.innerHTML = `<div class="box err">${esc(errText(e))}</div>`; }
}

async function start() {
  if (!configOk()) { adm.innerHTML = '<div class="box warn">Заповніть config.js даними Supabase.</div>'; return; }
  await Auth.load();
  if (!Auth.user) return loginForm();
  $('#who').innerHTML = `<span>${esc(Auth.profile?.username)} (${ROLES[Auth.profile?.role] || ''})</span><a href="#" id="out">Вийти</a>`;
  $('#out').onclick = async e => { e.preventDefault(); await sb.auth.signOut(); Auth.user = Auth.profile = null; loginForm(); $('#who').innerHTML = ''; };
  if (!Auth.isStaff) return loginForm('У вашого акаунта немає прав модератора. Призначте роль у SQL (див. README).');
  $('#tabs').hidden = false;
  $('#usersTab').hidden = !Auth.isAdmin;
  await loadRefs();
  route();
}
window.addEventListener('hashchange', route);
start();
