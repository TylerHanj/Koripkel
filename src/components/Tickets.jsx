import { useState } from 'react';
import { createTicket, vote, mediaUrl, db } from '../services/tickets';

export default function Tickets({ tickets, selected, onSelect, draft, onDraft, onChange }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!db) return <p>Предложения не настроены: добавьте ключи Supabase (см. README).</p>;

  async function run(action, done) {
    setBusy(true); setMsg('Отправляю…');
    try { await action(); setMsg(done); await onChange(); }
    catch (e) { setMsg(`Ошибка: ${e.message}`); }
    finally { setBusy(false); }
  }

  function submit(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const files = f.getAll('files').filter((x) => x.size);
    if (draft.length < 2) return setMsg('Отметьте на карте точки А и Б.');
    if (!files.length || files.length > 3) return setMsg('Приложите от 1 до 3 фото или видео.');
    if (files.some((x) => x.size > 20 * 1024 * 1024)) return setMsg('Файл больше 20 МБ.');
    run(async () => {
      await createTicket({ title: f.get('title'), endsOn: f.get('endsOn'), line: draft.line, files });
      onDraft(null);
    }, 'Тикет отправлен на проверку.');
  }

  const pending = tickets.filter((t) => t.status === 'pending');
  return (
    <>
      {draft ? (
        <form className="ticket" onSubmit={submit}>
          <p>{['Нажмите на карте точку А.', 'Теперь точку Б.', 'Участок отмечен серым.'][draft.length]}</p>
          <input type="text" name="title" required minLength={3} maxLength={120} placeholder="Что случилось" />
          <label>Действует до <input type="date" name="endsOn" required min={new Date().toLocaleDateString('sv')} /></label>
          <input type="file" name="files" multiple required accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" />
          <button disabled={busy}>Отправить</button>{' '}
          <button type="button" className="secondary" onClick={() => onDraft(null)}>Отмена</button>
        </form>
      ) : (
        <button type="button" onClick={() => { setMsg(''); onDraft([]); }}>Предложить перекрытие</button>
      )}
      <p role="status">{msg}</p>

      {pending.map((t) => (
        <div key={t.id} className="ticket">
          <button type="button" className="link" onClick={() => onSelect(t)}>{t.title}</button>
          {selected === t.id && (
            <>
              <p>До {t.ends_on}. Подтверждают: {t.yes_count}, против: {t.no_count}</p>
              {t.media.map((m) => /\.(mp4|mov|webm)$/.test(m)
                ? <video key={m} src={mediaUrl(m)} controls />
                : <img key={m} src={mediaUrl(m)} alt="Доказательство" />)}
              <button disabled={busy} onClick={() => run(() => vote(t.id, true), 'Голос учтён.')}>Подтверждаю</button>{' '}
              <button disabled={busy} className="secondary" onClick={() => run(() => vote(t.id, false), 'Голос учтён.')}>Не подтверждаю</button>
            </>
          )}
        </div>
      ))}
      {!pending.length && <p>Пока нет предложенных перекрытий.</p>}
    </>
  );
}
