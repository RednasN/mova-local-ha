// catalog.js — value lists the carpet and furniture tools share (mapedit.py CARPET_TYPES / TASSEL_LENGTHS, mapdata.FURNITURE).
export const CARPET_SHAPES = [['rect', 'Rechthoek'], ['ellipse', 'Ellips']];
export const CARPET_TYPES = [[5, 'Langharig'], [6, 'Kortharig'], [7, 'Overig']];
export const TASSEL_LENGTHS = [[0, 'Geen'], [2, 'Kort'], [5, 'Lang']];
// [type, name, width mm, depth mm]; sizes only draw the pending shape, the robot applies its default size.
export const FURNITURE = [
  [1, 'Eenpersoonsbed', 1000, 2000], [2, 'Tweepersoonsbed', 1500, 2000], [3, 'Fauteuil', 800, 700],
  [4, 'Tweezitsbank', 1400, 600], [5, 'Driezitsbank', 2300, 700], [6, 'Eettafel met stoelen', 1200, 800],
  [7, 'Nachtkastje', 500, 400], [8, 'Salontafel (rond)', 1000, 1000], [9, 'Toilet', 400, 600],
  [10, 'Open kattenbak', 300, 500], [11, 'Dierenmand', 500, 400], [12, 'Voerbak', 400, 200],
  [13, 'Plasmat', 400, 600], [14, 'Koelkast', 600, 600], [15, 'Wasmachine', 600, 600],
  [16, 'Gesloten kattenbak', 300, 500], [17, 'Airconditioner', 400, 400], [18, 'TV-meubel', 1600, 300],
  [19, 'Boekenkast', 800, 300], [20, 'Schoenenkast', 800, 400], [21, 'Kledingkast', 2000, 600],
  [22, 'Planten', 300, 300], [23, 'Passpiegel', 800, 400], [24, 'Hoekbank', 2800, 1700],
  [25, 'Salontafel (vierkant)', 800, 800],
];
