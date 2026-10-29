import { describe, expect, it } from 'vitest';
import { en } from './en';
import { fr } from './fr';
import { fill, HELP_TOPICS, helpContent, parseInline, searchTopics } from './index';
import { sr } from './sr';
import { SHORTCUTS } from '../lib/shortcuts';

describe('aide intégrée', () => {
  it('fournit tous les sujets dans chaque langue, avec des liens et raccourcis valides', () => {
    for (const content of [fr, en, sr]) {
      for (const id of HELP_TOPICS) {
        const topic = content.topics[id];
        expect(topic.title, id).toBeTruthy();
        expect(topic.blocks.length, id).toBeGreaterThan(0);
        // Un lien [texte](#sujet) vers un sujet inconnu resterait du texte brut.
        const texts = JSON.stringify(topic.blocks);
        for (const [, target] of texts.matchAll(/\]\(#([\w-]+)\)/g)) {
          expect(HELP_TOPICS, `${id} → ${target}`).toContain(target);
        }
      }
      const all = JSON.stringify(content);
      for (const [, name] of all.matchAll(/\{key:(\w+)\}/g)) {
        expect([...Object.keys(SHORTCUTS), 'mod'], name).toContain(name);
      }
      // Même nombre d'étapes dans la prise en main, mêmes icônes.
      expect(content.tour.steps.map((s) => s.icon)).toEqual(fr.tour.steps.map((s) => s.icon));
    }
    expect(helpContent('de')).toBe(fr);
    expect(helpContent('sr')).toBe(sr);
  });

  it('remplace les raccourcis, pas les autres accolades', () => {
    const keys = (name: string) => ({ runScript: 'F5', mod: 'Ctrl' })[name];
    expect(fill('{key:runScript} puis {key:mod} + clic', keys)).toBe('F5 puis Ctrl + clic');
    expect(fill('{key:inconnu} {count}', keys)).toBe('{key:inconnu} {count}');
  });

  it('cherche sans tenir compte des accents ni de la casse, titres en tête', () => {
    expect(searchTopics(fr, '')).toEqual([...HELP_TOPICS]);
    expect(searchTopics(fr, 'constantes')[0]).toBe('constants');
    expect(searchTopics(fr, 'ORA-06553')).toContain('constants');
    expect(searchTopics(fr, 'requetes parametrees')[0]).toBe('params');
    expect(searchTopics(fr, 'sqlplus spool')).toContain('oracle');
    expect(searchTopics(en, 'constants package')[0]).toBe('constants');
    expect(searchTopics(fr, 'zzz introuvable')).toEqual([]);
  });

  it('nomme chaque raccourci de lib/shortcuts.ts dans chaque langue', () => {
    for (const content of [fr, en, sr])
      expect(Object.keys(content.shortcutNames).sort()).toEqual(Object.keys(SHORTCUTS).sort());
  });

  it('met en forme le code, le gras et les liens', () => {
    expect(parseInline('Voir **les paramètres** `:nom` et [les constantes](#constants).')).toEqual([
      { kind: 'text', text: 'Voir ' },
      { kind: 'bold', text: 'les paramètres' },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: ':nom' },
      { kind: 'text', text: ' et ' },
      { kind: 'link', text: 'les constantes', topic: 'constants' },
      { kind: 'text', text: '.' },
    ]);
    expect(parseInline('[inconnu](#nulle-part)')).toEqual([
      { kind: 'text', text: '[inconnu](#nulle-part)' },
    ]);
  });
});
