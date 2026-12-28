import { useEffect, useMemo, useRef, useState } from 'react';
import MapView from './components/MapView';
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
      const exact = closures.filter((c) => !c.approx);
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
  }, [frequent, closures]);

  return (
    <div className="app">
      <aside>
        <h1>Koripkel</h1>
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

        <ul>
          {closures.map((c) => <li key={c.id}><b>{c.street}</b><br />{c.reason}{c.approx && ' (участок приблизительный)'}</li>)}
        </ul>

        <button type="button" className="secondary" onClick={demo}>Показать демо-перекрытие</button>
        <p className="legend"><i className="red" />закрыто <i className="green" />объезд <i className="blue" />ваш маршрут</p>
        <small>Данные из новостей собраны ИИ и могут быть неточными. Следите за дорожными знаками.</small>
      </aside>
      <MapView center={center} closures={closures} frequent={frequent} detours={detours} picked={picked} onClick={pick} />
    </div>
  );
}
