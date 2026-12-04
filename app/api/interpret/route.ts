// AI 命盤解讀接口：把命盤轉成文字，交給 OpenAI 相容模型（預設 DeepSeek）串流回覆
import { STEMS, BRANCHES, SHICHEN } from '@/lib/ziwei/constants';
import { detectPatterns } from '@/lib/ziwei/patterns';
import type { ZiweiChart, Palace, Star } from '@/lib/ziwei/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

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

function config() {
  const p = (process.env.AI_PROVIDER || 'deepseek').toLowerCase();
  if (p === 'deepseek') return {
    url: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
    key: process.env.DEEPSEEK_API_KEY || '',
    model: process.env.DEEPSEEK_MODEL || 'deepseek-flash',
  };
  return { url: process.env.AI_BASE_URL || '', key: process.env.AI_API_KEY || '', model: process.env.AI_MODEL || '' };
}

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

  const cfg = config();
  if (!cfg.url || !cfg.key || !cfg.model) return say('⚠️ 還沒設定 AI 金鑰：請在 Vercel 的 Environment Variables 加上 DEEPSEEK_API_KEY 後重新部署。');

  const lang = process.env.AI_REPLY_LANG || '繁體中文（台灣用語）';
  const system = `你是一位研習倪海廈《天紀》紫微斗數體系的命理老師，替使用者解讀下面這張命盤。

${chartToText(chart)}

解讀原則：
1. 只根據這張盤的實際星曜、四化、宮位與大限說話，引用時寫出哪一宮、哪顆星；盤上沒有的星不要自己補。
2. 先看命宮、身宮與三方四正，再看使用者問的宮位；問到運勢時再疊大限。
3. 語氣具體、溫和、不嚇人；凶象要說清楚，也要給可行的建議。
4. 六親判斷紫微較弱，提到時註明僅供參考；不做醫療、法律、投資的具體指示。
5. 用${lang}回答，適度使用小標題與條列，約 400–900 字。`;

  let up: Response;
  try {
    up = await fetch(cfg.url.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({ model: cfg.model, stream: true, temperature: 0.7, max_tokens: 4096, messages: [{ role: 'system', content: system }, ...history] }),
      signal: req.signal,
    });
  } catch { return say('⚠️ 連不上 AI 服務。'); }
  if (!up.ok || !up.body) {
    const hint: Record<number, string> = { 401: '（金鑰錯誤）', 402: '（餘額不足）', 404: '（模型名稱可能有誤）', 429: '（請求太頻繁）' };
    return say(`⚠️ AI 服務回傳錯誤 ${up.status}${hint[up.status] ?? ''}`);
  }

  const reader = up.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  return new Response(new ReadableStream<Uint8Array>({
    async start(c) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const raw of lines) {
            const line = raw.trim();
            if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
            try {
              const t = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content;
              if (typeof t === 'string' && t) c.enqueue(sse(t));
            } catch { /* 略過 */ }
          }
        }
      } catch { /* 中斷 */ }
      try { c.enqueue(DONE); c.close(); } catch { /* 已斷線 */ }
    },
    cancel() { reader.cancel().catch(() => {}); },
  }), { headers: HEADERS });
}
