export const runbooks = {
  new: 'Novi runbook (operativni dokument sa SQL ćelijama)',
  newTitle: 'Runbook',
  template: {
    intro: 'Čemu služi ovaj runbook i kada ga proći.',
    check: 'Provera',
    fix: 'Ispravka',
  },
  read: 'Prođi',
  edit: 'Izmeni',
  runAll: 'Izvrši sve',
  runAllHint: 'Izvršava SQL ćelije redom, zaustavlja se na prvoj grešci',
  runCell: 'Izvrši',
  runCellHint:
    'Izvršava ćeliju u sesiji kartice (parametri, zaštite i transakcija uključeni); ceo rezultat u panelu Rezultati',
  running: 'U toku…',
  cancelled: 'Otkazano',
  done: '{ok} / {count} naredbi uspešno',
  more: 'Prvih {shown} redova od {total}: ceo rezultat je u panelu Rezultati.',
  empty: 'Prazan dokument: „Izmeni” da napišete runbook (Markdown, izvršni ```sql blokovi).',
  save: 'Sačuvaj (radni list ili povezana datoteka)',
  export: 'Sačuvaj kao .md…',
  exportHint:
    'Sačuvaj runbook u Markdown datoteku, čitljivu svuda i laku za deljenje (Git repozitorijum, timska biblioteka)',
};
