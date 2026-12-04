// AI 命盤解讀接口：把命盤轉成文字，交給 Google Gemini 串流回覆
import { STEMS, BRANCHES, SHICHEN } from '@/lib/ziwei/constants';
import { detectPatterns } from '@/lib/ziwei/patterns';
import type { ZiweiChart, Palace, Star } from '@/lib/ziwei/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };
const clip = (v: unknown, n = 20) => String(v ?? '').slice(0, n);
const idx = (a: string[], i: unknown) => (typeof i === 'number' && i >= 0 && i < a.length ? a[i] : '?');

function starText(s: Star) {
  const t: string[] = [];
  if (s.brightnessRaw) t.push(s.brightnessRaw);
  if (s.siHua) t.push(`化${s.siHua}`);
  return t.length ? `${clip(s.name, 8)}(${t.join('，')})` : clip(s.name, 8);
}

function palaceText(p: Palace, c: ZiweiChart) {
  const st = Array.isArray(p.stars) ? p.stars : [];
  const of = (k: Star['type']) => st.filter(s => s.type === k).map(starText);
  const flags = [
    p.branch === c.mingGongBranch && '命宮',
    p.branch === c.shenGongBranch && '身宮',
    p.isCurrentDaXian && '目前大限',
  ].filter(Boolean);
  const major = of('major');
  const parts = [
    `【${clip(p.name, 6)}】${idx(STEMS, p.stem)}${idx(BRANCHES, p.branch)}${flags.length ? `（${flags.join('、')}）` : ''}`,
    `主星：${major.length ? major.join('、') : '無（空宮）'}`,
  ];
  if (p.isEmpty && p.borrowedStars?.length) parts.push(`借${clip(p.borrowedFromName, 6)}主星：${p.borrowedStars.join('、')}`);
  if (of('lucky').length) parts.push(`吉星：${of('lucky').join('、')}`);
  if (of('sha').length) parts.push(`煞曜：${of('sha').join('、')}`);
  if (of('minor').length) parts.push(`雜曜：${of('minor').join('、')}`);
  if (p.selfSihua?.length) parts.push(`宮干自化：${p.selfSihua.map(m => `${clip(m.starName, 8)}化${m.siHua}`).join('、')}`);
  if (p.daXianAge) parts.push(`大限 ${p.daXianAge[0]}–${p.daXianAge[1]} 歲`);
  return parts.join('｜');
}

function chartToText(c: ZiweiChart) {
  const b = c.birthInfo, l = c.lunarInfo ?? ({} as ZiweiChart['lunarInfo']);
  const hour = SHICHEN.find(h => h.branch === b.hour)?.name ?? '時辰不詳';
  const lm = typeof l.lunarMonth === 'number' ? `${l.lunarMonth < 0 || l.isLeapMonth ? '閏' : ''}${Math.abs(l.lunarMonth)}月` : '?月';
  const out = [
    `性別：${b.gender === 'female' ? '女' : '男'}${c.yinYangGender ? `（${clip(c.yinYangGender, 4)}）` : ''}`,
    `國曆：${b.year}年${b.month}月${b.day}日 ${hour}`,
    `農曆：${l.lunarYear ?? '?'}年（${idx(STEMS, l.yearStem)}${idx(BRANCHES, l.yearBranch)}年）${lm}${l.lunarDay ?? '?'}日`,
    `五行局：${clip(c.wuxingJuName, 6)}｜命主：${clip(c.mingZhu, 4)}｜身主：${clip(c.shenZhu, 4)}｜目前虛歲：${c.currentAge}`,
  ];
  if (l.fourPillars) out.push(`四柱：${l.fourPillars.map(x => clip(x, 4)).join(' ')}`);
  const dx = c.daXians?.[c.currentDaXianIndex];
  if (dx) out.push(`目前大限：${dx.startAge}–${dx.endAge} 歲，走${clip(dx.palaceName, 6)}`);
  out.push('', '## 十二宮');
  const ps = c.palaces.slice(0, 12);
  const start = Math.max(0, ps.findIndex(p => p.branch === c.mingGongBranch));
  for (let k = 0; k < ps.length; k++) out.push(palaceText(ps[(start - k + 120) % ps.length], c));
  try {
    const pats = detectPatterns(c);
    if (pats.length) out.push('', '## 引擎判定的格局', ...pats.slice(0, 12).map(p => `- ${p.name}（${p.level}）：${p.description}`));
  } catch { /* 略過 */ }
  return out.join('\n');
}

