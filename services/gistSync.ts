import { GoodsType, CharacterType } from '../types';

/**
 * GitHub Gist を使った所持データのオンライン同期。
 *
 * - トークンはユーザーが設定画面で入力し、localStorage にのみ保存する。
 *   コードやリポジトリには絶対に入れない。
 * - 同期方式は last-write-wins（updatedAt が新しい方を採用）。
 * - Gist はファイル名 chiikawa-collection.json を目印に自動発見するので、
 *   別端末でもトークンを入力するだけで同じ Gist に接続できる。
 */

export const GIST_FILE_NAME = 'chiikawa-collection.json';
export const GIST_DESCRIPTION = 'ご当地コレクター 所持データ (chiikawa-collection)';
export const TOKEN_CREATE_URL =
  'https://github.com/settings/tokens/new?scopes=gist&description=chiikawa-collector';

export interface SyncPayload {
  version: number;
  updatedAt: string; // ISO 8601
  goods: GoodsType[];
  collection: Record<string, Record<CharacterType, boolean>>;
  deletedIds: string[];
}

export type SyncDecision = 'pull' | 'push' | 'none';

/** last-write-wins 判定（純粋関数） */
export const decideSync = (
  localUpdatedAt: string | null,
  remoteUpdatedAt: string | null,
): SyncDecision => {
  if (!remoteUpdatedAt) return 'push';
  if (!localUpdatedAt) return 'pull';
  const local = Date.parse(localUpdatedAt);
  const remote = Date.parse(remoteUpdatedAt);
  if (Number.isNaN(remote)) return 'push';
  if (Number.isNaN(local)) return 'pull';
  if (remote > local) return 'pull';
  if (local > remote) return 'push';
  return 'none';
};

/** Gist 上の JSON 文字列を検証して SyncPayload にする（不正なら null） */
export const parseSyncPayload = (text: string): SyncPayload | null => {
  try {
    const data = JSON.parse(text);
    if (
      !data ||
      typeof data.updatedAt !== 'string' ||
      !Array.isArray(data.goods) ||
      typeof data.collection !== 'object' ||
      data.collection === null
    ) {
      return null;
    }
    return {
      version: typeof data.version === 'number' ? data.version : 1,
      updatedAt: data.updatedAt,
      goods: data.goods,
      collection: data.collection,
      deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    };
  } catch {
    return null;
  }
};

const api = async (token: string, path: string, init: RequestInit = {}) => {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(
      `GitHub API エラー (${res.status})${res.status === 401 ? ': トークンが無効です' : ''}${detail ? ` ${detail.slice(0, 120)}` : ''}`,
    );
  }
  return res.json();
};

/** 自分の Gist 一覧から同期用 Gist を探す（無ければ null） */
export const findCollectionGist = async (token: string): Promise<string | null> => {
  const gists = await api(token, '/gists?per_page=100');
  if (!Array.isArray(gists)) return null;
  const found = gists.find(
    (g) => g && g.files && Object.prototype.hasOwnProperty.call(g.files, GIST_FILE_NAME),
  );
  return found ? String(found.id) : null;
};

export const createCollectionGist = async (
  token: string,
  payload: SyncPayload,
): Promise<string> => {
  const gist = await api(token, '/gists', {
    method: 'POST',
    body: JSON.stringify({
      description: GIST_DESCRIPTION,
      public: false,
      files: { [GIST_FILE_NAME]: { content: JSON.stringify(payload, null, 2) } },
    }),
  });
  return String(gist.id);
};

/** Gist の同期データを取得（ファイルが無い・壊れている場合は null） */
export const fetchSyncPayload = async (
  token: string,
  gistId: string,
): Promise<SyncPayload | null> => {
  const gist = await api(token, `/gists/${gistId}`);
  const file = gist?.files?.[GIST_FILE_NAME];
  if (!file) return null;
  let text: string = file.content ?? '';
  if (file.truncated && file.raw_url) {
    const res = await fetch(file.raw_url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Gist の取得に失敗しました (${res.status})`);
    text = await res.text();
  }
  return parseSyncPayload(text);
};

export const pushSyncPayload = async (
  token: string,
  gistId: string,
  payload: SyncPayload,
): Promise<void> => {
  await api(token, `/gists/${gistId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      description: GIST_DESCRIPTION,
      files: { [GIST_FILE_NAME]: { content: JSON.stringify(payload, null, 2) } },
    }),
  });
};
