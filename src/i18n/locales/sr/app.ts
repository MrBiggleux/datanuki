import type { Messages } from '../../index';

export const app: Messages['app'] = {
  tabs: {
    home: 'Veze',
    close: 'Zatvori karticu',
    closeOthers: 'Zatvori ostale kartice',
    closeAll: 'Zatvori sve kartice',
    newConnection: 'Nova veza',
    newSession: 'Nova sesija na ovoj vezi',
    reconnect: 'Ponovo se poveži',
    disconnect: 'Prekini vezu',
    editConnection: 'Izmeni vezu',
    settings: 'Podešavanja',
    openMenu: 'Početna, nova veza, nedavno',
  },
  menu: {
    home: 'Početna',
    recent: 'Nedavne veze',
    recentWorksheets: 'Nedavni radni listovi',
    noRecent: 'Nema nedavnih veza',
  },
  status: {
    idle: 'Nije povezano',
    connecting: 'Povezivanje…',
    connected: 'Povezano',
    error: 'Povezivanje nije uspelo',
    disconnected: 'Prekinuta veza',
  },
  shortcuts: {
    run: 'Izvrši naredbu',
    runScript: 'Izvrši skriptu',
    explain: 'Plan izvršavanja',
    newSheet: 'Novi radni list',
    closeSheet: 'Zatvori radni list',
    nextTab: 'Sledeća kartica',
    home: 'Veze',
  },
  resize: 'Prevucite za promenu veličine, dvoklik za vraćanje podrazumevane veličine',
  demo: 'Demo: baze simulirane u pregledaču (SQLite u WebAssembly-ju).',
};
