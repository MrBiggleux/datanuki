export const masking = {
  title: 'Maskiranje podataka',
  enabled: 'Maskiraj osetljive podatke',
  enabledDesc:
    'za demonstraciju ili bazu klijenta: Datanuki maskira vrednosti pre svakog prikaza, kopiranja, izvoza ili slanja AI-ju',
  forced: 'Maskiranje nametnuto na ovom računaru (DATANUKI_MASK=force): ne može se isključiti.',
  auto: 'Automatsko otkrivanje',
  autoDesc:
    'kolone čiji naziv označava lični ili tajni podatak (e-pošta, telefon, IBAN, lozinka, rođenje, adresa, ime…) ili čije vrednosti imaju taj oblik',
  rules: 'Pravila po koloni',
  column: 'Kolona',
  columnPlaceholder: 'EMAIL, *_PHONE, KLIJENT.IME…',
  method: 'Maskiranje',
  methods: {
    hide: 'Sakrij potpuno (••••••)',
    partial: 'Zadrži kraj (••••••1234)',
    hash: 'Stabilan token (#3fa91c02)',
  },
  addRule: 'Pravilo',
  removeRule: 'Ukloni pravilo',
  note: 'Maskirane kolone se ne mogu menjati u mreži; token je isti za istu vrednost tokom sesije (grupisanja i spajanja ostaju moguća). Izraz izračunat pod drugim imenom prepoznaje se samo po obliku vrednosti, a filter koji izvršava baza odnosi se na stvarne vrednosti.',
  column_masked: 'Maskirane vrednosti (maskiranje podataka veze)',
};
