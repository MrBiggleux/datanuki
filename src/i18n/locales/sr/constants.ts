import type { Messages } from '../../index';

export const constants: Messages['constants'] = {
  flag: 'Paket konstanti',
  flagHint:
    'Njegove konstante (PKG.NAZIV) zamenjuju se svojom vrednošću u upitima pre izvršavanja i nude se u automatskom dovršavanju; umotan (wrapped) paket se dešifruje da bi se pročitale.',
  refresh: 'Ponovo pročitaj konstante',
  badge: 'konstante',
  read: 'Pročitano konstanti iz {name}: {count}',
  none: 'Nijedna javna konstanta nije pronađena u {name}',
  readFailed: 'Nije moguće pročitati konstante paketa {name}',
};
