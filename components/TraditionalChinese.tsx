'use client';
// 全站簡體 → 繁體（台灣用語）：畫面載入後把文字即時轉換，之後新出現的內容也會自動轉
import { useEffect } from 'react';

const SRC = 'https://cdn.jsdelivr.net/npm/opencc-js@1.4.2/dist/umd/full.js';
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT']);
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const CJK = /[\u4e00-\u9fff]/;

type Conv = (s: string) => string;
declare global {
  interface Window { OpenCC?: { Converter: (o: { from: string; to: string }) => Conv } }
}

function loadOpenCC(): Promise<void> {
  if (window.OpenCC) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('OpenCC 載入失敗'));
    document.head.appendChild(s);
  });
}

export default function TraditionalChinese() {
  useEffect(() => {
    let observer: MutationObserver | null = null;
    let stopped = false;
    document.documentElement.lang = 'zh-Hant-TW';

    loadOpenCC().then(() => {
      if (stopped || !window.OpenCC) return;
      const toTw = window.OpenCC.Converter({ from: 'cn', to: 'twp' });
      const toCn = window.OpenCC.Converter({ from: 'twp', to: 'cn' });
      // 只轉「純簡體」的文字；已是繁體的（例如 AI 回覆）保持原樣，避免「斗數」被轉成「鬥數」
      const conv = (v: string) => (toCn(v) === v ? toTw(v) : v);

      const fixText = (n: Text) => {
        const p = n.parentElement;
        const v = n.nodeValue;
        if (!p || SKIP.has(p.tagName) || p.isContentEditable || !v || !CJK.test(v)) return;
        const t = conv(v);
        if (t !== v) n.nodeValue = t;
      };
      const fixAttrs = (el: Element) => {
        for (const a of ATTRS) {
          const v = el.getAttribute(a);
          if (v && CJK.test(v)) {
            const t = conv(v);
            if (t !== v) el.setAttribute(a, t);
          }
        }
      };
      const walk = (root: Node) => {
        if (root.nodeType === Node.TEXT_NODE) return fixText(root as Text);
        if (root.nodeType !== Node.ELEMENT_NODE) return;
        fixAttrs(root as Element);
        const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        for (let n = tw.nextNode(); n; n = tw.nextNode()) {
          if (n.nodeType === Node.TEXT_NODE) fixText(n as Text);
          else fixAttrs(n as Element);
        }
      };
      const fixTitle = () => {
        const t = conv(document.title);
        if (t !== document.title) document.title = t;
      };

      walk(document.body);
      fixTitle();
      observer = new MutationObserver(muts => {
        for (const m of muts) {
          if (m.type === 'characterData') fixText(m.target as Text);
          else if (m.type === 'attributes') fixAttrs(m.target as Element);
          else m.addedNodes.forEach(walk);
        }
        fixTitle();
      });
      observer.observe(document.body, {
        subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS,
      });
    }).catch(() => { /* 載入失敗就維持原文，不影響使用 */ });

    return () => { stopped = true; observer?.disconnect(); };
  }, []);

  return null;
}
