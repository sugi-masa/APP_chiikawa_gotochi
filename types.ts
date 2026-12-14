
export type CharacterType = 'chiikawa' | 'hachiware' | 'usagi';

export interface GoodsType {
  id: string;
  prefectureId: number;
  name: string;
  category: string;
}

export interface CollectionItem {
  goodsTypeId: string;
  character: CharacterType;
  isOwned: boolean;
}

export interface Prefecture {
  id: number;
  name: string;
  region: string;
}

export interface AppState {
  goods: GoodsType[];
  collection: Record<string, Record<CharacterType, boolean>>;
}

export interface Stats {
  total: number;
  owned: number;
  percentage: number;
}

export interface DetailedStats {
  total: Stats;
  chiikawa: Stats;
  hachiware: Stats;
  usagi: Stats;
}
