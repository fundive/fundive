-- Taiwan's dive sites, as the Fun Divers Taiwan website lists them
-- (fundiverstw.com/sites and /map; source data in that site's
-- src/content/dive-sites/*/site.ts). Nineteen places across the northeast
-- coast, Yilan, the south and the outlying islands, with their Traditional
-- Chinese and Japanese names, coordinates (rounded to the column's six
-- decimals), and whether they are dived from shore or boat (in `notes`, the
-- staff-facing column). Marked verified: a shop that dives them published them.
--
-- Local development seed only. A real deployment's catalog is its own,
-- entered through the app; once the Ocean Data project holds the shared
-- catalog, this list is its starting point too.

insert into public.dive_sites (name, name_zh_tw, name_ja, kind, region, notes, latitude, longitude, verified)
values
  ('82.5', '82.5', '82.5', 'dive', 'Long Dong Area', 'Shore dive.', 25.120188, 121.899687, true),
  ('Bat Cave', '蝙蝠洞', 'バット・ケーブ', 'dive', 'Keelung Area', 'Shore dive.', 25.126318, 121.832115, true),
  ('Canyons', '峽谷', 'キャニオン', 'dive', 'Long Dong Area', 'Shore dive.', 25.122601, 121.904065, true),
  ('Cathedral', '大教堂', 'カテドラル', 'dive', 'Yilan', 'Boat dive.', 25.032812, 121.942562, true),
  ('Cauliflower Garden', '花椰菜花園', 'カリフラワー・ガーデン', 'dive', 'Yilan', 'Boat dive.', 24.981162, 121.965828, true),
  ('Crystal Temple Wall', '水晶宮牆', 'クリスタル・テンプル・ウォール', 'dive', 'Keelung Area', 'Boat dive.', 25.135887, 121.818297, true),
  ('Green Island', '綠島', '緑島', 'dive', 'Green Island', 'Boat dive.', 22.662089, 121.490144, true),
  ('Iron House 2', '鐵屋2號', 'アイアンハウス2', 'dive', 'Keelung Area', 'Boat dive.', 25.145962, 121.815984, true),
  ('Iron House / Iron Reef', '鐵屋／鐵礁', 'アイアンハウス／アイアンリーフ', 'dive', 'Keelung Area', 'Boat dive.', 25.142962, 121.812984, true),
  ('Kenting', '墾丁', '墾丁', 'dive', 'Kenting', 'Boat dive.', 21.948331, 120.779752, true),
  ('Lambai Island', '拉美島（小琉球）', 'ランバイ島（小琉球）', 'dive', 'Xiaoliuqiu', 'Boat dive.', 22.340416, 120.371515, true),
  ('Long Dong Bay', '龍洞灣', '龍洞湾', 'dive', 'Long Dong Area', 'Shore dive.', 25.113312, 121.920063, true),
  ('Orchid Island', '蘭嶼', '蘭嶼', 'dive', 'Orchid Island (Lanyu)', 'Boat dive.', 22.043562, 121.548418, true),
  ('Penghu', '澎湖', '澎湖', 'dive', 'Penghu', 'Boat dive.', 23.57119, 119.579316, true),
  ('Rainbow Reef', '彩虹礁', 'レインボー・リーフ', 'dive', 'Keelung Area', 'Boat dive.', 25.191087, 121.788859, true),
  ('Secret Garden', '秘密花園', 'シークレット・ガーデン', 'dive', 'Keelung Area', 'Shore dive.', 25.143452, 121.803415, true),
  ('Shipwrecks', '沉船群', '沈船群', 'dive', 'Keelung Area', 'Boat dive.', 25.139962, 121.809984, true),
  ('Turtle Island', '龜山島', '亀山島', 'dive', 'Yilan', 'Boat dive.', 24.842374, 121.950155, true),
  ('Wan An Jian Navy Wreck', '萬安艦沉船', '萬安艦（海軍沈船）', 'dive', 'Yilan', 'Boat dive.', 24.961813, 121.945813, true)
on conflict do nothing;
