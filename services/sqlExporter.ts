
import { GoodsType, CharacterType } from '../types';

export const generateSQL = (goods: GoodsType[], collection: Record<string, Record<CharacterType, boolean>>): string => {
  let sql = `-- Local Goods Collection Database Export\n\n`;
  
  sql += `CREATE TABLE IF NOT EXISTS goods_types (\n  id TEXT PRIMARY KEY,\n  prefecture_id INTEGER,\n  name TEXT,\n  category TEXT\n);\n\n`;
  sql += `CREATE TABLE IF NOT EXISTS collection (\n  goods_type_id TEXT,\n  character TEXT,\n  is_owned BOOLEAN,\n  PRIMARY KEY (goods_type_id, character)\n);\n\n`;

  sql += `-- Insert Goods Types\n`;
  goods.forEach(g => {
    sql += `INSERT OR REPLACE INTO goods_types (id, prefecture_id, name, category) VALUES ('${g.id}', ${g.prefectureId}, '${g.name.replace(/'/g, "''")}', '${g.category.replace(/'/g, "''")}');\n`;
  });

  sql += `\n-- Insert Collection State\n`;
  Object.entries(collection).forEach(([goodsId, chars]) => {
    Object.entries(chars).forEach(([char, owned]) => {
      sql += `INSERT OR REPLACE INTO collection (goods_type_id, character, is_owned) VALUES ('${goodsId}', '${char}', ${owned ? 1 : 0});\n`;
    });
  });

  return sql;
};
