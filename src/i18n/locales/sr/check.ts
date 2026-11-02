import type { Messages } from '../../index';

export const check: Messages['check'] = {
  title: 'Provera veza',
  menu: 'Proveri veze…',
  menuHint:
    'Otvara svaku vezu da pokaže koje odgovaraju, koje imaju grešku i kojima nedostaje sačuvana lozinka',
  connection: 'Proveri vezu',
  folder: 'Proveri veze u fascikli',
  intro:
    'Svaka veza se otvara pa zatvara, šest odjednom i najviše {seconds} s. Baza koja traži lozinku koje nema u privesku ključeva se ne pokušava: neuspeh bi mogao da zaključa nalog.',
  summary: {
    ok: { one: '{count} odgovara', few: '{count} odgovaraju', other: '{count} odgovara' },
    failed: { one: '{count} sa greškom', few: '{count} sa greškom', other: '{count} sa greškom' },
    missing: {
      one: '{count} bez lozinke',
      few: '{count} bez lozinke',
      other: '{count} bez lozinke',
    },
    running: { one: '{count} u toku', few: '{count} u toku', other: '{count} u toku' },
  },
  status: {
    ok: 'Odgovara',
    failed: 'Greška',
    'missing-password': 'Nedostaje lozinka',
    running: 'Provera…',
    unknown: 'Još nije proverena',
  },
  dot: {
    ok: 'Odgovara za {ms}',
    failed: 'Ne odgovara: {error}',
    'missing-password': 'Nedostaje lozinka',
    running: 'Provera u toku…',
  },
  problemsOnly: 'Samo problemi',
  again: 'Ponovo proveri',
  againOne: 'Ponovo proveri',
  enterPassword: 'Unesi lozinku…',
  password: 'Lozinka korisnika {user}',
  saveAndCheck: 'Sačuvaj i proveri',
  edit: 'Izmeni vezu…',
  noProblem: 'Nema problema: sve proverene veze odgovaraju.',
  checkedAt: 'Provereno {when}',
  passwordSaved: 'Lozinka je sačuvana u privesku ključeva',
  passwordsSaved: {
    one: 'Lozinka sačuvana u privesku ključeva',
    few: 'Lozinka sačuvana u privesku ključeva za {count} veze',
    other: 'Lozinka sačuvana u privesku ključeva za {count} veza',
  },
  sameAccount: {
    one: 'i za drugu vezu ovog naloga bez lozinke',
    few: 'i za {count} druge veze ovog naloga bez lozinke',
    other: 'i za {count} drugih veza ovog naloga bez lozinke',
  },
};
