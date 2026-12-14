
import React, { useMemo, useState } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { DetailedStats } from '../types';

interface Props {
  detailedStats: DetailedStats;
}

type ViewType = 'total' | 'chiikawa' | 'hachiware' | 'usagi';

export const CollectionProgress: React.FC<Props> = ({ detailedStats }) => {
  const [view, setView] = useState<ViewType>('total');

  const activeStats = useMemo(() => {
    return detailedStats[view];
  }, [detailedStats, view]);

  const data = useMemo(() => [
    { name: '所持済み', value: activeStats.owned },
    { name: '未所持', value: Math.max(0, activeStats.total - activeStats.owned) },
  ], [activeStats]);

  const COLORS = useMemo(() => {
    const activeColorMap: Record<ViewType, string> = {
      total: '#6366f1', // indigo
      chiikawa: '#ec4899', // pink
      hachiware: '#3b82f6', // blue
      usagi: '#eab308', // yellow
    };
    return [activeColorMap[view], '#f3f4f6'];
  }, [view]);

  const tabs: { id: ViewType; label: string }[] = [
    { id: 'total', label: '全体' },
    { id: 'chiikawa', label: 'ちいかわ' },
    { id: 'hachiware', label: 'ハチワレ' },
    { id: 'usagi', label: 'うさぎ' },
  ];

  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col items-center">
      <h3 className="text-lg font-bold mb-6 text-gray-800">コレクション進捗</h3>
      
      {/* Tab Switcher */}
      <div className="flex bg-gray-50 p-1 rounded-xl mb-6 w-full">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setView(tab.id)}
            className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${
              view === tab.id
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-400 hover:text-gray-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="h-48 w-full relative">
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-3xl font-black text-gray-900 leading-none">{activeStats.percentage}%</span>
          <span className="text-[10px] uppercase tracking-widest text-gray-400 font-bold mt-1">Completion</span>
        </div>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={65}
              outerRadius={85}
              paddingAngle={2}
              dataKey="value"
              stroke="none"
              animationDuration={1000}
            >
              {data.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={COLORS[index]} />
              ))}
            </Pie>
            <Tooltip 
              contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      
      <div className="mt-4 text-center">
        <p className="text-sm font-semibold text-gray-700">
          {activeStats.owned} <span className="text-gray-300 mx-1">/</span> {activeStats.total}
          <span className="text-xs text-gray-400 font-normal ml-2 tracking-tight">ITEMS COLLECTED</span>
        </p>
      </div>
    </div>
  );
};
