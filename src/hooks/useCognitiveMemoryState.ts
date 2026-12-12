import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  AppConfig,
  ChatMessage,
  LinksStore,
  MemoryStore,
  RulesStore,
  SynonymsStore,
  TtsVoiceName,
} from '../types/kaderbot';
import {
  SEED_MEMORY,
  SEED_RULES,
  SEED_LINKS,
  nettoyerMemoirePolluee,
} from '../domains/cognition';
import {
  extractModifiedIdentityTerms,
  isAssistantIdentityQuestion,
} from '../domains/identity';
import { apiService, IdentitySnapshotDto } from '../services/apiService';

interface UseCognitiveMemoryStateOptions {
  isAdmin: boolean;
  config: AppConfig;
  setConfig: React.Dispatch<React.SetStateAction<AppConfig>>;
  addBotMessage: (
    text: string,
    meta?: ChatMessage['meta'],
    speechTrigger?: { text?: string; voice?: TtsVoiceName }
  ) => void;
}

export function useCognitiveMemoryState({
  isAdmin,
  config,
  setConfig,
  addBotMessage,
}: UseCognitiveMemoryStateOptions) {
  const [sessions, setSessions] = useState<string[]>(() => {
    const saved = localStorage.getItem('kaderbot_sessions');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return ['defaut'];
  });

  const [memoire, setMemoire] = useState<MemoryStore>(() => {
    const saved = localStorage.getItem(`kaderbot_memoire_${config.activeSession}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        nettoyerMemoirePolluee(parsed);
        return parsed;
      } catch {}
    }
    return { ...SEED_MEMORY };
  });

  const [regles, setRegles] = useState<RulesStore>(() => {
    const saved = localStorage.getItem(`kaderbot_regles_${config.activeSession}`);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return SEED_RULES;
  });

  const [liens, setLiens] = useState<LinksStore>(() => {
    const saved = localStorage.getItem(`kaderbot_liens_${config.activeSession}`);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return SEED_LINKS;
  });

  const [synonymes, setSynonymes] = useState<SynonymsStore>(() => {
    const saved = localStorage.getItem(`kaderbot_synonymes_${config.activeSession}`);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return {
      ordi: 'ordinateur',
      bagnole: 'voiture',
      auto: 'voiture',
    };
  });

  const [contexte, setContexte] = useState<string[]>([]);
  const [dernieresIdees, setDernieresIdees] = useState<string[]>([]);
  const [groqLog, setGroqLog] = useState<Array<{ q: string; r: string; time: string }>>([]);
  const [isIdentityOutOfSync, setIsIdentityOutOfSync] = useState(false);
  const lastIdentityUpdatedAtRef = useRef<number>(0);
  const modifiedIdentityTermsRef = useRef<Set<string>>(new Set());

  const handleIdentitySnapshotChange = useCallback((snapshot: IdentitySnapshotDto) => {
    setIsIdentityOutOfSync(!snapshot.persistence?.supabase?.inSync);
  }, []);

  const handleIdentityUpdated = useCallback(
    (previousSnapshot: IdentitySnapshotDto | null, nextSnapshot: IdentitySnapshotDto) => {
      setIsIdentityOutOfSync(!nextSnapshot.persistence?.supabase?.inSync);
      lastIdentityUpdatedAtRef.current = Date.now();

      const addedTerms = extractModifiedIdentityTerms(previousSnapshot, nextSnapshot);
      for (const term of addedTerms) {
        modifiedIdentityTermsRef.current.add(term);
      }

      // Purger d'éventuelles anciennes Q&R auto-apprises portant sur l'identité en localStorage
      setMemoire(prev => {
        let changed = false;
        const next: MemoryStore = {};
        for (const [sujet, entries] of Object.entries(prev)) {
          const filtered = entries.filter(entry => {
            const isAutoQa =
              entry.type === 'question_reponse' &&
              (entry.source === 'groq' || entry.source === 'gemini');
            if (isAutoQa && isAssistantIdentityQuestion(entry.question_origine || sujet, modifiedIdentityTermsRef.current)) {
              changed = true;
              return false;
            }
            return true;
          });
          if (filtered.length > 0) {
            next[sujet] = filtered;
          } else if (entries.length > 0) {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    []
  );

  useEffect(() => {
    if (!isAdmin) return;
    apiService
      .getAdminIdentity()
      .then(handleIdentitySnapshotChange)
      .catch(() => {});
  }, [isAdmin, handleIdentitySnapshotChange]);

  // 1. Priorité au Local : Si localStorage est vide après connexion admin, chargement initial serveur
  useEffect(() => {
    if (!isAdmin) return;
    const localMemo = localStorage.getItem(`kaderbot_memoire_${config.activeSession}`);
    if (!localMemo) {
      apiService
        .loadMemoryFromServer()
        .then(remote => {
          if (remote) {
            if (remote.memoire && Object.keys(remote.memoire).length > 0) {
              setMemoire(remote.memoire);
              localStorage.setItem(`kaderbot_memoire_${config.activeSession}`, JSON.stringify(remote.memoire));
            }
            if (remote.regles && Object.keys(remote.regles).length > 0) {
              setRegles(remote.regles);
              localStorage.setItem(`kaderbot_regles_${config.activeSession}`, JSON.stringify(remote.regles));
            }
            if (remote.liens && Object.keys(remote.liens).length > 0) {
              setLiens(remote.liens);
              localStorage.setItem(`kaderbot_liens_${config.activeSession}`, JSON.stringify(remote.liens));
            }
            if (remote.synonymes && Object.keys(remote.synonymes).length > 0) {
              setSynonymes(remote.synonymes);
              localStorage.setItem(`kaderbot_synonymes_${config.activeSession}`, JSON.stringify(remote.synonymes));
            }
            if (remote.sessions && remote.sessions.length > 0) {
              setSessions(remote.sessions);
              localStorage.setItem('kaderbot_sessions', JSON.stringify(remote.sessions));
            }
          }
        })
        .catch(err => {
          console.warn('Initialisation serveur ou hors-ligne, données par défaut actives:', err);
        });
    }
  }, [isAdmin, config.activeSession]);

  // 2. Sauvegarde Locale automatique dans localStorage sans appel automatique au serveur
  useEffect(() => {
    localStorage.setItem('kaderbot_sessions', JSON.stringify(sessions));
  }, [sessions]);

  useEffect(() => {
    localStorage.setItem(`kaderbot_memoire_${config.activeSession}`, JSON.stringify(memoire));
    localStorage.setItem(`kaderbot_regles_${config.activeSession}`, JSON.stringify(regles));
    localStorage.setItem(`kaderbot_liens_${config.activeSession}`, JSON.stringify(liens));
    localStorage.setItem(`kaderbot_synonymes_${config.activeSession}`, JSON.stringify(synonymes));
  }, [memoire, regles, liens, synonymes, config.activeSession]);

  const handlePushMemoryToServer = async (): Promise<{ success: boolean; message: string }> => {
    try {
      await apiService.saveMemoryToServer({
        memoire,
        regles,
        liens,
        synonymes,
        sessions,
      });
      return {
        success: true,
        message: `Mémoire locale transmise au serveur avec succès (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}).`,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Erreur d'envoi au serveur : ${err.message || 'Serveur indisponible'}`,
      };
    }
  };

  const handlePullMemoryFromServer = async (): Promise<{ success: boolean; message: string }> => {
    try {
      const remote = await apiService.loadMemoryFromServer();
      if (!remote) throw new Error('Aucune donnée retournée par le serveur');

      if (remote.memoire) {
        setMemoire(remote.memoire);
        localStorage.setItem(`kaderbot_memoire_${config.activeSession}`, JSON.stringify(remote.memoire));
      }
      if (remote.regles) {
        setRegles(remote.regles);
        localStorage.setItem(`kaderbot_regles_${config.activeSession}`, JSON.stringify(remote.regles));
      }
      if (remote.liens) {
        setLiens(remote.liens);
        localStorage.setItem(`kaderbot_liens_${config.activeSession}`, JSON.stringify(remote.liens));
      }
      if (remote.synonymes) {
        setSynonymes(remote.synonymes);
        localStorage.setItem(`kaderbot_synonymes_${config.activeSession}`, JSON.stringify(remote.synonymes));
      }
      if (remote.sessions && remote.sessions.length > 0) {
        setSessions(remote.sessions);
        localStorage.setItem('kaderbot_sessions', JSON.stringify(remote.sessions));
      }

      addBotMessage('Mémoire du serveur récupérée et appliquée localement avec succès.');
      return {
        success: true,
        message: `Mémoire synchronisée depuis le serveur (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}).`,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Erreur de récupération : ${err.message || 'Serveur indisponible'}`,
      };
    }
  };

  const handleAdjustHits = (sujet: string, entryIdx: number, delta: number) => {
    setMemoire(prev => {
      const list = prev[sujet];
      if (!list || !list[entryIdx]) return prev;
      const updated = [...list];
      const newHits = Math.max(0, (updated[entryIdx].hits || 0) + delta);
      updated[entryIdx] = { ...updated[entryIdx], hits: newHits };
      return { ...prev, [sujet]: updated };
    });
  };

  const handleSelectSession = (newSession: string) => {
    if (newSession === config.activeSession) return;
    setConfig(prev => ({ ...prev, activeSession: newSession }));

    const savedMemo = localStorage.getItem(`kaderbot_memoire_${newSession}`);
    const savedRegles = localStorage.getItem(`kaderbot_regles_${newSession}`);
    const savedLiens = localStorage.getItem(`kaderbot_liens_${newSession}`);

    setMemoire(savedMemo ? JSON.parse(savedMemo) : SEED_MEMORY);
    setRegles(savedRegles ? JSON.parse(savedRegles) : SEED_RULES);
    setLiens(savedLiens ? JSON.parse(savedLiens) : SEED_LINKS);

    addBotMessage(`Session chargée : ${newSession}`);
  };

  const handleCreateSession = (name: string) => {
    if (sessions.includes(name)) return;
    const updated = [...sessions, name];
    setSessions(updated);
    handleSelectSession(name);
  };

  const handleAdjustWeight = (sujet: string, delta: number) => {
    setMemoire(prev => {
      const copy = { ...prev };
      if (!copy[sujet] || copy[sujet].length === 0) return prev;
      const list = copy[sujet].map((entry, idx) => {
        if (idx === 0) {
          const newWeight = Math.max(0.1, Math.min(1.0, entry.poids + delta));
          return {
            ...entry,
            poids: Number(newWeight.toFixed(2)),
            hits: entry.hits + 1,
            last_used: new Date().toISOString(),
          };
        }
        return entry;
      });
      copy[sujet] = list;
      return copy;
    });

    const isPositive = delta > 0;
    addBotMessage(
      isPositive
        ? `Parfait ! J'ai renforcé cette notion sur "${sujet}".`
        : `Compris ! J'ai corrigé ma certitude concernant "${sujet}".`
    );
  };

  const handleAddRule = (
    quant: 'tous' | 'aucun' | 'certains',
    sujet: string,
    prop: string,
    poids = 0.85
  ) => {
    const s = sujet.toLowerCase().trim();
    const p = prop.toLowerCase().trim();
    setRegles(prev => {
      const copy = { ...prev };
      const current = copy[s] ? [...copy[s]] : [];
      const existing = current.find(r => r.quant === quant && r.prop === p);
      if (existing) {
        existing.poids = Math.min(1.0, existing.poids + 0.1);
        existing.hits += 1;
        existing.last_used = new Date().toISOString();
      } else {
        current.push({
          quant,
          prop: p,
          poids,
          hits: 1,
          last_used: new Date().toISOString(),
          created: new Date().toISOString(),
        });
      }
      copy[s] = current;
      return copy;
    });
  };

  const handleDeleteRule = (sujet: string, prop: string) => {
    setRegles(prev => {
      const copy = { ...prev };
      if (!copy[sujet]) return prev;
      copy[sujet] = copy[sujet].filter(r => r.prop !== prop);
      if (copy[sujet].length === 0) delete copy[sujet];
      return copy;
    });
  };

  const handleAddLink = (source: string, target: string) => {
    const s = source.toLowerCase().trim();
    const t = target.toLowerCase().trim();
    if (!s || !t || s === t) return;
    setLiens(prev => {
      const copy = { ...prev };
      const current = copy[s] ? [...copy[s]] : [];
      if (!current.includes(t)) {
        current.push(t);
        copy[s] = current;
      }
      return copy;
    });
  };

  const handleDeleteLink = (source: string, target: string) => {
    setLiens(prev => {
      const copy = { ...prev };
      if (!copy[source]) return prev;
      copy[source] = copy[source].filter(item => item !== target);
      if (copy[source].length === 0) delete copy[source];
      return copy;
    });
  };

  return {
    sessions,
    setSessions,
    memoire,
    setMemoire,
    regles,
    setRegles,
    liens,
    setLiens,
    synonymes,
    setSynonymes,
    contexte,
    setContexte,
    dernieresIdees,
    setDernieresIdees,
    groqLog,
    setGroqLog,
    isIdentityOutOfSync,
    setIsIdentityOutOfSync,
    lastIdentityUpdatedAtRef,
    modifiedIdentityTermsRef,
    handleIdentitySnapshotChange,
    handleIdentityUpdated,
    handlePushMemoryToServer,
    handlePullMemoryFromServer,
    handleAdjustHits,
    handleSelectSession,
    handleCreateSession,
    handleAdjustWeight,
    handleAddRule,
    handleDeleteRule,
    handleAddLink,
    handleDeleteLink,
  };
}
