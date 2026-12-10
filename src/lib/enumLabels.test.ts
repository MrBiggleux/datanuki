import { describe, expect, it } from 'vitest';
import { checkLabels, commentLabels, enumLabel, resultEnums } from './enumLabels';

describe('libellés relevés dans un commentaire', () => {
  it('formes courantes', () => {
    expect(commentLabels('Statut : 0 = Brouillon, 1 = Validé, 2 = Annulé.')).toEqual({
      '0': 'Brouillon',
      '1': 'Validé',
      '2': 'Annulé',
    });
    expect(commentLabels('0: actif; 1: suspendu; 2: clos')).toEqual({
      '0': 'actif',
      '1': 'suspendu',
      '2': 'clos',
    });
    expect(commentLabels('Type de contrat (1 - CDI / 2 - CDD / 3 - Intérim)')).toEqual({
      '1': 'CDI',
      '2': 'CDD',
      '3': 'Intérim',
    });
    expect(commentLabels('1 => Haute\n2 => Normale\n3 => Basse')).toEqual({
      '1': 'Haute',
      '2': 'Normale',
      '3': 'Basse',
    });
    expect(commentLabels("Codes : 'A' = Actif, 'I' = Inactif")).toEqual({
      A: 'Actif',
      I: 'Inactif',
    });
    expect(commentLabels('-1 = Inconnu, 0 = Non, 1 = Oui')).toEqual({
      '-1': 'Inconnu',
      '0': 'Non',
      '1': 'Oui',
    });
  });

  it('écrites « Code:Libellé »', () => {
    expect(commentLabels('0:Brouillon, 1:Validé, 2:Annulé')).toEqual({
      '0': 'Brouillon',
      '1': 'Validé',
      '2': 'Annulé',
    });
    expect(
      commentLabels('CDI:Contrat à durée indéterminée; CDD:Contrat à durée déterminée'),
    ).toEqual({ CDI: 'Contrat à durée indéterminée', CDD: 'Contrat à durée déterminée' });
    // Code et libellé de même longueur : le code est écrit en premier.
    expect(commentLabels('EN_COURS:En cours, TERMINE:Terminé')).toEqual({
      EN_COURS: 'En cours',
      TERMINE: 'Terminé',
    });
    expect(commentLabels('OUI:NON, NON:OUI')).toEqual({ OUI: 'NON', NON: 'OUI' });
  });

  it('écrites « Nom:Valeur », dans l’autre sens', () => {
    expect(commentLabels('Brouillon:0, Validé:1, Annulé:2')).toEqual({
      '0': 'Brouillon',
      '1': 'Validé',
      '2': 'Annulé',
    });
    expect(commentLabels('Statut : EN_ATTENTE:10; EN_COURS:20; TERMINE:30')).toEqual({
      '10': 'EN_ATTENTE',
      '20': 'EN_COURS',
      '30': 'TERMINE',
    });
    expect(commentLabels('Actif:A, Inactif:I, Supprimé:S')).toEqual({
      A: 'Actif',
      I: 'Inactif',
      S: 'Supprimé',
    });
    expect(commentLabels('Très prioritaire: TP, Normal: N')).toEqual({
      TP: 'Très prioritaire',
      N: 'Normal',
    });
    // Le sens habituel reste reconnu quand le code est le plus court.
    expect(commentLabels('A:Actif, I:Inactif')).toEqual({ A: 'Actif', I: 'Inactif' });
  });

  it('pas une énumération : une seule paire, texte libre, valeurs numériques', () => {
    expect(commentLabels('Format : JJ/MM/AAAA')).toEqual({});
    expect(commentLabels('Salaire mensuel, en euros.')).toEqual({});
    expect(commentLabels('Seuil = 10, plafond = 20')).toEqual({});
    expect(commentLabels(null)).toEqual({});
  });
});

describe('libellés relevés dans une contrainte CHECK', () => {
  it('valeur suivie de son commentaire', () => {
    expect(
      checkLabels(
        [
          {
            name: 'ck_statut',
            expression: 'statut IN (0 /* Brouillon */, 1 /* Validé */, 2 /* Annulé */)',
          },
        ],
        'STATUT',
      ),
    ).toEqual({ '0': 'Brouillon', '1': 'Validé', '2': 'Annulé' });
    expect(
      checkLabels(
        [{ name: 'c', expression: "\"PRIORITY\" IN ('H' -- Haute\n, 'N' -- Normale\n)" }],
        'priority',
      ),
    ).toEqual({ H: 'Haute', N: 'Normale' });
  });

  it('correspondance écrite dans un commentaire de la contrainte', () => {
    expect(
      checkLabels(
        [{ name: 'c', expression: 'status IN (0, 1, 2) /* 0 = new, 1 = sent, 2 = failed */' }],
        'status',
      ),
    ).toEqual({ '0': 'new', '1': 'sent', '2': 'failed' });
  });

  it('autre colonne citée, ou colonne absente : rien', () => {
    expect(
      checkLabels(
        [{ name: 'c', expression: 'end_date >= start_date /* 0 = a, 1 = b */' }],
        'end_date',
      ),
    ).toEqual({});
    expect(checkLabels([{ name: 'c', expression: 'price >= 0' }], 'status')).toEqual({});
  });
});

describe('colonnes d’un résultat', () => {
  const sources = [
    {
      columns: [
        { name: 'ID', comment: null },
        { name: 'STATUS', comment: '0 = Brouillon, 1 = Validé' },
        { name: 'PRIORITY', comment: null },
      ],
      checks: [{ name: 'c', expression: "priority IN ('H' /* Haute */, 'B' /* Basse */)" }],
    },
  ];
  it('commentaire, sinon CHECK ; noms en double et dates ignorés', () => {
    const enums = resultEnums(
      [
        { name: 'id', kind: 'number' },
        { name: 'status', kind: 'number' },
        { name: 'priority', kind: 'text' },
      ],
      sources,
    );
    expect(Object.keys(enums)).toEqual(['1', '2']);
    expect(enumLabel(enums[1], 1)).toBe('Validé');
    expect(enumLabel(enums[1], '1.00')).toBe('Validé');
    expect(enumLabel(enums[1], 7)).toBeUndefined();
    expect(enumLabel(enums[2], 'H')).toBe('Haute');
    expect(
      resultEnums(
        [
          { name: 'status', kind: 'number' },
          { name: 'STATUS', kind: 'number' },
        ],
        sources,
      ),
    ).toEqual({});
  });
});
