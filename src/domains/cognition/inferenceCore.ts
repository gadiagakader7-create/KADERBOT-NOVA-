import {
  LinksStore,
  MemoryStore,
  RulesStore,
  SynonymsStore,
} from '../../types/kaderbot';
import { extraireIsA, sansAccent } from './textPrimitives';
import { corriger, singulariser } from './searchCore';

/**
 * Évalue localement une expression arithmétique ou mathématique si la question le demande.
 * Ex: "combien fait 15 * 8", "calcule 120 / 4", "25 + 75"
 */
export function evaluerCalculMath(texte: string): string | null {
  if (!texte) return null;
  const tClean = sansAccent(texte.toLowerCase().trim())
    .replace(/^combien\s+(?:fait|font|mesure|vaut)\s*/, '')
    .replace(/^calcule(?:\s+moi)?\s*/, '')
    .replace(/^quel\s+est\s+le\s+resultat\s+de\s*/, '')
    .replace(/[?=]/g, '')
    .trim();

  const sanitized = tClean.replace(/\s+/g, '').replace(/x/g, '*').replace(/÷/g, '/');
  if (/^[0-9+\-*/().^%]+$/.test(sanitized) && /[0-9]/.test(sanitized) && /[+\-*/^%]/.test(sanitized)) {
    try {
      const fn = new Function(`return (${sanitized.replace(/\^/g, '**')});`);
      const res = fn();
      if (typeof res === 'number' && !isNaN(res) && isFinite(res)) {
        return `Le résultat de ce calcul est ${res}.`;
      }
    } catch {}
  }
  return null;
}

export function naviguerLiens(sujet: string, liens: LinksStore, maxDepth = 10): string[] {
  const s = sujet.toLowerCase().trim();
  const chemin = [s];
  const visites = new Set([s]);
  let courant = s;
  for (let i = 0; i < maxDepth; i++) {
    const suivants = (liens[courant] || []).filter(item => !visites.has(item));
    if (suivants.length === 0) break;
    courant = suivants[0];
    visites.add(courant);
    chemin.push(courant);
  }
  return chemin;
}

export function trouverLiensCommuns(sujet1: string, sujet2: string, liens: LinksStore): string[] {
  const ancetres1 = new Set(naviguerLiens(sujet1, liens, 10));
  const ancetres2 = new Set(naviguerLiens(sujet2, liens, 10));
  return Array.from(ancetres1).filter(x => ancetres2.has(x) && x !== sujet1 && x !== sujet2);
}

export function deduireChaine(
  sujet: string,
  prop = '',
  memoire: MemoryStore,
  regles: RulesStore,
  liens: LinksStore,
  synonymes: SynonymsStore,
  maxDepth = 20
): {
  chemin: string[];
  propriete_source?: string;
  propriete_def?: string;
  confiance: number;
} | null {
  const s = (corriger(sujet, memoire, regles, synonymes) || sujet).toLowerCase().trim();
  const pNorm = sansAccent(prop.toLowerCase().trim());

  const chaineLiens = naviguerLiens(s, liens, maxDepth);
  if (!pNorm && chaineLiens.length > 1) {
    return { chemin: chaineLiens, confiance: 0.95 };
  }
  if (pNorm && chaineLiens.length > 1) {
    for (const ancetre of chaineLiens) {
      if (regles[ancetre]) {
        for (const regle of regles[ancetre]) {
          if (sansAccent(regle.prop.toLowerCase()).includes(pNorm)) {
            const idx = chaineLiens.indexOf(ancetre);
            return {
              chemin: chaineLiens.slice(0, idx + 1),
              propriete_source: ancetre,
              propriete_def: regle.prop,
              confiance: regle.poids * 0.95,
            };
          }
        }
      }
    }
  }

  const chemin = [s];
  const visited = new Set<string>();
  let cur = s;
  let confiance = 1.0;

  for (let step = 0; step < maxDepth; step++) {
    if (visited.has(cur)) break;
    visited.add(cur);
    const defs = memoire[cur] || [];
    if (defs.length === 0) break;

    const bestEntry = defs.reduce((max, curItem) => (curItem.poids > max.poids ? curItem : max), defs[0]);
    confiance *= bestEntry.poids;

    if (pNorm) {
      for (const d of defs) {
        if (sansAccent(d.def.toLowerCase()).includes(pNorm)) {
          if (chemin.length > 1 || cur !== s) {
            return {
              chemin,
              propriete_source: cur,
              propriete_def: d.def,
              confiance,
            };
          }
        }
      }
    }

    let nextNode: string | null = null;
    let nextNodeWithArt: string | null = null;

    for (const d of defs) {
      const isa = extraireIsA(d.def);
      if (isa) {
        const words = isa.split(/\s+/);
        const isaNom = words[words.length - 1];
        const isaCorr = corriger(isaNom, memoire, regles, synonymes) || isaNom;
        if (!visited.has(isaCorr)) {
          nextNode = isaCorr;
          nextNodeWithArt = isa;
          break;
        }
      }
    }

    if (nextNode) {
      chemin.push(nextNodeWithArt || nextNode);
      cur = nextNode;
    } else {
      break;
    }
  }

  if (pNorm) {
    if (regles[cur]) {
      for (const r of regles[cur]) {
        if (sansAccent(r.prop.toLowerCase()).includes(pNorm)) {
          return {
            chemin,
            propriete_source: cur,
            propriete_def: r.prop,
            confiance: confiance * r.poids,
          };
        }
      }
    }
    return null;
  }

  return chemin.length > 1 ? { chemin, confiance } : null;
}

