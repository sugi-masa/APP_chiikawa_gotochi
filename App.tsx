
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { INITIAL_GOODS, CHARACTER_LABELS, PREFECTURES, officialUrlForPrefecture } from './constants';
import { GoodsType, CharacterType, Prefecture, DetailedStats } from './types';
import { PrefectureList } from './components/PrefectureList';
import { CollectionProgress } from './components/CollectionProgress';
import { suggestGoodsForPrefecture } from './services/geminiService';
import { generateSQL } from './services/sqlExporter';
import officialData from './data/official-goods.json';
import {
  SyncPayload,
  TOKEN_CREATE_URL,
  createCollectionGist,
  decideSync,
  fetchSyncPayload,
  findCollectionGist,
  pushSyncPayload,
} from './services/gistSync';
import { 
  MapPin, 
  Sparkles, 
  Database, 
  Trash2, 
  Package,
  Loader2,
  Search,
  Check,
  X,
  Settings2,
  Smartphone,
  Copy,
  ClipboardList,
  Share2,
  Code2,
  FileCode,
  Wrench,
  AlertTriangle,
  Globe,
  Info,
  CheckCircle2,
  Download,
  Zap,
  ExternalLink
} from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}


/**
 * 公式モチーフ一覧（data/official-goods.json、月次同期）とのマージ。
 * 既存アイテム・所持状態は保持し、公式にあって一覧にないものだけ追加する。
 * 表記ゆれ（八つ橋/八ッ橋、神戸セーラー/セーラー、花笠/花笠まつり等）は
 * 正規化＋既知の接頭・接尾辞の除去で同一モチーフとして扱い、重複登録しない。
 */
const OFFICIAL_GOODS = officialData.items as GoodsType[];
const DELETED_KEY = 'local-goods-deleted';

const normalizeGoodsName = (name: string): string =>
  name
    .replace(/（[^）]*）/g, '')
    .replace(/芋/g, 'いも')
    .replace(/玉/g, 'たま')
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[ぁぃぅぇぉっゃゅょゎ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 1))
    .replace(/[^\p{L}\p{N}]/gu, '');

/**
 * 地名の接頭辞・語尾の接尾辞を剥がして比べるための既知リスト。
 * 汎用的な包含判定にすると「通天閣」と「通天閣記念メダル」のような
 * 別モチーフまで同一視してしまうため、既知の表記ゆれだけを吸収する。
 */
const MOTIF_PREFIXES = [
  '神戸', '東京', '信州', '姫路', '淡路', '横浜', '鎌倉',
  '大涌谷', '箱根', '北九州', '瀬戸内',
];
const MOTIF_SUFFIXES = ['まつり', 'さま', '牛乳', '大聖堂跡'];

const motifKey = (name: string): string => {
  let key = normalizeGoodsName(name);
  for (const prefix of MOTIF_PREFIXES) {
    if (key.startsWith(prefix) && key.length > prefix.length) {
      key = key.slice(prefix.length);
      break;
    }
  }
  for (const suffix of MOTIF_SUFFIXES) {
    if (key.endsWith(suffix) && key.length > suffix.length) {
      key = key.slice(0, -suffix.length);
      break;
    }
  }
  return key;
};

/** 同じ都道府県で、表記ゆれを含め同一モチーフとみなせるか */
const isSameMotif = (a: GoodsType, b: GoodsType): boolean =>
  a.prefectureId === b.prefectureId && motifKey(a.name) === motifKey(b.name);

const loadDeletedIds = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(DELETED_KEY) || '[]'));
  } catch {
    return new Set();
  }
};

const mergeOfficialGoods = (base: GoodsType[], deleted: Set<string>): GoodsType[] => {
  const merged = [...base];
  for (const official of OFFICIAL_GOODS) {
    if (deleted.has(official.id)) continue;
    if (merged.some((g) => g.id === official.id || isSameMotif(g, official))) continue;
    merged.push(official);
  }
  return merged;
};

