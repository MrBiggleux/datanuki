/// <reference types="vite/client" />

/** Version de l'application (package.json), injectée par Vite. */
declare const __APP_VERSION__: string;

/** Licences des composants livrés, composées à la compilation (`scripts/lib/notices.ts`). */
declare module 'virtual:licenses' {
  const data: import('./lib/licenses').LicenseData;
  export default data;
}
