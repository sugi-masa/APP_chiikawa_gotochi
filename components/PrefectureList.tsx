
import React from 'react';
import { PREFECTURES } from '../constants';
import { Prefecture } from '../types';

interface Props {
  onSelect: (p: Prefecture) => void;
  selectedId?: number;
}

export const PrefectureList: React.FC<Props> = ({ onSelect, selectedId }) => {
  const regions = Array.from(new Set(PREFECTURES.map(p => p.region)));

  return (
    <div className="space-y-6">
      {regions.map(region => (
        <div key={region}>
          <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2 ml-1">{region}</h4>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
            {PREFECTURES.filter(p => p.region === region).map(p => (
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
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};