const App: React.FC = () => {
  const [goods, setGoods] = useState<GoodsType[]>(() => {
    const saved = localStorage.getItem('local-goods-list');
    const base: GoodsType[] = saved ? JSON.parse(saved) : INITIAL_GOODS;
    return mergeOfficialGoods(base, loadDeletedIds());
  });

  const [collection, setCollection] = useState<Record<string, Record<CharacterType, boolean>>>(() => {
    const saved = localStorage.getItem('local-goods-collection');
    return saved ? JSON.parse(saved) : {};
  });

  const [selectedPrefecture, setSelectedPrefecture] = useState<Prefecture | null>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [newGoodsName, setNewGoodsName] = useState('');
  const [showSql, setShowSql] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAndroidGuide, setShowAndroidGuide] = useState(false);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unowned'>('all');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  // --- GitHub Gist 同期 ---
  const [gistToken, setGistToken] = useState<string>(() => localStorage.getItem('local-goods-gist-token') || '');
  const [gistId, setGistId] = useState<string>(() => localStorage.getItem('local-goods-gist-id') || '');
  const [gistTokenInput, setGistTokenInput] = useState('');
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'error'>('idle');
  const [syncError, setSyncError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [localUpdatedAt, setLocalUpdatedAt] = useState<string | null>(
    () => localStorage.getItem('local-goods-updated-at'),
  );
  const goodsRef = useRef(goods);
  goodsRef.current = goods;
  const collectionRef = useRef(collection);
  collectionRef.current = collection;
  const localUpdatedAtRef = useRef(localUpdatedAt);
  localUpdatedAtRef.current = localUpdatedAt;
  const suppressSyncRef = useRef(0);
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') setInstallPrompt(null);
  };

  const buildSyncPayload = (updatedAt: string): SyncPayload => ({
    version: 1,
    updatedAt,
    goods: goodsRef.current,
    collection: collectionRef.current,
    deletedIds: [...loadDeletedIds()],
  });

  const hasOwnedData = (col: Record<string, Record<CharacterType, boolean>>) =>
    Object.values(col).some((chars) => chars.chiikawa || chars.hachiware || chars.usagi);

  const applyRemotePayload = (payload: SyncPayload) => {
    suppressSyncRef.current += 1;
    localStorage.setItem(DELETED_KEY, JSON.stringify(payload.deletedIds));
    setGoods(mergeOfficialGoods(payload.goods, new Set(payload.deletedIds)));
    setCollection(payload.collection);
    setLocalUpdatedAt(payload.updatedAt);
    localStorage.setItem('local-goods-updated-at', payload.updatedAt);
  };

  const markSynced = () => {
    setSyncStatus('idle');
    setSyncError('');
    setLastSyncedAt(new Date().toISOString());
  };

  const markSyncError = (err: unknown) => {
    setSyncStatus('error');
    setSyncError(err instanceof Error ? err.message : '同期に失敗しました');
  };

  /** last-write-wins で pull / push を判定して同期する */
  const syncWithGist = async (token: string, id: string) => {
    const remote = await fetchSyncPayload(token, id);
    const decision = decideSync(localUpdatedAtRef.current, remote?.updatedAt ?? null);
    if (decision === 'pull' && remote) {
      applyRemotePayload(remote);
    } else if (decision === 'push') {
      const updatedAt = localUpdatedAtRef.current || new Date().toISOString();
      await pushSyncPayload(token, id, buildSyncPayload(updatedAt));
      if (!localUpdatedAtRef.current) {
        setLocalUpdatedAt(updatedAt);
        localStorage.setItem('local-goods-updated-at', updatedAt);
      }
    }
    markSynced();
  };

  const handleConnectGist = async () => {
    const token = gistTokenInput.trim() || gistToken;
    if (!token) {
      setSyncStatus('error');
      setSyncError('トークンを入力してください');
      return;
    }
    setSyncStatus('syncing');
    setSyncError('');
    try {
      let id = await findCollectionGist(token);
      if (!id) {
        const updatedAt = new Date().toISOString();
        id = await createCollectionGist(token, buildSyncPayload(updatedAt));
        setLocalUpdatedAt(updatedAt);
        localStorage.setItem('local-goods-updated-at', updatedAt);
        markSynced();
      } else {
        const remote = await fetchSyncPayload(token, id);
        const firstConnect = !localStorage.getItem('local-goods-gist-id');
        if (
          firstConnect &&
          remote &&
          hasOwnedData(remote.collection) &&
          hasOwnedData(collectionRef.current)
        ) {
          const useCloud = window.confirm(
            'クラウド（Gist）に既存データがあります。\nOK: クラウドのデータを読み込む\nキャンセル: 現在のデータをアップロードして上書きする',
          );
          if (useCloud) {
            applyRemotePayload(remote);
          } else {
            const updatedAt = new Date().toISOString();
            await pushSyncPayload(token, id, buildSyncPayload(updatedAt));
            setLocalUpdatedAt(updatedAt);
            localStorage.setItem('local-goods-updated-at', updatedAt);
          }
          markSynced();
        } else {
          await syncWithGist(token, id);
        }
      }
      setGistToken(token);
      setGistId(id);
      setGistTokenInput('');
      localStorage.setItem('local-goods-gist-token', token);
      localStorage.setItem('local-goods-gist-id', id);
    } catch (err) {
      markSyncError(err);
    }
  };

  const handleDisconnectGist = () => {
    setGistToken('');
    setGistId('');
    setGistTokenInput('');
    setSyncStatus('idle');
    setSyncError('');
    setLastSyncedAt(null);
    localStorage.removeItem('local-goods-gist-token');
    localStorage.removeItem('local-goods-gist-id');
  };

  const handleManualSync = async () => {
    if (!gistToken || !gistId) return;
    setSyncStatus('syncing');
    setSyncError('');
    try {
      await syncWithGist(gistToken, gistId);
    } catch (err) {
      markSyncError(err);
    }
  };

  // 起動時・focus時・オンライン復帰時に pull（LWW判定）する
  useEffect(() => {
    if (!gistToken || !gistId) return;
    const run = () => {
      syncWithGist(gistToken, gistId).catch(markSyncError);
    };
    run();
    window.addEventListener('focus', run);
    window.addEventListener('online', run);
    return () => {
      window.removeEventListener('focus', run);
      window.removeEventListener('online', run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gistToken, gistId]);

  // ローカル変更を記録し、デバウンスして自動pushする
  const isFirstChangeRef = useRef(true);
  useEffect(() => {
    if (isFirstChangeRef.current) {
      isFirstChangeRef.current = false;
      return;
    }
    if (suppressSyncRef.current > 0) {
      suppressSyncRef.current -= 1;
      return;
    }
    const updatedAt = new Date().toISOString();
    setLocalUpdatedAt(updatedAt);
    localStorage.setItem('local-goods-updated-at', updatedAt);
    if (!gistToken || !gistId) return;
    if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
    pushTimerRef.current = setTimeout(() => {
      setSyncStatus('syncing');
      pushSyncPayload(gistToken, gistId, buildSyncPayload(updatedAt))
        .then(markSynced)
        .catch(markSyncError);
    }, 2000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goods, collection]);

  const handleExportJson = () => {
    const data = { goods, collection, version: '3.0', timestamp: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `local_goods_backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        if (data.goods && data.collection) {
          if (window.confirm('データを上書きしますか？現在のデータは失われます。')) {
            setGoods(data.goods);
            setCollection(data.collection);
            alert('インポートが完了しました');
          }
        } else {
          alert('無効なバックアップファイルです');
        }
      } catch (err) {
        alert('ファイルの読み込みに失敗しました');
      }
    };
    reader.readAsText(file);
  };

  const handleResetData = () => {
    if (window.confirm('すべてのデータを初期状態に戻しますか？この操作は取り消せません。')) {
      setGoods(mergeOfficialGoods(INITIAL_GOODS, new Set()));
      setCollection({});
      localStorage.clear();
      alert('データをリセットしました');
    }
  };

  const copyToClipboard = (text: string, msg: string = 'コピーしました') => {
    navigator.clipboard.writeText(text).then(() => {
      alert(msg);
    });
  };

  const handleShare = async () => {
    const data = { goods, collection, version: '3.0' };
    const text = JSON.stringify(data, null, 2);
    if (navigator.share) {
      try {
        await navigator.share({ title: 'ご当地コレクター', text: text });
      } catch (err) { copyToClipboard(text, 'データをコピーしました'); }
    } else { copyToClipboard(text, 'データをコピーしました'); }
  };

  useEffect(() => {
    localStorage.setItem('local-goods-list', JSON.stringify(goods));
    localStorage.setItem('local-goods-collection', JSON.stringify(collection));
  }, [goods, collection]);

  const detailedStats = useMemo<DetailedStats>(() => {
    const calc = (items: GoodsType[], character?: CharacterType) => {
      const total = items.length * (character ? 1 : 3);
      if (total === 0) return { total: 0, owned: 0, percentage: 0 };
      let ownedCount = 0;
      items.forEach(g => {
        const chars = collection[g.id] || { chiikawa: false, hachiware: false, usagi: false };
        if (character) { if (chars[character]) ownedCount++; } 
        else {
          if (chars.chiikawa) ownedCount++;
          if (chars.hachiware) ownedCount++;
          if (chars.usagi) ownedCount++;
        }
      });
      return { total, owned: ownedCount, percentage: Math.round((ownedCount / total) * 100) };
    };
    return {
      total: calc(goods),
      chiikawa: calc(goods, 'chiikawa'),
      hachiware: calc(goods, 'hachiware'),
      usagi: calc(goods, 'usagi'),
    };
  }, [goods, collection]);

  const prefectureStats = useMemo(() => {
    const stats: Record<number, { owned: number; total: number }> = {};
    PREFECTURES.forEach((p) => { stats[p.id] = { owned: 0, total: 0 }; });
    goods.forEach((g) => {
      const entry = stats[g.prefectureId] ?? (stats[g.prefectureId] = { owned: 0, total: 0 });
      entry.total += 3;
      const chars = collection[g.id];
      if (chars) {
        if (chars.chiikawa) entry.owned++;
        if (chars.hachiware) entry.owned++;
        if (chars.usagi) entry.owned++;
      }
    });
    return stats;
  }, [goods, collection]);

  const filteredGoods = useMemo(() => {
    return goods.filter(g => {
      if (selectedPrefecture && g.prefectureId !== selectedPrefecture.id) return false;
      const prefName = PREFECTURES.find(p => p.id === g.prefectureId)?.name || '';
      const matchesSearch = g.name.toLowerCase().includes(searchTerm.toLowerCase()) || prefName.includes(searchTerm);
      if (!matchesSearch) return false;
      const chars = collection[g.id] || { chiikawa: false, hachiware: false, usagi: false };
      if (statusFilter === 'unowned' && chars.chiikawa && chars.hachiware && chars.usagi) return false;
      return true;
    });
  }, [goods, collection, selectedPrefecture, searchTerm, statusFilter]);

  const toggleOwnership = (goodsId: string, char: CharacterType) => {
    setCollection(prev => ({
      ...prev,
      [goodsId]: {
        ...(prev[goodsId] || { chiikawa: false, hachiware: false, usagi: false }),
        [char]: !prev[goodsId]?.[char]
      }
    }));
  };

  const addGood = (name: string, prefectureId: number, category: string = '一般') => {
    if (!name.trim()) return;
    setGoods(prev => [...prev, { id: `${prefectureId}-${Date.now()}`, prefectureId, name: name.trim(), category }]);
    setNewGoodsName('');
  };

  const deleteGood = (id: string) => {
    if (window.confirm('このアイテムを削除しますか？')) {
      // 公式アイテム（および表記ゆれで対応する公式アイテム）が
      // 次回起動時のマージで復活しないよう、削除済みとして記録する
      const target = goods.find(g => g.id === id);
      if (target) {
        const deleted = loadDeletedIds();
        OFFICIAL_GOODS.forEach(o => {
          if (o.id === id || isSameMotif(target, o)) deleted.add(o.id);
        });
        localStorage.setItem(DELETED_KEY, JSON.stringify([...deleted]));
      }
      setGoods(prev => prev.filter(g => g.id !== id));
      setCollection(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleAiSuggest = async () => {
    if (!selectedPrefecture) return;
    setIsAiLoading(true);
    try {
      const suggestions = await suggestGoodsForPrefecture(selectedPrefecture.name);
      suggestions.forEach(s => addGood(s.name, selectedPrefecture.id, s.category));
    } finally { setIsAiLoading(false); }
  };

  // Android Studio用の完全ローカル設定ガイド
  const androidKotlinCode = `
package com.example.chiikawa

import android.app.DownloadManager
import android.content.Context
import android.os.Bundle
import android.os.Environment
import android.util.Base64
import android.webkit.*
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import java.io.File

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val webView = WebView(this)
        setContentView(webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true // 重要: localStorageを有効にする
            databaseEnabled = true    // 重要: IndexedDBなどを有効にする
            allowFileAccess = true
            allowContentAccess = true
            allowFileAccessFromFileURLs = true
            allowUniversalAccessFromFileURLs = true
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            
            // キャッシュ設定（オフライン対応）
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        // 1. URLではなく、アプリ内ファイルを読み込む設定
        // 手順: src/main/assets/ フォルダに全てのHTML/JS/CSSファイルを配置してください
        webView.loadUrl("file:///android_asset/index.html")

        // ダウンロード機能の追加（SQL/JSON保存用）
        webView.setDownloadListener { url, _, _, _, _ ->
            if (url.startsWith("blob:")) {
                webView.evaluateJavascript(
                    "(function() { " +
                    "  var xhr = new XMLHttpRequest(); " +
                    "  xhr.open('GET', '" + url + "', true); " +
                    "  xhr.responseType = 'blob'; " +
                    "  xhr.onload = function() { " +
                    "    var reader = new FileReader(); " +
                    "    reader.onloadend = function() { " +
                    "      Android.saveFile(reader.result, 'backup.json'); " +
                    "    }; " +
                    "    reader.readAsDataURL(xhr.response); " +
                    "  }; " +
                    "  xhr.send(); " +
                    "})();", null
                )
            }
        }
        
        // JavaScriptからAndroid機能を呼び出すためのインターフェース
        webView.addJavascriptInterface(object {
            @JavascriptInterface
            fun saveFile(base64Data: String, fileName: String) {
                try {
                    val base64String = base64Data.substringAfter(",")
                    val bytes = Base64.decode(base64String, Base64.DEFAULT)
                    val path = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    val file = File(path, fileName)
                    file.writeBytes(bytes)
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                    dm.addCompletedDownload(fileName, "Local Goods Backup", true, "application/json", file.absolutePath, bytes.size.toLong(), true)
                    runOnUiThread { Toast.makeText(this@MainActivity, "保存されました: $fileName", Toast.LENGTH_SHORT).show() }
                } catch (e: Exception) {
                    runOnUiThread { Toast.makeText(this@MainActivity, "保存失敗", Toast.LENGTH_LONG).show() }
                }
            }
        }, "Android")
    }
}
`;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col antialiased pb-safe">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-indigo-100">
              <Package size={22} />
            </div>
            <h1 className="text-lg font-black text-gray-900 tracking-tight">ご当地コレクター</h1>
          </div>
          <div className="flex items-center gap-1">
            {installPrompt && (
              <button onClick={handleInstall} className="flex items-center gap-1 px-3 py-2 mr-1 bg-indigo-600 text-white text-xs font-bold rounded-xl shadow-md shadow-indigo-100 hover:bg-indigo-500 transition-all">
                <Download size={14}/> アプリをインストール
              </button>
            )}
            <button onClick={() => setShowAndroidGuide(true)} className="p-2 text-gray-400 hover:text-indigo-600" title="Android完全アプリ化"><Smartphone size={20}/></button>
            <button onClick={() => setShowSql(true)} className="p-2 text-gray-400 hover:text-indigo-600"><Database size={20}/></button>
            <button onClick={() => setShowSettings(true)} className="p-2 text-gray-400 hover:text-indigo-600"><Settings2 size={20}/></button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl mx-auto px-4 py-6 w-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-4 space-y-6">
            <CollectionProgress detailedStats={detailedStats} />
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
              <h3 className="text-lg font-bold mb-4 flex items-center gap-2"><MapPin size={20} className="text-indigo-600"/>地域選択</h3>
              <PrefectureList onSelect={setSelectedPrefecture} selectedId={selectedPrefecture?.id} stats={prefectureStats} />
              <p className="mt-4 text-[10px] text-gray-400">
                公式情報:{' '}
                <a
                  href={officialData.source}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-indigo-600"
                >
                  株式会社API「ご当地 ちいかわ」
                </a>
                （{officialData.updatedAt}取得・月次更新）
              </p>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-6">
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input type="text" placeholder="グッズ・地域を検索..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="w-full pl-10 pr-4 py-3 bg-gray-50 border-none rounded-xl text-sm" />
              </div>
            </div>

            <div className="flex items-end justify-between">
              <h2 className="text-2xl font-black">{selectedPrefecture ? selectedPrefecture.name : '全グッズ'}</h2>
              <button onClick={() => setStatusFilter(statusFilter === 'all' ? 'unowned' : 'all')} className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border ${statusFilter === 'unowned' ? 'bg-indigo-600 text-white' : 'bg-white text-gray-500'}`}>
                {statusFilter === 'unowned' ? '未コンプを表示中' : 'すべてを表示中'}
              </button>
            </div>

            {selectedPrefecture && (
              <div className="bg-indigo-600 p-4 rounded-2xl flex flex-col gap-3 shadow-xl shadow-indigo-100">
                <div className="flex gap-3">
                  <input type="text" placeholder="新しいグッズ名..." value={newGoodsName} onChange={(e) => setNewGoodsName(e.target.value)} className="flex-1 bg-white/10 border-none rounded-xl px-4 py-3 text-sm text-white outline-none placeholder:text-indigo-200" onKeyDown={(e) => e.key === 'Enter' && addGood(newGoodsName, selectedPrefecture.id)} />
                  <button onClick={() => addGood(newGoodsName, selectedPrefecture.id)} className="bg-white text-indigo-600 px-6 rounded-xl font-bold text-sm">追加</button>
                </div>
                <button onClick={handleAiSuggest} disabled={isAiLoading} className="w-full bg-indigo-500 hover:bg-indigo-400 text-white py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all">
                  {isAiLoading ? <Loader2 className="animate-spin" size={16}/> : <Sparkles size={16}/>}
                  AIでグッズを提案
                </button>
                {officialUrlForPrefecture(selectedPrefecture) && (
                  <a
                    href={officialUrlForPrefecture(selectedPrefecture)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full bg-white/10 hover:bg-white/20 text-white py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all"
                  >
                    <ExternalLink size={14}/>
                    公式でモチーフ・取扱店舗を見る（株式会社API）
                  </a>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredGoods.map(g => (
                <div key={g.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                  <div className="p-4 border-b border-gray-50 flex justify-between items-start">
                    <div><p className="text-[10px] font-black uppercase text-indigo-500 tracking-widest">{g.category}</p><h4 className="font-bold text-gray-800">{g.name}</h4></div>
                    <button onClick={() => deleteGood(g.id)} className="text-gray-200 hover:text-red-500"><Trash2 size={16}/></button>
                  </div>
                  <div className="p-3 grid grid-cols-3 gap-2 bg-gray-50/30">
                    {(['chiikawa', 'hachiware', 'usagi'] as CharacterType[]).map(char => {
                      const isOwned = collection[g.id]?.[char];
                      const style = CHARACTER_LABELS[char];
                      return (
                        <button key={char} onClick={() => toggleOwnership(g.id, char)} className={`flex flex-col items-center p-2.5 rounded-xl border-2 transition-all ${isOwned ? `${style.color} border-opacity-100 scale-[1.02]` : 'bg-white border-transparent opacity-40 grayscale'}`}>
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center mb-1.5 ${isOwned ? 'bg-indigo-600 text-white' : 'bg-gray-100'}`}>
                            {isOwned ? <Check size={14} strokeWidth={4} /> : <X size={12} />}
                          </div>
                          <span className="text-[9px] font-black uppercase tracking-tighter">{style.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>

      {/* Android 完全アプリ化ガイド */}
      {showAndroidGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/80 backdrop-blur-md">
          <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="p-6 border-b flex justify-between items-center bg-indigo-600 text-white">
              <div className="flex items-center gap-3"><Zap size={24} /><h3 className="text-xl font-black">完全アプリ化（オフライン対応）</h3></div>
              <button onClick={() => setShowAndroidGuide(false)}><X size={24}/></button>
            </div>
            <div className="flex-1 overflow-auto p-6 space-y-8 bg-gray-50 text-gray-800">
              <div className="bg-white p-5 rounded-2xl border border-indigo-100 shadow-sm space-y-3">
                <p className="font-black flex items-center gap-2"><CheckCircle2 className="text-emerald-500" size={18}/> 外部URLなしで動かす手順</p>
                <ol className="text-sm space-y-4 ml-2 list-decimal list-inside">
                  <li>
                    <span className="font-bold">コードのダウンロード：</span> 
                    このWebアプリの「全ファイル」をダウンロードします。
                  </li>
                  <li>
                    <span className="font-bold">Android Studioの準備：</span> 
                    <code>app/src/main/assets/</code> というフォルダを作成し、そこに <code>index.html</code> や <code>App.tsx</code> (コンパイル済みのJSファイル) を全てコピーします。
                  </li>
                  <li>
                    <span className="font-bold">Kotlinの書き換え：</span> 
                    <code>webView.loadUrl("file:///android_asset/index.html")</code> に書き換えます。
                  </li>
                </ol>
              </div>

              <section className="space-y-3">
                <h4 className="flex items-center gap-2 text-sm font-black text-indigo-700 uppercase tracking-wider"><Code2 size={18}/> 修正後の MainActivity.kt</h4>
                <div className="relative">
                  <pre className="text-[10px] font-mono p-4 bg-gray-900 text-emerald-400 rounded-2xl overflow-x-auto h-64">{androidKotlinCode}</pre>
                  <button onClick={() => copyToClipboard(androidKotlinCode)} className="absolute top-2 right-2 p-2 bg-white/10 rounded-lg text-white"><Copy size={16}/></button>
                </div>
              </section>

              <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 text-xs text-amber-800 leading-relaxed">
                <p className="font-bold mb-1">💡 メリット：</p>
                URLを読み込む方法（PWA/WebView）と違い、全てのデータとロジックがスマホの中に保存されるため、通信制限を気にせず、アプリストアに公開する「本物のアプリ」になります。
              </div>
            </div>
            <div className="p-4 border-t bg-white">
              <button onClick={() => setShowAndroidGuide(false)} className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-black shadow-lg">ガイドを閉じ、作業を開始する</button>
            </div>
          </div>
        </div>
      )}

      {/* SQL & Settings Modals */}
      {showSql && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/60 backdrop-blur-md">
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
            <div className="p-6 border-b flex justify-between items-center bg-indigo-600 text-white"><h3 className="text-xl font-black">SQLデータ</h3><button onClick={() => setShowSql(false)}><X size={24}/></button></div>
            <div className="flex-1 overflow-auto p-4 bg-gray-50">
              <pre className="text-[10px] font-mono p-4 bg-white rounded-xl border whitespace-pre-wrap">{generateSQL(goods, collection)}</pre>
            </div>
            <div className="p-6">
              <button onClick={() => copyToClipboard(generateSQL(goods, collection), 'SQLをコピーしました')} className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-black flex items-center justify-center gap-2">
                <Copy size={20}/> SQLをコピー
              </button>
            </div>
          </div>
        </div>
      )}

      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/60 backdrop-blur-md">
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-md p-6 space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="text-xl font-black">設定・データ管理</h3>
              <button onClick={() => setShowSettings(false)}><X size={20}/></button>
            </div>
            
            <div className="space-y-3">
              <p className="text-xs text-gray-500 font-bold uppercase tracking-wider">GitHub Gist 同期</p>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                所持データを非公開Gistに保存して端末間で同期します。まず
                <a href={TOKEN_CREATE_URL} target="_blank" rel="noopener noreferrer" className="text-indigo-600 underline mx-1">
                  トークン作成ページ
                </a>
                で <span className="font-bold">gist 権限のみの classic トークン</span>を作成してください
                （fine-grained トークンは Gist API 非対応です）。トークンはこの端末の
                localStorage にのみ保存されます。
              </p>
              {gistToken && gistId ? (
                <>
                  <p className="text-xs text-gray-600">
                    状態:{' '}
                    {syncStatus === 'syncing'
                      ? '同期中…'
                      : syncStatus === 'error'
                        ? `エラー: ${syncError}`
                        : lastSyncedAt
                          ? `接続済み（最終同期 ${new Date(lastSyncedAt).toLocaleString('ja-JP')}）`
                          : '接続済み'}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={handleManualSync} disabled={syncStatus === 'syncing'} className="bg-indigo-600 text-white py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50">
                      <Share2 size={16}/> 今すぐ同期
                    </button>
                    <button onClick={handleDisconnectGist} className="bg-gray-100 text-gray-600 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2">
                      <X size={16}/> 切断
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <input
                    type="password"
                    value={gistTokenInput}
                    onChange={(e) => setGistTokenInput(e.target.value)}
                    placeholder="GitHub トークン（ghp_…）"
                    autoComplete="off"
                    className="w-full px-4 py-3 bg-gray-50 rounded-xl text-sm outline-none"
                  />
                  {syncStatus === 'error' && (
                    <p className="text-xs text-red-600">エラー: {syncError}</p>
                  )}
                  <button onClick={handleConnectGist} disabled={syncStatus === 'syncing'} className="w-full bg-indigo-600 text-white py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50">
                    <Share2 size={16}/> {syncStatus === 'syncing' ? '接続中…' : '接続して同期'}
                  </button>
                </>
              )}
            </div>

            <div className="space-y-3">
              <p className="text-xs text-gray-500 font-bold uppercase tracking-wider">共有</p>
              <button onClick={handleShare} className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-black flex items-center justify-center gap-3">
                <Share2 size={20}/> データを共有
              </button>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-gray-500 font-bold uppercase tracking-wider">バックアップ (JSON)</p>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={handleExportJson} className="bg-indigo-50 text-indigo-700 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2">
                  <Download size={16}/> 保存
                </button>
                <button onClick={() => fileInputRef.current?.click()} className="bg-emerald-50 text-emerald-700 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2">
                  <Share2 size={16}/> 復元
                </button>
                <input type="file" ref={fileInputRef} onChange={handleImportJson} className="hidden" accept=".json" />
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-gray-500 font-bold uppercase tracking-wider">高度な操作</p>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setShowSql(true)} className="bg-amber-50 text-amber-700 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2">
                  <FileCode size={16}/> SQL
                </button>
                <button onClick={handleResetData} className="bg-red-50 text-red-700 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2">
                  <Trash2 size={16}/> リセット
                </button>
              </div>
            </div>

            <div className="bg-gray-50 p-4 rounded-xl text-[10px] text-gray-400 leading-relaxed">
              ※ ブラウザのキャッシュが消えるとデータがリセットされる場合があります。定期的なバックアップを推奨します。
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