const enc = new TextEncoder();
const sse = (t: string) => enc.encode(`data: ${JSON.stringify({ delta: { text: t } })}\n\n`);
const DONE = enc.encode('data: [DONE]\n\n');
const HEADERS = { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' };
const say = (t: string) =>
  new Response(new ReadableStream({ start(c) { c.enqueue(sse(t)); c.enqueue(DONE); c.close(); } }), { headers: HEADERS });

export async function POST(req: Request) {
  let body: { chart?: ZiweiChart; messages?: unknown };
  try { body = await req.json(); } catch { return new Response('Bad JSON', { status: 400 }); }
  const chart = body.chart;
  if (!chart || !Array.isArray(chart.palaces) || chart.palaces.length !== 12 || !chart.birthInfo) {
    return say('⚠️ 沒收到有效的命盤資料，請重新排盤後再試。');
  }
  const history: Msg[] = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-20)
    .map((m: any) => ({ role: m.role, content: m.content.slice(0, 8000) }));
  if (!history.length || history[history.length - 1].role !== 'user') return say('⚠️ 請先輸入問題。');

  const key = process.env.GEMINI_API_KEY;
  if (!key) return say('⚠️ 還沒設定 Gemini 金鑰：請在 Vercel 的 Environment Variables 加上 GEMINI_API_KEY 後重新部署。');
  // Gemini 的對話角色是 user / model，從 user 開始，相同角色合併
  while (history.length && history[0].role !== 'user') history.shift();
  const contents: { role: 'user' | 'model'; parts: { text: string }[] }[] = [];
  for (const m of history) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts[0].text += '\n\n' + m.content;
    else contents.push({ role, parts: [{ text: m.content }] });
  }

  const lang = process.env.AI_REPLY_LANG || '繁體中文（台灣用語）';
  const system = `你是一位研習倪海廈《天紀》紫微斗數體系的命理老師，替使用者解讀下面這張命盤。

${chartToText(chart)}

解讀原則：
1. 只根據這張盤的實際星曜、四化、宮位與大限說話，引用時寫出哪一宮、哪顆星；盤上沒有的星不要自己補。
2. 先看命宮、身宮與三方四正，再看使用者問的宮位；問到運勢時再疊大限。
3. 語氣具體、溫和、不嚇人；凶象要說清楚，也要給可行的建議。
4. 六親判斷紫微較弱，提到時註明僅供參考；不做醫療、法律、投資的具體指示。
5. 用${lang}回答，約 400–900 字。
6. 版面：不要用 # 標題或表格；每個小標題單獨一行寫成 **【小標題】**，重點用 **粗體**，條列用「・」開頭。`;

  const model = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
  const base = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
  const thinkingLevel = process.env.GEMINI_THINKING || 'low'; // low = 回得快；想更深入可設 medium / high
  const call = (withThinking: boolean) =>
    fetch(`${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: {
          maxOutputTokens: 8192,
          ...(withThinking ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      }),
      signal: req.signal,
    });

  // 先回應前端（畫面會馬上出現閃爍游標），再到背景等 Gemini
  return new Response(new ReadableStream<Uint8Array>({
    async start(c) {
      const send = (t: string) => { try { c.enqueue(sse(t)); } catch { /* 前端已斷線 */ } };
      // 不顯示的註解行：讓連線立刻建立，等待期間每 10 秒保持連線
      const ping = () => { try { c.enqueue(enc.encode(': ping\n\n')); } catch { /* 前端已斷線 */ } };
      ping();
      const keepAlive = setInterval(ping, 10000);
      try {
        let up = await call(true);
        if (up.status === 400) {
          const detail = await up.clone().text().catch(() => '');
          if (/thinking/i.test(detail)) up = await call(false); // 這個模型不支援思考等級設定，改用預設
        }
        if (!up.ok || !up.body) {
          const detail = (await up.text().catch(() => '')).slice(0, 300);
          console.error('[gemini]', up.status, detail);
          const hint =
            /API key not valid|API_KEY_INVALID/i.test(detail) ? '（金鑰錯誤，請重新複製 GEMINI_API_KEY）'
            : up.status === 429 ? '（今天的免費額度用完或請求太頻繁，稍後再試；也可以把 GEMINI_MODEL 改成 gemini-3.5-flash-lite）'
            : up.status === 404 ? '（模型名稱可能有誤，請檢查 GEMINI_MODEL）'
            : up.status === 403 ? '（金鑰沒有權限，或所在地區不支援）'
            : up.status === 503 ? '（Gemini 目前忙碌，稍後再試）' : '';
          send(`⚠️ Gemini 回傳錯誤 ${up.status}${hint}`);
        } else {
          const reader = up.body.getReader();
          const dec = new TextDecoder();
          let buf = '';
          let got = false;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop() ?? '';
            for (const raw of lines) {
              const line = raw.trim();
              if (!line.startsWith('data:')) continue;
              try {
                const ev = JSON.parse(line.slice(5));
                const parts = ev.candidates?.[0]?.content?.parts ?? [];
                for (const p of parts) {
                  if (typeof p.text === 'string' && p.text && !p.thought) { send(p.text); got = true; }
                }
                if (ev.promptFeedback?.blockReason) send('⚠️ 這個問題被 Gemini 的安全機制擋下，換個問法再試試。');
                if (ev.error) send('\n\n⚠️ Gemini 中途出錯，請再試一次。');
              } catch { /* 略過 */ }
            }
          }
          if (!got) send('⚠️ Gemini 沒有回傳內容，請再試一次。');
        }
      } catch (e) {
        if (!req.signal.aborted) { console.error('[gemini] 連線失敗', e); send('⚠️ 連不上 Gemini，請稍後再試。'); }
      }
      clearInterval(keepAlive);
      try { c.enqueue(DONE); c.close(); } catch { /* 已斷線 */ }
    },
  }), { headers: HEADERS });
}
