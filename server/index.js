import express from 'express';

const app = express();
const cache = new Map(); // город -> { time, data }

app.get('/api/closures', async (req, res) => {
  const city = String(req.query.city || '').trim().slice(0, 80);
  if (!city) return res.status(400).json({ error: 'Не указан город' });

  const hit = cache.get(city.toLowerCase());
  if (hit && Date.now() - hit.time < 60 * 60 * 1000) return res.json(hit.data);

  const today = new Date().toISOString().slice(0, 10);
  const prompt = `Сегодня ${today}. Найди в новостях и на сайтах акимата/мэрии действующие
перекрытия дорог и ремонтные работы в городе ${city}. Бери только то, что подтверждено
источником и ещё не закончилось. Ничего не придумывай.
В конце ответа верни JSON между тегами <json></json>:
[{"street":"","from":"адрес начала участка на этой улице","to":"адрес конца участка",
"reason":"","until":"ГГГГ-ММ-ДД или null","source":"URL"}]`;

  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
        messages: [{ role: 'user', content: prompt }],
        tools: [{ type: 'browser_search' }],
        tool_choice: 'required',
        reasoning_effort: 'low',
        max_completion_tokens: 4000,
      }),
    });
    if (!r.ok) throw new Error(`Groq ${r.status}: ${await r.text()}`);
    const body = await r.json();
    // убираем служебные ссылки вида 【1†L2-L5】
    const text = (body.choices[0].message.content || '').replace(/【[^】]*】/g, '');
    const match = text.match(/<json>([\s\S]*?)<\/json>/);
    if (!match) throw new Error(`В ответе нет JSON: ${text.slice(0, 300)}`);
    const data = JSON.parse(match[1])
      .filter((x) => x.street && x.from && x.to && /^https?:/.test(x.source));
    cache.set(city.toLowerCase(), { time: Date.now(), data });
    res.json(data);
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: 'Не удалось проанализировать новости' });
  }
});

app.listen(3001, () => console.log('API: http://localhost:3001'));
