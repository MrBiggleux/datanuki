import type { Messages } from '../../index';

export const app: Messages['app'] = {
  tabs: {
    home: 'Connections',
    close: 'Close tab',
    closeOthers: 'Close other tabs',
    closeAll: 'Close all tabs',
    newConnection: 'New connection',
    newSession: 'New session on this connection',
    reconnect: 'Reconnect',
    disconnect: 'Disconnect',
    editConnection: 'Edit connection',
    settings: 'Settings',
    openMenu: 'Home, new connection, recent',
  },
  menu: {
    home: 'Home',
    recent: 'Recent connections',
    recentWorksheets: 'Recent worksheets',
    noRecent: 'No recent connection',
  },
  status: {
    idle: 'Not connected',
    connecting: 'Connecting…',
    connected: 'Connected',
    error: 'Connection failed',
    disconnected: 'Disconnected',
  },
  shortcuts: {
    run: 'Run statement',
    runScript: 'Run script',
    explain: 'Execution plan',
    newSheet: 'New worksheet',
    closeSheet: 'Close worksheet',
    nextTab: 'Next tab',
    home: 'Connections',
  },
  resize: 'Drag to resize, double-click to restore the default size',
  demo: 'Demo: databases simulated in the browser (SQLite in WebAssembly).',
};