export function deduireGeneralisation(
  sujet: string,
  prop: string,
  memoire: MemoryStore,
  regles: RulesStore,
  liens: LinksStore,
  synonymes: SynonymsStore,
  maxDepth = 20
): {
  categorie: string;
  quant: 'tous' | 'aucun' | 'certains';
  prop: string;
  confiance: number;
  chemin: string[];
} | null {
  const s = (corriger(sujet, memoire, regles, synonymes) || sujet).toLowerCase().trim();
  const p = sansAccent(prop.toLowerCase().trim());
  if (!p) return null;

  const chaineInfo = deduireChaine(s, '', memoire, regles, liens, synonymes, maxDepth);
  const categoriesSujet: string[] = [];
  if (chaineInfo && chaineInfo.chemin) {
    for (const elem of chaineInfo.chemin) {
      const parts = elem.split(/\s+/);
      const nom = singulariser(parts[parts.length - 1], memoire, regles, synonymes);
      categoriesSujet.push(nom);
      categoriesSujet.push(elem.toLowerCase());
    }
  }
  categoriesSujet.push(s);

  const seen = new Set<string>();
  const cats: string[] = [];
  for (const c of categoriesSujet) {
    const sing = singulariser(c, memoire, regles, synonymes);
    if (!seen.has(sing)) {
      seen.add(sing);
      cats.push(sing);
    }
  }

  for (const cat of cats) {
    const catCorr = corriger(cat, memoire, regles, synonymes) || cat;
    for (const key of [cat, catCorr, singulariser(cat, memoire, regles, synonymes)]) {
      if (regles[key]) {
        for (const regle of regles[key]) {
          const rProp = sansAccent(regle.prop.toLowerCase());
          if (p.includes(rProp) || rProp.includes(p)) {
            const confChaine = chaineInfo ? chaineInfo.confiance : 1.0;
            return {
              categorie: key,
              quant: regle.quant,
              prop: regle.prop,
              confiance: regle.poids * confChaine,
              chemin: chaineInfo ? chaineInfo.chemin : [s],
            };
          }
        }
      }
    }
  }
  return null;
}

export function construirePhraseFluideDefinition(chemin: string[], _confiance = 1.0): string | null {
  if (!chemin || chemin.length < 2) return null;
  const first = chemin[0].charAt(0).toUpperCase() + chemin[0].slice(1);
  const second = chemin[1];
  let phrase = `${first} est ${second}`;
  const connecteurs = ['qui est', 'lui-même', 'qui est à son tour', 'et qui est'];
  for (let i = 1; i < chemin.length - 1; i++) {
    const nxt = chemin[i + 1];
    const conn = connecteurs[Math.floor(Math.random() * connecteurs.length)];
    phrase += `, ${conn} ${nxt}`;
  }
  return phrase + '.';
}

export function construirePhraseFluidePourquoi(
  chemin: string[],
  prop: string,
  propDef: string,
  propSource: string,
  _confiance = 1.0
): string {
  const chaineFluide = (construirePhraseFluideDefinition(chemin, 1.0) || '').replace(/\.$/, '');
  const suiteProp = `Or ${propSource} ${propDef}`;
  const conclusions = [
    `Donc ${chemin[0]} ${prop}.`,
    `Ainsi, ${chemin[0]} ${prop} également.`,
    `Ce qui explique pourquoi ${chemin[0]} ${prop}.`,
  ];
  const conclusion = conclusions[Math.floor(Math.random() * conclusions.length)];
  return `${chaineFluide}. ${suiteProp}, ${conclusion.toLowerCase()}`;
}

