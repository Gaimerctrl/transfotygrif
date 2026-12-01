// Спільний код для сайту та адмінки
const CFG = window.SITE_CONFIG;
const sb = supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);

const TYPES = {
  tram:       { name: 'Трамвай',    icon: '🚋' },
  trolleybus: { name: 'Тролейбус',  icon: '🚎' },
  metro:      { name: 'Метро',      icon: '🚇' },
  electrobus: { name: 'Електробус', icon: '🔋' },
  bus:        { name: 'Автобус',    icon: '🚌' },
  monorail:   { name: 'Монорейка',  icon: '🚝' },
  funicular:  { name: 'Фунікулер',  icon: '🚠' },
  other:      { name: 'Інше',       icon: '🚃' }
};
const STATUSES = {
  active: 'В роботі', reserve: 'В резерві', repair: 'На ремонті', museum: 'Музейний',
  written_off: 'Списаний', transferred: 'Переданий в інше місто'
};
const ROLES = { user: 'Користувач', moder: 'Модератор', admin: 'Адміністратор' };

const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function typeName(t) { return TYPES[t]?.name || t || ''; }
function typeIcon(t) { return TYPES[t]?.icon || '🚃'; }

function photoUrl(path, small = false) {
  return sb.storage.from('photos').getPublicUrl(path + (small ? '_s.jpg' : '.jpg')).data.publicUrl;
}

function fmtDate(d, withTime = false) {
  if (!d) return '';
  const dt = new Date(d);
  return withTime
    ? dt.toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : dt.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function toast(msg, isError = false) {
  let box = $('#toast');
  if (!box) { box = document.createElement('div'); box.id = 'toast'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' err' : '');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

// Перекладаємо типові помилки Supabase
function errText(e) {
  const m = e?.message || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Невірний email або пароль';
  if (/Email not confirmed/i.test(m)) return 'Підтвердіть email — перевірте пошту';
  if (/User already registered/i.test(m)) return 'Користувач з таким email вже існує';
  if (/Password should be at least/i.test(m)) return 'Пароль занадто короткий (мінімум 6 символів)';
  if (/row-level security/i.test(m)) return 'Немає прав на цю дію';
  if (/duplicate key/i.test(m)) return 'Такий запис вже існує';
  return m;
}

// Поточний користувач
const Auth = {
  user: null, profile: null,
  async load() {
    const { data } = await sb.auth.getSession();
    this.user = data.session?.user || null;
    this.profile = null;
    if (this.user) {
      const { data: p } = await sb.from('profiles').select('*').eq('id', this.user.id).maybeSingle();
      this.profile = p;
    }
    return this;
  },
  get isStaff() { return ['moder', 'admin'].includes(this.profile?.role); },
  get isAdmin() { return this.profile?.role === 'admin'; }
};

// Стискаємо фото у браузері: велике (до 2000px) і мініатюра (480px)
function loadImage(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Не вдалося прочитати зображення'));
    img.src = URL.createObjectURL(file);
  });
}
function toJpeg(img, maxSide, quality) {
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(res => c.toBlob(res, 'image/jpeg', quality));
}
async function prepareImages(file) {
  const img = await loadImage(file);
  if (Math.max(img.naturalWidth, img.naturalHeight) < 800)
    throw new Error('Фото замале — потрібно щонайменше 800 px по довшій стороні');
  const [big, small] = await Promise.all([toJpeg(img, 2000, 0.9), toJpeg(img, 480, 0.82)]);
  URL.revokeObjectURL(img.src);
  return { big, small };
}

function uuid() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

function configOk() {
  return CFG.SUPABASE_URL.startsWith('https://') && !CFG.SUPABASE_URL.includes('ВАШ');
}
