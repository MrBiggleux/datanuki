import { describe, expect, it } from 'vitest';
import {
  apkName,
  badging,
  fingerprint,
  problems,
  properties,
  readable,
  signers,
  versionCode,
} from './android-release.mjs';

const DIGEST = 'ab'.repeat(32);
const BADGING = `package: name='io.github.mrbiggleux.datanuki' versionCode='10000' versionName='0.10.0' platformBuildVersionName='17' platformBuildVersionCode='37' compileSdkVersion='37' compileSdkVersionCodename='17'
minSdkVersion:'24'
targetSdkVersion:'37'
uses-permission: name='android.permission.INTERNET'
native-code: 'arm64-v8a'
`;
const CERTS = `Signer #1 certificate DN: CN=Datanuki
Signer #1 certificate SHA-256 digest: ${DIGEST}
Signer #1 certificate SHA-1 digest: 0011
`;

const good = () => ({
  version: '0.10.0',
  info: badging(BADGING),
  certificates: signers(CERTS),
  classes: true,
  expected: readable(DIGEST),
});

describe('APK publié', () => {
  it('nom et code de version', () => {
    expect(apkName('0.10.0')).toBe('Datanuki_0.10.0_android-arm64.apk');
    expect(versionCode('0.10.0')).toBe(10_000);
    expect(versionCode('1.2.3-beta.1')).toBe(1_002_003);
    expect(versionCode('0.9.1')).toBeLessThan(versionCode('0.10.0'));
  });

  it('un mot de passe quelconque passe par le fichier .properties', () => {
    const text = properties({ storePassword: ' a\\b=é#\n😀' });
    expect(text).toBe('storePassword=\\u0020a\\u005cb\\u003d\\u00e9\\u0023\\u000a\\ud83d\\ude00\n');
  });

  it('lit les outils du SDK', () => {
    expect(badging(BADGING)).toEqual({
      name: 'io.github.mrbiggleux.datanuki',
      versionCode: 10_000,
      versionName: '0.10.0',
      abis: ['arm64-v8a'],
      debuggable: false,
    });
    expect(signers(CERTS)).toEqual([{ name: 'CN=Datanuki', digest: DIGEST }]);
    // Le même certificat dans deux schémas de signature : un seul signataire.
    const twice =
      CERTS.replaceAll('Signer #1', 'V2 Signer:') + CERTS.replaceAll('Signer #1', 'V3 Signer:');
    expect(signers(twice)).toHaveLength(1);
    expect(fingerprint(readable(DIGEST))).toBe(DIGEST);
  });

  it('accepte le bon APK, refuse les autres en disant pourquoi', () => {
    expect(problems(good())).toEqual([]);
    expect(problems({ ...good(), expected: undefined })).toEqual([]);
    expect(problems({ ...good(), version: '0.11.0' })).toHaveLength(2);
    expect(problems({ ...good(), classes: false })[0]).toContain('Native');
    expect(problems({ ...good(), expected: 'cd'.repeat(32) })[0]).toContain('autre clé');
    expect(problems({ ...good(), certificates: [] })[0]).toContain('0 signataire');
    const debug = badging(
      `${BADGING.replace("'arm64-v8a'", "'arm64-v8a' 'x86_64'")}application-debuggable\n`,
    );
    expect(problems({ ...good(), info: debug })).toHaveLength(2);
    const certificates = [{ name: 'C=US, O=Android, CN=Android Debug', digest: DIGEST }];
    expect(problems({ ...good(), certificates })[0]).toContain('débogage');
  });
});