export function construirePhraseGeneralisation(
  sujet: string,
  cat: string,
  quant: 'tous' | 'aucun' | 'certains',
  prop: string,
  _confiance: number,
  chemin: string[]
): string {
  const cheminTxt = chemin.length > 1 ? (construirePhraseFluideDefinition(chemin, 1.0) || '') + ' ' : '';
  if (quant === 'tous') {
    return `${cheminTxt}Or tous les ${cat}s ${prop}, donc ${sujet} ${prop}.`;
  } else if (quant === 'aucun') {
    return `${cheminTxt}Or aucun ${cat} ne ${prop}, donc ${sujet} ne ${prop} pas.`;
  } else {
    return `${cheminTxt}Certains ${cat}s ${prop}. ${sujet} étant un ${cat}, il est probable que ${sujet} ${prop}.`;
  }
}

export function repondrePourquoi(
  question: string,
  memoire: MemoryStore,
  regles: RulesStore,
  liens: LinksStore,
  synonymes: SynonymsStore
): string | null {
  const q = sansAccent(question.toLowerCase());
  const m = q.match(/pourquoi\s+(?:le|la|les|un|une)?\s*([a-z]+)\s+([a-z\s]+)/);
  if (!m) return null;
  const sujet = m[1].trim();
  const prop = m[2].trim();
  const sujetCorr = corriger(sujet, memoire, regles, synonymes) || sujet;

  const deduc = deduireChaine(sujetCorr, prop, memoire, regles, liens, synonymes);
  if (deduc && deduc.chemin && deduc.propriete_source && deduc.propriete_def) {
    return construirePhraseFluidePourquoi(
      deduc.chemin,
      prop,
      deduc.propriete_def,
      deduc.propriete_source,
      deduc.confiance
    );
  }

  const gen = deduireGeneralisation(sujetCorr, prop, memoire, regles, liens, synonymes);
  if (gen) {
    return construirePhraseGeneralisation(sujetCorr, gen.categorie, gen.quant, gen.prop, gen.confiance, gen.chemin);
  }

  if (memoire[sujetCorr]) {
    for (const d of memoire[sujetCorr]) {
      if (sansAccent(d.def.toLowerCase()).includes(prop)) {
        return `${sujetCorr.charAt(0).toUpperCase() + sujetCorr.slice(1)} ${d.def}.`;
      }
    }
  }

  return null;
}

export function phraseDef(
  X: string,
  question: string | null,
  memoire: MemoryStore,
  regles: RulesStore,
  liens: LinksStore,
  synonymes: SynonymsStore
): string | null {
  const xCorr = corriger(X, memoire, regles, synonymes) || X;
  const defs = memoire[xCorr] || [];

  if (question && question.toLowerCase().includes('pourquoi')) {
    const rPourquoi = repondrePourquoi(question, memoire, regles, liens, synonymes);
    if (rPourquoi) return rPourquoi;
  }

  const chaine = deduireChaine(xCorr, '', memoire, regles, liens, synonymes);
  if (chaine && chaine.chemin.length > 1) {
    const fluide = construirePhraseFluideDefinition(chaine.chemin, chaine.confiance);
    if (fluide) return fluide;
  }

  if (defs.length > 0) {
    const best = defs.reduce((max, cur) => (cur.poids > max.poids ? cur : max), defs[0]);
    const d = best.def.trim();
    if (best.type === 'question_reponse' || best.question_origine || d.length > 120 || d.includes('\n')) {
      return d;
    }
    const cap = xCorr.charAt(0).toUpperCase() + xCorr.slice(1);
    if (d.length > 60 || d.startsWith('est ') || d.startsWith('un ') || d.startsWith('une ')) {
      return d.startsWith('est ') ? `${cap} ${d}.` : `${cap} est ${d}.`;
    }
    return `${cap} est ${d}.`;
  }

  if (regles[xCorr]) {
    const rList = regles[xCorr].map(r => `${r.quant} les ${xCorr}s ${r.prop}`);
    return `${xCorr.charAt(0).toUpperCase() + xCorr.slice(1)}: ${rList.join(', ')}.`;
  }

  return null;
}
