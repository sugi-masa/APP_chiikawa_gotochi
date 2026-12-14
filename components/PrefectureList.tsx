import React, { useState } from 'react';
import { PREFECTURES } from '../constants';
import { Prefecture } from '../types';
import { JapanMap, PrefectureStats } from './JapanMap';

interface Props {
  onSelect: (p: Prefecture) => void;
  selectedId?: number;
  stats: Record<number, PrefectureStats>;
}

export const PrefectureList: React.FC<Props> = ({ onSelect, selectedId, stats }) => {
  const [view, setView] = useState<'map' | 'list'>('map');
  const regions = Array.from(new Set(PREFECTURES.map((p) => p.region)));

  return (
    <div>
      <div className="flex bg-gray-50 p-1 rounded-xl mb-4" role="tablist" aria-label="表示切替">
        {(
          [
            { id: 'map', label: '地図' },
            { id: 'list', label: 'リスト' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={view === tab.id}
            onClick={() => setView(tab.id)}
            className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${
              view === tab.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-400 hover:text-gray-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {view === 'map' ? (
        <JapanMap onSelect={onSelect} selectedId={selectedId} stats={stats} />
      ) : (
        <div className="space-y-6">
          {regions.map((region) => (
            <div key={region}>
              <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2 ml-1">{region}</h4>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                {PREFECTURES.filter((p) => p.region === region).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => onSelect(p)}
                    className={`px-3 py-2 rounded-lg text-sm font-medium transition-all text-left ${
                      selectedId === p.id
                        ? 'bg-indigo-600 text-white shadow-md'
                        : 'bg-white text-gray-700 hover:bg-indigo-50 border border-gray-200'
                    }`}
                  >
                    {p.name}
                    {stats[p.id] && stats[p.id].total > 0 && (
                      <span className="ml-1 text-[10px] opacity-60">
                        {stats[p.id].owned}/{stats[p.id].total}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
