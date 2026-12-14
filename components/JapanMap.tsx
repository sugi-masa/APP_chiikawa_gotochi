import React from 'react';
import { PREFECTURES } from '../constants';
import { Prefecture } from '../types';

export interface PrefectureStats {
  owned: number;
  total: number;
}

interface Props {
  onSelect: (p: Prefecture) => void;
  selectedId?: number;
  stats: Record<number, PrefectureStats>;
}

/**
 * Tile-grid map of Japan: each prefecture is a rounded tile placed at
 * (col, row) following its geographic position, so the whole set reads
 * as the Japanese archipelago. Hokkaido spans 2x2; Okinawa is shown as
 * an inset at the lower left, separated by a blank row.
 */
export const TILE_POSITIONS: Record<number, { col: number; row: number; span?: number }> = {
  1: { col: 10, row: 0, span: 2 }, // 北海道
  2: { col: 10, row: 2 }, // 青森
  3: { col: 11, row: 3 }, // 岩手
  4: { col: 11, row: 4 }, // 宮城
  5: { col: 9, row: 3 }, // 秋田
  6: { col: 9, row: 4 }, // 山形
  7: { col: 10, row: 5 }, // 福島
  8: { col: 11, row: 6 }, // 茨城
  9: { col: 10, row: 6 }, // 栃木
  10: { col: 9, row: 6 }, // 群馬
  11: { col: 10, row: 7 }, // 埼玉
  12: { col: 11, row: 7 }, // 千葉
  13: { col: 10, row: 8 }, // 東京
  14: { col: 10, row: 9 }, // 神奈川
  15: { col: 8, row: 5 }, // 新潟
  16: { col: 7, row: 6 }, // 富山
  17: { col: 6, row: 6 }, // 石川
  18: { col: 5, row: 7 }, // 福井
  19: { col: 9, row: 8 }, // 山梨
  20: { col: 8, row: 7 }, // 長野
  21: { col: 7, row: 8 }, // 岐阜
  22: { col: 9, row: 9 }, // 静岡
  23: { col: 7, row: 9 }, // 愛知
  24: { col: 6, row: 9 }, // 三重
  25: { col: 5, row: 8 }, // 滋賀
  26: { col: 4, row: 8 }, // 京都
  27: { col: 4, row: 9 }, // 大阪
  28: { col: 3, row: 8 }, // 兵庫
  29: { col: 5, row: 9 }, // 奈良
  30: { col: 4, row: 10 }, // 和歌山
  31: { col: 2, row: 7 }, // 鳥取
  32: { col: 1, row: 7 }, // 島根
  33: { col: 2, row: 8 }, // 岡山
  34: { col: 1, row: 8 }, // 広島
  35: { col: 0, row: 8 }, // 山口
  36: { col: 3, row: 9 }, // 徳島
  37: { col: 2, row: 9 }, // 香川
  38: { col: 1, row: 9 }, // 愛媛
  39: { col: 2, row: 10 }, // 高知
  40: { col: 0, row: 9 }, // 福岡
  41: { col: 0, row: 10 }, // 佐賀
  42: { col: 0, row: 11 }, // 長崎
  43: { col: 1, row: 11 }, // 熊本
  44: { col: 1, row: 10 }, // 大分
  45: { col: 2, row: 11 }, // 宮崎
  46: { col: 1, row: 12 }, // 鹿児島
  47: { col: 0, row: 14 }, // 沖縄 (inset)
};

const COLS = 12;
const ROWS = 15;

const shortName = (name: string): string => {
  if (name === '北海道') return name;
  const stripped = name.replace(/[都府県]$/, '');
  return stripped.length > 2 ? stripped.slice(0, 2) : stripped;
};

/** Indigo scale by ownership ratio; gray when there is nothing to collect. */
const tileColors = (ratio: number | null): { bg: string; fg: string } => {
  if (ratio === null) return { bg: '#f3f4f6', fg: '#9ca3af' };
  if (ratio <= 0) return { bg: '#eef2ff', fg: '#4338ca' };
  if (ratio < 0.34) return { bg: '#c7d2fe', fg: '#3730a3' };
  if (ratio < 0.67) return { bg: '#818cf8', fg: '#ffffff' };
  if (ratio < 1) return { bg: '#6366f1', fg: '#ffffff' };
  return { bg: '#4338ca', fg: '#ffffff' };
};

export const JapanMap: React.FC<Props> = ({ onSelect, selectedId, stats }) => {
  const prefectures = PREFECTURES.filter((p) => p.id !== 99);
  const other = PREFECTURES.find((p) => p.id === 99);

  return (
    <div>
      <div
        className="grid gap-[3px] w-full"
        style={{
          gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${ROWS}, minmax(0, 1fr))`,
        }}
        role="group"
        aria-label="日本地図から都道府県を選択"
      >
        {prefectures.map((p) => {
          const pos = TILE_POSITIONS[p.id];
          if (!pos) return null;
          const span = pos.span ?? 1;
          const s = stats[p.id];
          const ratio = s && s.total > 0 ? s.owned / s.total : null;
          const { bg, fg } = tileColors(ratio);
          const selected = selectedId === p.id;
          const isOkinawa = p.id === 47;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelect(p)}
              title={`${p.name}${s ? `（${s.owned}/${s.total}）` : ''}`}
              aria-label={`${p.name}${s ? ` 所持 ${s.owned}/${s.total}` : ''}`}
              aria-pressed={selected}
              className={`relative flex flex-col items-center justify-center rounded-[22%] leading-none transition-transform active:scale-95 ${
                selected ? 'ring-2 ring-gray-900 ring-offset-1 z-10 scale-105' : ''
              } ${isOkinawa ? 'outline-dashed outline-1 outline-gray-300 outline-offset-2' : ''}`}
              style={{
                gridColumn: `${pos.col + 1} / span ${span}`,
                gridRow: `${pos.row + 1} / span ${span}`,
                aspectRatio: '1 / 1',
                backgroundColor: bg,
                color: fg,
              }}
            >
              <span
                className="font-bold pointer-events-none"
                style={{ fontSize: span > 1 ? 'clamp(11px, 3.4vw, 15px)' : 'clamp(8px, 2.6vw, 11px)' }}
              >
                {shortName(p.name)}
              </span>
              {s && s.total > 0 && (
                <span
                  className="pointer-events-none opacity-80 mt-[2px]"
                  style={{ fontSize: 'clamp(6px, 1.9vw, 8px)' }}
                >
                  {s.owned}/{s.total}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between text-[10px] text-gray-400">
        <span>沖縄は左下に表示</span>
        <span className="flex items-center gap-1">
          未所持
          {['#eef2ff', '#c7d2fe', '#818cf8', '#6366f1', '#4338ca'].map((c) => (
            <span key={c} className="inline-block w-3 h-3 rounded" style={{ backgroundColor: c }} />
          ))}
          コンプ
        </span>
      </div>

      {other && (
        <button
          type="button"
          onClick={() => onSelect(other)}
          aria-pressed={selectedId === other.id}
          className={`mt-3 w-full px-3 py-2 rounded-lg text-sm font-medium transition-all text-left ${
            selectedId === other.id
              ? 'bg-indigo-600 text-white shadow-md'
              : 'bg-white text-gray-700 hover:bg-indigo-50 border border-gray-200'
          }`}
        >
          その他（広域・新幹線・海外など）
          {stats[other.id] && (
            <span className="ml-2 text-xs opacity-70">
              {stats[other.id].owned}/{stats[other.id].total}
            </span>
          )}
        </button>
      )}
    </div>
  );
};
