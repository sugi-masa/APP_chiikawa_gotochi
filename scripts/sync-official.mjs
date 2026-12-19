#!/usr/bin/env node
/**
 * 株式会社API 公式「ご当地 ちいかわ」ページから、地域×モチーフの一覧を
 * 取得して data/official-goods.json に書き出す月次同期スクリプト。
 *
 * - 公式画像は無断使用禁止のため取得しない。モチーフ名（事実情報）のみ使う。
 * - ページは Shift_JIS。Content-Type / meta charset を見てデコードする。
 * - 取得失敗や件数が極端に少ない場合は既存ファイルを上書きせず異常終了する
 *   （公式サイトの構造変更時にデータを壊さないため）。
 *
 * 使い方: node scripts/sync-official.mjs
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOP_URL = 'https://www.jp-api.com/contents/NOD49/';
const REGION_URLS = [542551, 542552, 542553, 542554, 542555, 542556, 542557].map(
  (n) => `https://www.jp-api.com/contents/NOD50/${n}.html`,
);
const MIN_ITEMS = 100;
const OUT_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
  'official-goods.json',
);

// constants.ts の PREFECTURES（都府県を除いた名前 → id）
const PREFECTURE_IDS = {
  北海道: 1, 青森: 2, 岩手: 3, 宮城: 4, 秋田: 5, 山形: 6, 福島: 7,
  茨城: 8, 栃木: 9, 群馬: 10, 埼玉: 11, 千葉: 12, 東京: 13, 神奈川: 14,
  新潟: 15, 富山: 16, 石川: 17, 福井: 18, 山梨: 19, 長野: 20, 岐阜: 21,
  静岡: 22, 愛知: 23, 三重: 24, 滋賀: 25, 京都: 26, 大阪: 27, 兵庫: 28,
  奈良: 29, 和歌山: 30, 鳥取: 31, 島根: 32, 岡山: 33, 広島: 34, 山口: 35,
  徳島: 36, 香川: 37, 愛媛: 38, 高知: 39, 福岡: 40, 佐賀: 41, 長崎: 42,
  熊本: 43, 大分: 44, 宮崎: 45, 鹿児島: 46, 沖縄: 47,
};

// 都道府県名でない公式の「地域」の対応付け。
// 既存 INITIAL_GOODS の配置に合わせ、特定の県に属するものはその県へ、
// 広域・海外・交通系は 99（その他）へ寄せる。
const REGION_OVERRIDES = {
  奄美: 46, // 鹿児島県奄美群島
  鳴門: 36, // 徳島県鳴門市（渦潮）
  宮島: 34, // 広島県廿日市市（しゃもじ）
  山陰限定: 31, // いなばの白うさぎ＝鳥取県
  富士山: 22, // 既存一覧が静岡県に配置しているため合わせる
  瀬戸内: 99,
  温泉地: 99,
  リゾート: 99,
  空港: 99,
  JR東日本: 99,
  'JR東海・西日本': 99,
  香港: 99,
  マカオ: 99,
  オーストラリア: 99,
  ニュージーランド: 99,
};

const decodeHtml = async (res) => {
  const buf = Buffer.from(await res.arrayBuffer());
  const contentType = res.headers.get('content-type') || '';
  let charset = /charset=([\w-]+)/i.exec(contentType)?.[1];
  if (!charset) {
    // meta charset は ASCII 範囲で読める
    const head = buf.subarray(0, 4096).toString('latin1');
    charset = /charset=["']?([\w-]+)/i.exec(head)?.[1];
  }
  const label = (charset || 'utf-8').toLowerCase().replace('_', '-');
  try {
    return new TextDecoder(label).decode(buf);
  } catch {
    return new TextDecoder('shift_jis').decode(buf);
  }
};

const fetchPage = async (url) => {
  const res = await fetch(url, {
    headers: { 'user-agent': 'local-goods-collector sync-official (monthly)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return decodeHtml(res);
};

const cellText = (html) =>
  html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, ' ')
    .trim();

/** HTML から表の行をセル文字列の配列として取り出す */
const tableRows = (html) => {
  const rows = [];
  for (const tr of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
      cellText(m[1]),
    );
    if (cells.some(Boolean)) rows.push(cells);
  }
  return rows;
};

