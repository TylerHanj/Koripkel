import { useEffect, useMemo, useRef, useState } from 'react';
import MapView from './components/MapView';
import Tickets from './components/Tickets';
import { loadTickets } from './services/tickets';
import { geocode, routes, findDetour, isBlocked, distance } from './services/geo';
import { loadClosures, demoClosure } from './services/closures';
import { loadTrips, saveTrips, clearTrips, addPoint, frequentRoutes } from './services/history';

const read = (k) => localStorage.getItem(k) || '';

export default function App() {
  const [city, setCity] = useState(read('objezd.city'));
  const [center, setCenter] = useState(null);
  const [closures, setClosures] = useState([]);
  const [consent, setConsent] = useState(read('objezd.consent') === 'yes');
  const [trips, setTrips] = useState(loadTrips);
  const [picked, setPicked] = useState([]);
  const [detours, setDetours] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [status, setStatus] = useState('Введите город, чтобы увидеть перекрытия.');
  const [busy, setBusy] = useState(false);
  const notified = useRef(new Set());
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState('list');
  const [tickets, setTickets] = useState([]);
  const [selected, setSelected] = useState(null);
  const [focus, setFocus] = useState(null);
  const [draft, setDraft] = useState(null);

  const refresh = () => loadTickets().then(setTickets).catch((e) => setStatus(`Тикеты не загрузились: ${e.message}`));
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 60000);
    return () => clearInterval(id);
  }, []);

  const pending = useMemo(() => tickets.filter((t) => t.status === 'pending'), [tickets]);
  const all = useMemo(() => [...closures, ...tickets.filter((t) => t.status === 'approved')
    .map((t) => ({ id: t.id, street: t.title, reason: 'Сообщение пользователя, подтверждено', until: t.ends_on, line: t.line }))],
    [closures, tickets]);

  function openTicket(t) {
    setOpen(true); setTab('tickets'); setSelected(t.id); setFocus({ line: t.line });
  }

  const frequent = useMemo(() => (consent ? frequentRoutes(trips) : []), [consent, trips]);

  async function search(e) {
    e.preventDefault();
    if (!city.trim()) return;
    setBusy(true);
    setClosures([]); setPicked([]); setDetours([]); setAlerts([]);
    setStatus('Ищу город и читаю новости. Это может занять минуту.');
    try {
      const point = await geocode(city);
      if (!point) throw new Error('Город не найден, проверьте название');
      setCenter(point);
      localStorage.setItem('objezd.city', city);
      const { list, skipped } = await loadClosures(city);
      setClosures(list);
      setStatus(`Найдено перекрытий: ${list.length}.` + (skipped ? ` Не удалось показать на карте: ${skipped}.` : ''));
    } catch (err) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function demo() {
    if (!center) return setStatus('Сначала найдите город.');
    try {
      const c = await demoClosure(center);
      setClosures((list) => [...list.filter((x) => x.id !== 'demo'), c]);
      setStatus('Добавлено демо-перекрытие в центре карты.');
    } catch (err) { setStatus(err.message); }
  }

  // два клика по карте: маршрут, который пользователь ездит часто
  async function pick(point) {
    if (draft) {
      if (draft.length >= 2) return;
      const next = [...draft, point];
      setDraft(next);
      if (next.length === 2) {
        const [road] = await routes(next).catch(() => []);
        if (!road) { setStatus('Участок не построен, выберите другие точки.'); return setDraft([]); }
        setDraft(Object.assign([...next], { line: road.line }));
      }
      return;
    }
    if (!consent) return setStatus('Чтобы отмечать маршруты, включите согласие.');
    if (picked.length === 0) { setPicked([point]); return setStatus('Теперь отметьте конец маршрута.'); }
    const start = picked[0];
    if (distance(start, point) < 400) return setStatus('Точки слишком близко. Отметьте конец подальше (от 400 м).');
    setPicked([]);
    const [road] = await routes([start, point]);
    if (!road) return setStatus('Маршрут не построен, выберите другие точки.');
    const now = Date.now();
    setTrips((t) => [...t, { time: now - 1, line: road.line }, { time: now, line: road.line }]);
    setStatus('Маршрут сохранён как частый.');
  }

  function toggleConsent(on) {
    setConsent(on);
    localStorage.setItem('objezd.consent', on ? 'yes' : 'no');
    if (on && 'Notification' in window) Notification.requestPermission();
    if (!on) { clearTrips(); setTrips([]); setPicked([]); setDetours([]); setAlerts([]); }
  }

  useEffect(() => { if (consent) saveTrips(trips); }, [consent, trips]);

  useEffect(() => {
    if (!consent || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        if (p.coords.accuracy < 50)
          setTrips((t) => addPoint(t, [p.coords.latitude, p.coords.longitude]));
      },
      () => setStatus('Нет доступа к геолокации. Маршруты можно отметить на карте вручную.'),
      { enableHighAccuracy: true },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [consent]);

  // проверка частых маршрутов, уведомления и объезды
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const found = [];
      const exact = all.filter((c) => !c.approx);
      const lines = [];
      for (const route of frequent) {
        const hits = exact.filter((c) => isBlocked(route.line, c.line));
        if (!hits.length) continue;
        const detour = await findDetour(route.start, route.end, exact).catch(() => null);
        if (cancelled) return;
        if (detour) lines.push(detour);
        for (const c of hits) {
          const key = `${c.id}|${route.start}|${route.end}`;
          const text = `На вашем частом маршруте закрыт участок: ${c.street}. ` +
            (detour ? 'Объезд показан зелёным.' : 'Объезд найти не удалось.');
          found.push({ key, text });
          if (!notified.current.has(key) && window.Notification?.permission === 'granted') {
            try { new Notification('Объезд', { body: text }); } catch { /* мобильным нужен service worker */ }
          }
          notified.current.add(key);
        }
      }
      setAlerts(found);
      setDetours(lines);
    })();
    return () => { cancelled = true; };
  }, [frequent, all]);

  return (
    <div className={open ? 'app' : 'app closed'}>
      <button type="button" className="toggle" onClick={() => setOpen(!open)}
        aria-label={open ? 'Скрыть панель' : 'Открыть панель'} title={open ? 'Скрыть панель' : 'Открыть панель'}>
        {open ? '‹' : '›'}
      </button>
      <aside>
        <h1>Объезд</h1>
        <form onSubmit={search}>
          <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ваш город" aria-label="Ваш город" />
          <button disabled={busy}>{busy ? 'Ищу…' : 'Найти'}</button>
        </form>
        <p role="status">{status}</p>

        {alerts.map((a) => <p key={a.key} className="alert">{a.text}</p>)}

        <label>
          <input type="checkbox" checked={consent} onChange={(e) => toggleConsent(e.target.checked)} />
          <span>Согласен на обработку данных о моих перемещениях, чтобы получать уведомления. Поездки хранятся только в этом браузере. Если снять галочку, они удалятся.</span>
        </label>
        {consent && <p>Частых маршрутов: {frequent.length}. Добавить вручную: два клика по карте.</p>}

        <nav>
          <button type="button" className={tab === 'list' ? '' : 'secondary'} onClick={() => setTab('list')}>Перекрытия ({all.length})</button>
          <button type="button" className={tab === 'tickets' ? '' : 'secondary'} onClick={() => setTab('tickets')}>Предложенные ({pending.length})</button>
        </nav>
        {tab === 'list' && (
          <ul>
            {all.map((c) => (
              <li key={c.id}>
                <button type="button" className="link" onClick={() => setFocus({ line: c.line })}>{c.street}</button>
                <br />{c.reason}{c.approx && ' (участок приблизительный)'}
              </li>
            ))}
          </ul>
        )}
        <div hidden={tab !== 'tickets'}>
          <Tickets tickets={tickets} selected={selected} onSelect={openTicket} draft={draft} onDraft={setDraft} onChange={refresh} />
        </div>

        <button type="button" className="secondary" onClick={demo}>Показать демо-перекрытие</button>
        <p className="legend"><i className="red" />закрыто <i className="green" />объезд <i className="blue" />ваш маршрут</p>
        <small>Данные из новостей собраны ИИ и могут быть неточными. Следите за дорожными знаками.</small>
      </aside>
      <MapView focus={focus} pending={pending} draft={draft} onTicket={openTicket} center={center} closures={all} frequent={frequent} detours={detours} picked={picked} onClick={pick} />
    </div>
  );
}