/** モチーフ名の整形: ※注記を落とし、空白を1つに圧縮する */
const cleanMotif = (name) => name.split('※')[0].replace(/\s+/g, ' ').trim();

/**
 * 地方別ページ（地域｜モチーフ｜販売店｜電話番号）から (地域, モチーフ) を抽出。
 * 空欄セルは省略されるため行のセル数で判別する:
 *   4セル = 地域・モチーフの新規行 / 3セル = 同地域の新規モチーフ /
 *   2セル = 同モチーフの別店舗（読み飛ばし）/ 1セル = 注記行（読み飛ばし）
 */
const parseRegionPage = (html) => {
  const pairs = [];
  let region = '';
  for (const cells of tableRows(html)) {
    if (cells[0] === '地域') continue;
    let motif = '';
    if (cells.length === 4) {
      region = cells[0];
      motif = cells[1];
    } else if (cells.length === 3) {
      motif = cells[0];
    } else {
      continue;
    }
    motif = cleanMotif(motif);
    if (region && motif) pairs.push([region, motif]);
  }
  return pairs;
};

/** トップの新商品表（地方｜地域｜モチーフ｜商品｜発売日）から抽出 */
const parseTopPage = (html) => {
  const pairs = [];
  for (const cells of tableRows(html)) {
    if (cells.length === 5 && cells[0] !== '地方') {
      const motif = cleanMotif(cells[2]);
      if (cells[1] && motif) pairs.push([cells[1], motif]);
    }
  }
  return pairs;
};

/** 表記ゆれ吸収用のキー正規化（八ツ橋/八ッ橋/八つ橋 を同一視する等） */
const normalizeKey = (name) =>
  name
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[ぁぃぅぇぉっゃゅょゎ]/g, (c) =>
      String.fromCharCode(c.charCodeAt(0) + 1),
    )
    .replace(/[\s　]/g, '');

const main = async () => {
  const pairs = [];
  for (const url of REGION_URLS) {
    const pagePairs = parseRegionPage(await fetchPage(url));
    console.log(`${url}: ${pagePairs.length} 件`);
    pairs.push(...pagePairs);
  }
  const topPairs = parseTopPage(await fetchPage(TOP_URL));
  console.log(`${TOP_URL}: 新商品 ${topPairs.length} 件`);
  pairs.push(...topPairs);

  const unmapped = new Set();
  const byKey = new Map();
  for (const [region, motif] of pairs) {
    const prefectureId = PREFECTURE_IDS[region] ?? REGION_OVERRIDES[region];
    if (prefectureId === undefined) unmapped.add(region);
    const idPref = prefectureId ?? 99;
    const key = `${idPref}:${normalizeKey(motif)}`;
    if (!byKey.has(key)) {
      const hash = createHash('sha256').update(key).digest('hex').slice(0, 8);
      byKey.set(key, {
        id: `official-${idPref}-${hash}`,
        prefectureId: idPref,
        name: motif,
        category: '公式',
      });
    }
  }

  const items = [...byKey.values()].sort(
    (a, b) =>
      a.prefectureId - b.prefectureId || a.name.localeCompare(b.name, 'ja'),
  );

  if (items.length < MIN_ITEMS) {
    console.error(
      `取得件数が ${items.length} 件と少なすぎるため、既存ファイルを上書きせず終了します。`,
    );
    process.exit(1);
  }
  if (unmapped.size > 0) {
    console.warn(
      `対応付けできず「その他」(99) に寄せた地域: ${[...unmapped].join(', ')}`,
    );
  }

  const data = {
    updatedAt: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tokyo' }),
    source: TOP_URL,
    items,
  };
  await mkdir(path.dirname(OUT_PATH), { recursive: true });
  await writeFile(OUT_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  console.log(`合計 ${items.length} 件を ${OUT_PATH} に書き出しました。`);
};

main().catch((err) => {
  console.error(`同期に失敗しました（既存ファイルは変更していません）: ${err.message}`);
  process.exit(1);
});
